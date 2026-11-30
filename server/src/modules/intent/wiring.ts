import type { Db } from '../../db/client.js';
import type { UnifiedDiff } from '@devdigest/shared';
import { GitHubIntentSources } from '../../adapters/github/intent-sources.js';
import { NotFoundError } from '../../platform/errors.js';
import { IntentRepository } from './repository.js';
import { IntentService } from './service.js';
import type { IntentModelResolver, PrDiffPort, TokenCounter } from './ports.js';

export interface PullLookup<P extends { repoId: string }, R> {
  getPull(workspaceId: string, prId: string): Promise<P | undefined>;
  getRepo(repoId: string): Promise<R | undefined>;
}

export interface IntentWiringDeps<P extends { repoId: string }, R> {
  db: Db;
  github: ConstructorParameters<typeof GitHubIntentSources>[0];
  pulls: PullLookup<P, R>;
  loadDiff: (workspaceId: string, pull: P, repo: R) => Promise<UnifiedDiff>;
  resolveModel: IntentModelResolver;
  countTokens: TokenCounter;
}

export function createIntentService<P extends { repoId: string }, R>(deps: IntentWiringDeps<P, R>): IntentService {
  const loadPrDiff: PrDiffPort = async (workspaceId, pull) => {
    const pullRow = await deps.pulls.getPull(workspaceId, pull.id);
    const repoRow = pullRow ? await deps.pulls.getRepo(pullRow.repoId) : undefined;
    if (!pullRow || !repoRow) throw new NotFoundError('Pull request not found');
    return deps.loadDiff(workspaceId, pullRow, repoRow);
  };
  return new IntentService(
    new IntentRepository(deps.db),
    new GitHubIntentSources(deps.github),
    loadPrDiff,
    deps.resolveModel,
    deps.countTokens,
  );
}
