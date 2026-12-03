import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { and, eq } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * A unified diff touching src/config.ts (line 11 added) so grounding can keep a
 * finding on line 11 and drop one on line 999 / a non-existent file.
 */
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** A Review fixture: one valid finding (line 11), one hallucinated (line 999). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

class GatedLLMProvider extends MockLLMProvider {
  private release!: () => void;
  private gate = new Promise<void>((resolve) => {
    this.release = resolve;
  });

  open() {
    this.release();
  }

  override async completeStructured<T>(
    ...args: Parameters<MockLLMProvider['completeStructured']>
  ): ReturnType<MockLLMProvider['completeStructured']> {
    await this.gate;
    return super.completeStructured<T>(...(args as Parameters<MockLLMProvider['completeStructured']>));
  }
}

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `payments-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting. Closes #471.',
    })
    .returning();
  // persist the patch so the reviewer can reconstruct a diff (MockGit also returns one)
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('A2 reviews + agents (Testcontainers pg)', () => {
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

  function appWith(
    structured: unknown,
    provider: 'openai' | 'anthropic' = 'openai',
    intentLlm?: MockLLMProvider,
  ) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider(),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured }),
          ...(intentLlm ? { openrouter: intentLlm } : {}),
        },
      },
    });
  }

  it('agents CRUD', async () => {
    const app = await appWith(REVIEW_FIXTURE);

    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: 'Test Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'You are a reviewer.',
      },
    });
    expect(created.statusCode).toBe(201);
    const agent = created.json();
    expect(agent.version).toBe(1);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(list.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    // a config change bumps version
    const updated = (
      await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'Updated prompt.' },
      })
    ).json();
    expect(updated.version).toBe(2);

    await app.close();
  });

  it('runs a review: map-reduce + grounding drops the hallucinated finding, keeps the valid one', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Sec', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs).toHaveLength(1);

    // runReview is fire-and-forget: wait for the background run, then read the
    // persisted reviews (the POST returns runIds, not the reviews themselves).
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews).toHaveLength(1);

    const review = reviews[0];
    expect(review.verdict).toBe('request_changes');
    // Score is derived from the GROUNDED findings, not the model's self-reported
    // 42: grounding keeps one CRITICAL (line 11) ⇒ 100 − 35 = 65.
    expect(review.score).toBe(65);
    // grounding kept only the valid finding (line 11), dropped the line-999 one
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0].file).toBe('src/config.ts');
    expect(review.findings[0].start_line).toBe(11);

    // a run_traces document was written (single doc)
    const runId = body.runs[0].run_id;
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.config.model).toBe('gpt-4.1');
    expect(trace.stats.grounding).toBe('1/2 passed');
    expect(trace.log.length).toBeGreaterThan(0);

    // agent_runs row populated for A5 to aggregate
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.status).toBe('done');
    expect(run!.findingsCount).toBe(1);
    expect(run!.grounding).toBe('1/2 passed');
    expect(run!.costUsd).toBeGreaterThan(0);
    expect(trace.stats.cost_usd).toBe(run!.costUsd);

    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    expect(runs[0].cost_usd).toBe(run!.costUsd);

    const [unreviewed] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: pr.repoId,
        number: 483,
        title: 'Never reviewed',
        author: 'marisa.koch',
        branch: 'feat/other',
        base: 'main',
        headSha: 'e5f6a7b8',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();

    const pulls = (await app.inject({ method: 'GET', url: `/repos/${pr.repoId}/pulls` })).json();
    const listed = pulls.find((p: { id: string }) => p.id === pr.id);
    expect(listed.cost_usd).toBe(run!.costUsd);
    const kept = review.findings[0];
    expect(listed.findings).toEqual([
      {
        id: kept.id,
        severity: kept.severity,
        category: kept.category,
        title: kept.title,
        file: 'src/config.ts',
        start_line: 11,
        end_line: kept.end_line,
        confidence: kept.confidence,
        rationale: kept.rationale,
      },
    ]);
    expect(pulls.find((p: { id: string }) => p.id === unreviewed!.id).findings).toBeNull();

    await app.close();
  });

  it('derives intent before the review, filters out-of-scope findings keeping one CRITICAL, and maps scope', async () => {
    const outOfScope = (id: string, severity: 'CRITICAL' | 'WARNING', category: 'security' | 'style') => ({
      id,
      severity,
      category,
      title: `Out of scope ${id}`,
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'Unrelated to the stated change.',
      confidence: 0.9,
      kind: 'finding' as const,
      scope: 'out' as const,
    });
    const scoped: Review = {
      ...REVIEW_FIXTURE,
      findings: [
        { ...outOfScope('o-crit', 'CRITICAL', 'security') },
        { ...outOfScope('o-style', 'WARNING', 'style') },
        { ...REVIEW_FIXTURE.findings[0]!, id: 'in-1', severity: 'WARNING', category: 'bug', scope: 'in' },
      ],
    };
    const intentLlm = new MockLLMProvider('openai', {
      structuredBySchema: {
        IntentClassification: {
          summary: 'Add rate limiting',
          in_scope: ['rate limiter'],
          out_of_scope: ['config cleanup'],
        },
      },
    });
    const app = await appWith(scoped, 'openai', intentLlm);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ScopeAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();

    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const stored = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/intent` })).json();
    expect(stored.intent).toMatchObject({ summary: 'Add rate limiting', head_sha: 'a1b2c3d4', stale: false });

    const reviews = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })).json();
    const findings = reviews[0].findings as { title: string; scope: string | null }[];
    expect(findings.map((f) => f.title).sort()).toEqual(
      ['Hardcoded Stripe secret key', 'Out of scope o-crit'].sort(),
    );
    expect(findings.find((f) => f.title === 'Out of scope o-crit')!.scope).toBe('out');
    expect(findings.find((f) => f.title === 'Hardcoded Stripe secret key')!.scope).toBe('in');

    const runId = (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id)))[0]!.id;
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.prompt_assembly.intent).toContain('Add rate limiting');
    expect(trace.log.some((e: { msg: string }) => e.msg.includes('Scope filter dropped 1'))).toBe(true);

    await app.close();
  });

  it('dual-provider structured output: anthropic provider returns the same Review shape', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'anthropic');
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Claude Rev', provider: 'anthropic', model: 'claude-x', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].model).toBe('claude-x');
    await app.close();
  });

  it('finding actions: accept, dismiss', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ActAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    const findingId = reviews[0].findings[0].id;

    const accepted = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` })
    ).json();
    expect(accepted.finding.accepted_at).not.toBeNull();

    const dismissed = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })
    ).json();
    expect(dismissed.finding.dismissed_at).not.toBeNull();
    expect(dismissed.finding.accepted_at).toBeNull();

    await app.close();
  });

  it('SSE: /runs/:id/events streams events and completes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'SseAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    // The run is synchronous; events are buffered on the bus. Subscribing after
    // the run still replays the buffer (replay-first semantics), then completes.
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = body.runs[0].run_id;

    const sse = await app.inject({ method: 'GET', url: `/runs/${runId}/events` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    // The replay buffer should contain our log lines as SSE `data:` frames.
    expect(sse.payload).toContain('Starting review');
    expect(sse.payload).toContain('Citation grounding');
    await app.close();
  });

  it('run all enabled agents reviews with each enabled agent', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    // seed has 2 enabled agents; we may have created more above in this PR's ws.
    expect(body.runs.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });

  async function createAgent(app: Awaited<ReturnType<typeof appWith>>, name: string) {
    return (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json() as { id: string };
  }

  async function insertRunningRun(prId: string, agentId: string) {
    const [row] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, agentId, prId, status: 'running', source: 'local' })
      .returning();
    return row!;
  }

  it('GET /runs/:id returns the done run with the same review as /pulls/:id/reviews', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await createAgent(app, 'RunDetailAgent');
    const started = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = started.runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const res = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(res.statusCode).toBe(200);
    const detail = res.json();
    expect(detail).toMatchObject({
      run_id: runId,
      pr_id: pr.id,
      agent_id: agent.id,
      agent_name: 'RunDetailAgent',
      status: 'done',
      error: null,
    });
    expect(detail.review.verdict).toBe('request_changes');

    const reviews = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })).json();
    expect(detail.review.findings).toEqual(reviews[0].findings);
    await app.close();
  });

  it('GET /runs/:id returns review null while running, 404 for unknown and 422 for a bad id', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await createAgent(app, 'RunningDetailAgent');
    const run = await insertRunningRun(pr.id, agent.id);

    const running = (await app.inject({ method: 'GET', url: `/runs/${run.id}` })).json();
    expect(running.status).toBe('running');
    expect(running.review).toBeNull();

    const missing = await app.inject({
      method: 'GET',
      url: '/runs/00000000-0000-4000-8000-000000000000',
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('not_found');

    const bad = await app.inject({ method: 'GET', url: '/runs/not-a-uuid' });
    expect(bad.statusCode).toBe(422);
    await app.close();
  });

  it('POST /pulls/:id/review reuses a running run and starts a new one once none is active', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await createAgent(app, 'ReuseAgent');
    const active = await insertRunningRun(pr.id, agent.id);

    const reused = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    expect(reused.runs).toEqual([
      { run_id: active.id, agent_id: agent.id, agent_name: 'ReuseAgent', reused: true },
    ]);
    const afterReuse = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(afterReuse).toHaveLength(1);

    await pg.handle.db
      .update(t.agentRuns)
      .set({ status: 'done' })
      .where(eq(t.agentRuns.id, active.id));

    const fresh = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    expect(fresh.runs).toHaveLength(1);
    expect(fresh.runs[0].reused).toBe(false);
    expect(fresh.runs[0].run_id).not.toBe(active.id);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });
    await app.close();
  });

  it('all:true reuses the active agent and starts the idle ones', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const enabled = (
      (await app.inject({ method: 'GET', url: '/agents' })).json() as { id: string; enabled: boolean }[]
    ).filter((a) => a.enabled);
    expect(enabled.length).toBeGreaterThanOrEqual(2);
    const busy = enabled[0]!;
    const active = await insertRunningRun(pr.id, busy.id);

    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    const runs = body.runs as { run_id: string; agent_id: string; reused: boolean }[];
    expect(runs).toHaveLength(enabled.length);
    expect(runs.filter((r) => r.reused)).toEqual([
      expect.objectContaining({ run_id: active.id, agent_id: busy.id, reused: true }),
    ]);
    expect(runs.filter((r) => !r.reused)).toHaveLength(enabled.length - 1);

    await waitForPrRuns(pg.handle.db, pr.id, { expected: enabled.length - 1 });
    await pg.handle.db.update(t.agentRuns).set({ status: 'done' }).where(eq(t.agentRuns.id, active.id));
    await app.close();
  });

  it('two concurrent POSTs for the same PR and agent share one run', async () => {
    const llm = new GatedLLMProvider('openai', { structured: REVIEW_FIXTURE });
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider(),
        llm: { openai: llm },
      },
    });
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await createAgent(app, 'ConcurrentAgent');

    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } }),
      app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } }),
    ]);
    const first = a.json().runs[0];
    const second = b.json().runs[0];
    expect(first.run_id).toBe(second.run_id);
    expect([first.reused, second.reused].sort()).toEqual([false, true]);

    const rows = await pg.handle.db
      .select()
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.prId, pr.id), eq(t.agentRuns.agentId, agent.id)));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('running');

    llm.open();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    await app.close();
  });
});
