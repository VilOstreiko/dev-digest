import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { AGENT, PR_ID, RUN_ID, call, connect, finding, makeApi, review, runDetail, type Connected } from './helpers.js';

let c: Connected | undefined;
afterEach(async () => {
  await c?.close();
  c = undefined;
});

const OTHER = { ...AGENT, id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: 'style' };

describe('devdigest_get_findings', () => {
  it('by run_id: reports running and failed runs as statuses, done runs as reviews', async () => {
    const api = makeApi();
    c = await connect(api);
    const running = await call(c, 'devdigest_get_findings', { run_id: RUN_ID });
    expect(running.isError).toBeFalsy();
    expect(running.structured).toMatchObject({ reviews: [], unfinished_runs: [{ run_id: RUN_ID, status: 'running' }] });

    api.getRun.mockResolvedValue(runDetail({ status: 'failed', error: 'LLM down' }));
    const failed = await call(c, 'devdigest_get_findings', { run_id: RUN_ID });
    expect(failed.structured).toMatchObject({ unfinished_runs: [{ status: 'failed', error: 'LLM down' }] });

    api.getRun.mockResolvedValue(runDetail({ status: 'done', review: review([finding({ severity: 'CRITICAL' })]) }));
    const done = await call(c, 'devdigest_get_findings', { run_id: RUN_ID, response_format: 'detailed' });
    expect(done.structured).toMatchObject({ reviews: [{ run_id: RUN_ID, verdict: 'request_changes', total_findings: 1 }], unfinished_runs: [] });
    expect(((done.structured?.reviews as Array<{ findings: Array<Record<string, unknown>> }>)[0]?.findings[0])).toHaveProperty('rationale');
  });

  it('by repo + pr: keeps the newest review per agent and reports later unfinished runs', async () => {
    const api = makeApi({
      agents: [AGENT, OTHER],
      reviews: [
        review([finding({ id: 'old' })], { id: 'r-old', created_at: '2026-12-01T10:00:00.000Z', summary: 'old' }),
        review([finding({ id: 'new', severity: 'CRITICAL' })], { id: 'r-new', created_at: '2026-12-02T10:00:00.000Z', run_id: 'run-new', summary: 'new' }),
        review([], { id: 'r-other', agent_id: OTHER.id, agent_name: 'style', run_id: 'run-style', verdict: 'approve', score: 95 }),
        review([], { id: 'r-sum', kind: 'summary', verdict: null, score: null, agent_id: null, agent_name: null }),
      ],
      runs: [
        { run_id: 'run-new', agent_id: AGENT.id, agent_name: 'security', status: 'done', error: null, ran_at: '2026-12-02T09:59:00.000Z' },
        { run_id: 'run-later-fail', agent_id: AGENT.id, agent_name: 'security', status: 'failed', error: 'boom', ran_at: '2026-12-03T09:00:00.000Z' },
        { run_id: 'run-earlier-fail', agent_id: OTHER.id, agent_name: 'style', status: 'failed', error: 'old failure', ran_at: '2026-11-01T09:00:00.000Z' },
        { run_id: 'run-live', agent_id: OTHER.id, agent_name: 'style', status: 'running', error: null, ran_at: '2026-12-03T09:30:00.000Z' },
      ],
    });
    c = await connect(api);
    const res = await call(c, 'devdigest_get_findings', { repo: 'acme/api', pr: 123 });
    const reviews = res.structured?.reviews as Array<{ agent_name: string; summary: string }>;
    expect(reviews.map((r) => [r.agent_name, r.summary])).toEqual([['security', 'new'], ['style', 'Needs work.']]);
    expect(res.structured?.unfinished_runs).toEqual([
      { run_id: 'run-live', agent_name: 'style', status: 'running' },
      { run_id: 'run-later-fail', agent_name: 'security', status: 'failed', error: 'boom' },
    ]);
    expect(res.structured).toMatchObject({ repo: 'acme/api', pr: 123 });
    expect(api.listReviews).toHaveBeenCalledWith(PR_ID);

    const onlyStyle = await call(c, 'devdigest_get_findings', { repo: 'acme/api', pr: 123, agent: 'style' });
    expect((onlyStyle.structured?.reviews as unknown[]).length).toBe(1);
    expect((onlyStyle.structured?.unfinished_runs as Array<{ run_id: string }>).map((r) => r.run_id)).toEqual(['run-live']);
  });

  it('filters by minimum severity, truncates with a hint, and points to the run tool when empty', async () => {
    const many = Array.from({ length: 30 }, (_, i) => finding({ id: `w${i}`, severity: i < 3 ? 'CRITICAL' : 'WARNING', confidence: 0.5 }));
    const api = makeApi({ reviews: [review([...many, finding({ id: 's', severity: 'SUGGESTION' })])] });
    c = await connect(api);
    const critical = await call(c, 'devdigest_get_findings', { repo: 'acme/api', pr: 123, severity: 'CRITICAL' });
    expect(critical.structured?.reviews).toMatchObject([{ total_findings: 3, counts: { CRITICAL: 3, WARNING: 0, SUGGESTION: 0 } }]);
    const warning = await call(c, 'devdigest_get_findings', { repo: 'acme/api', pr: 123, severity: 'WARNING', limit: 5 });
    expect(warning.structured).toMatchObject({
      truncated: true,
      hint: 'Showing 5 of 30. Narrow with severity="CRITICAL" or agent, or raise limit (max 100).',
    });
    api.listReviews.mockResolvedValue([]);
    const none = await call(c, 'devdigest_get_findings', { repo: 'acme/api', pr: 123 });
    expect(none.structured?.hint).toBe('No reviews yet for acme/api#123. Run one with devdigest_run_agent_on_pr.');
  });

  it('returns the XOR error and the run-not-found error', async () => {
    c = await connect();
    const both = await call(c, 'devdigest_get_findings', { run_id: RUN_ID, repo: 'acme/api', pr: 1 });
    expect(both.isError).toBe(true);
    expect(both.text).toBe('Pass either run_id, or repo and pr — not both and not neither.');
    const neither = await call(c, 'devdigest_get_findings', {});
    expect(neither.text).toBe('Pass either run_id, or repo and pr — not both and not neither.');
    const half = await call(c, 'devdigest_get_findings', { repo: 'acme/api' });
    expect(half.isError).toBe(true);

    c.api.getRun.mockRejectedValue(new ApiError('not_found', 'Run not found', { status: 404 }));
    const missing = await call(c, 'devdigest_get_findings', { run_id: RUN_ID });
    expect(missing.isError).toBe(true);
    expect(missing.text).toBe(`Run ${RUN_ID} not found. Call devdigest_get_findings with repo and pr to see the latest reviews.`);
    const badId = await call(c, 'devdigest_get_findings', { run_id: 'not-a-uuid' });
    expect(badId.isError).toBe(true);
  });
});
