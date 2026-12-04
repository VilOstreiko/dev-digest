import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunView } from '../src/api/read-run.js';
import { waitForRun } from '../src/domain/wait.js';

const run = (status: string): RunView => ({
  run_id: 'r',
  agent_id: 'a',
  agent_name: 'agent',
  status,
  error: null,
  ran_at: null,
  review: null,
});

afterEach(() => vi.useRealTimers());

describe('waitForRun', () => {
  it('returns at the first non-running status', async () => {
    vi.useFakeTimers();
    const statuses = ['running', 'running', 'done'];
    const poll = vi.fn(async () => run(statuses.shift() ?? 'done'));
    const pending = waitForRun(poll, { timeoutMs: 90_000 });
    await vi.advanceTimersByTimeAsync(6000);
    await expect(pending).resolves.toMatchObject({ kind: 'finished', run: { status: 'done' } });
    expect(poll).toHaveBeenCalledTimes(3);
  });

  it('returns the last running snapshot at the timeout', async () => {
    vi.useFakeTimers();
    const poll = vi.fn(async () => run('running'));
    const pending = waitForRun(poll, { timeoutMs: 7000, intervalMs: 3000 });
    await vi.advanceTimersByTimeAsync(10_000);
    const outcome = await pending;
    expect(outcome.kind).toBe('timeout');
    expect(poll).toHaveBeenCalledTimes(4);
  });

  it('makes no poll when the wait is 0', async () => {
    const poll = vi.fn(async () => run('running'));
    await expect(waitForRun(poll, { timeoutMs: 0 })).resolves.toEqual({ kind: 'timeout', last: undefined });
    expect(poll).not.toHaveBeenCalled();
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
