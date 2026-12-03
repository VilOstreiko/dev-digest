import { describe, expect, it, vi } from 'vitest';
import { ApiError, DevDigestApi } from '../src/api/client.js';

const PR_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const config = { apiUrl: 'http://localhost:3001', httpTimeoutMs: 1000 };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const api = (impl: (url: string, init?: RequestInit) => Promise<Response>) => {
  const fetchImpl = vi.fn(impl);
  return { client: new DevDigestApi(config, fetchImpl), fetchImpl };
};

const failure = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('expected rejection');
};

describe('DevDigestApi', () => {
  it('builds origin-checked URLs, sends only content-type, and strips unknown keys', async () => {
    const { client, fetchImpl } = api(async () =>
      json({
        pr_id: PR_ID,
        runs: [{ run_id: 'r1', agent_id: AGENT_ID, agent_name: 'sec', reused: true, extra: 1 }],
      }),
    );
    const target = await client.startReview(PR_ID, AGENT_ID);
    expect(target).toEqual({ run_id: 'r1', agent_id: AGENT_ID, agent_name: 'sec', reused: true });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(`http://localhost:3001/pulls/${PR_ID}/review`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'content-type': 'application/json' });
    expect(init?.body).toBe(JSON.stringify({ agentId: AGENT_ID }));
  });

  it('rejects non-UUID ids before any fetch', async () => {
    const { client, fetchImpl } = api(async () => json([]));
    const err = await failure(client.listRuns('../etc/passwd'));
    expect(err.kind).toBe('validation');
    expect((await failure(client.getRun('nope'))).kind).toBe('validation');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps network failures and timeouts to unreachable', async () => {
    const refused = api(async () => {
      throw new TypeError('fetch failed');
    });
    expect((await failure(refused.client.listAgents())).kind).toBe('unreachable');
    const aborted = api(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    expect((await failure(aborted.client.listAgents())).kind).toBe('unreachable');
  });

  it('maps HTTP statuses and caps the error message', async () => {
    const long = 'x'.repeat(500);
    const cases: Array<[number, string]> = [
      [404, 'not_found'],
      [429, 'rate_limited'],
      [422, 'validation'],
      [500, 'server'],
    ];
    for (const [status, kind] of cases) {
      const { client } = api(async () => json({ error: { code: 'c', message: long } }, status));
      const err = await failure(client.listPulls(PR_ID));
      expect(err.kind).toBe(kind);
      expect(err.status).toBe(status);
      expect(err.message.length).toBeLessThanOrEqual(201);
    }
  });

  it('maps malformed or non-JSON bodies to contract', async () => {
    const bad = api(async () => json({ agents: [] }));
    expect((await failure(bad.client.listAgents())).kind).toBe('contract');
    const text = api(async () => new Response('<html>', { status: 200 }));
    expect((await failure(text.client.listRepos())).kind).toBe('contract');
    const empty = api(async () => json({ pr_id: PR_ID, runs: [] }));
    expect((await failure(empty.client.startReview(PR_ID, AGENT_ID))).kind).toBe('contract');
  });
});
