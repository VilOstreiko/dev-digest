import { ApiError, type DevDigestApi } from './client.js';
import type { AgentDto, RepoDto } from './schemas.js';

export type ResolveErrorKind =
  | 'repo_not_found'
  | 'pr_not_found'
  | 'run_not_found'
  | 'agent_not_found'
  | 'agent_ambiguous';

export class ResolveError extends Error {
  readonly kind: ResolveErrorKind;
  readonly subject: string;
  readonly count: number | undefined;

  constructor(kind: ResolveErrorKind, subject: string, count?: number) {
    super(`${kind}: ${subject}`);
    this.name = 'ResolveError';
    this.kind = kind;
    this.subject = subject;
    this.count = count;
  }
}

const REPO_CACHE_MS = 60_000;

type Reader = Pick<DevDigestApi, 'listRepos' | 'listPulls' | 'listAgents'>;

export class Resolver {
  private repos: { at: number; list: RepoDto[] } | undefined;
  private readonly prIds = new Map<string, string>();

  constructor(
    private readonly api: Reader,
    private readonly now: () => number = Date.now,
  ) {}

  async resolveRepo(slug: string): Promise<RepoDto> {
    const wanted = slug.toLowerCase();
    const find = (list: RepoDto[]) => list.find((r) => r.full_name.toLowerCase() === wanted);
    const fresh = this.repos !== undefined && this.now() - this.repos.at < REPO_CACHE_MS;
    if (fresh && this.repos) {
      const hit = find(this.repos.list);
      if (hit) return hit;
    }
    const list = await this.api.listRepos();
    this.repos = { at: this.now(), list };
    const hit = find(list);
    if (!hit) throw new ResolveError('repo_not_found', slug);
    return hit;
  }

  async resolvePr(repoId: string, number: number): Promise<string> {
    const key = `${repoId}#${number}`;
    const cached = this.prIds.get(key);
    if (cached) return cached;
    const pulls = await this.api.listPulls(repoId);
    const hit = pulls.find((p) => p.number === number);
    if (!hit?.id) throw new ResolveError('pr_not_found', String(number));
    this.prIds.set(key, hit.id);
    return hit.id;
  }

  async withPr<T>(repoId: string, number: number, fn: (prId: string) => Promise<T>): Promise<T> {
    const key = `${repoId}#${number}`;
    const wasCached = this.prIds.has(key);
    const prId = await this.resolvePr(repoId, number);
    try {
      return await fn(prId);
    } catch (err) {
      if (wasCached && err instanceof ApiError && err.kind === 'not_found') {
        this.prIds.delete(key);
        return fn(await this.resolvePr(repoId, number));
      }
      throw err;
    }
  }

  async resolveAgent(idOrName: string): Promise<AgentDto> {
    const agents = await this.api.listAgents();
    const byId = agents.find((a) => a.id === idOrName);
    if (byId) return byId;
    const byName = agents.filter((a) => a.name === idOrName);
    if (byName.length === 1 && byName[0]) return byName[0];
    if (byName.length > 1) throw new ResolveError('agent_ambiguous', idOrName, byName.length);
    throw new ResolveError('agent_not_found', idOrName);
  }
}
