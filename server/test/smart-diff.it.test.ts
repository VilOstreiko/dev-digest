import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SmartDiff } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

let repoSeq = 0;
async function setupPr(db: PgFixture['handle']['db'], workspaceId: string, paths: string[]) {
  const name = `smart-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 1,
      title: 'Smart diff',
      author: 'dev',
      branch: 'feat/x',
      base: 'main',
      headSha: 'abc',
      status: 'open',
    })
    .returning();
  await db.insert(t.prFiles).values(paths.map((path) => ({ prId: pr!.id, path, additions: 2, deletions: 1 })));
  return pr!;
}

d('GET /pulls/:id/smart-diff (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('groups files by role and counts only the latest review findings', async () => {
    const db = pg.handle.db;
    const app = await buildApp({ config: config(), db });
    const pr = await setupPr(db, workspaceId, [
      'pnpm-lock.yaml',
      'README.md',
      'src/index.ts',
      'src/a.test.ts',
      'src/a.ts',
    ]);
    const agentId = crypto.randomUUID();
    const mkReview = async (kind: 'review' | 'summary', createdAt: string) => {
      const [r] = await db
        .insert(t.reviews)
        .values({ workspaceId, prId: pr.id, agentId, kind, createdAt: new Date(createdAt) })
        .returning();
      return r!.id;
    };
    const mkFinding = (reviewId: string, startLine: number, dismissedAt: Date | null = null) =>
      db.insert(t.findings).values({
        reviewId,
        file: 'src/a.ts',
        startLine,
        endLine: startLine,
        severity: 'warning',
        category: 'bug',
        title: 't',
        rationale: 'r',
        confidence: 0.9,
        dismissedAt,
      });
    const older = await mkReview('review', '2026-06-01T00:00:00Z');
    const newer = await mkReview('review', '2026-06-02T00:00:00Z');
    const summary = await mkReview('summary', '2026-06-03T00:00:00Z');
    await mkFinding(older, 3);
    await mkFinding(newer, 7);
    await mkFinding(newer, 12, new Date());
    await mkFinding(summary, 20);

    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = SmartDiff.parse(res.json());
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const byRole = Object.fromEntries(body.groups.map((g) => [g.role, g.files]));
    expect(byRole.core!.map((f) => f.path)).toEqual(['src/a.ts']);
    expect(byRole.core![0]!.finding_lines).toEqual([7]);
    expect(byRole.tests!.map((f) => f.path)).toEqual(['src/a.test.ts']);
    expect(byRole.wiring!.map((f) => f.path)).toEqual(['src/index.ts']);
    expect(byRole.docs!.map((f) => f.path)).toEqual(['README.md']);
    expect(byRole.boilerplate!.map((f) => f.path)).toEqual(['pnpm-lock.yaml']);
    expect(body.split_suggestion).toEqual({ total_lines: 15, too_big: false, proposed_splits: [] });
  });

  it('returns five groups for a PR that was never reviewed', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    const pr = await setupPr(pg.handle.db, workspaceId, ['src/a.ts']);
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = SmartDiff.parse(res.json());
    expect(body.groups).toHaveLength(5);
    expect(body.groups[0]!.files[0]!.finding_lines).toEqual([]);
  });

  it('returns 404 for an unknown PR', async () => {
    const app = await buildApp({ config: config(), db: pg.handle.db });
    const res = await app.inject({ method: 'GET', url: `/pulls/${crypto.randomUUID()}/smart-diff` });
    expect(res.statusCode).toBe(404);
  });
});
