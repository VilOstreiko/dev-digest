import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ReviewKeyRow } from '../_shared/latest-reviews.js';
import type { PullFile, ReviewFinding, SmartDiffRepositoryPort } from './ports.js';

export class SmartDiffRepository implements SmartDiffRepositoryPort {
  constructor(private db: Db) {}

  async listPullFiles(workspaceId: string, prId: string): Promise<PullFile[] | undefined> {
    const [pr] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!pr) return undefined;
    const rows = await this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return rows.map((r) => ({ path: r.path, additions: r.additions, deletions: r.deletions }));
  }

  async listReviewKeys(prId: string): Promise<ReviewKeyRow[]> {
    const rows = await this.db
      .select({ id: t.reviews.id, prId: t.reviews.prId, agentId: t.reviews.agentId })
      .from(t.reviews)
      .where(and(eq(t.reviews.prId, prId), eq(t.reviews.kind, 'review')))
      .orderBy(desc(t.reviews.createdAt));
    return rows.map((r) => ({ id: r.id, prId: r.prId, agentId: r.agentId }));
  }

  async listFindings(reviewIds: string[]): Promise<ReviewFinding[]> {
    if (reviewIds.length === 0) return [];
    const rows = await this.db
      .select({
        file: t.findings.file,
        startLine: t.findings.startLine,
        dismissedAt: t.findings.dismissedAt,
      })
      .from(t.findings)
      .where(inArray(t.findings.reviewId, reviewIds));
    return rows.map((r) => ({ file: r.file, startLine: r.startLine, dismissedAt: r.dismissedAt }));
  }
}
