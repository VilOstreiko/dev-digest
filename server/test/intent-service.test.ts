import { describe, it, expect, beforeEach } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentService } from '../src/modules/intent/service.js';
import type {
  IntentPull,
  IntentRepositoryPort,
  IntentSourcesPort,
  SourceFetchResult,
  StoredIntent,
} from '../src/modules/intent/ports.js';
import { NotFoundError } from '../src/platform/errors.js';

const WS = 'ws1';
const PR = 'pr1';

const CLASSIFICATION = { summary: 'Add retries', in_scope: ['retry loop'], out_of_scope: ['logging'] };

const diffOf = (...paths: string[]): UnifiedDiff => ({
  raw: 'SECRET-DIFF-BODY',
  files: paths.map((path) => ({
    path,
    additions: 3,
    deletions: 1,
    hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 4 } as UnifiedDiff['files'][number]['hunks'][number]],
  })),
});

class MemoryRepo implements IntentRepositoryPort {
  stored: StoredIntent | undefined;
  saves = 0;
  constructor(public pull: IntentPull) {}
  async getPull(ws: string, id: string) {
    return ws === WS && id === PR ? this.pull : undefined;
  }
  async get() {
    return this.stored;
  }
  async save(intent: StoredIntent) {
    this.stored = intent;
    this.saves += 1;
  }
}

class FakeSources implements IntentSourcesPort {
  issues: Record<number, SourceFetchResult> = {};
  issueCalls = 0;
  async getIssue(_repo: unknown, n: number): Promise<SourceFetchResult> {
    this.issueCalls += 1;
    return this.issues[n] ?? { ok: false, reason: 'not_found' };
  }
  async getFile(): Promise<SourceFetchResult> {
    return { ok: false, reason: 'not_found' };
  }
}

describe('IntentService', () => {
  let pull: IntentPull;
  let repo: MemoryRepo;
  let sources: FakeSources;
  let llm: MockLLMProvider;
  let logs: { message: string; data?: Record<string, unknown> }[];
  let service: IntentService;
  let diff: UnifiedDiff;

  const events = () => ({ info: (message: string, data?: Record<string, unknown>) => void logs.push({ message, data }) });
  const calls = () => llm.calls.filter((c) => c.method === 'completeStructured').length;

  beforeEach(() => {
    pull = {
      id: PR,
      workspaceId: WS,
      repo: { owner: 'acme', name: 'api' },
      number: 7,
      title: 'Add retries',
      body: 'Adds retry logic. Closes #12 and see https://github.com/acme/api/issues/13?token=abc',
      branch: 'feat/retries',
      headSha: 'sha1',
    };
    repo = new MemoryRepo(pull);
    sources = new FakeSources();
    sources.issues[12] = { ok: true, text: 'ISSUE-TWELVE-TEXT' };
    llm = new MockLLMProvider('openai', { structuredBySchema: { IntentClassification: CLASSIFICATION } });
    logs = [];
    diff = diffOf('src/a.ts');
    service = new IntentService(
      repo,
      sources,
      async () => diff,
      async () => ({ provider: 'openrouter', model: 'cheap', llm }),
      (text) => Math.ceil(text.length / 4),
    );
  });

  it('derives with a fetched and an unavailable source, logs no content, and rejects foreign PRs', async () => {
    const record = await service.derive(WS, PR, events());

    expect(record.summary).toBe('Add retries');
    expect(record.confidence).toBe('medium');
    expect(record.stale).toBe(false);
    expect(record.head_sha).toBe('sha1');
    expect(record.sources.find((s) => s.ref === 'acme/api#12')).toMatchObject({ status: 'fetched', reason: null });
    expect(record.sources.find((s) => s.ref === 'acme/api#13')).toMatchObject({ status: 'unavailable', reason: 'not_found' });

    const prompt = JSON.stringify(llm.calls[0]!.req);
    expect(prompt).toContain('ISSUE-TWELVE-TEXT');
    expect(prompt).toContain('acme/api#13');
    expect(prompt).not.toContain('SECRET-DIFF-BODY');

    const logged = JSON.stringify(logs);
    expect(logged).toContain('intent derived');
    expect(logged).not.toContain('Adds retry logic');
    expect(logged).not.toContain('ISSUE-TWELVE-TEXT');
    expect(logged).not.toContain('token=abc');
    expect(logged).not.toContain('SECRET-DIFF-BODY');
    const entry = logs[0]!.data!;
    expect(entry.tokens_in).toBe(100);
    const sections = entry.sections as { name: string; chars: number; tokens?: number }[];
    expect(sections.length).toBeGreaterThan(0);
    for (const s of sections) expect(s.tokens).toBeGreaterThan(0);
    expect(Object.keys(sections[0]!).sort()).toEqual(['chars', 'name', 'tokens']);
    expect(entry.sources).toEqual(
      expect.arrayContaining([{ kind: 'github_issue', url_host: 'github.com', status: 'unavailable', reason: 'not_found' }]),
    );

    await expect(service.get('other-ws', PR)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.derive(WS, 'missing')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('gives low confidence for an empty description with no sources and maps fetch errors', async () => {
    pull.body = '';
    expect((await service.derive(WS, PR)).confidence).toBe('low');

    pull.body = 'Fixes #99';
    sources.getIssue = async () => {
      throw new Error('boom');
    };
    const record = await service.derive(WS, PR);
    expect(record.sources[0]).toMatchObject({ status: 'unavailable', reason: 'fetch_failed' });
    expect(record.confidence).toBe('medium');
  });

  it('shares one in-flight derive per PR', async () => {
    const [a, b] = await Promise.all([service.derive(WS, PR), service.derive(WS, PR)]);
    expect(calls()).toBe(1);
    expect(a).toEqual(b);
    await service.derive(WS, PR);
    expect(calls()).toBe(2);
  });

  it('ensureForReview derives, reuses on the same sha, bumps the sha on the same fingerprint, re-derives on change', async () => {
    await service.ensureForReview(WS, PR, diff, events());
    expect(calls()).toBe(1);

    await service.ensureForReview(WS, PR, diff, events());
    expect(calls()).toBe(1);

    pull.headSha = 'sha2';
    const issueCallsBefore = sources.issueCalls;
    const bumped = await service.ensureForReview(WS, PR, diffOf('src/a.ts'), events());
    expect(calls()).toBe(1);
    expect(sources.issueCalls).toBe(issueCallsBefore);
    expect(repo.stored!.headSha).toBe('sha2');
    expect(bumped.stale).toBe(false);

    pull.headSha = 'sha3';
    pull.body = 'A completely different description';
    await service.ensureForReview(WS, PR, diff, events());
    expect(calls()).toBe(2);
    expect(repo.stored!.headSha).toBe('sha3');

    pull.headSha = 'sha4';
    await service.ensureForReview(WS, PR, diffOf('src/a.ts', 'src/new.ts'), events());
    expect(calls()).toBe(3);
  });

  it('get reports stale when the PR head moved', async () => {
    expect(await service.get(WS, PR)).toBeNull();
    await service.derive(WS, PR);
    pull.headSha = 'sha9';
    expect((await service.get(WS, PR))!.stale).toBe(true);
  });
});
