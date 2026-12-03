import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, type DbHandle } from '../src/db/client.js';
import * as t from '../src/db/schema.js';
import { IntentRepository } from '../src/modules/intent/repository.js';
import { isIntentStale } from '../src/modules/intent/domain.js';
import type { StoredIntent } from '../src/modules/intent/ports.js';
import { dockerAvailable, startPg, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';

const externalUrl = process.env.DATABASE_URL;
const hasDb = Boolean(externalUrl) || (await dockerAvailable());
const d = hasDb ? describe : describe.skip;

d('intent repository (Postgres)', () => {
  let pg: PgFixture | undefined;
  let handle: DbHandle;
  let workspaceId: string;
  let prId: string;
  let repo: IntentRepository;

  beforeAll(async () => {
    if (externalUrl) {
      handle = createDb(externalUrl, { max: 2 });
    } else {
      pg = await startPg();
      handle = pg.handle;
    }
    const db = handle.db;
    const [ws] = await db.insert(t.workspaces).values({ name: `intent-it-${Date.now()}` }).returning();
    workspaceId = ws!.id;
    const [r] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'api', fullName: 'acme/api' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: r!.id,
        number: 1,
        title: 'Add retries',
        author: 'dev',
        branch: 'feat/retries',
        base: 'main',
        headSha: 'sha1',
        body: 'Closes #1',
      })
      .returning();
    prId = pr!.id;
    repo = new IntentRepository(db);
  });

  afterAll(async () => {
    if (pg) {
      await pg.stop();
      return;
    }
    await handle.db.delete(t.workspaces).where(eq(t.workspaces.id, workspaceId));
    await handle.close();
  });

  it('round-trips an intent, upserts it, scopes the PR lookup to the workspace and goes stale on a new head sha', async () => {
    const pull = await repo.getPull(workspaceId, prId);
    expect(pull).toMatchObject({ repo: { owner: 'acme', name: 'api' }, number: 1, headSha: 'sha1', body: 'Closes #1' });
    expect(await repo.getPull('00000000-0000-0000-0000-000000000000', prId)).toBeUndefined();
    expect(await repo.get(prId)).toBeUndefined();

    const intent: StoredIntent = {
      prId,
      summary: 'Add retries',
      inScope: ['retry loop'],
      outOfScope: ['logging'],
      headSha: 'sha1',
      inputHash: 'hash1',
      confidence: 'medium',
      sources: [{ kind: 'github_issue', ref: 'acme/api#1', url_host: 'github.com', status: 'fetched', reason: null }],
      provider: 'openrouter',
      model: 'cheap',
      tokensIn: 120,
      tokensOut: 40,
      derivedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    await repo.save(intent);
    expect(await repo.get(prId)).toEqual(intent);
    expect(isIntentStale((await repo.get(prId))!.headSha, pull!.headSha)).toBe(false);

    await repo.save({ ...intent, summary: 'Updated', headSha: 'sha2' });
    const updated = await repo.get(prId);
    expect(updated).toMatchObject({ summary: 'Updated', headSha: 'sha2', inputHash: 'hash1' });

    await handle.db.update(t.pullRequests).set({ headSha: 'sha3' }).where(eq(t.pullRequests.id, prId));
    const moved = await repo.getPull(workspaceId, prId);
    expect(isIntentStale(updated!.headSha, moved!.headSha)).toBe(true);
  });
});

const hasDocker = await dockerAvailable();
const dd = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/retry.ts b/src/retry.ts
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,2 +1,3 @@
 const a = 1;
+const retries = 3;
 export {};`;

dd('intent routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let prId: string;
  let llm: MockLLMProvider;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'routes-api', fullName: 'acme/routes-api' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: r!.id,
        number: 7,
        title: 'Add retries',
        author: 'dev',
        branch: 'feat/retries',
        base: 'main',
        headSha: 'sha-routes',
        body: 'Adds a retry loop to the client.',
      })
      .returning();
    prId = pr!.id;
    llm = new MockLLMProvider('openai', {
      structuredBySchema: {
        IntentClassification: { summary: 'Add retries', in_scope: ['retry loop'], out_of_scope: ['logging'] },
      },
    });
  });

  afterAll(async () => {
    await pg?.stop();
  });

  it('GET returns null before derive, POST derive persists a fresh record, unknown PR is 404', async () => {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openrouter: llm },
      },
    });

    const before = await app.inject({ method: 'GET', url: `/pulls/${prId}/intent` });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ intent: null });

    const derived = await app.inject({ method: 'POST', url: `/pulls/${prId}/intent/derive` });
    expect(derived.statusCode).toBe(200);
    expect(derived.json()).toMatchObject({
      pr_id: prId,
      summary: 'Add retries',
      in_scope: ['retry loop'],
      out_of_scope: ['logging'],
      head_sha: 'sha-routes',
      confidence: 'medium',
      stale: false,
    });

    const after = (await app.inject({ method: 'GET', url: `/pulls/${prId}/intent` })).json();
    expect(after.intent).toMatchObject({ pr_id: prId, stale: false });

    await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-moved' }).where(eq(t.pullRequests.id, prId));
    const stale = (await app.inject({ method: 'GET', url: `/pulls/${prId}/intent` })).json();
    expect(stale.intent.stale).toBe(true);

    const unknown = '00000000-0000-0000-0000-000000000000';
    expect((await app.inject({ method: 'GET', url: `/pulls/${unknown}/intent` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/pulls/${unknown}/intent/derive` })).statusCode).toBe(404);

    await app.close();
  });
});
