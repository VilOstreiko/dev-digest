import { and, eq } from 'drizzle-orm';
import type { PrDetail } from '@devdigest/shared';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PullsRepositoryPort, PullTarget } from './ports.js';

export class PullsRepository implements PullsRepositoryPort {
  constructor(private readonly exec: DbExecutor) {}

  async findTarget(workspaceId: string, prId: string): Promise<PullTarget | undefined> {
    const [row] = await this.exec
      .select({
        id: t.pullRequests.id,
        number: t.pullRequests.number,
        owner: t.repos.owner,
        name: t.repos.name,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return undefined;
    return { id: row.id, number: row.number, repo: { owner: row.owner, name: row.name } };
  }

  async replaceDetail(prId: string, detail: PrDetail): Promise<void> {
    await this.exec
      .update(t.pullRequests)
      .set({
        body: detail.body ?? null,
        headSha: detail.head_sha,
        filesSha: detail.head_sha,
        additions: detail.additions,
        deletions: detail.deletions,
        filesCount: detail.files_count,
      })
      .where(eq(t.pullRequests.id, prId));

    await this.exec.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
    if (detail.files.length > 0) {
      await this.exec.insert(t.prFiles).values(
        detail.files.map((f) => ({
          prId,
          path: f.path,
          additions: f.additions,
          deletions: f.deletions,
          patch: f.patch ?? null,
        })),
      );
    }
    await this.exec.delete(t.prCommits).where(eq(t.prCommits.prId, prId));
    if (detail.commits.length > 0) {
      await this.exec.insert(t.prCommits).values(
        detail.commits.map((c) => ({
          prId,
          sha: c.sha,
          message: c.message,
          author: c.author,
          committedAt: c.committed_at ? new Date(c.committed_at) : null,
        })),
      );
    }
  }
}
