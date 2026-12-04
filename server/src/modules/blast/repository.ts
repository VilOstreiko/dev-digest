import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BlastPull, BlastRepositoryPort } from './ports.js';

export class BlastRepository implements BlastRepositoryPort {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BlastPull | undefined> {
    const [row] = await this.db
      .select({
        repoId: t.pullRequests.repoId,
        number: t.pullRequests.number,
        headSha: t.pullRequests.headSha,
        owner: t.repos.owner,
        name: t.repos.name,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return undefined;
    const files = await this.db
      .select({
        path: t.prFiles.path,
        patch: t.prFiles.patch,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return {
      repoId: row.repoId,
      number: row.number,
      headSha: row.headSha,
      owner: row.owner,
      name: row.name,
      files: files.map((f) => ({
        path: f.path,
        patch: f.patch,
        additions: f.additions,
        deletions: f.deletions,
      })),
    };
  }
}
