import type { BlastRadiusResponse } from "@devdigest/shared";

export const RESYNC_TIMEOUT_MS = 120_000;

export const SKELETON_HEIGHT = 120;

export type BlastView = "tree" | "graph";

export const VIEWS: readonly BlastView[] = ["tree", "graph"];

export type BlastReasonKey = NonNullable<BlastRadiusResponse["reason"]>;

export const NO_RESYNC_REASON: BlastReasonKey = "flag_off";

export const JOB_CRON_PREFIX = "job:";

export type CronFrequencyKey =
  | "onDemand"
  | "everyMinute"
  | "everyNMinutes"
  | "hourly"
  | "everyNHours"
  | "daily"
  | "weekly"
  | "monthly";
