import type { DownstreamImpact, PrHistoryItem } from '@devdigest/shared';

export interface BlastPullFile {
  path: string;
  patch: string | null;
}

export interface BlastSymbolInput {
  file: string;
  name: string;
  kind: string;
  line: number;
  endLine: number;
}

export interface BlastCallerInput {
  file: string;
  symbol: string;
  viaSymbol: string;
  symbolFile: string;
  depth: 1 | 2;
  via: string | null;
  line: number;
  rank: number;
}

export type FactsByFile = Record<string, { endpoints: string[]; crons: string[] }>;

export interface HistoryRow {
  path: string;
  number: number;
  title: string;
  mergedAt: string | null;
  author: string | null;
  body: string | null;
}

export interface MergeHistoryOptions {
  currentPr: number;
  maxPrs: number;
  maxNoteChars: number;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/;

export function changedOldLines(patch: string): number[] {
  const lines = new Set<number>();
  let oldLine = 0;
  let inHunk = false;
  let hunkStart = 0;
  let bodyIndex = 0;
  let previous = '';
  for (const raw of patch.split('\n')) {
    const header = HUNK_HEADER.exec(raw);
    if (header) {
      hunkStart = Number(header[1]);
      oldLine = hunkStart;
      inHunk = true;
      bodyIndex = 0;
      previous = '';
      continue;
    }
    if (!inHunk) continue;
    const marker = raw.charAt(0);
    if (marker === '\\') continue;
    if (marker === '-') {
      lines.add(oldLine);
      oldLine += 1;
    } else if (marker === '+') {
      if (previous !== '+') lines.add(bodyIndex === 0 ? hunkStart : oldLine - 1);
    } else {
      oldLine += 1;
    }
    previous = marker;
    bodyIndex += 1;
  }
  return [...lines].filter((n) => n > 0).sort((a, b) => a - b);
}

export function changedLinesByFile(files: readonly BlastPullFile[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const file of files) {
    if (file.patch === null) continue;
    out[file.path] = changedOldLines(file.patch);
  }
  return out;
}

export function addedSource(patch: string | null): string {
  if (!patch) return '';
  const added: string[] = [];
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('+') && !raw.startsWith('+++')) added.push(raw.slice(1));
  }
  return added.join('\n');
}

export function unindexedSymbols(
  extractedByFile: Readonly<Record<string, readonly string[]>>,
  indexedNamesByFile: Readonly<Record<string, readonly string[]>>,
): { file: string; name: string }[] {
  const out: { file: string; name: string }[] = [];
  for (const file of Object.keys(extractedByFile).sort()) {
    const indexed = new Set(indexedNamesByFile[file] ?? []);
    const seen = new Set<string>();
    for (const name of [...(extractedByFile[file] ?? [])].sort()) {
      if (name.includes('.') || indexed.has(name) || seen.has(name)) continue;
      seen.add(name);
      out.push({ file, name });
    }
  }
  return out;
}

function sortedUnion(lists: readonly (readonly string[])[]): string[] {
  return [...new Set(lists.flat())].sort();
}

export function toDownstream(
  changedSymbols: readonly BlastSymbolInput[],
  callers: readonly BlastCallerInput[],
  factsByFile: FactsByFile,
): DownstreamImpact[] {
  const seen = new Set<string>();
  const out: DownstreamImpact[] = [];
  for (const symbol of changedSymbols) {
    const key = `${symbol.file}\u0000${symbol.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const own = callers.filter((c) => c.viaSymbol === symbol.name && c.symbolFile === symbol.file);
    const ordered = [...own.filter((c) => c.depth === 1), ...own.filter((c) => c.depth === 2)];
    const mapped = ordered.map((c) => ({
      name: c.symbol,
      file: c.file,
      line: c.line,
      depth: c.depth,
      via: c.via,
      endpoints: factsByFile[c.file]?.endpoints ?? [],
      crons: factsByFile[c.file]?.crons ?? [],
    }));
    out.push({
      symbol: symbol.name,
      file: symbol.file,
      kind: symbol.kind,
      callers: mapped,
      endpoints_affected: sortedUnion(mapped.map((c) => c.endpoints)),
      crons_affected: sortedUnion(mapped.map((c) => c.crons)),
    });
  }
  return out;
}

export function orderDownstream(
  items: readonly DownstreamImpact[],
  rankByFile: Readonly<Record<string, number>>,
): DownstreamImpact[] {
  const rank = (item: DownstreamImpact): number => (item.file ? (rankByFile[item.file] ?? 0) : 0);
  return [...items].sort(
    (a, b) =>
      rank(b) - rank(a) ||
      b.callers.length - a.callers.length ||
      (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0),
  );
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function summarize(items: readonly DownstreamImpact[]): string {
  if (items.length === 0) return 'No changed symbols found.';
  const callerSites = new Set<string>();
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  for (const item of items) {
    for (const caller of item.callers) callerSites.add(`${caller.file}:${caller.line}`);
    for (const e of item.endpoints_affected) endpoints.add(e);
    for (const c of item.crons_affected) crons.add(c);
  }
  const symbols = plural(items.length, 'changed symbol', 'changed symbols');
  if (callerSites.size === 0) return `${symbols}, no downstream callers found.`;
  return [
    symbols,
    plural(callerSites.size, 'caller', 'callers'),
    plural(endpoints.size, 'endpoint', 'endpoints'),
    plural(crons.size, 'cron', 'crons'),
  ].join(' · ');
}

function firstNote(body: string | null, maxChars: number): string {
  if (!body) return '';
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (trimmed) return trimmed.slice(0, maxChars).trimEnd();
  }
  return '';
}

export function mergeHistory(
  rows: readonly HistoryRow[],
  options: MergeHistoryOptions,
): PrHistoryItem[] {
  const byNumber = new Map<number, { row: HistoryRow; paths: Set<string> }>();
  for (const row of rows) {
    if (row.number === options.currentPr || !row.mergedAt) continue;
    const entry = byNumber.get(row.number);
    if (entry) entry.paths.add(row.path);
    else byNumber.set(row.number, { row, paths: new Set([row.path]) });
  }
  const time = (iso: string): number => {
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? 0 : ms;
  };
  return [...byNumber.values()]
    .map(({ row, paths }) => ({
      pr_number: row.number,
      title: row.title,
      merged_at: row.mergedAt as string,
      author: row.author ?? '',
      files_overlap: [...paths].sort(),
      notes: firstNote(row.body, options.maxNoteChars),
    }))
    .sort(
      (a, b) =>
        b.files_overlap.length - a.files_overlap.length ||
        time(b.merged_at) - time(a.merged_at) ||
        b.pr_number - a.pr_number,
    )
    .slice(0, options.maxPrs);
}
