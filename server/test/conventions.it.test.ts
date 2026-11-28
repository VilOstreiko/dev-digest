import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const FILES: Record<string, string> = {
  'src/api/users.ts': 'export async function load(id: string) {\n  const user = await db.users.find(id);\n  return user;\n}\n',
  'src/api/orders.ts': 'export async function list() {\n  const orders = await db.orders.findMany();\n  return orders;\n}\n',
  'src/lib/redis.ts': 'export const redis = new Redis(config.redisUrl);\n',
};

const EXTRACTION = {
  conventions: [
    {
      rule: 'Always use async/await instead of .then() chains',
      confidence: 0.9,
      evidence: [
        { path: 'src/api/users.ts', snippet: 'const user = await db.users.find(id);' },
        { path: 'src/api/orders.ts', snippet: 'const orders = await db.orders.findMany();' },
      ],
    },
    {
      rule: 'Redis access goes through the src/lib/redis.ts singleton',
      confidence: 0.78,
      evidence: [{ path: 'src/lib/redis.ts', snippet: 'export const redis = new Redis(config.redisUrl);' }],
    },
    {
      rule: 'Handlers return Result<T, ApiError>',
      confidence: 0.6,
      evidence: [{ path: 'src/api/users.ts', snippet: 'function handler(): Result<Item[], ApiError> {' }],
    },
  ],
};

d('conventions (Testcontainers pg)', () => {
  let pg: PgFixture;
  let repoId: string;
  let llm: MockLLMProvider;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: ws!.id,
        owner: 'acme',
        name: 'ledger-api',
        fullName: 'acme/ledger-api',
        clonePath: '/mock/clones/acme/ledger-api',
      })
      .returning();
    repoId = repo!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } });
    const repoIntel = {
      getConventionSamples: async () => Object.keys(FILES),
    } as unknown as RepoIntel;
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ files: FILES, head: 'cafebabe' }),
        github: new MockGitHubClient(),
        llm: { openrouter: llm },
        repoIntel,
      },
    });
  }

  it('shows an empty list before the first scan', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ repo_full_name: 'acme/ledger-api', candidates: [], last_scan: null });
  });

  it('extracts, reviews and drafts a skill; a re-scan adds no duplicates', async () => {
    const app = await makeApp();

    const extract = await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(extract.statusCode).toBe(200);
    expect(extract.json()).toMatchObject({ added: 2, dropped_unverified: 1, sample_files: 3 });
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);

    const list = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json();
    expect(list.last_scan).toMatchObject({ commit_sha: 'cafebabe', sample_files: 3 });
    expect(list.candidates).toHaveLength(2);
    const asyncRule = list.candidates.find((c: { rule: string }) => c.rule.startsWith('Always'));
    const redisRule = list.candidates.find((c: { rule: string }) => c.rule.startsWith('Redis'));
    expect(asyncRule.status).toBe('pending');
    expect(asyncRule.evidence).toHaveLength(2);
    expect(asyncRule.evidence[0]).toMatchObject({ path: 'src/api/users.ts', start_line: 2, end_line: 2, commit_sha: 'cafebabe' });

    const accept = await app.inject({ method: 'PATCH', url: `/conventions/${asyncRule.id}`, payload: { status: 'accepted' } });
    expect(accept.json().status).toBe('accepted');
    const edit = await app.inject({
      method: 'PATCH',
      url: `/conventions/${asyncRule.id}`,
      payload: { rule: 'Use async/await, never .then() chains' },
    });
    expect(edit.json().rule).toBe('Use async/await, never .then() chains');
    await app.inject({ method: 'PATCH', url: `/conventions/${redisRule.id}`, payload: { status: 'rejected' } });

    const removed = await app.inject({
      method: 'DELETE',
      url: `/conventions/${asyncRule.id}/evidence/${asyncRule.evidence[1].id}`,
    });
    expect(removed.json().evidence).toHaveLength(1);

    const draft = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions/skill-draft` })).json();
    expect(draft).toMatchObject({ name: 'ledger-api-conventions', type: 'convention', accepted_count: 1, existing_skill_id: null });
    expect(draft.body).toContain('Use async/await, never .then() chains');
    expect(draft.body).not.toContain('Redis access');

    const saved = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: draft.name, description: draft.description, type: draft.type, body: draft.body, source: 'extracted' },
    });
    expect(saved.statusCode).toBe(201);
    expect(saved.json()).toMatchObject({ type: 'convention', source: 'extracted' });
    const draft2 = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions/skill-draft` })).json();
    expect(draft2).toMatchObject({ existing_skill_id: saved.json().id, existing_skill_version: 1 });

    const reset = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/status`,
      payload: { ids: [asyncRule.id], status: 'pending' },
    });
    expect(reset.json()).toEqual({ updated: 1 });

    const again = await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(again.json()).toMatchObject({ added: 0, skipped_existing: 2 });
    const after = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json();
    expect(after.candidates).toHaveLength(2);
  });

  it('returns 404 for an unknown repo and 422 for a bad body', async () => {
    const app = await makeApp();
    const missing = await app.inject({
      method: 'POST',
      url: '/repos/00000000-0000-0000-0000-000000000000/conventions/extract',
    });
    expect(missing.statusCode).toBe(404);
    const bad = await app.inject({
      method: 'PATCH',
      url: '/conventions/00000000-0000-0000-0000-000000000000',
      payload: {},
    });
    expect(bad.statusCode).toBe(422);
  });
});
