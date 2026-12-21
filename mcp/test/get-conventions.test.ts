import { afterEach, describe, expect, it } from 'vitest';
import type { ConventionsList } from '../src/api/schemas.js';
import { call, connect, makeApi, type Connected } from './helpers.js';

let c: Connected | undefined;
afterEach(async () => {
  await c?.close();
  c = undefined;
});

const list = (statuses: Array<'accepted' | 'pending' | 'rejected'>): ConventionsList => ({
  repo_full_name: 'acme/api',
  last_scan: { created_at: '2026-12-01T00:00:00.000Z' },
  candidates: statuses.map((status, i) => ({
    id: `c${i}`,
    rule: `Rule ${i}`,
    status,
    confidence: 0.5 + i / 100,
    evidence: [{ path: 'src/a.ts', start_line: 1, end_line: 2, snippet: 'code' }],
  })),
});

describe('devdigest_get_conventions', () => {
  it('defaults to accepted rules and only adds evidence in detailed mode', async () => {
    const api = makeApi({ conventions: list(['accepted', 'pending', 'rejected', 'accepted']) });
    c = await connect(api);
    const res = await call(c, 'devdigest_get_conventions', { repo: 'acme/api' });
    expect(res.isError).toBeFalsy();
    expect(res.structured).toMatchObject({ status_filter: 'accepted', total: 2, counts: { accepted: 2, pending: 1, rejected: 1 } });
    expect((res.structured?.conventions as Array<{ rule: string }>).map((r) => r.rule)).toEqual(['Rule 3', 'Rule 0']);
    expect((res.structured?.conventions as Array<Record<string, unknown>>)[0]).not.toHaveProperty('evidence');
    expect(api.listConventions).toHaveBeenCalledWith('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

    const detailed = await call(c, 'devdigest_get_conventions', { repo: 'acme/api', status: 'all', response_format: 'detailed' });
    expect(detailed.structured?.total).toBe(4);
    expect((detailed.structured?.conventions as Array<{ evidence?: Array<{ location: string }> }>)[0]?.evidence?.[0]?.location).toBe('src/a.ts:1-2');
  });

  it('hints at pending candidates and at missing extraction', async () => {
    const api = makeApi({ conventions: list(['pending', 'pending']) });
    c = await connect(api);
    const pending = await call(c, 'devdigest_get_conventions', { repo: 'acme/api' });
    expect(pending.structured?.hint).toBe('0 accepted, 2 pending. Call again with status="pending", or review them in the DevDigest UI.');
    api.listConventions.mockResolvedValue(list([]));
    const none = await call(c, 'devdigest_get_conventions', { repo: 'acme/api' });
    expect(none.structured?.hint).toBe("No conventions extracted yet for acme/api. Run extraction on the repo's Conventions page in DevDigest.");
  });
});
