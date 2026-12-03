import { describe, expect, it } from 'vitest';
import {
  InputError,
  Limit,
  PrNumber,
  REPO_SLUG_MESSAGE,
  RepoSlug,
  ResponseFormat,
  SeverityEnum,
  checkFindingsMode,
} from '../src/domain/inputs.js';

describe('inputs', () => {
  it('accepts valid repo slugs and rejects invalid ones with the shared message', () => {
    for (const ok of ['acme/api', 'a-b/c.d_e', 'Acme/Api.js']) {
      expect(RepoSlug.safeParse(ok).success).toBe(true);
    }
    for (const bad of ['acme', '../x', 'acme/..', 'acme/a..b', 'a/b/c', '-/', '/api', 'ac me/api', `${'a'.repeat(40)}/x`, '']) {
      const res = RepoSlug.safeParse(bad);
      expect(res.success, bad).toBe(false);
      if (!res.success) expect(res.error.issues[0]?.message).toBe(REPO_SLUG_MESSAGE);
    }
    expect(RepoSlug.safeParse(42).success).toBe(false);
  });

  it('bounds pr, limit, severity and response_format', () => {
    expect(PrNumber.safeParse(1).success).toBe(true);
    expect(PrNumber.safeParse(10_000_000).success).toBe(true);
    for (const bad of [0, -1, 10_000_001, 1.5, '3']) expect(PrNumber.safeParse(bad).success).toBe(false);
    expect(Limit.safeParse(100).success).toBe(true);
    expect(Limit.safeParse(101).success).toBe(false);
    expect(Limit.safeParse(0).success).toBe(false);
    expect(SeverityEnum.safeParse('WARNING').success).toBe(true);
    expect(SeverityEnum.safeParse('info').success).toBe(false);
    expect(ResponseFormat.safeParse('detailed').success).toBe(true);
    expect(ResponseFormat.safeParse('verbose').success).toBe(false);
  });

  it('requires run_id XOR repo + pr', () => {
    expect(checkFindingsMode({ run_id: 'r' })).toEqual({ mode: 'run', run_id: 'r' });
    expect(checkFindingsMode({ repo: 'a/b', pr: 3 })).toEqual({ mode: 'pull', repo: 'a/b', pr: 3 });
    for (const bad of [{}, { run_id: 'r', repo: 'a/b', pr: 3 }, { repo: 'a/b' }, { pr: 3 }, { run_id: 'r', pr: 3 }]) {
      expect(() => checkFindingsMode(bad)).toThrow(InputError);
    }
  });
});
