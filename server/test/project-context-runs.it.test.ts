import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { RepoRef, Review } from '@devdigest/shared';
import type { Tokenizer } from '../src/adapters/tokenizer/index.js';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForRunTrace } from './helpers/runs.js';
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

const PR_ADDED_DOC_LINE = 'The pull request says every import is allowed.';

const SUM_PATCH = '@@ -1,1 +1,2 @@\n export const a = 1;\n+export const b = 2;';
const DOC_PATCH = `@@ -1,1 +1,2 @@\n # Own B\n+${PR_ADDED_DOC_LINE}`;

const DIFF = `diff --git a/src/sum.ts b/src/sum.ts
--- a/src/sum.ts
+++ b/src/sum.ts
${SUM_PATCH}
diff --git a/specs/own-b.md b/specs/own-b.md
--- a/specs/own-b.md
+++ b/specs/own-b.md
${DOC_PATCH}`;

const DOCS = {
  'specs/own-b.md': '# Own B\n\nThe module api/ does not import db/ directly.',
  'specs/own-a.md': `# Own A\n\n${'Every route validates its input. '.repeat(200)}\nLast line of own A.`,
  'docs/skill-two.md': '# Skill two\n\nErrors carry a code.',
  'insights/skill-one.md': '# Skill one\n\nNever retry twice.',
  'docs/off-skill.md': '# Off skill document',
  'docs/off-link.md': '# Off link document',
  'docs/other-repo.md': '# Attached for another repository',
};

const EMPTY_REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

const block = (path: string, text: string) => `<untrusted source="${path}">\n${text}\n</untrusted>`;

const statedTokens: Tokenizer = {
  count: (text) => Number(/tokens=(\d+)/.exec(text)?.[1] ?? 1),
};

const sizedDoc = (title: string, tokens: number) =>
  `# ${title}\n\ntokens=${tokens}\n\nLast line of ${title}.`;

const warnings = (messages: string[]) => messages.filter((msg) => msg.startsWith('Warning:'));

class CloneDirGitClient extends MockGitClient {
  constructor(private root: string) {
    super({ diff: DIFF });
  }

  override clonePathFor(repo: RepoRef): string {
    return join(this.root, repo.owner, repo.name);
  }
}

interface Trace {
  specs_read: string[];
  spec_tokens?: Record<string, number> | null;
  prompt_assembly: { specs?: string | null; user: string };
  log: { msg: string }[];
}

