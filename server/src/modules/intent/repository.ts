import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { IntentSource } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { IntentPull, IntentRepositoryPort, StoredIntent } from './ports.js';

type IntentRow = typeof t.prIntent.$inferSelect;

const Sources = z.array(IntentSource);

function toStored(row: IntentRow): StoredIntent {
  const sources = Sources.safeParse(row.sources);
  return {
    prId: row.prId,
    summary: row.intent,
    inScope: row.inScope,
    outOfScope: row.outOfScope,
    headSha: row.headSha,
    inputHash: row.inputHash,
    confidence: row.confidence,
    sources: sources.success ? sources.data : [],
    provider: row.provider,
    model: row.model,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    derivedAt: row.derivedAt,
  };
}

export class IntentRepository implements IntentRepositoryPort {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<IntentPull | undefined> {
    const [row] = await this.db
      .select({ pr: t.pullRequests, owner: t.repos.owner, repoName: t.repos.name })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return undefined;
    return {
      id: row.pr.id,
      workspaceId: row.pr.workspaceId,
      repo: { owner: row.owner, name: row.repoName },
      number: row.pr.number,
      title: row.pr.title,
      body: row.pr.body,
      branch: row.pr.branch,
      headSha: row.pr.headSha,
    };
  }

  async get(prId: string): Promise<StoredIntent | undefined> {
    const [row] = await this.db.select().from(t.prIntent).where(eq(t.prIntent.prId, prId));
    return row ? toStored(row) : undefined;
  }

  async save(intent: StoredIntent): Promise<void> {
    const values = {
      intent: intent.summary,
      inScope: intent.inScope,
      outOfScope: intent.outOfScope,
      headSha: intent.headSha,
      inputHash: intent.inputHash,
      confidence: intent.confidence,
      sources: intent.sources,
      provider: intent.provider,
      model: intent.model,
      tokensIn: intent.tokensIn,
      tokensOut: intent.tokensOut,
      derivedAt: intent.derivedAt,
    };
    await this.db
      .insert(t.prIntent)
      .values({ prId: intent.prId, ...values })
      .onConflictDoUpdate({ target: t.prIntent.prId, set: values });
  }
}
