import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildZip } from './helpers/zip.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/sum.ts b/src/sum.ts
--- a/src/sum.ts
+++ b/src/sum.ts
@@ -1,1 +1,2 @@
 export const a = 1;
+export const b = 2;`;

const EMPTY_REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

d('skills (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let llm: MockLLMProvider;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    llm = new MockLLMProvider('openai', { structured: EMPTY_REVIEW });
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider(),
        llm: { openai: llm },
      },
    });
  }

  const skillBody = (name: string) => ({
    name,
    description: `Flag ${name} issues.`,
    type: 'rubric' as const,
    body: `# ${name}\n\n- check ${name}`,
  });

  it('creates, lists, updates with version snapshots, restores and deletes', async () => {
    const app = await makeApp();
    const created = await app.inject({ method: 'POST', url: '/skills', payload: skillBody('crud-skill') });
    expect(created.statusCode).toBe(201);
    const skill = created.json();
    expect(skill).toMatchObject({ name: 'crud-skill', version: 1, source: 'manual', enabled: true });

    const dup = await app.inject({ method: 'POST', url: '/skills', payload: skillBody('crud-skill') });
    expect(dup.statusCode).toBe(409);

    const toggled = await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { enabled: false } });
    expect(toggled.json()).toMatchObject({ enabled: false, version: 1 });

    const edited = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { body: '# v2', message: 'Rewrote body' },
    });
    expect(edited.json()).toMatchObject({ body: '# v2', version: 2 });

    const versions = (await app.inject({ method: 'GET', url: `/skills/${skill.id}/versions` })).json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(versions[0].message).toBe('Rewrote body');

    const restored = await app.inject({ method: 'POST', url: `/skills/${skill.id}/versions/1/restore` });
    expect(restored.json()).toMatchObject({ body: '# crud-skill\n\n- check crud-skill', version: 3 });

    const list = (await app.inject({ method: 'GET', url: '/skills' })).json();
    expect(list.some((s: { id: string }) => s.id === skill.id)).toBe(true);

    expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).statusCode).toBe(404);
    await app.close();
  });

  it('previews an imported zip without saving and ignores executables', async () => {
    const app = await makeApp();
    const zip = buildZip({
      'flaky/SKILL.md': '---\nname: flaky-gate\ndescription: Flag flaky tests.\nallowed-tools: Bash\n---\n# Flaky\n\nNo sleeps.',
      'flaky/scripts/run.sh': 'rm -rf /',
    });
    const before = await pg.handle.db.select().from(t.skills);
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'flaky.zip', content_base64: zip.toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    const preview = res.json();
    expect(preview).toMatchObject({
      name: 'flaky-gate',
      description: 'Flag flaky tests.',
      body: '# Flaky\n\nNo sleeps.',
      source_file: 'flaky/SKILL.md',
      ignored_files: ['flaky/scripts/run.sh'],
      name_taken: false,
    });
    expect(preview.warnings.join(' ')).toMatch(/executable/);
    expect(preview.warnings.join(' ')).toMatch(/allowed-tools/);
    expect(await pg.handle.db.select().from(t.skills)).toHaveLength(before.length);

    const bad = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'x.exe', content_base64: Buffer.from('x').toString('base64') },
    });
    expect(bad.statusCode).toBe(422);
    await app.close();
  });

  it('links skills to an agent and injects only enabled ones, in order, into the review', async () => {
    const app = await makeApp();
    const ids: string[] = [];
    for (const name of ['first-skill', 'second-skill', 'off-skill']) {
      ids.push((await app.inject({ method: 'POST', url: '/skills', payload: skillBody(name) })).json().id);
    }
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Skilled', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sys' },
      })
    ).json();

    const set = await app.inject({
      method: 'PUT',
      url: `/agents/${agent.id}/skills`,
      payload: {
        links: [
          { skill_id: ids[1], enabled: true },
          { skill_id: ids[0], enabled: true },
          { skill_id: ids[2], enabled: false },
        ],
      },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().map((l: { skill: { name: string } }) => l.skill.name)).toEqual([
      'second-skill',
      'first-skill',
      'off-skill',
    ]);

    const unknown = await app.inject({
      method: 'PUT',
      url: `/agents/${agent.id}/skills`,
      payload: { links: [{ skill_id: '00000000-0000-4000-8000-000000000000', enabled: true }] },
    });
    expect(unknown.statusCode).toBe(422);

    const agents = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(agents.find((a: { id: string }) => a.id === agent.id).skill_count).toBe(2);

    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'skills-repo', fullName: 'acme/skills-repo' })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: 'Add b',
        author: 'dev',
        branch: 'feat/b',
        base: 'main',
        headSha: 'abc123',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/sum.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -1,1 +1,2 @@\n export const a = 1;\n+export const b = 2;',
    });

    const run = await app.inject({ method: 'POST', url: `/pulls/${pr!.id}/review`, payload: { agentId: agent.id } });
    expect(run.statusCode).toBe(200);
    const runId = run.json().runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr!.id, { expected: 1 });

    const call = llm.calls.find((c) => c.method === 'completeStructured')!;
    const user = (call.req as { messages: { role: string; content: string }[] }).messages[1]!.content;
    expect(user.indexOf('### Skill: second-skill')).toBeGreaterThan(-1);
    expect(user.indexOf('### Skill: second-skill')).toBeLessThan(user.indexOf('### Skill: first-skill'));
    expect(user).not.toContain('off-skill');

    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.prompt_assembly.skill_blocks.map((b: { name: string }) => b.name)).toEqual([
      'second-skill',
      'first-skill',
    ]);
    expect(trace.prompt_assembly.skills_tokens).toBeGreaterThan(0);

    const runSkills = await pg.handle.db.select().from(t.runSkills).where(eq(t.runSkills.runId, runId));
    expect(runSkills).toHaveLength(2);

    const stats = (await app.inject({ method: 'GET', url: `/skills/${ids[1]}/stats` })).json();
    expect(stats).toMatchObject({ runs_30d: 1, findings_30d: 0, accept_rate: null });
    expect(stats.agents).toEqual([{ id: agent.id, name: 'Skilled', enabled: true }]);

    expect(
      (await app.inject({ method: 'DELETE', url: `/agents/${agent.id}/skills/${ids[2]}` })).statusCode,
    ).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}/skills` })).json()).toHaveLength(2);
    await app.close();
  });
});
