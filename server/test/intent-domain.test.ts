import { describe, it, expect } from 'vitest';
import type { IntentSource, UnifiedDiff } from '@devdigest/shared';
import {
  buildFileOutline,
  buildIntentFingerprint,
  deriveConfidence,
  extractIntentRefs,
  isIntentStale,
  isSafeDocPath,
  toSourceLog,
} from '../src/modules/intent/domain.js';
import { INTENT_OUTLINE_LIMITS, INTENT_REF_LIMITS } from '../src/modules/intent/constants.js';

const repo = { owner: 'acme', name: 'app' };
const extract = (
  body: string,
  opts: { title?: string; branch?: string; paths?: string[]; limits?: Partial<typeof INTENT_REF_LIMITS> } = {},
) =>
  extractIntentRefs(body, opts.title ?? '', opts.branch ?? 'main', repo, opts.paths ?? [], {
    ...INTENT_REF_LIMITS,
    ...opts.limits,
  });

const src = (over: Partial<IntentSource>): IntentSource => ({
  kind: 'github_issue',
  ref: 'acme/app#1',
  url_host: 'github.com',
  status: 'fetched',
  reason: null,
  ...over,
});

describe('extractIntentRefs', () => {
  it('reads closing keywords, bare refs and issue/pull URLs, deduplicated', () => {
    const refs = extract(
      'Fixes #12. Also resolves acme/other#7, see #12 and https://github.com/acme/app/pull/30.',
    );
    expect(refs.issues.map((i) => i.ref)).toEqual([
      'acme/app#12',
      'acme/other#7',
      'acme/app#30',
    ]);
    expect(refs.unavailable).toEqual([]);
  });

  it('rejects refs to another owner without fetching them', () => {
    const refs = extract('Closes evil/repo#5 and https://github.com/evil/repo/issues/9');
    expect(refs.issues).toEqual([]);
    expect(refs.unavailable.map((u) => [u.ref, u.status, u.reason])).toEqual([
      ['evil/repo#5', 'unavailable', 'rejected'],
      ['evil/repo#9', 'unavailable', 'rejected'],
    ]);
  });

  it('collects blob URLs, relative doc paths and changed spec files', () => {
    const refs = extract(
      'Design: https://github.com/acme/app/blob/main/docs/design.md and see specs/feature.md',
      { paths: ['plans/x.md', 'src/a.ts', 'docs/adr/0001-choice.md'] },
    );
    expect(refs.docs.map((d) => d.path)).toEqual([
      'docs/design.md',
      'specs/feature.md',
      'plans/x.md',
    ]);
    expect(refs.unavailable.map((u) => [u.ref, u.reason])).toEqual([
      ['docs/adr/0001-choice.md', 'limit'],
    ]);
  });

  it('rejects doc paths with traversal and blob URLs of other repos', () => {
    const refs = extract(
      'Read ../../etc/secrets.md and https://github.com/acme/other/blob/main/README.md',
    );
    expect(refs.docs).toEqual([]);
    expect(refs.unavailable.map((u) => [u.kind, u.reason])).toEqual([
      ['repo_doc', 'rejected'],
      ['repo_doc', 'rejected'],
    ]);
  });

  it('marks Jira URLs and title or branch keys unsupported, ignoring UTF-8', () => {
    const refs = extract('Ticket https://acme.atlassian.net/browse/ENG-42', {
      title: '[ENG-7] add thing',
      branch: 'feature/PLAT-9-add-thing',
    });
    expect(refs.unavailable.map((u) => [u.kind, u.ref, u.url_host, u.reason])).toEqual([
      ['jira', 'ENG-42', 'acme.atlassian.net', 'unsupported'],
      ['jira', 'ENG-7', null, 'unsupported'],
      ['jira', 'PLAT-9', null, 'unsupported'],
    ]);
    const utf = extract('', { title: '[UTF-8] handle encoding', branch: 'fix/UTF-8-bug' });
    expect(utf.unavailable).toEqual([]);
  });

  it('marks doc-looking external links unsupported and ignores other links', () => {
    const refs = extract('https://example.com/rfc/12 https://example.com/pricing https://x.io/a/guide.md');
    expect(refs.unavailable.map((u) => [u.kind, u.ref, u.reason])).toEqual([
      ['external_link', 'example.com/rfc/12', 'unsupported'],
      ['external_link', 'x.io/a/guide.md', 'unsupported'],
    ]);
  });

  it('applies the limit reason beyond max issues and docs', () => {
    const refs = extract('Fixes #1 #2 #3 #4 and docs/a.md docs/b.md docs/c.md docs/d.md');
    expect(refs.issues).toHaveLength(3);
    expect(refs.docs).toHaveLength(3);
    expect(refs.unavailable.map((u) => [u.ref, u.reason])).toEqual([
      ['acme/app#4', 'limit'],
      ['docs/d.md', 'limit'],
    ]);
  });
});

