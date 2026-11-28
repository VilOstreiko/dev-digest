import { describe, it, expect, beforeEach } from 'vitest';
import type { ConventionCandidate, ConventionScanSummary, ConventionStatus } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ConventionsService } from '../src/modules/conventions/service.js';
import type {
  ConventionChanges,
  ConventionRepo,
  ConventionsRepositoryPort,
  ExistingRule,
  NewConvention,
  NewConventionScan,
} from '../src/modules/conventions/ports.js';

const WS = 'ws1';
const REPO: ConventionRepo = { id: 'r1', owner: 'acme', name: 'payments-api', fullName: 'acme/payments-api', cloned: true };

const FILES: Record<string, string> = {
  'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
  'src/api/users.ts': [
    'export async function load(id: string) {',
    '  const user = await db.users.find(id);',
    '  const posts = await db.posts.findMany({ userId: id });',
    '  return { user, posts };',
    '}',
  ].join('\n'),
  'src/api/orders.ts': ['export async function list() {', '  const orders = await db.orders.findMany();', '  return orders;', '}'].join('\n'),
  'src/lib/redis.ts': 'export const redis = new Redis(config.redisUrl);',
};

class InMemoryRepo implements ConventionsRepositoryPort {
  rows: ConventionCandidate[] = [];
  scans: NewConventionScan[] = [];
  private seq = 0;

  async getRepo(_ws: string, repoId: string) {
    return repoId === REPO.id ? REPO : undefined;
  }
  async list() {
    return this.rows;
  }
  async getById(_ws: string, id: string) {
    return this.rows.find((r) => r.id === id);
  }
  async existingRules(): Promise<ExistingRule[]> {
    return this.rows.map((r) => ({ id: r.id, rule: r.rule, ruleKey: (r as ConventionCandidate & { key: string }).key }));
  }
  async lastScan(): Promise<ConventionScanSummary | null> {
    return null;
  }
  async saveScan(_ws: string, repoId: string, candidates: NewConvention[], scan: NewConventionScan) {
    for (const c of candidates) {
      this.seq += 1;
      this.rows.push({
        id: `c${this.seq}`,
        repo_id: repoId,
        rule: c.rule,
        status: 'pending',
        confidence: c.confidence,
        evidence: c.evidence.map((e, i) => ({
          id: `c${this.seq}-e${i}`,
          path: e.path,
          start_line: e.startLine,
          end_line: e.endLine,
          snippet: e.snippet,
          commit_sha: scan.commitSha,
        })),
        created_at: '',
        updated_at: '',
        key: c.ruleKey,
      } as ConventionCandidate);
    }
    this.scans.push(scan);
  }
  async update(_ws: string, id: string, changes: ConventionChanges) {
    const row = this.rows.find((r) => r.id === id);
    if (!row) return undefined;
    if (changes.rule) row.rule = changes.rule;
    if (changes.status) row.status = changes.status;
    return row;
  }
  async setStatus(_ws: string, _repo: string, ids: string[], status: ConventionStatus) {
    let n = 0;
    for (const r of this.rows) if (ids.includes(r.id)) { r.status = status; n += 1; }
    return n;
  }
  async deleteEvidence(_ws: string, id: string, evidenceId: string) {
    const row = this.rows.find((r) => r.id === id)!;
    row.evidence = row.evidence.filter((e) => e.id !== evidenceId);
    return true;
  }
  async findSkillByName() {
    return undefined;
  }
}

const EXTRACTION = {
  conventions: [
    {
      rule: 'Always use async/await instead of .then() chains',
      confidence: 0.85,
      evidence: [{ path: 'src/api/users.ts', snippet: 'const user = await db.users.find(id);' }],
    },
    {
      rule: 'always use async/await instead of .then() chains.',
      confidence: 0.91,
      evidence: [
        { path: 'src/api/orders.ts', snippet: 'const orders = await db.orders.findMany();' },
        { path: 'src/api/users.ts', snippet: '  const user = await db.users.find(id);' },
      ],
    },
    {
      rule: 'Redis access goes through the src/lib/redis.ts singleton',
      confidence: 0.8,
      evidence: [{ path: 'src/lib/redis.ts', snippet: 'export const redis = new Redis(config.redisUrl);' }],
    },
    {
      rule: 'Every handler returns Result<T, ApiError>',
      confidence: 0.7,
      evidence: [{ path: 'src/api/users.ts', snippet: 'function handler(): Result<Item[], ApiError> {' }],
    },
    {
      rule: 'Never read files outside the repo',
      confidence: 0.6,
      evidence: [{ path: '../secrets.txt', snippet: 'export const redis = new Redis(config.redisUrl);' }],
    },
  ],
};

