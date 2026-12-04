import type { RunView } from '../api/read-run.js';

export const DEFAULT_POLL_INTERVAL_MS = 3000;

export type WaitOutcome =
  | { kind: 'finished'; run: RunView }
  | { kind: 'timeout'; last: RunView | undefined };

export interface WaitOptions {
  timeoutMs: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitForRun(
  poll: () => Promise<RunView>,
  options: WaitOptions,
): Promise<WaitOutcome> {
  const { timeoutMs, intervalMs = DEFAULT_POLL_INTERVAL_MS, sleep = defaultSleep, now = Date.now } = options;
  if (timeoutMs <= 0) return { kind: 'timeout', last: undefined };
  const deadline = now() + timeoutMs;
  for (;;) {
    const run = await poll();
    if (run.status !== 'running') return { kind: 'finished', run };
    const remaining = deadline - now();
    if (remaining <= 0) return { kind: 'timeout', last: run };
    await sleep(Math.min(intervalMs, remaining));
  }
}
