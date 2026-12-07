import type { BlastRadiusDto, ChangedSymbol, DownstreamImpact, PrHistoryDto } from "../api/schemas.js";
import { dropEmpty, fitBudget, type Formatted } from "./format.js";
import { MAX_LIMIT, type ResponseFormat } from "./inputs.js";

const JOB_CRON_PREFIX = "job:";
const NO_RESYNC_REASON = "flag_off";
const NUMBER_RE = /^\d+$/;
const STEP_RE = /^\*\/(\d+)$/;

function scheduleOf(expr: string): string | null {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [string, string, string, string, string];
  if (month !== "*") return null;
  const minuteStep = STEP_RE.exec(minute);
  const hourStep = STEP_RE.exec(hour);
  const anyDay = dayOfMonth === "*" && dayOfWeek === "*";
  if (minute === "*" && hour === "*" && anyDay) return "every minute";
  if (minuteStep && hour === "*" && anyDay) {
    const count = Number(minuteStep[1]);
    return count === 1 ? "every minute" : `every ${count} minutes`;
  }
  if (!NUMBER_RE.test(minute)) return null;
  if (hour === "*" && anyDay) return "hourly";
  if (hourStep && anyDay) {
    const count = Number(hourStep[1]);
    return count === 1 ? "hourly" : `every ${count} hours`;
  }
  if (!NUMBER_RE.test(hour)) return null;
  if (anyDay) return "daily";
  if (dayOfMonth === "*" && NUMBER_RE.test(dayOfWeek)) return "weekly";
  if (dayOfWeek === "*" && NUMBER_RE.test(dayOfMonth)) return "monthly";
  return null;
}

export function jobLabel(cron: string): string {
  if (cron.startsWith(JOB_CRON_PREFIX)) {
    return `${cron.slice(JOB_CRON_PREFIX.length)} (on demand)`;
  }
  const frequency = scheduleOf(cron);
  return frequency ? `${cron} (${frequency})` : cron;
}

export const REASON_TEXT: Record<string, string> = {
  flag_off: "Code indexing is turned off, so callers cannot be listed.",
  index_failed: "The last code index run failed, so callers cannot be listed.",
  index_partial: "The code index is partial, so some callers may be missing.",
  repo_too_large: "This repository is too large to index, so callers cannot be listed.",
  no_data: "This repository is not indexed yet.",
};

export function reasonText(reason: string): string {
  return REASON_TEXT[reason] ?? `Blast radius is degraded (${reason}).`;
}

export function canResync(reason: string | null): boolean {
  return reason !== NO_RESYNC_REASON;
}

export const HISTORY_TEXT: Record<string, string> = {
  empty: "No prior PRs touched these files.",
  no_token: "No GitHub token configured, so prior PRs cannot be loaded.",
  github_error: "Could not load prior PRs.",
  unavailable: "Prior PRs could not be loaded.",
};

export function historyText(status: string): string {
  return HISTORY_TEXT[status] ?? HISTORY_TEXT["unavailable"]!;
}

export const RESYNC_HINT =
  'Press "Re-sync index" in the Blast radius block on the PR page in DevDigest, then call this tool again; retrying before that returns the same result.';

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  background_jobs: number;
}

export function blastStats(
  changed: readonly ChangedSymbol[],
  downstream: readonly DownstreamImpact[],
): BlastStats {
  const callers = new Set<string>();
  const endpoints = new Set<string>();
  const jobs = new Set<string>();
  for (const item of downstream) {
    for (const caller of item.callers) {
      callers.add(`${caller.file}:${caller.line}`);
      for (const e of caller.endpoints ?? []) endpoints.add(e);
      for (const c of caller.crons ?? []) jobs.add(c);
    }
    for (const e of item.endpoints_affected) endpoints.add(e);
    for (const c of item.crons_affected) jobs.add(c);
  }
  return {
    symbols: new Set(changed.map((c) => `${c.file}:${c.name}`)).size,
    callers: callers.size,
    endpoints: endpoints.size,
    background_jobs: jobs.size,
  };
}

export interface BlastCallerOut {
  location: string;
  via?: string;
  name?: string;
  depth?: number;
  endpoints?: string[];
  background_jobs?: string[];
}

