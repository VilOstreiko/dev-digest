import { describe, it, expect } from 'vitest';
import type { Risk } from '@devdigest/shared';
import {
  changedRanges,
  describeChangedFiles,
  knownRefs,
  parseFileRef,
  sanitizeAnswer,
  toBriefResponse,
  type ChangedFiles,
} from '../src/modules/brief/domain.js';

const limits = { risks: 6, focus: 6, files: 3 };

const risk = (title: string, file_refs: string[], severity: Risk['severity'] = 'medium'): Risk => ({
  kind: 'bug',
  title,
  explanation: `${title} explained`,
  severity,
  file_refs,
});

const known = knownRefs(
  [
    { path: 'src/a.ts', ranges: [{ start: 10, end: 14 }] },
    { path: 'assets/logo.png', ranges: [] },
  ],
  {
    changed_symbols: [{ name: 'f', file: 'src/symbol.ts', kind: 'function' }],
    downstream: [
      {
        symbol: 'f',
        callers: [{ name: 'g', file: 'src/caller.ts', line: 7 }],
        endpoints_affected: [],
        crons_affected: [],
      },
    ],
    summary: 'one caller',
  },
);

describe('brief domain', () => {
  it('reads the changed line ranges of the new file from the hunk headers', () => {
    const patch = [
      '@@ -1,2 +1,3 @@',
      ' a',
      '+b',
      ' c',
      '@@ -10,2 +11,0 @@',
      '-d',
      '-e',
      '@@ -20 +19 @@',
      '-f',
      '+g',
    ].join('\n');

    expect(changedRanges(patch)).toEqual([
      { start: 1, end: 3 },
      { start: 19, end: 19 },
    ]);
    expect(changedRanges(null)).toEqual([]);
  });

  it('reads the three reference forms', () => {
    expect(parseFileRef('src/a.ts')).toEqual({ path: 'src/a.ts', start: null, end: null });
    expect(parseFileRef('src/a.ts:12')).toEqual({ path: 'src/a.ts', start: 12, end: 12 });
    expect(parseFileRef('src/a.ts:12-14')).toEqual({ path: 'src/a.ts', start: 12, end: 14 });
  });

  it('drops unknown files and lines and keeps the rest of the answer', () => {
    const result = sanitizeAnswer(
      {
        summary: 'what and why',
        risks: [
          risk('partly known', ['src/a.ts:10-14', 'src/a.ts:99', 'src/ghost.ts', 'src/a.ts:14-20']),
          risk('binary file without a line', ['assets/logo.png']),
          risk('all unknown', ['src/ghost.ts:1', 'assets/logo.png:1']),
          risk('blast files', ['src/caller.ts:7', 'src/symbol.ts']),
        ],
        review_focus: [
          { file: 'src/a.ts', line: 12, reason: 'changed line' },
          { file: 'src/caller.ts', line: 7, reason: 'caller line' },
          { file: 'src/caller.ts', line: 8, reason: 'not the caller line' },
          { file: 'assets/logo.png', line: 1, reason: 'no ranges' },
          { file: 'src/ghost.ts', line: 1, reason: 'unknown file' },
        ],
      },
      known,
      limits,
    );

    expect(result.summary).toBe('what and why');
    expect(result.risks.map((r) => [r.title, r.file_refs])).toEqual([
      ['partly known', ['src/a.ts:10-14']],
      ['binary file without a line', ['assets/logo.png']],
      ['blast files', ['src/caller.ts:7', 'src/symbol.ts']],
    ]);
    expect(result.reviewFocus.map((f) => f.reason)).toEqual(['changed line', 'caller line']);
    expect([...result.dropped].sort()).toEqual(
      [
        'src/a.ts:99',
        'src/ghost.ts',
        'src/a.ts:14-20',
        'src/ghost.ts:1',
        'assets/logo.png:1',
        'src/caller.ts:8',
        'assets/logo.png:1',
        'src/ghost.ts:1',
      ].sort(),
    );
  });

  it('keeps the first 6 risks, 6 focus items and 3 files, with high severity first', () => {
    const severities: Risk['severity'][] = ['low', 'medium', 'high', 'low', 'high', 'medium', 'high'];
    const result = sanitizeAnswer(
      {
        summary: 's',
        risks: severities.map((severity, i) =>
          risk(`r${i + 1}`, ['src/a.ts:10', 'src/a.ts:11', 'src/a.ts:12', 'src/a.ts:13'], severity),
        ),
        review_focus: [14, 13, 12, 11, 10, 14, 13].map((line, i) => ({
          file: 'src/a.ts',
          line,
          reason: `f${i + 1}`,
        })),
      },
      known,
      limits,
    );

    expect(result.risks.map((r) => r.title)).toEqual(['r3', 'r5', 'r2', 'r6', 'r1', 'r4']);
    expect(result.risks[0]!.file_refs).toEqual(['src/a.ts:10', 'src/a.ts:11', 'src/a.ts:12']);
    expect(result.reviewFocus.map((f) => f.reason)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5', 'f6']);
  });

  it('returns a brief of an unknown commit as stale and one of the head commit as current', () => {
    const stored = {
      content: {
        summary: 's',
        risks: [],
        review_focus: [],
        intent: null,
        blast: null,
        missing: [],
      },
      headSha: null,
      generatedAt: new Date('2026-01-01T00:00:00.000Z'),
      error: null,
    };

    expect(toBriefResponse(false, stored, 'sha1').brief).toMatchObject({
      summary: 's',
      head_sha: null,
      stale: true,
    });
    expect(toBriefResponse(false, { ...stored, headSha: 'sha1' }, 'sha1').brief).toMatchObject({
      head_sha: 'sha1',
      stale: false,
    });
  });

  const file = { path: 'src/a.ts', additions: 1, deletions: 0, patch: null };
  const current: ChangedFiles = {
    files: [file],
    filesSha: 'head',
    headSha: 'head',
    filesCount: 1,
  };
  const entry = (reason: 'missing' | 'outdated' | 'incomplete') => ({
    kind: 'files',
    path: null,
    reason,
  });

  it.each<[string, Partial<ChangedFiles>, boolean, string | null, object[]]>([
    ['loaded files of the head commit', {}, true, 'head', []],
    ['stored files of the head commit', {}, false, 'head', []],
    ['files of an older commit', { filesSha: 'old' }, false, 'old', [entry('outdated')]],
    ['files of an unknown commit', { filesSha: null }, false, null, [entry('outdated')]],
    ['fewer files than the PR has', { filesCount: 3 }, true, 'head', [entry('incomplete')]],
    [
      'fewer files of an older commit',
      { filesSha: 'old', filesCount: 3 },
      false,
      'old',
      [entry('outdated'), entry('incomplete')],
    ],
    [
      'nothing stored and nothing loaded',
      { files: [], filesSha: 'head', filesCount: 3 },
      false,
      null,
      [entry('missing')],
    ],
    ['a PR loaded with no changed files', { files: [], filesCount: 0 }, true, 'head', []],
  ])('describes %s', (_name, changed, loaded, headSha, missing) => {
    expect(describeChangedFiles({ ...current, ...changed }, loaded)).toEqual({ headSha, missing });
  });
});
