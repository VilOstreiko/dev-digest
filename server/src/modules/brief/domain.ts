import type {
  BlastRadius,
  BriefInput,
  BriefRisk,
  PrBrief,
  PrBriefError,
  PrBriefResponse,
  ReviewFocusItem,
  Risk,
  RiskSeverity,
} from '@devdigest/shared';

export interface LineRange {
  start: number;
  end: number;
}

export interface BriefPullFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

export interface ChangedFiles {
  files: BriefPullFile[];
  filesSha: string | null;
  headSha: string;
  filesCount: number;
}

export type BriefDocument =
  | { path: string; content: string }
  | { path: string; reason: 'missing' | 'unreadable' | 'too_large' | 'not_cloned' };

export type BriefContent = Pick<
  PrBrief,
  'summary' | 'risks' | 'review_focus' | 'intent' | 'blast' | 'missing'
>;

export interface StoredBrief {
  content: BriefContent | null;
  headSha: string | null;
  generatedAt: Date | null;
  error: PrBriefError | null;
}

export interface FileRef {
  path: string;
  start: number | null;
  end: number | null;
}

export interface KnownFile {
  ranges: LineRange[];
  lines: Set<number>;
}

export type KnownRefs = Map<string, KnownFile>;

export interface AnswerLimits {
  risks: number;
  focus: number;
  files: number;
}

export interface BriefAnswerDraft {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
}

export interface SanitizedAnswer {
  summary: string;
  risks: BriefRisk[];
  reviewFocus: ReviewFocusItem[];
  dropped: string[];
}

export class InvalidAnswerError extends Error {
  constructor(cause: unknown) {
    super('The model answer does not match the brief contract', { cause });
    this.name = 'InvalidAnswerError';
  }
}

export class BriefDeadlineError extends Error {
  constructor() {
    super('The brief generation passed its deadline');
    this.name = 'BriefDeadlineError';
  }
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
const LINE_REF = /^(.+?):(\d+)(?:-(\d+))?$/;
const SEVERITY_ORDER: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };

export function changedRanges(patch: string | null): LineRange[] {
  if (!patch) return [];
  const ranges: LineRange[] = [];
  for (const line of patch.split('\n')) {
    const header = HUNK_HEADER.exec(line);
    if (!header) continue;
    const start = Number(header[1]);
    const length = header[2] === undefined ? 1 : Number(header[2]);
    if (length > 0) ranges.push({ start, end: start + length - 1 });
  }
  return ranges;
}

export function parseFileRef(ref: string): FileRef | null {
  const text = ref.trim();
  if (!text) return null;
  const match = LINE_REF.exec(text);
  if (!match) return { path: text, start: null, end: null };
  const start = Number(match[2]);
  const end = match[3] === undefined ? start : Number(match[3]);
  return end < start ? null : { path: match[1]!, start, end };
}

export function knownRefs(
  files: readonly { path: string; ranges: LineRange[] }[],
  blast: BlastRadius | null,
): KnownRefs {
  const known: KnownRefs = new Map();
  const entry = (path: string): KnownFile => {
    let file = known.get(path);
    if (!file) {
      file = { ranges: [], lines: new Set() };
      known.set(path, file);
    }
    return file;
  };
  for (const file of files) entry(file.path).ranges.push(...file.ranges);
  for (const symbol of blast?.changed_symbols ?? []) entry(symbol.file);
  for (const impact of blast?.downstream ?? []) {
    if (impact.file) entry(impact.file);
    for (const caller of impact.callers) entry(caller.file).lines.add(caller.line);
  }
  return known;
}

function isKnownLine(file: KnownFile, line: number): boolean {
  return file.lines.has(line) || file.ranges.some((r) => line >= r.start && line <= r.end);
}

function isKnownRef(ref: string, known: KnownRefs): boolean {
  const parsed = parseFileRef(ref);
  if (!parsed) return false;
  const file = known.get(parsed.path);
  if (!file) return false;
  if (parsed.start === null || parsed.end === null) return true;
  return isKnownLine(file, parsed.start) && isKnownLine(file, parsed.end);
}

export function sanitizeAnswer(
  answer: BriefAnswerDraft,
  known: KnownRefs,
  limits: AnswerLimits,
): SanitizedAnswer {
  const dropped: string[] = [];
  const risks: BriefRisk[] = [];
  for (const risk of answer.risks) {
    const refs: string[] = [];
    for (const ref of risk.file_refs) {
      if (isKnownRef(ref, known)) refs.push(ref.trim());
      else dropped.push(ref);
    }
    if (refs.length > 0) risks.push({ ...risk, file_refs: refs.slice(0, limits.files) });
  }
  const reviewFocus = answer.review_focus.filter((item) => {
    const file = known.get(item.file);
    const ok = file !== undefined && isKnownLine(file, item.line);
    if (!ok) dropped.push(`${item.file}:${item.line}`);
    return ok;
  });
  return {
    summary: answer.summary,
    risks: risks
      .slice(0, limits.risks)
      .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]),
    reviewFocus: reviewFocus.slice(0, limits.focus),
    dropped,
  };
}

export function mergeInputChanges(
  selected: readonly BriefInput[],
  fitted: readonly BriefInput[],
): BriefInput[] {
  const leftOut = new Set(
    fitted.filter((c) => c.kind === 'document' && c.reason === 'left_out').map((c) => c.path),
  );
  const kept = selected.filter((c) => !(c.reason === 'shortened' && leftOut.has(c.path)));
  return [...kept, ...fitted];
}

export function describeChangedFiles(
  changed: ChangedFiles,
  loaded: boolean,
): { headSha: string | null; missing: BriefInput[] } {
  if (changed.files.length === 0 && !loaded) {
    return { headSha: null, missing: [{ kind: 'files', path: null, reason: 'missing' }] };
  }
  const missing: BriefInput[] = [];
  if (changed.filesSha === null || changed.filesSha !== changed.headSha) {
    missing.push({ kind: 'files', path: null, reason: 'outdated' });
  }
  if (changed.filesCount > changed.files.length) {
    missing.push({ kind: 'files', path: null, reason: 'incomplete' });
  }
  return { headSha: changed.filesSha, missing };
}

export function toBriefResponse(
  generating: boolean,
  stored: StoredBrief | undefined,
  currentHeadSha: string,
): PrBriefResponse {
  const brief =
    stored?.content && stored.generatedAt
      ? {
          ...stored.content,
          head_sha: stored.headSha,
          stale: stored.headSha !== currentHeadSha,
          generated_at: stored.generatedAt.toISOString(),
        }
      : null;
  return { generating, error: generating ? null : (stored?.error ?? null), brief };
}
