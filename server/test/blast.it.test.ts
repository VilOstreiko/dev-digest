import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BlastRadiusResponse, PrHistoryResponse, type FileHistoryPr } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { eq } from 'drizzle-orm';
import * as t from '../src/db/schema.js';
import { MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = (extra: Record<string, string> = {}) =>
  loadConfig({ ...process.env, NODE_ENV: 'test', ...extra } as NodeJS.ProcessEnv);

function forbidden<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      throw new Error(`${name}.${String(prop)} must not be called`);
    },
  });
}

const PRICING = 'src/core/pricing.ts';
const TAX = 'src/core/tax.ts';
const ORDERS = 'src/api/orders.ts';
const NIGHTLY = 'src/jobs/nightly.ts';
const ORDERS_TEST = 'src/api/orders.test.ts';

const PRICING_PATCH = [
  '@@ -3,3 +3,3 @@',
  ' const base = 1;',
  '-const rate = 2;',
  '+const rate = 3;',
  ' return base * rate;',
  '@@ -14,3 +14,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 4;',
  ' return a + b;',
].join('\n');

const UNUSED_ONLY_PATCH = ['@@ -14,3 +14,3 @@', ' const a = 1;', '-const b = 2;', '+const b = 4;', ' return a + b;'].join('\n');

const TAX_PATCH = ['@@ -1,2 +1,3 @@', ' export const a = 1;', '+export function addedTax() {}', ' export const b = 2;'].join('\n');

type IndexStatus = 'full' | 'partial' | 'failed' | 'degraded';

let seq = 0;