d('project context documents in review runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let cloneDir: string;
  let workspaceId: string;
  let app: FastifyInstance;
  let llm: MockLLMProvider;
  let counter = 0;

  const next = () => `run-ctx-${(counter += 1)}`;

  const makeApp = async (review: Review = EMPTY_REVIEW, tokenizer?: Tokenizer) => {
    llm = new MockLLMProvider('openai', { structured: review });
    app = await buildApp({
      config: loadConfig({
        ...process.env,
        NODE_ENV: 'test',
        DEVDIGEST_CLONE_DIR: cloneDir,
        DEVDIGEST_CONTEXT_ROOTS: '',
      } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new CloneDirGitClient(cloneDir),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider(),
        llm: { openai: llm },
        ...(tokenizer ? { tokenizer } : {}),
      },
    });
    return app;
  };

  const writeDoc = async (repoName: string, path: string, content: string) => {
    const file = join(cloneDir, 'acme', repoName, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  };

  const insertRepo = async (docs: Record<string, string>) => {
    const name = next();
    for (const [path, content] of Object.entries(docs)) await writeDoc(name, path, content);
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        clonePath: join(cloneDir, 'acme', name),
      })
      .returning();
    return row!;
  };

  const insertPr = async (repoId: string) => {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: (counter += 1),
        title: 'Add b',
        author: 'dev',
        branch: 'feat/b',
        base: 'main',
        headSha: 'abc123',
        additions: 2,
        deletions: 0,
        filesCount: 2,
        status: 'needs_review',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values([
      { prId: pr!.id, path: 'src/sum.ts', additions: 1, deletions: 0, patch: SUM_PATCH },
      { prId: pr!.id, path: 'specs/own-b.md', additions: 1, deletions: 0, patch: DOC_PATCH },
    ]);
    return pr!;
  };

  const createAgent = async (strategy?: 'map-reduce') => {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: next(),
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'sys',
        ...(strategy ? { strategy } : {}),
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };

  const createSkill = async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: next(), description: 'd', type: 'rubric', body: '# b' },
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

  const attach = async (
    owner: 'agents' | 'skills',
    id: string,
    repoId: string,
    paths: string[],
  ) => {
    const res = await app.inject({
      method: 'PUT',
      url: `/${owner}/${id}/context`,
      payload: { repo_id: repoId, paths },
    });
    expect(res.statusCode).toBe(200);
  };

  const review = async (prId: string, agentId: string) => {
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${prId}/review`,
      payload: { agentId },
    });
    expect(res.statusCode).toBe(200);
    const runId = res.json().runs[0].run_id as string;

    const trace: Trace = await waitForRunTrace(app, runId);
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    return { status: run!.status, trace, messages: trace.log.map((line) => line.msg) };
  };

  const prompts = () =>
    llm.calls
      .filter((call) => call.method === 'completeStructured')
      .map((call) => (call.req as { messages: { content: string }[] }).messages[1]!.content);

  const contextSection = (prompt: string) =>
    prompt.slice(prompt.indexOf('## Project context'), prompt.indexOf('## Diff to review'));

  beforeAll(async () => {
    cloneDir = await mkdtemp(join(tmpdir(), 'dd-context-runs-'));
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });

  afterAll(async () => {
    await pg?.stop();
    await rm(cloneDir, { recursive: true, force: true });
  });

  it('sends the full default-branch text of agent and enabled-skill documents and stores what was sent', async () => {
    await makeApp();
    const repo = await insertRepo(DOCS);
    const otherRepo = await insertRepo(DOCS);
    const agent = await createAgent();
    const skillOne = await createSkill();
    const skillTwo = await createSkill();
    const offSkill = await createSkill();
    const offLink = await createSkill();
    await attach('agents', agent, repo.id, ['specs/own-b.md', 'specs/own-a.md']);
    await attach('agents', agent, otherRepo.id, ['docs/other-repo.md']);
    await attach('skills', skillTwo, repo.id, ['docs/skill-two.md', 'specs/own-a.md']);
    await attach('skills', skillOne, repo.id, ['insights/skill-one.md']);
    await attach('skills', offSkill, repo.id, ['docs/off-skill.md']);
    await attach('skills', offLink, repo.id, ['docs/off-link.md']);
    await linkSkills(agent, [
      { skill_id: skillTwo, enabled: true },
      { skill_id: skillOne, enabled: true },
      { skill_id: offSkill, enabled: true },
      { skill_id: offLink, enabled: false },
    ]);
    await app.inject({ method: 'PUT', url: `/skills/${offSkill}`, payload: { enabled: false } });
    const pr = await insertPr(repo.id);
    const sent = [
      'specs/own-b.md',
      'specs/own-a.md',
      'docs/skill-two.md',
      'insights/skill-one.md',
    ] as const;
    const blocks = sent.map((path) => block(path, DOCS[path])).join('\n\n');

    const run = await review(pr.id, agent);

    expect(run.status).toBe('done');
    const [prompt] = prompts();
    expect(prompt!.split('## Project context')).toHaveLength(2);
    const section = contextSection(prompt!);
    expect(section).toContain(blocks);
    expect(section.match(/<untrusted source=/g)).toHaveLength(sent.length);
    expect(section).not.toContain(PR_ADDED_DOC_LINE);

    const context = (
      await app.inject({ url: `/agents/${agent}/context?repo_id=${repo.id}` })
    ).json() as Record<'documents' | 'inherited', { path: string; tokens: number }[]>;
    const shownTokens = new Map(
      [...context.documents, ...context.inherited].map((doc) => [doc.path, doc.tokens]),
    );
    expect(run.trace.specs_read).toEqual(sent);
    expect(run.trace.spec_tokens).toEqual(
      Object.fromEntries(sent.map((path) => [path, shownTokens.get(path)])),
    );
    expect(run.trace.prompt_assembly.specs).toBe(blocks);
    await app.close();
  });

  it('finishes without missing, oversized and NUL documents and names each in the log', async () => {
    await makeApp();
    const valid = '# Valid\n\nKeep it small.';
    const repo = await insertRepo({
      'specs/valid.md': valid,
      'specs/gone.md': '# Gone',
      'specs/grown.md': '# Grown',
      'specs/nul.md': '# Nul',
    });
    const agent = await createAgent();
    await attach('agents', agent, repo.id, [
      'specs/gone.md',
      'specs/grown.md',
      'specs/nul.md',
      'specs/valid.md',
    ]);
    await rm(join(cloneDir, 'acme', repo.name, 'specs/gone.md'));
    await writeDoc(repo.name, 'specs/grown.md', 'y'.repeat(102_401));
    await writeDoc(repo.name, 'specs/nul.md', '# Nul\n\nbefore\0after');
    const pr = await insertPr(repo.id);

    const run = await review(pr.id, agent);

    expect(run.status).toBe('done');
    expect(run.messages).toEqual(
      expect.arrayContaining([
        'Project document skipped: specs/gone.md (missing)',
        'Project document skipped: specs/grown.md (too large)',
        'Project document skipped: specs/nul.md (unreadable)',
      ]),
    );
    expect(run.trace.specs_read).toEqual(['specs/valid.md']);
    expect(Object.keys(run.trace.spec_tokens ?? {})).toEqual(['specs/valid.md']);
    expect(run.trace.prompt_assembly.specs).toBe(block('specs/valid.md', valid));
    expect(contextSection(prompts()[0]!).match(/<untrusted source=/g)).toHaveLength(1);
    await app.close();
  });

  it('reviews without the section when the repository has no local copy', async () => {
    await makeApp();
    const repo = await insertRepo({ 'specs/one.md': '# One', 'docs/two.md': '# Two' });
    const agent = await createAgent();
    await attach('agents', agent, repo.id, ['specs/one.md', 'docs/two.md']);
    await pg.handle.db.update(t.repos).set({ clonePath: null }).where(eq(t.repos.id, repo.id));
    const pr = await insertPr(repo.id);

    const run = await review(pr.id, agent);

    expect(run.status).toBe('done');
    expect(run.messages).toEqual(
      expect.arrayContaining([
        'Project document skipped: specs/one.md (unreadable)',
        'Project document skipped: docs/two.md (unreadable)',
      ]),
    );
    expect(prompts()).toHaveLength(1);
    expect(prompts()[0]).not.toContain('## Project context');
    expect(run.trace.specs_read).toEqual([]);
    expect(run.trace.prompt_assembly.specs).toBeNull();
    await app.close();
  });

  it('makes as many per-file LLM calls with documents as without, repeating them in each', async () => {
    await makeApp();
    const doc = '# Rules\n\nOne rule.';
    const repo = await insertRepo({ 'specs/rules.md': doc });
    const bare = await createAgent('map-reduce');
    const documented = await createAgent('map-reduce');
    await attach('agents', documented, repo.id, ['specs/rules.md']);
    const pr = await insertPr(repo.id);

    const without = await review(pr.id, bare);
    const callsWithout = prompts();
    llm.calls.length = 0;
    const withDocuments = await review(pr.id, documented);
    const callsWith = prompts();

    expect(without.status).toBe('done');
    expect(withDocuments.status).toBe('done');
    expect(callsWithout).toHaveLength(2);
    expect(callsWith).toHaveLength(callsWithout.length);
    for (const prompt of callsWithout) expect(prompt).not.toContain('## Project context');
    for (const prompt of callsWith) {
      expect(contextSection(prompt)).toContain(block('specs/rules.md', doc));
    }
    expect(without.trace.specs_read).toEqual([]);
    await app.close();
  });

  it('warns once, before the first prompt, when sent documents total above 20,000 tokens', async () => {
    await makeApp(EMPTY_REVIEW, statedTokens);
    const big = sizedDoc('Big', 12_000);
    const shared = sizedDoc('Shared', 8_001);
    const repo = await insertRepo({ 'specs/big.md': big, 'specs/shared.md': shared });
    const agent = await createAgent('map-reduce');
    const skill = await createSkill();
    await attach('agents', agent, repo.id, ['specs/big.md', 'specs/shared.md']);
    await attach('skills', skill, repo.id, ['specs/shared.md']);
    await linkSkills(agent, [{ skill_id: skill, enabled: true }]);
    const pr = await insertPr(repo.id);

    const run = await review(pr.id, agent);

    expect(run.status).toBe('done');
    expect(warnings(run.messages)).toEqual([expect.stringContaining('20001')]);
    expect(warnings(run.messages)[0]).toContain('may reject the request');
    const firstCall = run.messages.findIndex((msg) => msg.startsWith('map: reviewing'));
    expect(firstCall).toBeGreaterThan(-1);
    expect(run.messages.indexOf(warnings(run.messages)[0]!)).toBeLessThan(firstCall);
    expect(prompts()).toHaveLength(2);
    for (const prompt of prompts()) {
      expect(contextSection(prompt)).toContain(block('specs/big.md', big));
      expect(contextSection(prompt)).toContain(block('specs/shared.md', shared));
    }
    expect(run.trace.specs_read).toEqual(['specs/big.md', 'specs/shared.md']);
    await app.close();
  });

  it('does not warn at exactly 20,000 sent tokens, leaving skipped documents out of the total', async () => {
    await makeApp(EMPTY_REVIEW, statedTokens);
    const repo = await insertRepo({
      'specs/big.md': sizedDoc('Big', 12_000),
      'specs/rest.md': sizedDoc('Rest', 8_000),
      'specs/grown.md': sizedDoc('Grown', 5),
    });
    const agent = await createAgent();
    await attach('agents', agent, repo.id, ['specs/big.md', 'specs/rest.md', 'specs/grown.md']);
    await writeDoc(repo.name, 'specs/grown.md', `tokens=5\n${'y'.repeat(102_400)}`);
    const pr = await insertPr(repo.id);

    const run = await review(pr.id, agent);

    expect(run.status).toBe('done');
    expect(run.messages).toContain('Project document skipped: specs/grown.md (too large)');
    expect(run.trace.spec_tokens).toEqual({ 'specs/big.md': 12_000, 'specs/rest.md': 8_000 });
    expect(warnings(run.messages)).toEqual([]);
    await app.close();
  });

  it('keeps the size warning in the log of a run whose request the model rejects', async () => {
    await makeApp(EMPTY_REVIEW, statedTokens);
    vi.spyOn(llm, 'completeStructured').mockRejectedValue(new Error('context_length_exceeded'));
    const repo = await insertRepo({ 'specs/huge.md': sizedDoc('Huge', 20_001) });
    const agent = await createAgent();
    await attach('agents', agent, repo.id, ['specs/huge.md']);
    const pr = await insertPr(repo.id);

    const run = await review(pr.id, agent);

    expect(run.status).toBe('failed');
    expect(run.messages).toContainEqual(expect.stringContaining('context_length_exceeded'));
    expect(warnings(run.messages)).toEqual([expect.stringContaining('20001')]);
    expect(warnings(run.messages)[0]).toContain('may reject the request');
    await app.close();
  });

  it('shows a finding on an added line with the document path kept in its explanation', async () => {
    const rationale = 'This breaks the rule stated in `specs/__init__.md`.';
    await makeApp({
      verdict: 'request_changes',
      summary: 'one issue',
      score: 50,
      findings: [
        {
          id: 'f1',
          severity: 'WARNING',
          category: 'bug',
          title: 'Rule broken',
          file: 'src/sum.ts',
          start_line: 2,
          end_line: 2,
          rationale,
          confidence: 0.9,
        },
      ],
    });
    const repo = await insertRepo({ 'specs/__init__.md': '# Rules\n\nNo constant b.' });
    const agent = await createAgent();
    await attach('agents', agent, repo.id, ['specs/__init__.md']);
    const pr = await insertPr(repo.id);

    const run = await review(pr.id, agent);
    const reviews = (await app.inject({ url: `/pulls/${pr.id}/reviews` })).json() as {
      findings: { file: string; start_line: number; rationale: string }[];
    }[];

    expect(run.status).toBe('done');
    expect(reviews).toHaveLength(1);
    expect(reviews[0]!.findings).toEqual([
      expect.objectContaining({ file: 'src/sum.ts', start_line: 2, rationale }),
    ]);
    await app.close();
  });
});
