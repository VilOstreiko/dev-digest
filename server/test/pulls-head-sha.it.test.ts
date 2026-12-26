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

  const makeApp = (github: MockGitHubClient) =>
    buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        secrets: new MockSecretsProvider(),
        github,
      },
    });

  const storedPull = async () => {
    const [row] = await pg.handle.db
      .select()
      .from(t.pullRequests)
      .where(eq(t.pullRequests.id, prId));
    return row!;
  };

  it('stores the newer head SHA together with the refreshed patches', async () => {
    const app = await makeApp(new MockGitHubClient({ detail: { head_sha: 'sha-new' } }));

    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}` });

    expect(res.statusCode).toBe(200);
    const stored = await storedPull();
    expect(stored.headSha).toBe('sha-new');
    expect(stored.filesSha).toBe('sha-new');
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
    expect(files.map((f) => f.path)).toEqual(['src/config.ts']);

    await app.close();
  });

  it('leaves each file and commit once after parallel reads', async () => {
    const paths = Array.from({ length: 30 }, (_, i) => `src/f${String(i).padStart(2, '0')}.ts`);
    const app = await makeApp(
      new MockGitHubClient({
        detail: {
          head_sha: 'sha-new',
          files: paths.map((path) => ({ path, additions: 1, deletions: 0, patch: null })),
        },
      }),
    );

    for (let round = 0; round < 3; round++) {
      const responses = await Promise.all(
        Array.from({ length: 6 }, () => app.inject({ method: 'GET', url: `/pulls/${prId}` })),
      );
      expect(responses.map((r) => r.statusCode)).toEqual(Array(6).fill(200));

      const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, prId));
      expect(files.map((f) => f.path).sort()).toEqual(paths);
      const commits = await pg.handle.db
        .select()
        .from(t.prCommits)
        .where(eq(t.prCommits.prId, prId));
      expect(commits.map((c) => c.sha)).toEqual(['a1b2c3d4']);
    }

    await app.close();
  });

  it('keeps the commit of the stored files when the list sync moves the head', async () => {
    const app = await makeApp(
      new MockGitHubClient({
        detail: { head_sha: 'sha-new' },
        pulls: [
          {
            number: 1,
            title: 'Move the head',
            author: 'dev',
            branch: 'feat/head',
            base: 'main',
            head_sha: 'sha-newer',
            additions: 1,
            deletions: 0,
            files_count: 1,
            status: 'open',
            opened_at: null,
            updated_at: null,
          },
        ],
      }),
    );
    await app.inject({ method: 'GET', url: `/pulls/${prId}` });
    const { repoId } = await storedPull();

    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/pulls` });

    expect(res.statusCode).toBe(200);
    expect(await storedPull()).toMatchObject({ headSha: 'sha-newer', filesSha: 'sha-new' });

    await app.close();
  });
});
