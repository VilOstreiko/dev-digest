import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('PR detail head SHA (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'head', fullName: 'acme/head' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id,
        repoId: repo!.id,
        number: 1,
        title: 'Move the head',
        author: 'dev',
        branch: 'feat/head',
        base: 'main',
        headSha: 'sha-old',
      })
      .returning();
    prId = pr!.id;
  });

  afterAll(async () => {
    await pg?.stop();
  });

  it('stores the newer head SHA together with the refreshed patches', async () => {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        secrets: new MockSecretsProvider(),
        github: new MockGitHubClient({ detail: { head_sha: 'sha-new' } }),
      },
    });

    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}` });

    expect(res.statusCode).toBe(200);
    const [stored] = await pg.handle.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.id, prId));
    expect(stored!.headSha).toBe('sha-new');
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
    expect(files.map((f) => f.path)).toEqual(['src/config.ts']);

    await app.close();
  });
});
