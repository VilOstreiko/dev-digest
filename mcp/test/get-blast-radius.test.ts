import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { PR_ID, blastFixture, call, connect, historyFixture, makeApi, type Connected } from './helpers.js';

let c: Connected | undefined;
afterEach(async () => {
  await c?.close();
  c = undefined;
});

const TOOL = 'devdigest_get_blast_radius';

describe(TOOL, () => {
  it('calls both endpoints with the PR id and returns the map', async () => {
    const api = makeApi();
    c = await connect(api);
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123 });
    expect(res.isError).toBeFalsy();
    expect(api.getBlastRadius).toHaveBeenCalledWith(PR_ID);
    expect(api.getPrHistory).toHaveBeenCalledWith(PR_ID);
    expect(res.text.split('\n')[0]).toBe('acme/api#123 blast radius: 2 symbols · 2 callers · 1 endpoint · 2 background jobs');
    expect(res.structured).toMatchObject({
      repo: 'acme/api',
      pr: 123,
      degraded: false,
      prior_prs_status: 'ok',
      total_symbols: 1,
    });
  });

  it('keeps the result when only the history call fails', async () => {
    const api = makeApi();
    api.getPrHistory.mockRejectedValue(new ApiError('server', 'boom', { status: 500 }));
    c = await connect(api);
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123 });
    expect(res.isError).toBeFalsy();
    expect(res.structured).toMatchObject({ prior_prs_status: 'unavailable', prior_prs: [] });
  });

  it('rethrows non-API history failures as an unexpected error', async () => {
    const api = makeApi();
    api.getPrHistory.mockRejectedValue(new TypeError('bug'));
    c = await connect(api);
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123 });
    expect(res.isError).toBe(true);
    expect(res.text).toBe('Unexpected error in devdigest-mcp; details are in its stderr log.');
  });

  it('maps a 404 on the blast call to PR not found', async () => {
    const api = makeApi();
    api.getBlastRadius.mockRejectedValue(new ApiError('not_found', 'nope', { status: 404 }));
    c = await connect(api);
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123 });
    expect(res.isError).toBe(true);
    expect(res.text).toContain('PR #123 not found in acme/api');
  });

  it('reports an unreachable API', async () => {
    const api = makeApi();
    api.getBlastRadius.mockRejectedValue(new ApiError('unreachable', 'down'));
    c = await connect(api);
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123 });
    expect(res.isError).toBe(true);
    expect(res.text).toContain('DEVDIGEST_API_URL');
  });

  it('errors on an unknown repo', async () => {
    c = await connect(makeApi({ repos: [] }));
    const res = await call(c, TOOL, { repo: 'acme/ghost', pr: 1 });
    expect(res.isError).toBe(true);
  });

  it('returns a degraded index as a normal result with the Re-sync hint', async () => {
    c = await connect(makeApi({ blast: blastFixture({ degraded: true, reason: 'index_partial' }), history: historyFixture() }));
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123 });
    expect(res.isError).toBeFalsy();
    expect(res.structured).toMatchObject({ degraded: true, reason: 'index_partial' });
    expect(res.text).toContain('Re-sync index');
  });

  it('truncates symbols to limit', async () => {
    const base = blastFixture();
    const second = { ...base.downstream[0]!, symbol: 'other' };
    c = await connect(makeApi({ blast: blastFixture({ downstream: [...base.downstream, second] }) }));
    const res = await call(c, TOOL, { repo: 'acme/api', pr: 123, limit: 1 });
    expect(res.structured).toMatchObject({ truncated: true, total_symbols: 2 });
  });
});
