import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import {
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

class ScriptedLLM extends MockLLMProvider {
  public models: string[] = [];
  public inputs: string[] = [];
  public summary = 'First brief';
  private gate: Promise<void> = Promise.resolve();

  hold(): () => void {
    let release!: () => void;
    this.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.models.push(req.model);
    this.inputs.push(req.messages.map((m) => m.content).join('\n'));
    await this.gate;
    return new MockLLMProvider('openai', {
      structured: {
        summary: this.summary,
        risks: [
          {
            kind: 'bug',
            title: 'Retry loop',
            explanation: 'May repeat a write',
            severity: 'high',
            file_refs: ['src/retry.ts:2', 'src/invented.ts'],
          },
        ],
        review_focus: [{ file: 'src/retry.ts', line: 2, reason: 'The retry count' }],
      },
    }).completeStructured(req);
  }
}

d('brief routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let prId: string;
  let foreignPrId: string;
  const apps: FastifyInstance[] = [];

  const makeApp = async (llm?: LLMProvider, github?: MockGitHubClient) => {
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        secrets: new MockSecretsProvider(),
        ...(llm ? { llm: { openrouter: llm } } : {}),
        ...(github ? { github } : {}),
      },
    });
    apps.push(app);
    return app;
  };

  const insertPull = async (workspaceId: string, name: string) => {
    const db = pg.handle.db;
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
        title: 'Add retries',
        author: 'dev',
        branch: 'feat/retries',
        base: 'main',
        headSha: 'sha-1',
        filesSha: 'sha-1',
        body: 'Adds a retry loop.',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/retry.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -1,2 +1,3 @@\n const a = 1;\n+const retries = 3;\n export {};',
    });
    return { repoId: repo!.id, prId: pr!.id };
  };

  const read = async (app: FastifyInstance) => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(200);
    return res.json();
  };

  const generate = async (app: FastifyInstance) => {
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(202);
    return res.json();
  };

  const settled = (app: FastifyInstance) =>
    vi.waitFor(
      async () => {
        const body = await read(app);
        expect(body.generating).toBe(false);
        return body;
      },
      { timeout: 10_000 },
    );

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    const own = await insertPull(ws!.id, 'brief');
    prId = own.prId;
    const [agent] = await db
      .insert(t.agents)
      .values({
        workspaceId: ws!.id,
        name: 'brief-docs',
        provider: 'openai',
        model: 'gpt-4.1',
        systemPrompt: 'x',
      })
      .returning();
    await db
      .insert(t.agentContext)
      .values({ agentId: agent!.id, repoId: own.repoId, paths: ['specs/rules.md'] });
    const [other] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    foreignPrId = (await insertPull(other!.id, 'foreign')).prId;
  });

  afterAll(async () => {
    for (const app of apps) await app.close();
    await pg?.stop();
  });

  it('generates, stores, replaces and survives a restart', async () => {
    const llm = new ScriptedLLM();
    const app = await makeApp(llm);

    expect(await read(app)).toEqual({ generating: false, error: null, brief: null });

    let release = llm.hold();
    expect(await generate(app)).toEqual({ generating: true, error: null, brief: null });
    expect((await generate(app)).generating).toBe(true);
    await vi.waitFor(() => expect(llm.models.length).toBeGreaterThan(0), { timeout: 10_000 });
    release();
    const first = await settled(app);

    expect(llm.models).toEqual(['deepseek/deepseek-v4-flash']);
    expect(first.error).toBeNull();
    expect(first.brief).toMatchObject({
      summary: 'First brief',
      risks: [{ title: 'Retry loop', severity: 'high', file_refs: ['src/retry.ts:2'] }],
      review_focus: [{ file: 'src/retry.ts', line: 2, reason: 'The retry count' }],
      intent: null,
      blast: null,
      head_sha: 'sha-1',
      stale: false,
    });
    expect(first.brief.missing).toEqual(
      expect.arrayContaining([
        { kind: 'intent', path: null, reason: 'missing' },
        { kind: 'blast', path: null, reason: 'missing' },
        { kind: 'document', path: 'specs/rules.md', reason: 'not_cloned' },
      ]),
    );
    expect((await read(app)).brief).toEqual(first.brief);
    expect(llm.models).toHaveLength(1);

    llm.summary = 'Second brief';
    await generate(app);
    const second = await settled(app);
    expect(second.brief.summary).toBe('Second brief');
    expect(llm.models).toHaveLength(2);

    llm.summary = 'Third brief';
    release = llm.hold();
    await generate(app);
    await vi.waitFor(() => expect(llm.models).toHaveLength(3), { timeout: 10_000 });

    const restarted = await makeApp(llm);
    const afterRestart = await read(restarted);
    expect(afterRestart).toEqual({ generating: false, error: null, brief: second.brief });

    release();
    expect((await settled(app)).brief.summary).toBe('Third brief');
  });

  it('loads a newer commit from GitHub, replaces the stored files and builds the brief from it', async () => {
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    const { prId: movedId } = await insertPull(ws!.id, 'moved');
    const patch = '@@ -1,2 +1,3 @@\n const a = 1;\n+const retries = 3;\n export {};';
    const llm = new ScriptedLLM();
    const app = await makeApp(
      llm,
      new MockGitHubClient({
        detail: {
          head_sha: 'sha-2',
          files_count: 2,
          files: [
            { path: 'src/backoff.ts', additions: 1, deletions: 0, patch },
            { path: 'src/retry.ts', additions: 1, deletions: 0, patch },
          ],
        },
      }),
    );
    const url = `/pulls/${movedId}/brief`;

    expect((await app.inject({ method: 'POST', url })).statusCode).toBe(202);
    const body = await vi.waitFor(
      async () => {
        const current = (await app.inject({ method: 'GET', url })).json();
        expect(current.generating).toBe(false);
        return current;
      },
      { timeout: 10_000 },
    );

    expect(body.error).toBeNull();
    expect(body.brief).toMatchObject({ head_sha: 'sha-2', stale: false });
    expect(body.brief.missing.filter((m: { kind: string }) => m.kind === 'files')).toEqual([]);
    expect(llm.inputs).toHaveLength(1);
    expect(llm.inputs[0]).toContain('src/backoff.ts');
    const [stored] = await db.select().from(t.pullRequests).where(eq(t.pullRequests.id, movedId));
    expect(stored).toMatchObject({ headSha: 'sha-2', filesSha: 'sha-2' });
    const files = await db.select().from(t.prFiles).where(eq(t.prFiles.prId, movedId));
    expect(files.map((f) => f.path).sort()).toEqual(['src/backoff.ts', 'src/retry.ts']);
  });

  it('names the missing API key and keeps the previous brief', async () => {
    const withKey = await makeApp(new ScriptedLLM());
    await generate(withKey);
    const before = await settled(withKey);

    const withoutKey = await makeApp();
    await generate(withoutKey);
    const after = await settled(withoutKey);

    expect(after.error).toEqual({ code: 'missing_api_key', key: 'OPENROUTER_API_KEY' });
    expect(after.brief).toEqual(before.brief);
  });

  it('answers 404 for an unknown PR and a PR of another workspace', async () => {
    const llm = new ScriptedLLM();
    const app = await makeApp(llm);

    for (const id of [UNKNOWN_ID, foreignPrId]) {
      for (const method of ['GET', 'POST'] as const) {
        const res = await app.inject({ method, url: `/pulls/${id}/brief` });
        expect(res.statusCode, `${method} ${id}`).toBe(404);
        expect(res.json().error.code).toBe('not_found');
      }
    }
    expect(llm.models).toEqual([]);
  });
});
