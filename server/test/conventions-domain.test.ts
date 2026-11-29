import { describe, it, expect } from 'vitest';
import type { ConventionCandidate } from '@devdigest/shared';
import {
  buildSkillBody,
  defaultSkillName,
  isSafeRepoPath,
  locateSnippet,
  mergeDuplicates,
  normalizeRule,
} from '../src/modules/conventions/domain.js';

const candidate = (over: Partial<ConventionCandidate>): ConventionCandidate => ({
  id: 'c1',
  repo_id: 'r1',
  rule: 'Always use async/await instead of .then() chains',
  status: 'accepted',
  confidence: 0.9,
  evidence: [
    {
      id: 'e1',
      path: 'src/api/users.ts',
      start_line: 23,
      end_line: 24,
      snippet: 'const user = await db.users.find(id);\nconst posts = await db.posts.findMany({ userId });',
      commit_sha: 'abc',
    },
  ],
  created_at: '2026-11-28T00:00:00.000Z',
  updated_at: '2026-11-28T00:00:00.000Z',
  ...over,
});

describe('normalizeRule', () => {
  it('ignores case, punctuation and spacing', () => {
    expect(normalizeRule('  Use async/await, not .then()! ')).toBe(normalizeRule('use ASYNC await not then'));
  });
});

describe('mergeDuplicates', () => {
  it('folds repeated rules into one candidate with unioned evidence and max confidence', () => {
    const { merged, mergedCount } = mergeDuplicates([
      { rule: 'Use async/await.', confidence: 0.6, evidence: [{ path: 'a.ts', snippet: 'await a()' }] },
      { rule: 'use async await', confidence: 0.9, evidence: [{ path: 'b.ts', snippet: 'await b()' }] },
      { rule: 'USE ASYNC/AWAIT', confidence: 0.7, evidence: [{ path: 'a.ts', snippet: '  await   a() ' }] },
      { rule: 'Name files in kebab-case', confidence: 0.8, evidence: [{ path: 'c.ts', snippet: 'x' }] },
    ]);
    expect(mergedCount).toBe(2);
    expect(merged).toHaveLength(2);
    const asyncRule = merged.find((m) => m.ruleKey === 'use async await')!;
    expect(asyncRule.rule).toBe('Use async/await.');
    expect(asyncRule.confidence).toBe(0.9);
    expect(asyncRule.evidence.map((e) => e.path)).toEqual(['a.ts', 'b.ts']);
  });
});

describe('locateSnippet', () => {
  const file = ['import x from "y";', '', 'export async function load(id: string) {', '  const user = await db.users.find(id);', '', '  return user;', '}'].join('\n');

  it('finds a multi-line snippet tolerating indentation and blank lines', () => {
    expect(locateSnippet(file, 'const user = await db.users.find(id);\nreturn user;')).toEqual({ start: 4, end: 6 });
  });

  it('returns null when the snippet is not in the file', () => {
    expect(locateSnippet(file, 'const posts = await db.posts.findMany();')).toBeNull();
  });

  it('rejects trivially short snippets', () => {
    expect(locateSnippet(file, '}', 8)).toBeNull();
  });
});

describe('isSafeRepoPath', () => {
  it.each(['../etc/passwd', '/etc/passwd', 'src/../../x', 'C:\\x', ''])('rejects %s', (p) => {
    expect(isSafeRepoPath(p)).toBe(false);
  });
  it('accepts a relative path', () => {
    expect(isSafeRepoPath('src/lib/redis.ts')).toBe(true);
  });
});

describe('buildSkillBody', () => {
  it('includes only accepted candidates with the first proof and the other files', () => {
    const body = buildSkillBody('payments-api-conventions', 'payments-api', [
      candidate({
        evidence: [
          ...candidate({}).evidence,
          { id: 'e2', path: 'src/api/posts.ts', start_line: 5, end_line: 6, snippet: 'await x()', commit_sha: 'abc' },
        ],
      }),
      candidate({ id: 'c2', rule: 'Rejected rule here', status: 'rejected' }),
      candidate({ id: 'c3', rule: 'Pending rule here', status: 'pending' }),
    ]);
    expect(body).toContain('# payments-api-conventions');
    expect(body).toContain('## always-use-async-await-instead-of');
    expect(body).toContain('Detected in `src/api/users.ts:23-24`:');
    expect(body).toContain('const user = await db.users.find(id);');
    expect(body).toContain('- `src/api/posts.ts:5-6`');
    expect(body).not.toContain('Rejected rule here');
    expect(body).not.toContain('Pending rule here');
  });
});

describe('defaultSkillName', () => {
  it('slugifies the repo name', () => {
    expect(defaultSkillName('Payments_API')).toBe('payments-api-conventions');
  });
});