d('blast routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let db: PgFixture['handle']['db'];

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function createRepo() {
    const name = `blast-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    return repo!;
  }

  async function createPr(
    repoId: string,
    number: number,
    files: { path: string; patch: string; additions?: number; deletions?: number }[],
  ) {
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number,
        title: 'Blast',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: 'abc',
        status: 'open',
      })
      .returning();
    await db.insert(t.prFiles).values(
      files.map((f) => ({
        prId: pr!.id,
        path: f.path,
        patch: f.patch,
        additions: f.additions ?? 1,
        deletions: f.deletions ?? 1,
      })),
    );
    return pr!;
  }

  async function indexState(repoId: string, status: IndexStatus) {
    await db.insert(t.repoIndexState).values({
      repoId,
      lastIndexedSha: 'abc',
      indexerVersion: 1,
      status,
      filesIndexed: 5,
    });
  }

  async function seedGraph(repoId: string) {
    await indexState(repoId, 'full');
    await db.insert(t.symbols).values([
      { repoId, path: PRICING, name: 'computePrice', kind: 'function', line: 1, endLine: 10, exported: true },
      { repoId, path: PRICING, name: 'unusedFn', kind: 'function', line: 12, endLine: 20, exported: true },
      { repoId, path: ORDERS, name: 'handleOrder', kind: 'function', line: 1, endLine: 20, exported: true },
      { repoId, path: NIGHTLY, name: 'runNightly', kind: 'function', line: 1, endLine: 20, exported: true },
    ]);
    await db.insert(t.references).values([
      { repoId, fromPath: ORDERS, toSymbol: 'computePrice', line: 5, declFile: PRICING },
      { repoId, fromPath: NIGHTLY, toSymbol: 'computePrice', line: 4, declFile: PRICING },
      { repoId, fromPath: ORDERS_TEST, toSymbol: 'computePrice', line: 3, declFile: PRICING },
    ]);
    await db.insert(t.fileRank).values(
      [PRICING, ORDERS, NIGHTLY, ORDERS_TEST].map((filePath, i) => ({
        repoId,
        filePath,
        pagerank: 0.1,
        hotness: 0,
        rank: 0.5 - i * 0.1,
        percentile: 90 - i,
      })),
    );
    await db.insert(t.fileFacts).values([
      { repoId, filePath: ORDERS, endpoints: ['GET /orders'], crons: [] },
      { repoId, filePath: NIGHTLY, endpoints: [], crons: ['0 3 * * *'] },
      { repoId, filePath: ORDERS_TEST, endpoints: ['GET /fake'], crons: [] },
    ]);
  }

  async function app(opts: { history?: FileHistoryPr[]; env?: Record<string, string>; github?: boolean } = {}) {
    return buildApp({
      config: config(opts.env),
      db,
      overrides: {
        ...(opts.github === false ? {} : { github: new MockGitHubClient({ history: opts.history ?? [] }) }),
        codeIndex: forbidden('codeIndex'),
        git: forbidden('git'),
        llm: {
          openai: forbidden('llm.openai'),
          anthropic: forbidden('llm.anthropic'),
          openrouter: forbidden('llm.openrouter'),
        },
        secrets: new MockSecretsProvider(),
      },
    });
  }

  const blast = async (a: Awaited<ReturnType<typeof app>>, prId: string) => {
    const res = await a.inject({ method: 'GET', url: `/pulls/${prId}/blast-radius` });
    return { res, body: res.json() };
  };

  it('serves callers, endpoints and crons from the index and drops test-file callers', async () => {
    const repo = await createRepo();
    await seedGraph(repo.id);
    const pr = await createPr(repo.id, 1, [
      { path: PRICING, patch: PRICING_PATCH },
      { path: TAX, patch: TAX_PATCH },
    ]);
    const a = await app();
    const { res, body } = await blast(a, pr.id);
    expect(res.statusCode).toBe(200);
    const parsed = BlastRadiusResponse.parse(body);
    expect(parsed.degraded).toBe(false);
    expect(parsed.reason).toBeNull();
    expect(parsed.index_status).toBe('full');

    const price = parsed.downstream.find((x) => x.symbol === 'computePrice')!;
    expect(price.callers.length).toBeGreaterThanOrEqual(2);
    expect(price.callers.map((c) => c.file).sort()).toEqual([NIGHTLY, ORDERS].sort());
    expect(price.endpoints_affected).toEqual(['GET /orders']);
    expect(price.crons_affected).toEqual(['0 3 * * *']);
    expect(price.endpoints_affected).not.toContain('0 3 * * *');
    expect(JSON.stringify(parsed)).not.toContain('GET /fake');
    expect(JSON.stringify(parsed)).not.toContain(ORDERS_TEST);
    expect(parsed.unindexed_symbols).toContainEqual({ file: TAX, name: 'addedTax' });
    await a.close();
  });

  it('reports a changed symbol without callers in the summary', async () => {
    const repo = await createRepo();
    await seedGraph(repo.id);
    const pr = await createPr(repo.id, 2, [{ path: PRICING, patch: UNUSED_ONLY_PATCH }]);
    const a = await app();
    const { res, body } = await blast(a, pr.id);
    expect(res.statusCode).toBe(200);
    const parsed = BlastRadiusResponse.parse(body);
    expect(parsed.changed_symbols.map((s) => s.name)).toEqual(['unusedFn']);
    expect(parsed.downstream[0]!.callers).toEqual([]);
    expect(parsed.summary).toBe('1 changed symbol, no downstream callers found.');
    await a.close();
  });

  it('returns data with index_partial for a partial index', async () => {
    const repo = await createRepo();
    await seedGraph(repo.id);
    await db
      .update(t.repoIndexState)
      .set({ status: 'partial' })
      .where(eq(t.repoIndexState.repoId, repo.id));
    const pr = await createPr(repo.id, 3, [{ path: PRICING, patch: PRICING_PATCH }]);
    const a = await app();
    const { body } = await blast(a, pr.id);
    const parsed = BlastRadiusResponse.parse(body);
    expect(parsed.degraded).toBe(true);
    expect(parsed.reason).toBe('index_partial');
    expect(parsed.index_status).toBe('partial');
    expect(parsed.downstream.find((x) => x.symbol === 'computePrice')!.callers.length).toBeGreaterThanOrEqual(2);
    await a.close();
  });

  it('returns index_failed for a failed index', async () => {
    const repo = await createRepo();
    await indexState(repo.id, 'failed');
    const pr = await createPr(repo.id, 4, [{ path: PRICING, patch: PRICING_PATCH }]);
    const a = await app();
    const { body } = await blast(a, pr.id);
    const parsed = BlastRadiusResponse.parse(body);
    expect(parsed.degraded).toBe(true);
    expect(parsed.reason).toBe('index_failed');
    expect(parsed.downstream).toEqual([]);
    await a.close();
  });

  it('returns no_data for a repo that was never indexed', async () => {
    const repo = await createRepo();
    const pr = await createPr(repo.id, 5, [{ path: PRICING, patch: PRICING_PATCH }]);
    const a = await app();
    const { body } = await blast(a, pr.id);
    const parsed = BlastRadiusResponse.parse(body);
    expect(parsed.degraded).toBe(true);
    expect(parsed.reason).toBe('no_data');
    expect(parsed.index_status).toBe('none');
    await a.close();
  });

  it('returns flag_off when repo-intel is disabled', async () => {
    const repo = await createRepo();
    await seedGraph(repo.id);
    const pr = await createPr(repo.id, 6, [{ path: PRICING, patch: PRICING_PATCH }]);
    const a = await app({ env: { REPO_INTEL_ENABLED: 'false' } });
    const { body } = await blast(a, pr.id);
    const parsed = BlastRadiusResponse.parse(body);
    expect(parsed.degraded).toBe(true);
    expect(parsed.reason).toBe('flag_off');
    expect(parsed.downstream).toEqual([]);
    await a.close();
  });

  it('returns 404 for an unknown pull request on both routes', async () => {
    const a = await app();
    const id = crypto.randomUUID();
    expect((await a.inject({ method: 'GET', url: `/pulls/${id}/blast-radius` })).statusCode).toBe(404);
    expect((await a.inject({ method: 'GET', url: `/pulls/${id}/history` })).statusCode).toBe(404);
    await a.close();
  });

  it('orders prior PRs by overlap then recency and excludes the current PR', async () => {
    const repo = await createRepo();
    const pr = await createPr(repo.id, 7, [
      { path: PRICING, patch: PRICING_PATCH },
      { path: TAX, patch: TAX_PATCH },
    ]);
    const row = (path: string, number: number, mergedAt: string): FileHistoryPr => ({
      path,
      number,
      title: `PR ${number}`,
      mergedAt,
      author: 'dev',
      body: `Note ${number}\nmore`,
    });
    const a = await app({
      history: [
        row(PRICING, 7, '2026-03-01T00:00:00Z'),
        row(PRICING, 5, '2026-01-01T00:00:00Z'),
        row(TAX, 5, '2026-01-01T00:00:00Z'),
        row(PRICING, 6, '2026-02-01T00:00:00Z'),
      ],
    });
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/history` });
    expect(res.statusCode).toBe(200);
    const parsed = PrHistoryResponse.parse(res.json());
    expect(parsed.degraded).toBe(false);
    expect(parsed.history.map((h) => h.pr_number)).toEqual([5, 6]);
    expect(parsed.history[0]!.files_overlap).toEqual([PRICING, TAX]);
    expect(parsed.history[0]!.notes).toBe('Note 5');
    await a.close();
  });

  it('returns degraded no_token with status 200 when GitHub is not configured', async () => {
    const repo = await createRepo();
    const pr = await createPr(repo.id, 8, [{ path: PRICING, patch: PRICING_PATCH }]);
    const a = await app({ github: false });
    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/history` });
    expect(res.statusCode).toBe(200);
    const parsed = PrHistoryResponse.parse(res.json());
    expect(parsed.degraded).toBe(true);
    expect(parsed.reason).toBe('no_token');
    expect(parsed.history).toEqual([]);
    await a.close();
  });
});
