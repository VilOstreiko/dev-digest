import type {
  AgentDto,
  ConventionCandidate,
  ConventionsList,
  FindingRecord,
  ReviewRecord,
  Severity,
} from '../api/schemas.js';
import type { RunView } from '../api/read-run.js';
import { MAX_LIMIT, type ResponseFormat } from './inputs.js';

export interface Formatted<S> {
  text: string;
  structured: S;
}

export type Counts = Record<Severity, number>;

export interface FindingOut {
  severity: Severity;
  title: string;
  location: string;
  id?: string;
  category?: string;
  rationale?: string;
  suggestion?: string;
  confidence?: number;
  scope?: string;
}

export interface ReviewOut {
  run_id: string;
  agent_name: string;
  verdict: string;
  score: number;
  summary: string;
  findings: FindingOut[];
  total_findings: number;
  counts: Counts;
}

export interface ReviewInput {
  run_id: string;
  agent_name: string;
  review: ReviewRecord;
}

export interface UnfinishedRun {
  run_id: string;
  agent_name: string;
  status: 'running' | 'failed' | 'cancelled';
  error?: string;
}

export const BUDGET_CHARS = 36_000;
export const CONCISE_SUMMARY_CAP = 300;
export const DETAIL_TEXT_CAP = 600;
export const AGENT_DESCRIPTION_CAP = 120;
export const SNIPPET_CAP = 200;
export const RUN_FINDINGS_LIMIT = 20;
export const EVIDENCE_MAX = 3;

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

export function capText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function dropEmpty<T extends object>(obj: T): { [K in keyof T]?: NonNullable<T[K]> } {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out as { [K in keyof T]?: NonNullable<T[K]> };
}

const shortId = (id: string): string => `${id.slice(0, 8)}…`;

export function location(f: Pick<FindingRecord, 'file' | 'start_line' | 'end_line'>): string {
  return f.start_line === f.end_line
    ? `${f.file}:${f.start_line}`
    : `${f.file}:${f.start_line}-${f.end_line}`;
}

export function meetsSeverity(actual: Severity, minimum: Severity | undefined): boolean {
  return minimum === undefined || SEVERITY_RANK[actual] <= SEVERITY_RANK[minimum];
}

export function sortFindings(findings: readonly FindingRecord[]): FindingRecord[] {
  return [...findings].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.confidence - a.confidence,
  );
}

