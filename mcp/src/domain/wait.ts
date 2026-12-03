import type { RunDetail } from '../api/schemas.js';

export const DEFAULT_POLL_INTERVAL_MS = 3000;

export type WaitOutcome =
  | { kind: 'finished'; run: RunDetail }
  | { kind: 'timeout'; last: RunDetail | undefined };

export interface WaitOptions {
  timeoutMs: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitForRun(
  getRun: () => Promise<RunDetail>,
  options: WaitOptions,
): Promise<WaitOutcome> {
  const { timeoutMs, intervalMs = DEFAULT_POLL_INTERVAL_MS, sleep = defaultSleep, now = Date.now } = options;
  if (timeoutMs <= 0) return { kind: 'timeout', last: undefined };
  const deadline = now() + timeoutMs;
  for (;;) {
    const run = await getRun();
    if (run.status !== 'running') return { kind: 'finished', run };
    const remaining = deadline - now();
    if (remaining <= 0) return { kind: 'timeout', last: run };
    await sleep(Math.min(intervalMs, remaining));
  }
}
