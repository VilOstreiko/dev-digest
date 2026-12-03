import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunDetail } from '../src/api/schemas.js';
import { waitForRun } from '../src/domain/wait.js';

const run = (status: string): RunDetail => ({
  run_id: 'r',
  pr_id: 'p',
  agent_id: 'a',
  agent_name: 'agent',
  status,
  error: null,
  ran_at: null,
  duration_ms: null,
  review: null,
});

afterEach(() => vi.useRealTimers());

describe('waitForRun', () => {
  it('returns at the first non-running status', async () => {
    vi.useFakeTimers();
    const statuses = ['running', 'running', 'done'];
    const getRun = vi.fn(async () => run(statuses.shift() ?? 'done'));
    const pending = waitForRun(getRun, { timeoutMs: 90_000 });
    await vi.advanceTimersByTimeAsync(6000);
    await expect(pending).resolves.toMatchObject({ kind: 'finished', run: { status: 'done' } });
    expect(getRun).toHaveBeenCalledTimes(3);
  });

  it('returns the last running snapshot at the timeout', async () => {
    vi.useFakeTimers();
    const getRun = vi.fn(async () => run('running'));
    const pending = waitForRun(getRun, { timeoutMs: 7000, intervalMs: 3000 });
    await vi.advanceTimersByTimeAsync(10_000);
    const outcome = await pending;
    expect(outcome.kind).toBe('timeout');
    expect(getRun).toHaveBeenCalledTimes(4);
  });

  it('makes no poll when the wait is 0', async () => {
    const getRun = vi.fn(async () => run('running'));
    await expect(waitForRun(getRun, { timeoutMs: 0 })).resolves.toEqual({ kind: 'timeout', last: undefined });
    expect(getRun).not.toHaveBeenCalled();
  });

  it('stops on failed or cancelled runs and uses injected clocks', async () => {
    let t = 0;
    const sleeps: number[] = [];
    const out = await waitForRun(async () => run(t >= 2 ? 'failed' : 'running'), {
      timeoutMs: 100,
      intervalMs: 1,
      now: () => t,
      sleep: async (ms) => {
        sleeps.push(ms);
        t += 1;
      },
    });
    expect(out).toMatchObject({ kind: 'finished', run: { status: 'failed' } });
    expect(sleeps).toEqual([1, 1]);
  });
});
