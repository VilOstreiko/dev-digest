import type { BlastRadiusResponse, DownstreamImpact } from "@devdigest/shared";
import { JOB_CRON_PREFIX, NO_RESYNC_REASON, type CronFrequencyKey } from "./constants";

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

export interface CronFrequency {
  key: CronFrequencyKey;
  count?: number;
}

export interface CronDescription {
  name: string;
  frequency: CronFrequency | null;
}

const NUMBER_RE = /^\d+$/;
const STEP_RE = /^\*\/(\d+)$/;

function scheduleOf(expr: string): CronFrequency | null {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields as [string, string, string, string, string];
  if (month !== "*") return null;
  const minuteStep = STEP_RE.exec(minute);
  const hourStep = STEP_RE.exec(hour);
  const anyDay = dayOfMonth === "*" && dayOfWeek === "*";
  if (minute === "*" && hour === "*" && anyDay) return { key: "everyMinute" };
  if (minuteStep && hour === "*" && anyDay) return { key: "everyNMinutes", count: Number(minuteStep[1]) };
  if (!NUMBER_RE.test(minute)) return null;
  if (hour === "*" && anyDay) return { key: "hourly" };
  if (hourStep && anyDay) return { key: "everyNHours", count: Number(hourStep[1]) };
  if (!NUMBER_RE.test(hour)) return null;
  if (anyDay) return { key: "daily" };
  if (dayOfMonth === "*" && NUMBER_RE.test(dayOfWeek)) return { key: "weekly" };
  if (dayOfWeek === "*" && NUMBER_RE.test(dayOfMonth)) return { key: "monthly" };
  return null;
}

export function describeCron(cron: string): CronDescription {
  if (cron.startsWith(JOB_CRON_PREFIX)) {
    return { name: cron.slice(JOB_CRON_PREFIX.length), frequency: { key: "onDemand" } };
  }
  return { name: cron, frequency: scheduleOf(cron) };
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
