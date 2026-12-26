import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockSecretsProvider } from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const DOCS: Record<string, string> = {
  'specs/alpha.md': '# Alpha\n\nAlpha rules.',
  'docs/specs/api.md': '# API\n\nEvery route returns JSON.',
  'docs/guide.md': '# Guide',
  'insights/incident.md': '# Incident\n\nNever retry twice.',
  'adr/decision.md': '# Decision',
  'docs/big.md': 'x'.repeat(102_401),
  'README.md': '# outside every root',
};

d('project context (Testcontainers pg)', () => {
  let pg: PgFixture;
  let cloneDir: string;
  let app: FastifyInstance;
  let workspaceId: string;
  let counter = 0;

  const makeApp = (roots = '') =>
    buildApp({
      config: loadConfig({
        ...process.env,
        NODE_ENV: 'test',
        DEVDIGEST_CLONE_DIR: cloneDir,
        DEVDIGEST_CONTEXT_ROOTS: roots,
      } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), secrets: new MockSecretsProvider() },
    });

  const next = () => `ctx-${(counter += 1)}`;

  const writeDoc = async (repoName: string, path: string, content: string) => {
    const file = join(cloneDir, 'acme', repoName, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  };

  const insertRepo = async (
    opts: { workspace?: string; cloned?: boolean; docs?: Record<string, string> } = {},
  ) => {
    const name = next();
    const cloned = opts.cloned ?? true;
    if (cloned) {
      for (const [path, content] of Object.entries(opts.docs ?? DOCS)) {
        await writeDoc(name, path, content);
      }
    }
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: opts.workspace ?? workspaceId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        clonePath: cloned ? join(cloneDir, 'acme', name) : null,
      })
      .returning();
    return row!;
  };

  const createAgent = async (enabled = true) => {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: next(), provider: 'openai', model: 'gpt-4.1', system_prompt: 'x', enabled },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };

  const createSkill = async (name = next()) => {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name, description: 'd', type: 'rubric', body: '# b' },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };

  const linkSkills = async (agentId: string, links: { skill_id: string; enabled: boolean }[]) => {
    const res = await app.inject({
      method: 'PUT',
      url: `/agents/${agentId}/skills`,
      payload: { links },
    });
    expect(res.statusCode).toBe(200);
  };

  const put = (owner: 'agents' | 'skills', id: string, repoId: string, paths: string[]) =>
    app.inject({
      method: 'PUT',
      url: `/${owner}/${id}/context`,
      payload: { repo_id: repoId, paths },
    });

  const get = async (owner: 'agents' | 'skills', id: string, repoId: string) => {
    const res = await app.inject({ url: `/${owner}/${id}/context?repo_id=${repoId}` });
    expect(res.statusCode).toBe(200);
    return res.json();
  };

  const paths = (documents: { path: string }[]) => documents.map((doc) => doc.path);

  beforeAll(async () => {
    cloneDir = await mkdtemp(join(tmpdir(), 'dd-context-'));
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    app = await makeApp();
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    await rm(cloneDir, { recursive: true, force: true });
  });

  it('lists the documents under the default roots with type, size and tokens', async () => {
    const repo = await insertRepo();

    const res = await app.inject({ url: `/repos/${repo.id}/context` });

    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list.search_roots).toEqual(['specs', 'docs', 'insights']);
    expect(
      Object.fromEntries(list.documents.map((doc: { path: string; type: string }) => [doc.path, doc.type])),
    ).toEqual({
      'specs/alpha.md': 'specs',
      'docs/specs/api.md': 'specs',
      'docs/guide.md': 'docs',
      'docs/big.md': 'docs',
      'insights/incident.md': 'insights',
    });
    expect(list.documents).toContainEqual({
      path: 'specs/alpha.md',
      type: 'specs',
      size: Buffer.byteLength(DOCS['specs/alpha.md']!),
      tokens: new TiktokenTokenizer().count(DOCS['specs/alpha.md']!),
      used_by_agents: 0,
    });
  });

  it('uses the configured roots instead of the defaults', async () => {
    const repo = await insertRepo();
    const custom = await makeApp('adr');

    const res = await custom.inject({ url: `/repos/${repo.id}/context` });

    expect(res.json().search_roots).toEqual(['adr']);
    expect(paths(res.json().documents)).toEqual(['adr/decision.md']);
    await custom.close();
  });

  it('returns the text of a listed document', async () => {
    const repo = await insertRepo();

    const res = await app.inject({
      url: `/repos/${repo.id}/context/document?path=${encodeURIComponent('docs/specs/api.md')}`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      path: 'docs/specs/api.md',
      type: 'specs',
      content: DOCS['docs/specs/api.md'],
      tokens: new TiktokenTokenizer().count(DOCS['docs/specs/api.md']!),
    });
  });

  it('answers 404 without content for traversal and unlisted paths', async () => {
    const repo = await insertRepo();
    await writeFile(join(cloneDir, 'acme', 'secret.md'), 'top secret');

    for (const path of ['../secret.md', 'docs/../../secret.md', 'README.md', 'docs/absent.md']) {
      const res = await app.inject({
        url: `/repos/${repo.id}/context/document?path=${encodeURIComponent(path)}`,
      });
      expect(res.statusCode, path).toBe(404);
      expect(res.json().error.code).toBe('not_found');
      expect(res.body).not.toContain('top secret');
      expect(res.body).not.toContain('outside every root');
    }
  });

  it('says a repository that is not cloned must be synced', async () => {
    const repo = await insertRepo({ cloned: false });

    const res = await app.inject({ url: `/repos/${repo.id}/context` });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.details).toEqual({ reason: 'not_cloned' });
  });

  it.each(['agents', 'skills'] as const)(
    'keeps the saved order of %s attachments separately for each repository',
    async (owner) => {
      const first = await insertRepo();
      const second = await insertRepo();
      const id = owner === 'agents' ? await createAgent() : await createSkill();
      const ordered = ['insights/incident.md', 'docs/guide.md', 'specs/alpha.md'];

      expect((await put(owner, id, first.id, ordered)).statusCode).toBe(200);
      expect((await put(owner, id, second.id, ['docs/guide.md'])).statusCode).toBe(200);

      expect(paths((await get(owner, id, first.id)).documents)).toEqual(ordered);
      expect(paths((await get(owner, id, second.id)).documents)).toEqual(['docs/guide.md']);

      const reordered = ['specs/alpha.md', 'insights/incident.md'];
      const saved = await put(owner, id, first.id, reordered);
      expect(paths(saved.json().documents)).toEqual(reordered);
      expect(paths((await get(owner, id, first.id)).documents)).toEqual(reordered);
      expect(paths((await get(owner, id, second.id)).documents)).toEqual(['docs/guide.md']);
    },
  );

  it('inherits documents only through enabled skills with enabled links, naming the skills', async () => {
    const repo = await insertRepo();
    const agent = await createAgent();
    const first = await createSkill('first-skill');
    const second = await createSkill('second-skill');
    const offSkill = await createSkill();
    const offLink = await createSkill();
    await put('skills', first, repo.id, ['specs/alpha.md', 'docs/guide.md']);
    await put('skills', second, repo.id, ['docs/guide.md']);
    await put('skills', offSkill, repo.id, ['insights/incident.md']);
    await put('skills', offLink, repo.id, ['docs/specs/api.md']);
    await put('agents', agent, repo.id, ['docs/guide.md']);
    await linkSkills(agent, [
      { skill_id: second, enabled: true },
      { skill_id: first, enabled: true },
      { skill_id: offSkill, enabled: true },
      { skill_id: offLink, enabled: false },
    ]);
    await app.inject({ method: 'PUT', url: `/skills/${offSkill}`, payload: { enabled: false } });

    const context = await get('agents', agent, repo.id);

    expect(paths(context.documents)).toEqual(['docs/guide.md']);
    const inherited = new Map(
      context.inherited.map((doc: { path: string; skills: { name: string }[] }) => [
        doc.path,
        doc.skills.map((s) => s.name),
      ]),
    );
    expect(context.inherited).toHaveLength(2);
    expect(inherited.get('docs/guide.md')).toEqual(['second-skill', 'first-skill']);
    expect(inherited.get('specs/alpha.md')).toEqual(['first-skill']);
  });

  it('takes documents by agent name and none from a disabled agent, skill or link', async () => {
    const repo = await insertRepo();
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const insertAgent = async (name: string, enabled: boolean) => {
      const res = await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'x', enabled },
      });
      expect(res.statusCode).toBe(201);
      return res.json().id as string;
    };
    const later = await insertAgent('zz-documents', true);
    const earlier = await insertAgent('aa-documents', true);
    const off = await insertAgent('mm-documents', false);
    const offSkill = await createSkill();
    const offLink = await createSkill();
    await put('agents', later, repo.id, ['docs/guide.md']);
    await put('agents', earlier, repo.id, ['specs/alpha.md']);
    await put('agents', off, repo.id, ['docs/specs/api.md']);
    await put('skills', offSkill, repo.id, ['insights/incident.md']);
    await put('skills', offLink, repo.id, ['docs/specs/api.md']);
    await linkSkills(earlier, [
      { skill_id: offSkill, enabled: true },
      { skill_id: offLink, enabled: false },
    ]);
    await app.inject({ method: 'PUT', url: `/skills/${offSkill}`, payload: { enabled: false } });

    const documents = await app.container.projectContextService.documentsForEnabledAgents(
      ws!.id,
      repo.id,
    );

    expect(documents).toEqual([
      { path: 'specs/alpha.md', content: DOCS['specs/alpha.md'] },
      { path: 'docs/guide.md', content: DOCS['docs/guide.md'] },
    ]);
  });

  it('counts each agent of the repository once, directly or through an enabled skill', async () => {
    const repo = await insertRepo();
    const other = await insertRepo();
    const both = await createAgent();
    const inheritsOnly = await createAgent();
    const disabledAgent = await createAgent(false);
    const disabledLink = await createAgent();
    const skill = await createSkill();
    const usedBy = async () => {
      const list = (await app.inject({ url: `/repos/${repo.id}/context` })).json();
      return Object.fromEntries(
        list.documents.map((doc: { path: string; used_by_agents: number }) => [
          doc.path,
          doc.used_by_agents,
        ]),
      );
    };
    const usedByInDocument = async () =>
      (await app.inject({ url: `/repos/${repo.id}/context/document?path=specs%2Falpha.md` })).json()
        .used_by_agents;

    await put('skills', skill, repo.id, ['specs/alpha.md']);
    await put('agents', both, repo.id, ['specs/alpha.md']);
    await linkSkills(both, [{ skill_id: skill, enabled: true }]);
    await linkSkills(inheritsOnly, [{ skill_id: skill, enabled: true }]);

    expect((await usedBy())['specs/alpha.md']).toBe(2);
    expect(await usedByInDocument()).toBe(2);

    await put('agents', disabledAgent, repo.id, ['specs/alpha.md']);
    await put('agents', inheritsOnly, other.id, ['docs/guide.md']);
    await linkSkills(disabledLink, [{ skill_id: skill, enabled: false }]);

    const used = await usedBy();
    expect(used['specs/alpha.md']).toBe(3);
    expect(used['docs/guide.md']).toBe(0);
    expect(await usedByInDocument()).toBe(3);

    await app.inject({ method: 'PUT', url: `/skills/${skill}`, payload: { enabled: false } });

    expect((await usedBy())['specs/alpha.md']).toBe(2);
    expect(await usedByInDocument()).toBe(2);
  });

  it('refuses a newly added unlisted or large path with 422 and keeps the saved list', async () => {
    const repo = await insertRepo();
    const agent = await createAgent();
    const skill = await createSkill();

    for (const [owner, id] of [
      ['agents', agent],
      ['skills', skill],
    ] as const) {
      await put(owner, id, repo.id, ['specs/alpha.md']);
      for (const bad of ['docs/big.md', 'README.md', 'docs/absent.md', '../secret.md']) {
        const res = await put(owner, id, repo.id, ['docs/guide.md', bad]);
        expect(res.statusCode, `${owner} ${bad}`).toBe(422);
        expect(res.json().error.code).toBe('validation_error');
      }
      expect(paths((await get(owner, id, repo.id)).documents)).toEqual(['specs/alpha.md']);
    }
  });

  it('marks attached documents that are gone or grew too large and lets them stay saved', async () => {
    const repo = await insertRepo();
    const agent = await createAgent();
    const attached = ['specs/alpha.md', 'docs/guide.md', 'insights/incident.md'];
    await put('agents', agent, repo.id, attached);
    await rm(join(cloneDir, 'acme', repo.name, 'docs/guide.md'));
    await writeDoc(repo.name, 'insights/incident.md', 'y'.repeat(102_401));

    const context = await get('agents', agent, repo.id);

    expect(context.documents.map((doc: { status: string }) => doc.status)).toEqual([
      'ok',
      'missing',
      'too_large',
    ]);
    expect(context.documents[1]).toEqual({
      path: 'docs/guide.md',
      type: null,
      tokens: 0,
      status: 'missing',
    });
    const reordered = ['insights/incident.md', 'docs/guide.md', 'specs/alpha.md'];
    const res = await put('agents', agent, repo.id, reordered);
    expect(res.statusCode).toBe(200);
    expect(paths(res.json().documents)).toEqual(reordered);
  });

  it('answers 404 for a repository, agent or skill outside the workspace on every route', async () => {
    const own = await insertRepo();
    const agent = await createAgent();
    const skill = await createSkill();
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const foreignRepo = await insertRepo({ workspace: ws!.id });
    const [foreignAgent] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId: ws!.id,
        name: 'foreign',
        provider: 'openai',
        model: 'gpt-4.1',
        systemPrompt: 'x',
      })
      .returning();
    const [foreignSkill] = await pg.handle.db
      .insert(t.skills)
      .values({
        workspaceId: ws!.id,
        name: 'foreign',
        description: 'd',
        type: 'rubric',
        source: 'manual',
        body: 'b',
      })
      .returning();

    const requests: { method: 'GET' | 'PUT' | 'POST'; url: string; payload?: object }[] = [];
    for (const repoId of [foreignRepo.id, UNKNOWN_ID]) {
      requests.push(
        { method: 'GET', url: `/repos/${repoId}/context` },
        { method: 'GET', url: `/repos/${repoId}/context/document?path=specs%2Falpha.md` },
        { method: 'GET', url: `/repos/${repoId}/index-state` },
        { method: 'POST', url: `/repos/${repoId}/resync` },
      );
      for (const [owner, id] of [
        ['agents', agent],
        ['skills', skill],
      ] as const) {
        requests.push(
          { method: 'GET', url: `/${owner}/${id}/context?repo_id=${repoId}` },
          { method: 'PUT', url: `/${owner}/${id}/context`, payload: { repo_id: repoId, paths: [] } },
        );
      }
    }
    for (const [owner, id] of [
      ['agents', foreignAgent!.id],
      ['skills', foreignSkill!.id],
    ] as const) {
      requests.push(
        { method: 'GET', url: `/${owner}/${id}/context?repo_id=${own.id}` },
        {
          method: 'PUT',
          url: `/${owner}/${id}/context`,
          payload: { repo_id: own.id, paths: ['specs/alpha.md'] },
        },
      );
    }

    for (const request of requests) {
      const res = await app.inject(request);
      const label = `${request.method} ${request.url}`;
      expect(res.statusCode, label).toBe(404);
      expect(res.json().error?.code, label).toBe('not_found');
    }
    const written = await pg.handle.db
      .select()
      .from(t.agentContext)
      .where(eq(t.agentContext.agentId, foreignAgent!.id));
    expect(written).toEqual([]);
    expect((await app.inject({ url: `/repos/${own.id}/index-state` })).statusCode).toBe(200);
  });

  it('deletes the attachments together with their agent, skill or repository', async () => {
    const repo = await insertRepo();
    const doomedRepo = await insertRepo();
    const agent = await createAgent();
    const keptAgent = await createAgent();
    const skill = await createSkill();
    const keptSkill = await createSkill();
    for (const id of [agent, keptAgent]) {
      await put('agents', id, repo.id, ['specs/alpha.md']);
      await put('agents', id, doomedRepo.id, ['specs/alpha.md']);
    }
    for (const id of [skill, keptSkill]) {
      await put('skills', id, repo.id, ['specs/alpha.md']);
      await put('skills', id, doomedRepo.id, ['specs/alpha.md']);
    }

    const rows = async () => {
      const agents = await pg.handle.db.select().from(t.agentContext);
      const skills = await pg.handle.db.select().from(t.skillContext);
      const ids = [agent, keptAgent, skill, keptSkill];
      return [
        ...agents.map((r) => ({ owner: r.agentId, repo: r.repoId })),
        ...skills.map((r) => ({ owner: r.skillId, repo: r.repoId })),
      ]
        .filter((r) => ids.includes(r.owner))
        .map((r) => `${r.owner}:${r.repo}`)
        .sort();
    };
    expect(await rows()).toHaveLength(8);

    for (const url of [`/agents/${agent}`, `/skills/${skill}`, `/repos/${doomedRepo.id}`]) {
      expect((await app.inject({ method: 'DELETE', url })).statusCode, url).toBe(200);
    }

    expect(await rows()).toEqual([`${keptAgent}:${repo.id}`, `${keptSkill}:${repo.id}`].sort());
  });
});