export interface BlastSymbolOut {
  symbol: string;
  file?: string;
  kind?: string;
  caller_count: number;
  callers: BlastCallerOut[];
  endpoints: string[];
  background_jobs: string[];
}

export interface PriorPrOut {
  number: number;
  title: string;
  author: string;
  merged_at: string;
  notes?: string;
  files_overlap?: string[];
}

export interface BlastRadiusOut {
  repo: string;
  pr: number;
  degraded: boolean;
  reason?: string;
  reason_text?: string;
  index_status?: string;
  indexed_sha?: string;
  stats: BlastStats;
  symbols: BlastSymbolOut[];
  total_symbols: number;
  unindexed_symbols?: string[];
  prior_prs: PriorPrOut[];
  prior_prs_status: string;
  truncated?: boolean;
  hint?: string;
}

const SHA_LENGTH = 7;
const DATE_LENGTH = 10;

const plural = (count: number, one: string, other: string): string => `${count} ${count === 1 ? one : other}`;

const unique = (values: readonly string[]): string[] => [...new Set(values)];

function toCaller(
  caller: DownstreamImpact["callers"][number],
  format: ResponseFormat,
): BlastCallerOut {
  const location = `${caller.file}:${caller.line}`;
  const via = caller.via ?? undefined;
  if (format === "concise") return { location, ...dropEmpty({ via }) };
  return {
    location,
    ...dropEmpty({
      via,
      name: caller.name,
      depth: caller.depth,
      endpoints: caller.endpoints,
      background_jobs: caller.crons?.map(jobLabel),
    }),
  };
}

function toSymbol(
  item: DownstreamImpact,
  changed: readonly ChangedSymbol[],
  format: ResponseFormat,
): BlastSymbolOut {
  const known = changed.find((c) => c.name === item.symbol);
  const endpoints = [...item.endpoints_affected];
  const jobs = item.crons_affected.map(jobLabel);
  return {
    symbol: item.symbol,
    ...dropEmpty({ file: item.file ?? known?.file, kind: item.kind ?? known?.kind }),
    caller_count: item.callers.length,
    callers: item.callers.map((c) => toCaller(c, format)),
    endpoints,
    background_jobs: jobs,
  };
}