describe('ConventionsService.extract', () => {
  let repo: InMemoryRepo;
  let llm: MockLLMProvider;
  let reads: string[];
  let service: ConventionsService;

  beforeEach(() => {
    repo = new InMemoryRepo();
    llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } });
    reads = [];
    service = new ConventionsService(
      repo,
      {
        readFile: async (_r, path) => {
          reads.push(path);
          return FILES[path] ?? null;
        },
        currentHead: async () => 'deadbeef',
      },
      async () => ['src/api/users.ts', 'src/api/orders.ts', 'src/lib/redis.ts'],
      async () => ({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', llm }),
    );
  });

  it('calls the model once with code-picked files, merges duplicates and drops unverified candidates', async () => {
    const result = await service.extract(WS, REPO.id);

    const structuredCalls = llm.calls.filter((c) => c.method === 'completeStructured');
    expect(structuredCalls).toHaveLength(1);
    const prompt = JSON.stringify(structuredCalls[0]!.req);
    expect(prompt).toContain('src/api/users.ts');
    expect(prompt).toContain('tsconfig.json');

    expect(result).toEqual({
      added: 2,
      merged_duplicates: 1,
      dropped_unverified: 2,
      skipped_existing: 0,
      sample_files: 3,
    });
    expect(reads).not.toContain('../secrets.txt');

    const asyncRule = repo.rows.find((r) => r.rule.startsWith('Always use async'))!;
    expect(asyncRule.confidence).toBe(0.91);
    expect(asyncRule.evidence.map((e) => [e.path, e.start_line, e.end_line, e.commit_sha])).toEqual([
      ['src/api/users.ts', 2, 2, 'deadbeef'],
      ['src/api/orders.ts', 2, 2, 'deadbeef'],
    ]);
    expect(repo.rows.some((r) => r.rule.includes('Result<T'))).toBe(false);
    expect(repo.scans[0]).toMatchObject({ provider: 'openrouter', added: 2, merged: 1, dropped: 2 });
  });

  it('does not duplicate existing rules on re-scan, whatever their status', async () => {
    await service.extract(WS, REPO.id);
    await service.setStatus(WS, REPO.id, [repo.rows[0]!.id], 'accepted');
    await service.update(WS, repo.rows[1]!.id, { status: 'rejected' });

    const again = await service.extract(WS, REPO.id);

    expect(again.added).toBe(0);
    expect(again.skipped_existing).toBe(2);
    expect(repo.rows).toHaveLength(2);
    const lastPrompt = JSON.stringify(llm.calls.at(-1)!.req);
    expect(lastPrompt).toContain('Already known');
    expect(lastPrompt).toContain('Redis access goes through');
  });

  it('does not bring back the original wording of a rule the user edited', async () => {
    await service.extract(WS, REPO.id);
    await service.update(WS, repo.rows[0]!.id, { rule: 'Prefer async/await everywhere' });

    const again = await service.extract(WS, REPO.id);

    expect(again).toMatchObject({ added: 0, skipped_existing: 2 });
    expect(repo.rows).toHaveLength(2);
  });

  it('rejects a repository that is not cloned or has no samples', async () => {
    const uncloned = new InMemoryRepo();
    uncloned.getRepo = async () => ({ ...REPO, cloned: false });
    const notCloned = new ConventionsService(
      uncloned,
      { readFile: async () => null, currentHead: async () => 'x' },
      async () => ['a.ts'],
      async () => ({ provider: 'openrouter', model: 'm', llm }),
    );
    await expect(notCloned.extract(WS, REPO.id)).rejects.toMatchObject({ statusCode: 422 });

    const noSamples = new ConventionsService(
      repo,
      { readFile: async () => null, currentHead: async () => 'x' },
      async () => [],
      async () => ({ provider: 'openrouter', model: 'm', llm }),
    );
    await expect(noSamples.extract(WS, REPO.id)).rejects.toMatchObject({ statusCode: 422 });
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(0);
  });

  it('returns 409 while an extraction for the same repo is running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = new ConventionsService(
      repo,
      { readFile: async (_r, p) => FILES[p] ?? null, currentHead: async () => 'x' },
      async () => {
        await gate;
        return ['src/lib/redis.ts'];
      },
      async () => ({ provider: 'openrouter', model: 'm', llm }),
    );
    const first = slow.extract(WS, REPO.id);
    await expect(slow.extract(WS, REPO.id)).rejects.toMatchObject({ statusCode: 409 });
    release();
    await first;
  });
});

describe('ConventionsService edits and skill draft', () => {
  let repo: InMemoryRepo;
  let service: ConventionsService;

  beforeEach(async () => {
    repo = new InMemoryRepo();
    const llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } });
    service = new ConventionsService(
      repo,
      { readFile: async (_r, p) => FILES[p] ?? null, currentHead: async () => 'deadbeef' },
      async () => ['src/api/users.ts', 'src/api/orders.ts', 'src/lib/redis.ts'],
      async () => ({ provider: 'openrouter', model: 'm', llm }),
    );
    await service.extract(WS, REPO.id);
  });

  it('edits the rule and refuses a rule that clashes with another candidate', async () => {
    const [a, b] = repo.rows;
    const edited = await service.update(WS, a!.id, { rule: 'Prefer async/await everywhere' });
    expect(edited.rule).toBe('Prefer async/await everywhere');
    await expect(service.update(WS, b!.id, { rule: 'prefer ASYNC await everywhere!' })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('keeps at least one piece of evidence', async () => {
    const redis = repo.rows.find((r) => r.evidence.length === 1)!;
    await expect(service.deleteEvidence(WS, redis.id, redis.evidence[0]!.id)).rejects.toMatchObject({
      statusCode: 422,
    });
    const multi = repo.rows.find((r) => r.evidence.length === 2)!;
    const after = await service.deleteEvidence(WS, multi.id, multi.evidence[1]!.id);
    expect(after.evidence).toHaveLength(1);
  });

  it('builds the skill draft from accepted candidates only', async () => {
    const [a, b] = repo.rows;
    await service.setStatus(WS, REPO.id, [a!.id], 'accepted');
    await service.setStatus(WS, REPO.id, [b!.id], 'rejected');

    const draft = await service.skillDraft(WS, REPO.id);

    expect(draft).toMatchObject({
      name: 'payments-api-conventions',
      type: 'convention',
      accepted_count: 1,
      existing_skill_id: null,
    });
    expect(draft.body).toContain(a!.rule);
    expect(draft.body).not.toContain(b!.rule);
  });
});
