import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { ResolveError, Resolver } from '../src/api/resolve.js';
import type { AgentDto, PullDto, RepoDto } from '../src/api/schemas.js';

const repo: RepoDto = { id: 'repo-1', owner: 'Acme', name: 'Api', full_name: 'Acme/Api' };
const agent = (id: string, name: string): AgentDto => ({
  id,
  name,
  description: '',
  provider: 'openrouter',
  model: 'm',
  enabled: true,
});

const makeApi = (over: { repos?: RepoDto[]; pulls?: PullDto[]; agents?: AgentDto[] } = {}) => ({
  listRepos: vi.fn(async () => over.repos ?? [repo]),
  listPulls: vi.fn(async () => over.pulls ?? [{ id: 'pr-uuid', number: 7, title: 't' }]),
  listAgents: vi.fn(async () => over.agents ?? [agent('a1', 'security'), agent('a2', 'style')]),
});

describe('Resolver', () => {
  it('matches repos case-insensitively, caches for 60s, and reports a missing repo', async () => {
    let now = 0;
    const api = makeApi();
    const r = new Resolver(api, () => now);
    expect((await r.resolveRepo('acme/api')).id).toBe('repo-1');
    await r.resolveRepo('ACME/API');
    expect(api.listRepos).toHaveBeenCalledTimes(1);
    now = 61_000;
    await r.resolveRepo('acme/api');
    expect(api.listRepos).toHaveBeenCalledTimes(2);
    await expect(r.resolveRepo('acme/other')).rejects.toMatchObject({ kind: 'repo_not_found' });
  });

  it('resolves PR numbers, caches them, and reports a missing PR', async () => {
    const api = makeApi();
    const r = new Resolver(api);
    expect(await r.resolvePr('repo-1', 7)).toBe('pr-uuid');
    await r.resolvePr('repo-1', 7);
    expect(api.listPulls).toHaveBeenCalledTimes(1);
    const err = await r.resolvePr('repo-1', 99).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ResolveError);
    expect(err).toMatchObject({ kind: 'pr_not_found' });
  });

  it('drops a cached PR id on 404 and retries once', async () => {
    const api = makeApi();
    const r = new Resolver(api);
    await r.resolvePr('repo-1', 7);
    api.listPulls.mockResolvedValueOnce([{ id: 'pr-new', number: 7, title: 't' }]);
    const seen: string[] = [];
    const out = await r.withPr('repo-1', 7, async (prId) => {
      seen.push(prId);
      if (prId === 'pr-uuid') throw new ApiError('not_found', 'gone', { status: 404 });
      return 'ok';
    });
    expect(out).toBe('ok');
    expect(seen).toEqual(['pr-uuid', 'pr-new']);
  });

  it('accepts an agent id or a unique name and refuses unknown or ambiguous names', async () => {
    const api = makeApi({ agents: [agent('a1', 'dup'), agent('a2', 'dup'), agent('a3', 'solo')] });
    const r = new Resolver(api);
    expect((await r.resolveAgent('a1')).id).toBe('a1');
    expect((await r.resolveAgent('solo')).id).toBe('a3');
    await expect(r.resolveAgent('dup')).rejects.toMatchObject({ kind: 'agent_ambiguous', count: 2 });
    await expect(r.resolveAgent('nope')).rejects.toMatchObject({ kind: 'agent_not_found' });
  });
});
