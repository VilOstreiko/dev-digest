import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { AGENT, PR_ID, RUN_ID, call, connect, finding, makeApi, review, runSummary, type Connected } from './helpers.js';

let c: Connected | undefined;
afterEach(async () => {
  await c?.close();
  c = undefined;
  vi.restoreAllMocks();
});

const args = { repo: 'ACME/api', pr: 123, agent: AGENT.id };

describe('devdigest_run_agent_on_pr', () => {
  it('reports reused: true from the API and returns the review once done within the wait', async () => {
    const api = makeApi({ target: { run_id: RUN_ID, agent_id: AGENT.id, agent_name: 'security', reused: true } });
    const calls = { n: 0 };
    api.listRuns.mockImplementation(async () => {
      calls.n += 1;
      return [runSummary({ status: calls.n < 3 ? 'running' : 'done' })];
    });
    api.listReviews.mockResolvedValue([
      review([
        finding({ id: 'w', severity: 'WARNING', start_line: 10, end_line: 10, title: 'Route lacks role check', file: 'src/routes/admin.ts' }),
        finding({ id: 'c', severity: 'CRITICAL', start_line: 42, end_line: 48, title: 'Access token written to logs', file: 'src/auth/login.ts' }),
      ]),
    ]);
    c = await connect(api);
    const res = await call(c, 'devdigest_run_agent_on_pr', args);
    expect(res.isError).toBeFalsy();
    expect(res.structured).toMatchObject({ status: 'done', reused: true, repo: 'acme/api', pr: 123, verdict: 'request_changes', score: 42, total_findings: 2 });
    expect((res.structured?.findings as Array<{ title: string }>)[0]?.title).toBe('Access token written to logs');
    expect(res.text).toContain('acme/api#123 — security: request_changes (score 42)');
    expect(res.text).toContain('1. CRITICAL src/auth/login.ts:42-48 — Access token written to logs');
    expect(api.startReview).toHaveBeenCalledTimes(1);
    expect(api.listRuns).toHaveBeenCalledTimes(3);
    expect(api.listRuns).toHaveBeenCalledWith(PR_ID);
    expect(api.listReviews).toHaveBeenCalledTimes(1);
  });

  it('returns run_id and the next step when the wait elapses', async () => {
    const api = makeApi({ runs: [runSummary()] });
    c = await connect(api);
    const res = await call(c, 'devdigest_run_agent_on_pr', { ...args, wait_seconds: 6 });
    expect(res.isError).toBeFalsy();
    expect(res.structured).toMatchObject({ status: 'running', run_id: RUN_ID, reused: false });
    expect(res.structured?.next).toBe(`Review still running. Call devdigest_get_findings(repo="acme/api", pr=123, run_id="${RUN_ID}") in about a minute; do not start it again.`);
    expect(c.api.listRuns.mock.calls.length).toBeGreaterThan(1);
    expect(c.api.listReviews).not.toHaveBeenCalled();
  });

  it('does not poll when wait_seconds is 0', async () => {
    c = await connect();
    const res = await call(c, 'devdigest_run_agent_on_pr', { ...args, wait_seconds: 0 });
    expect(res.structured).toMatchObject({ status: 'running', run_id: RUN_ID });
    expect(c.api.startReview).toHaveBeenCalledTimes(1);
    expect(c.api.listRuns).not.toHaveBeenCalled();
  });

  it('reports a failed run as a normal result', async () => {
    const api = makeApi({ runs: [runSummary({ status: 'failed', error: 'LLM timeout' })] });
    c = await connect(api);
    const res = await call(c, 'devdigest_run_agent_on_pr', args);
    expect(res.isError).toBeFalsy();
    expect(res.structured).toMatchObject({
      status: 'failed',
      error: 'LLM timeout',
      next: 'Check the run in the DevDigest UI or retry; existing reviews: devdigest_get_findings(repo, pr).',
    });
  });

  it('returns actionable errors for an unknown agent, an unknown PR and a missing repo', async () => {
    c = await connect();
    const unknown = await call(c, 'devdigest_run_agent_on_pr', { ...args, agent: 'ghost' });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toBe('Agent "ghost" not found. Call devdigest_list_agents and pass an id from it.');
    const pr = await call(c, 'devdigest_run_agent_on_pr', { ...args, pr: 999 });
    expect(pr.text).toBe('PR #999 not found in acme/api. Check the number; DevDigest lists open and recently closed PRs.');
    const repo = await call(c, 'devdigest_run_agent_on_pr', { ...args, repo: 'x/y' });
    expect(repo.text).toBe('Repository x/y is not added to DevDigest. Add it in the DevDigest UI (Repos), then retry.');
    expect(c.api.startReview).not.toHaveBeenCalled();
  });

  it('maps a 429 from the API to the review-start rate limit message', async () => {
    const api = makeApi();
    api.startReview.mockRejectedValue(new ApiError('rate_limited', 'slow down', { status: 429 }));
    c = await connect(api);
    const res = await call(c, 'devdigest_run_agent_on_pr', args);
    expect(res.isError).toBe(true);
    expect(res.text).toBe('DevDigest allows 10 review starts per minute. Wait a minute, or read existing results with devdigest_get_findings(repo, pr).');
  });

  it('reports an unreachable API', async () => {
    const api = makeApi();
    api.listRepos.mockRejectedValue(new ApiError('unreachable', 'x'));
    c = await connect(api);
    const res = await call(c, 'devdigest_run_agent_on_pr', args);
    expect(res.isError).toBe(true);
    expect(res.text).toContain('DevDigest API not reachable at http://localhost:3001.');
  });
});
