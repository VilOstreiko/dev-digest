import { and, asc, eq } from 'drizzle-orm';
import { PrBrief, PrBriefError } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  BriefContent,
  BriefPull,
  BriefPullFile,
  BriefRepositoryPort,
  ChangedFiles,
  StoredBrief,
} from './ports.js';

const Content = PrBrief.pick({
  summary: true,
  risks: true,
  review_focus: true,
  intent: true,
  blast: true,
  missing: true,
});

export class BriefRepository implements BriefRepositoryPort {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        workspaceId: t.pullRequests.workspaceId,
        repoId: t.pullRequests.repoId,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        headSha: t.pullRequests.headSha,
      })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  async getChangedFiles(prId: string): Promise<ChangedFiles> {
    const rows = await this.db
      .select({
        filesSha: t.pullRequests.filesSha,
        headSha: t.pullRequests.headSha,
        filesCount: t.pullRequests.filesCount,
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.pullRequests)
      .leftJoin(t.prFiles, eq(t.prFiles.prId, t.pullRequests.id))
      .where(eq(t.pullRequests.id, prId))
      .orderBy(asc(t.prFiles.path));
    const files: BriefPullFile[] = [];
    for (const { path, additions, deletions, patch } of rows) {
      if (path === null || additions === null || deletions === null) continue;
      files.push({ path, additions, deletions, patch });
    }
    const pull = rows[0];
    return {
      files,
      filesSha: pull?.filesSha ?? null,
      headSha: pull?.headSha ?? '',
      filesCount: pull?.filesCount ?? 0,
    };
  }

  async get(prId: string): Promise<StoredBrief | undefined> {
    const [row] = await this.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    if (!row) return undefined;
    const content = Content.safeParse(row.json);
    const error = PrBriefError.safeParse(row.error);
    return {
      content: content.success ? content.data : null,
      headSha: row.headSha,
      generatedAt: row.generatedAt,
      error: error.success ? error.data : null,
    };
  }

  async saveBrief(
    prId: string,
    content: BriefContent,
    headSha: string | null,
    generatedAt: Date,
  ): Promise<void> {
    const values = { json: content, headSha, generatedAt, error: null };
    await this.db
      .insert(t.prBrief)
      .values({ prId, ...values })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: values });
  }

  async saveError(prId: string, error: PrBriefError): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, error })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { error } });
  }
}