function symbolLines(symbols: readonly BlastSymbolOut[], format: ResponseFormat): string[] {
  const lines: string[] = [];
  symbols.forEach((s, i) => {
    const kind = s.kind ? ` (${s.kind})` : "";
    const file = s.file ? ` ${s.file}` : "";
    lines.push(`${i + 1}. ${s.symbol}${kind}${file} — ${plural(s.caller_count, "caller", "callers")}`);
    for (const c of s.callers) {
      if (format === "concise") {
        lines.push(`   - ${c.location}${c.via ? ` via ${c.via}` : ""}`);
        continue;
      }
      const meta = [c.depth !== undefined ? `depth ${c.depth}` : "", c.via ? `via ${c.via}` : ""]
        .filter(Boolean)
        .join(" ");
      const impact = [
        c.endpoints ? `endpoints: ${c.endpoints.join(", ")}` : "",
        c.background_jobs ? `jobs: ${c.background_jobs.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("; ");
      lines.push(
        `   - ${c.name ? `${c.name} ` : ""}${c.location}${meta ? ` (${meta})` : ""}${impact ? ` — ${impact}` : ""}`,
      );
    }
    if (s.endpoints.length > 0) lines.push(`   endpoints: ${s.endpoints.join(", ")}`);
    if (s.background_jobs.length > 0) lines.push(`   background jobs: ${s.background_jobs.join(", ")}`);
  });
  return lines;
}

function priorPrStatus(history: PrHistoryDto | { failed: true }): string {
  if ("failed" in history) return "unavailable";
  if (!history.degraded) return "ok";
  return history.reason ?? "unavailable";
}

function toPriorPr(item: PrHistoryDto["history"][number], format: ResponseFormat): PriorPrOut {
  return {
    number: item.pr_number,
    title: item.title,
    author: item.author,
    merged_at: item.merged_at,
    ...dropEmpty({
      notes: item.notes,
      files_overlap: format === "detailed" ? item.files_overlap : undefined,
    }),
  };
}

function priorPrLines(prs: readonly PriorPrOut[], status: string): string[] {
  if (status !== "ok") return [historyText(status)];
  if (prs.length === 0) return [HISTORY_TEXT["empty"]!];
  return [
    `Prior PRs touching these files (${prs.length}):`,
    ...prs.map(
      (p) =>
        `- #${p.number} ${p.title} — ${p.author}, merged ${p.merged_at.slice(0, DATE_LENGTH)}${p.notes ? ` — ${p.notes}` : ""}`,
    ),
  ];
}

export function formatBlastRadius(input: {
  repo: string;
  pr: number;
  blast: BlastRadiusDto;
  history: PrHistoryDto | { failed: true };
  limit: number;
  format: ResponseFormat;
}): Formatted<BlastRadiusOut> {
  const { repo, pr, blast, history, limit, format } = input;
  const stats = blastStats(blast.changed_symbols, blast.downstream);
  const hasCallers = blast.downstream.some((d) => d.callers.length > 0);
  const all = hasCallers ? blast.downstream : [];
  const priorStatus = priorPrStatus(history);
  const priorPrs = "failed" in history ? [] : history.history.map((h) => toPriorPr(h, format));
  const unindexed = unique(blast.unindexed_symbols.map((u) => u.name));
  const reason = blast.degraded ? (blast.reason ?? "unknown") : undefined;
  const reasonLine = reason === undefined ? undefined : reasonText(reason);
  const resyncHint = reason !== undefined && canResync(reason) ? RESYNC_HINT : undefined;

  const header = [
    `${repo}#${pr} blast radius: ${plural(stats.symbols, "symbol", "symbols")}`,
    plural(stats.callers, "caller", "callers"),
    plural(stats.endpoints, "endpoint", "endpoints"),
    plural(stats.background_jobs, "background job", "background jobs"),
  ].join(" · ");
  const indexNote =
    format === "detailed" && blast.index_status
      ? ` · index ${blast.index_status}${blast.indexed_sha ? ` @ ${blast.indexed_sha.slice(0, SHA_LENGTH)}` : ""}`
      : "";

  return fitBudget(Math.min(limit, all.length), (keep) => {
    const shown = all.slice(0, keep).map((d) => toSymbol(d, blast.changed_symbols, format));
    const truncated = shown.length < all.length;
    const truncationHint = truncated
      ? `Showing ${shown.length} of ${all.length} symbols. Raise limit (max ${MAX_LIMIT}) to see more.`
      : undefined;

    const lines = [header + indexNote];
    if (reasonLine) lines.push(`Degraded: ${reasonLine}`);
    if (resyncHint) lines.push(resyncHint);
    if (hasCallers) {
      lines.push(...symbolLines(shown, format));
    } else if (!blast.degraded || !blast.reason || blast.downstream.length > 0) {
      lines.push(
        blast.changed_symbols.length === 0
          ? "No changed symbols in indexed files."
          : `${plural(stats.symbols, "changed symbol", "changed symbols")}, no downstream callers found.`,
      );
    }
    if (unindexed.length > 0) lines.push(`New in this PR, not indexed yet: ${unindexed.join(", ")}`);
    lines.push(...priorPrLines(priorPrs, priorStatus));
    if (truncationHint) lines.push(truncationHint);

    const hint = [resyncHint, truncationHint].filter(Boolean).join(" ");
    return {
      text: lines.join("\n"),
      structured: {
        repo,
        pr,
        degraded: blast.degraded,
        ...dropEmpty({ reason, reason_text: reasonLine }),
        ...(format === "detailed"
          ? dropEmpty({ index_status: blast.index_status, indexed_sha: blast.indexed_sha })
          : {}),
        stats,
        symbols: shown,
        total_symbols: all.length,
        ...dropEmpty({ unindexed_symbols: unindexed }),
        prior_prs: priorPrs,
        prior_prs_status: priorStatus,
        ...(truncated ? { truncated: true } : {}),
        ...dropEmpty({ hint }),
      },
    };
  });
}