describe('isSafeDocPath', () => {
  it('accepts plain repo-relative doc paths', () => {
    for (const p of ['docs/a.md', 'specs/x/y.mdx', 'README.md', 'notes/todo.txt']) {
      expect(isSafeDocPath(p)).toBe(true);
    }
  });

  it('rejects traversal, absolute, backslash, encoded and non-doc paths', () => {
    for (const p of [
      '',
      '../a.md',
      'docs/../../a.md',
      '/etc/a.md',
      'docs\\a.md',
      'docs/%2e%2e/a.md',
      '%2e%2e%2fa.md',
      'docs/%252e%252e/a.md',
      'docs/%zz.md',
      'docs//a.md',
      'C:/a.md',
      'src/a.ts',
      'docs/a.md%00.ts',
    ]) {
      expect(isSafeDocPath(p), p).toBe(false);
    }
  });
});

describe('buildFileOutline', () => {
  const diff: UnifiedDiff = {
    raw: '',
    files: ['a.ts', 'b.ts', 'c.ts'].map((path) => ({
      path,
      additions: 3,
      deletions: 1,
      hunks: [1, 2, 3].map((n) => ({
        file: path,
        oldStart: n,
        oldLines: 2,
        newStart: n + 1,
        newLines: 4,
        newLineNumbers: [],
      })),
    })),
  };

  it('keeps numeric hunk headers only and applies the caps', () => {
    const outline = buildFileOutline(diff, { maxFiles: 2, maxHunksPerFile: 2 });
    expect(outline.omittedFiles).toBe(1);
    expect(outline.files).toHaveLength(2);
    expect(outline.files[0]).toMatchObject({
      label: 'a.ts (+3/-1)',
      hunks: ['@@ -1,2 +2,4 @@', '@@ -2,2 +3,4 @@'],
    });
    expect(buildFileOutline(diff, INTENT_OUTLINE_LIMITS).omittedFiles).toBe(0);
  });
});

describe('deriveConfidence', () => {
  const fetched = src({});
  const missing = src({ status: 'unavailable', reason: 'not_found' });

  it.each([
    [false, [], 'low'],
    [false, [missing], 'low'],
    [false, [fetched], 'medium'],
    [true, [], 'medium'],
    [true, [missing], 'medium'],
    [true, [fetched, missing], 'medium'],
    [true, [fetched], 'high'],
  ] as const)('description=%s sources=%j -> %s', (hasDescription, sources, expected) => {
    expect(deriveConfidence(hasDescription, sources)).toBe(expected);
  });
});

describe('isIntentStale', () => {
  it('treats a missing sha as stale and compares otherwise', () => {
    expect(isIntentStale(null, 'abc')).toBe(true);
    expect(isIntentStale('abc', null)).toBe(true);
    expect(isIntentStale('abc', 'def')).toBe(true);
    expect(isIntentStale('abc', 'abc')).toBe(false);
  });
});

describe('buildIntentFingerprint', () => {
  const refs = extract('Fixes #1');
  const base = buildIntentFingerprint('T', 'B', ['b.ts', 'a.ts'], refs);

  it('ignores path order and hunk headers, but tracks title, body, paths and refs', () => {
    expect(buildIntentFingerprint('T', 'B', ['a.ts', 'b.ts'], refs)).toBe(base);
    expect(buildIntentFingerprint('T2', 'B', ['a.ts', 'b.ts'], refs)).not.toBe(base);
    expect(buildIntentFingerprint('T', 'B2', ['a.ts', 'b.ts'], refs)).not.toBe(base);
    expect(buildIntentFingerprint('T', 'B', ['a.ts', 'b.ts', 'c.ts'], refs)).not.toBe(base);
    expect(buildIntentFingerprint('T', 'B', ['a.ts', 'b.ts'], extract('Fixes #2'))).not.toBe(base);
  });
});

describe('toSourceLog', () => {
  it('exposes host and status only, never the ref', () => {
    const entry = toSourceLog(src({ kind: 'external_link', ref: 'x.io/secret/spec.md', url_host: 'x.io' }));
    expect(entry).toEqual({ kind: 'external_link', url_host: 'x.io', status: 'fetched', reason: null });
    expect(JSON.stringify(entry)).not.toContain('secret');
  });
});
