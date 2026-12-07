import type { BlastRadiusResponse, DownstreamImpact } from "@devdigest/shared";
import { JOB_CRON_PREFIX, NO_RESYNC_REASON } from "./constants";

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

export function blastStats(
  changed: BlastRadiusResponse["changed_symbols"],
  downstream: DownstreamImpact[],
): BlastStats {
  const callers = new Set<string>();
  const endpoints = new Set<string>();
  const crons = new Set<string>();
  for (const item of downstream) {
    for (const caller of item.callers) {
      callers.add(`${caller.file}:${caller.line}`);
      for (const e of caller.endpoints ?? []) endpoints.add(e);
      for (const c of caller.crons ?? []) crons.add(c);
    }
    for (const e of item.endpoints_affected) endpoints.add(e);
    for (const c of item.crons_affected) crons.add(c);
  }
  return {
    symbols: new Set(changed.map((c) => `${c.file}:${c.name}`)).size,
    callers: callers.size,
    endpoints: endpoints.size,
    crons: crons.size,
  };
}

export function cronLabel(cron: string, jobLabel: (name: string) => string): string {
  return cron.startsWith(JOB_CRON_PREFIX) ? jobLabel(cron.slice(JOB_CRON_PREFIX.length)) : cron;
}

export function hasAnyCallers(downstream: DownstreamImpact[]): boolean {
  return downstream.some((d) => d.callers.length > 0);
}

export function canResync(reason: BlastRadiusResponse["reason"]): boolean {
  return reason !== NO_RESYNC_REASON;
}

export function isNewerThan(updatedAt: string | null | undefined, baseline: string | null): boolean {
  if (!updatedAt) return false;
  if (!baseline) return true;
  return Date.parse(updatedAt) > Date.parse(baseline);
}