export function countSeverities(findings: readonly Pick<FindingRecord, 'severity'>[]): Counts {
  const counts: Counts = { CRITICAL: 0, WARNING: 0, SUGGESTION: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export function toFinding(f: FindingRecord, format: ResponseFormat): FindingOut {
  const base: FindingOut = { severity: f.severity, title: f.title, location: location(f) };
  if (format === 'concise') return base;
  return {
    ...base,
    ...dropEmpty({
      id: f.id,
      category: f.category,
      rationale: capText(f.rationale, DETAIL_TEXT_CAP),
      suggestion: f.suggestion ? capText(f.suggestion, DETAIL_TEXT_CAP) : undefined,
      confidence: f.confidence,
      scope: f.scope,
    }),
  };
}

export function buildReview(
  input: ReviewInput,
  opts: { format: ResponseFormat; limit: number; minSeverity?: Severity | undefined },
): ReviewOut {
  const { review } = input;
  const matching = sortFindings(review.findings.filter((f) => meetsSeverity(f.severity, opts.minSeverity)));
  const summary = review.summary ?? '';
  return {
    run_id: input.run_id,
    agent_name: input.agent_name,
    verdict: review.verdict ?? 'unknown',
    score: review.score ?? 0,
    summary: opts.format === 'concise' ? capText(summary, CONCISE_SUMMARY_CAP) : summary,
    findings: matching.slice(0, opts.limit).map((f) => toFinding(f, opts.format)),
    total_findings: matching.length,
    counts: countSeverities(matching),
  };
}

export function trimReviews(reviews: readonly ReviewOut[], keep: number): ReviewOut[] {
  let remaining = keep;
  return reviews.map((r) => {
    const findings = r.findings.slice(0, Math.max(0, remaining));
    remaining -= findings.length;
    return { ...r, findings };
  });
}

export function shownCount(reviews: readonly ReviewOut[]): number {
  return reviews.reduce((n, r) => n + r.findings.length, 0);
}

const sizeOf = (f: Formatted<unknown>): number => f.text.length + JSON.stringify(f.structured).length;

export function fitBudget<S>(total: number, render: (keep: number) => Formatted<S>): Formatted<S> {
  const full = render(total);
  if (sizeOf(full) <= BUDGET_CHARS) return full;
  let lo = 0;
  let hi = total - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (sizeOf(render(mid)) <= BUDGET_CHARS) lo = mid;
    else hi = mid - 1;
  }
  return render(lo);
}

function truncationHint(shown: number, total: number): string {
  return `Showing ${shown} of ${total}. Narrow with severity="CRITICAL" or agent, or raise limit (max ${MAX_LIMIT}).`;
}

function findingLines(findings: readonly FindingOut[], format: ResponseFormat): string[] {
  const lines: string[] = [];
  findings.forEach((f, i) => {
    lines.push(`${i + 1}. ${f.severity} ${f.location} — ${f.title}`);
    if (format === 'detailed') {
      const meta = [f.category, f.confidence !== undefined ? `confidence ${f.confidence}` : undefined, f.scope, f.id ? `id ${f.id}` : undefined]
        .filter((v): v is string => Boolean(v))
        .join(', ');
      if (meta) lines.push(`   ${meta}`);
      if (f.rationale) lines.push(`   ${f.rationale}`);
      if (f.suggestion) lines.push(`   Suggestion: ${f.suggestion}`);
    }
  });
  return lines;
}

export interface AgentsOut {
  agents: Array<{
    id: string;
    name: string;
    enabled: boolean;
    description?: string;
    provider?: string;
    model?: string;
    strategy?: string;
    skill_count?: number;
  }>;
  total: number;
}

export function formatAgents(agents: readonly AgentDto[], format: ResponseFormat): Formatted<AgentsOut> {
  if (agents.length === 0) {
    return {
      text: 'No agents configured. Create one on the Agents page in the DevDigest UI.',
      structured: { agents: [], total: 0 },
    };
  }
  const items = agents.map((a) => {
    const base = { id: a.id, name: a.name, enabled: a.enabled };
    if (format === 'concise') {
      return { ...base, ...dropEmpty({ description: capText(a.description, AGENT_DESCRIPTION_CAP) }) };
    }
    return {
      ...base,
      ...dropEmpty({
        description: a.description,
        provider: a.provider,
        model: a.model,
        strategy: a.strategy,
        skill_count: a.skill_count,
      }),
    };
  });
  const lines = items.map((a) => {
    const flag = a.enabled ? '' : ' [disabled]';
    const desc = a.description ? ` — ${a.description}` : '';
    const extra =
      format === 'detailed'
        ? ` (${[a.provider, a.model, a.strategy].filter((v): v is string => Boolean(v)).join(', ')})`
        : '';
    return `- ${a.name}${flag} · id ${a.id}${desc}${extra}`;
  });
  return {
    text: [`${items.length} agent${items.length === 1 ? '' : 's'}:`, ...lines].join('\n'),
    structured: { agents: items, total: items.length },
  };
}

export type RunStatus = 'done' | 'running' | 'failed' | 'cancelled';

export interface RunToolOut {
  status: RunStatus;
  run_id: string;
  reused: boolean;
  repo: string;
  pr: number;
  agent_name: string;
  verdict?: 'request_changes' | 'approve' | 'comment';
  score?: number;
  summary?: string;
  findings?: FindingOut[];
  total_findings?: number;
  counts?: Counts;
  truncated?: boolean;
  error?: string;
  next?: string;
}

export const NEXT_FAILED =
  'Check the run in the DevDigest UI or retry; existing reviews: devdigest_get_findings(repo, pr).';
export const nextRunning = (repo: string, pr: number, runId: string): string =>
  `Review still running. Call devdigest_get_findings(repo="${repo}", pr=${pr}, run_id="${runId}") in about a minute; do not start it again.`;

export function runStatusOf(status: string | null): RunStatus {
  return status === 'done' || status === 'running' || status === 'cancelled' ? status : 'failed';
}

export function formatRunResult(input: {
  repo: string;
  pr: number;
  agentName: string;
  runId: string;
  reused: boolean;
  run: RunView | undefined;
  format: ResponseFormat;
}): Formatted<RunToolOut> {
  const { repo, pr, runId, reused, run, format } = input;
  const agentName = run?.agent_name ?? input.agentName;
  const status: RunStatus = run === undefined ? 'running' : runStatusOf(run.status);
  const head = `${repo}#${pr} — ${agentName}`;
  const base = { status, run_id: runId, reused, repo, pr, agent_name: agentName };
  const reusedNote = reused ? ' (reused an already running review)' : '';

  if (status === 'running') {
    const next = nextRunning(repo, pr, runId);
    return {
      text: `${head}: review still running · run ${shortId(runId)}${reusedNote}\n${next}`,
      structured: { ...base, next },
    };
  }

  if (status !== 'done') {
    const reason = run?.error ?? `Run ended with status ${run?.status ?? 'unknown'}.`;
    return {
      text: `${head}: review ${status} — ${reason}${reusedNote}\n${NEXT_FAILED}`,
      structured: { ...base, error: reason, next: NEXT_FAILED },
    };
  }

  const review = run?.review;
  if (!review) {
    const next = `Review finished but is not available yet. Call devdigest_get_findings(repo="${repo}", pr=${pr}, run_id="${runId}").`;
    return { text: `${head}: review done · run ${shortId(runId)}${reusedNote}\n${next}`, structured: { ...base, next } };
  }

  const view = buildReview(
    { run_id: runId, agent_name: agentName, review },
    { format, limit: RUN_FINDINGS_LIMIT },
  );
  const verdict = review.verdict ?? 'comment';
  return fitBudget(shownCount([view]), (keep) => {
    const [trimmed] = trimReviews([view], keep) as [ReviewOut];
    const shown = trimmed.findings.length;
    const truncated = shown < trimmed.total_findings;
    const lines = [
      `${head}: ${verdict} (score ${view.score}) · run ${shortId(runId)}${reusedNote}`,
      ...(view.summary ? [view.summary] : []),
      ...findingLines(trimmed.findings, format),
      truncated
        ? `Showing ${shown} of ${trimmed.total_findings}. Filter or expand with devdigest_get_findings(repo="${repo}", pr=${pr}, run_id="${runId}", severity="CRITICAL").`
        : `Showing ${shown} of ${trimmed.total_findings}. Expand with devdigest_get_findings(repo="${repo}", pr=${pr}, run_id="${runId}", response_format="detailed").`,
    ];
    return {
      text: lines.join('\n'),
      structured: {
        ...base,
        verdict,
        score: view.score,
        total_findings: trimmed.total_findings,
        counts: trimmed.counts,
        ...dropEmpty({ summary: view.summary, findings: trimmed.findings }),
        ...(truncated ? { truncated: true } : {}),
      },
    };
  });
}

export interface FindingsOut {
  repo?: string;
  pr?: number;
  reviews: ReviewOut[];
  unfinished_runs: UnfinishedRun[];
  truncated?: boolean;
  hint?: string;
}

export function formatFindingsResult(input: {
  repo?: string | undefined;
  pr?: number | undefined;
  reviews: readonly ReviewInput[];
  unfinished: readonly UnfinishedRun[];
  minSeverity?: Severity | undefined;
  limit: number;
  format: ResponseFormat;
}): Formatted<FindingsOut> {
  const { format, repo, pr } = input;
  const views = input.reviews.map((r) =>
    buildReview(r, { format, limit: input.limit, minSeverity: input.minSeverity }),
  );
  const totalAll = views.reduce((n, v) => n + v.total_findings, 0);
  const unfinished = input.unfinished.map((u) => ({ ...u, ...dropEmpty({ error: u.error }) }));
  const ref = repo !== undefined && pr !== undefined ? `${repo}#${pr}` : undefined;
  const identity = ref !== undefined ? { repo: repo as string, pr: pr as number } : {};

  return fitBudget(shownCount(views), (keep) => {
    const trimmed = trimReviews(views, keep);
    const shown = shownCount(trimmed);
    const truncated = shown < totalAll;
    const lines: string[] = [];
    for (const r of trimmed) {
      lines.push(`${r.agent_name}: ${r.verdict} (score ${r.score}) · run ${shortId(r.run_id)}`);
      if (r.summary) lines.push(r.summary);
      lines.push(...findingLines(r.findings, format));
    }
    for (const u of unfinished) {
      lines.push(
        `Run ${shortId(u.run_id)} (${u.agent_name}) is ${u.status}${u.error ? `: ${u.error}` : ''}.`,
      );
    }
    let hint: string | undefined;
    if (truncated) hint = truncationHint(shown, totalAll);
    else if (views.length === 0 && unfinished.length === 0) {
      hint = `No reviews yet for ${ref ?? 'this pull request'}. Run one with devdigest_run_agent_on_pr.`;
    }
    if (hint) lines.push(hint);
    return {
      text: (ref ? [`${ref}`, ...lines] : lines).join('\n'),
      structured: {
        ...identity,
        reviews: trimmed,
        unfinished_runs: unfinished,
        ...(truncated ? { truncated: true } : {}),
        ...dropEmpty({ hint }),
      },
    };
  });
}

export interface ConventionsOut {
  repo: string;
  status_filter: string;
  conventions: Array<{
    rule: string;
    confidence: number;
    status?: string;
    id?: string;
    evidence?: Array<{ location: string; snippet?: string }>;
  }>;
  total: number;
  counts: { accepted: number; pending: number; rejected: number };
  last_scan_at?: string;
  truncated?: boolean;
  hint?: string;
}

function toConvention(
  c: ConventionCandidate,
  format: ResponseFormat,
  includeStatus: boolean,
): ConventionsOut['conventions'][number] {
  const base = { rule: c.rule, confidence: c.confidence };
  const status = includeStatus ? { status: c.status } : {};
  if (format === 'concise') return { ...base, ...status };
  return {
    ...base,
    ...status,
    id: c.id,
    ...(c.evidence.length > 0
      ? {
          evidence: c.evidence.slice(0, EVIDENCE_MAX).map((e) => ({
            location: location({ file: e.path, start_line: e.start_line, end_line: e.end_line }),
            ...dropEmpty({ snippet: capText(e.snippet, SNIPPET_CAP) }),
          })),
        }
      : {}),
  };
}

export function formatConventions(input: {
  repo: string;
  statusFilter: 'accepted' | 'pending' | 'rejected' | 'all';
  list: ConventionsList;
  limit: number;
  format: ResponseFormat;
}): Formatted<ConventionsOut> {
  const { repo, statusFilter, list, limit, format } = input;
  const counts = { accepted: 0, pending: 0, rejected: 0 };
  for (const c of list.candidates) counts[c.status] += 1;
  const matching = list.candidates
    .filter((c) => statusFilter === 'all' || c.status === statusFilter)
    .sort((a, b) => b.confidence - a.confidence);
  const shown = matching.slice(0, limit);
  const truncated = shown.length < matching.length;

  let hint: string | undefined;
  if (list.candidates.length === 0) {
    hint = `No conventions extracted yet for ${repo}. Run extraction on the repo's Conventions page in DevDigest.`;
  } else if (matching.length === 0 && statusFilter === 'accepted' && counts.pending > 0) {
    hint = `0 accepted, ${counts.pending} pending. Call again with status="pending", or review them in the DevDigest UI.`;
  } else if (matching.length === 0) {
    hint = `No ${statusFilter} conventions for ${repo}.`;
  } else if (truncated) {
    hint = `Showing ${shown.length} of ${matching.length}. Raise limit (max ${MAX_LIMIT}) to see more.`;
  }

  const items = shown.map((c) => toConvention(c, format, statusFilter === 'all'));
  const lines = [`${repo} conventions (${statusFilter}): ${matching.length}`];
  items.forEach((c, i) => {
    lines.push(`${i + 1}. ${c.rule} (confidence ${c.confidence}${c.status ? `, ${c.status}` : ''})`);
    for (const e of c.evidence ?? []) {
      lines.push(`   ${e.location}${e.snippet ? ` — ${e.snippet.replace(/\s+/g, ' ')}` : ''}`);
    }
  });
  if (hint) lines.push(hint);

  return {
    text: lines.join('\n'),
    structured: {
      repo,
      status_filter: statusFilter,
      conventions: items,
      total: matching.length,
      counts,
      ...dropEmpty({ last_scan_at: list.last_scan?.created_at, hint }),
      ...(truncated ? { truncated: true } : {}),
    },
  };
}

export interface BlastRadiusOut {
  status: 'not_implemented';
  repo: string;
  pr: number;
  message: string;
  summary?: string;
  changed_symbols?: string[];
}

export function formatBlastRadius(repo: string, pr: number): Formatted<BlastRadiusOut> {
  const message = 'Blast radius is not implemented yet.';
  return {
    text: `${repo}#${pr}: ${message} Use devdigest_get_findings for review results.`,
    structured: { status: 'not_implemented', repo, pr, message },
  };
}
