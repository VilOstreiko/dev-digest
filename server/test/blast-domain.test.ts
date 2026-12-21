import { describe, it, expect } from 'vitest';
import {
  addedSource,
  changedLinesByFile,
  changedOldLines,
  mergeHistory,
  orderDownstream,
  summarize,
  toDownstream,
  unindexedSymbols,
  type BlastCallerInput,
  type BlastSymbolInput,
  type HistoryRow,
} from '../src/modules/blast/domain.js';

describe('changedOldLines', () => {
  it('maps insertions, replacements, deletions and ignores context', () => {
    const insertion = ['@@ -10,3 +10,4 @@', ' a', ' b', '+new', ' c'].join('\n');
    expect(changedOldLines(insertion)).toEqual([11]);

    const opening = ['@@ -5,2 +5,3 @@', '+first', ' a', ' b'].join('\n');
    expect(changedOldLines(opening)).toEqual([5]);

    const replacement = ['@@ -20,4 +20,4 @@', ' a', '-old1', '-old2', '+new1', '+new2', ' z'].join('\n');
    expect(changedOldLines(replacement)).toEqual([21, 22]);

    const deletion = ['@@ -30,3 +30,2 @@', ' a', '-gone', ' b', '\\ No newline at end of file'].join('\n');
    expect(changedOldLines(deletion)).toEqual([31]);

    const contextOnly = ['@@ -1,2 +1,2 @@', ' a', ' b'].join('\n');
    expect(changedOldLines(contextOnly)).toEqual([]);

    const twoHunks = ['@@ -1,2 +1,2 @@', '-x', '+y', ' b', '@@ -50,2 +50,3 @@', ' c', '+d', ' e'].join('\n');
    expect(changedOldLines(twoHunks)).toEqual([1, 50]);
  });

  it('omits files with a null patch', () => {
    const out = changedLinesByFile([
      { path: 'a.ts', patch: ['@@ -1,1 +1,1 @@', '-x', '+y'].join('\n') },
      { path: 'bin.png', patch: null },
    ]);
    expect(out).toEqual({ 'a.ts': [1] });
    expect('bin.png' in out).toBe(false);
  });
});

describe('addedSource and unindexedSymbols', () => {
  it('extracts added lines and reports names the index lacks', () => {
    const patch = ['@@ -1,1 +1,3 @@', ' keep', '+export function fresh() {}', '+const Klass = 1', '-removed'].join('\n');
    expect(addedSource(patch)).toBe('export function fresh() {}\nconst Klass = 1');
    expect(addedSource(null)).toBe('');

    expect(
      unindexedSymbols(
        { 'a.ts': ['fresh', 'known', 'Klass.method', 'fresh'], 'b.ts': ['other'] },
        { 'a.ts': ['known'] },
      ),
    ).toEqual([
      { file: 'a.ts', name: 'fresh' },
      { file: 'b.ts', name: 'other' },
    ]);
  });
});

const sym = (file: string, name: string): BlastSymbolInput => ({ file, name, kind: 'function', line: 1, endLine: 5 });
const caller = (over: Partial<BlastCallerInput>): BlastCallerInput => ({
  file: 'x.ts',
  symbol: 'x',
  viaSymbol: 'a',
  symbolFile: 'lib/a.ts',
  depth: 1,
  via: null,
  line: 1,
  rank: 0,
  ...over,
});

describe('toDownstream, orderDownstream and summarize', () => {
  const symbols = [sym('lib/a.ts', 'a'), sym('lib/b.ts', 'b'), sym('lib/c.ts', 'c')];
  const callers = [
    caller({ file: 'routes.ts', symbol: 'handler', line: 10, depth: 1 }),
    caller({ file: 'jobs.ts', symbol: 'tick', line: 4, depth: 2, via: 'handler' }),
    caller({ file: 'routes.ts', symbol: 'handler', line: 10, viaSymbol: 'b', symbolFile: 'lib/b.ts' }),
    caller({ file: 'util.ts', symbol: 'helper', line: 3, viaSymbol: 'b', symbolFile: 'lib/b.ts' }),
  ];
  const facts = {
    'routes.ts': { endpoints: ['POST /x', 'GET /a'], crons: [] },
    'jobs.ts': { endpoints: [], crons: ['0 * * * *'] },
    'util.ts': { endpoints: [], crons: [] },
  };

  it('groups callers per symbol with depth order and separate facts', () => {
    const out = toDownstream(
      symbols,
      [callers[1] as BlastCallerInput, callers[0] as BlastCallerInput, callers[2] as BlastCallerInput, callers[3] as BlastCallerInput],
      facts,
    );
    expect(out).toHaveLength(3);
    const a = out[0]!;
    expect(a.callers.map((c) => [c.file, c.depth, c.via])).toEqual([
      ['routes.ts', 1, null],
      ['jobs.ts', 2, 'handler'],
    ]);
    expect(a.endpoints_affected).toEqual(['GET /a', 'POST /x']);
    expect(a.crons_affected).toEqual(['0 * * * *']);
    expect(a.file).toBe('lib/a.ts');
    expect(out[1]!.callers.map((c) => c.file)).toEqual(['routes.ts', 'util.ts']);
    expect(out[1]!.crons_affected).toEqual([]);
    expect(out[2]).toMatchObject({ symbol: 'c', callers: [], endpoints_affected: [], crons_affected: [] });
  });

  it('orders by declaring-file rank, caller count, then name', () => {
    const out = toDownstream(symbols, callers, facts);
    const ordered = orderDownstream(out, { 'lib/a.ts': 1, 'lib/b.ts': 5, 'lib/c.ts': 5 });
    expect(ordered.map((i) => i.symbol)).toEqual(['b', 'c', 'a']);
    const tie = orderDownstream(out, {});
    expect(tie.map((i) => i.symbol)).toEqual(['a', 'b', 'c']);
    expect(out.map((i) => i.symbol)).toEqual(['a', 'b', 'c']);
  });

  it('builds both deterministic summaries from distinct file:line callers', () => {
    const out = toDownstream(symbols, callers, facts);
    expect(summarize(out)).toBe('3 changed symbols · 3 callers · 2 endpoints · 1 cron');
    expect(summarize(toDownstream([sym('lib/c.ts', 'c')], [], facts))).toBe(
      '1 changed symbol, no downstream callers found.',
    );
    expect(summarize([])).toBe('No changed symbols found.');
  });
});

describe('mergeHistory', () => {
  const row = (over: Partial<HistoryRow>): HistoryRow => ({
    path: 'a.ts',
    number: 1,
    title: 't',
    mergedAt: '2026-01-01T00:00:00Z',
    author: 'dev',
    body: null,
    ...over,
  });
  const opts = { currentPr: 99, maxPrs: 10, maxNoteChars: 10 };

  it('drops the current and unmerged PRs, merges by number and orders by overlap then date', () => {
    const out = mergeHistory(
      [
        row({ number: 99 }),
        row({ number: 2, mergedAt: null }),
        row({ number: 3, path: 'a.ts', mergedAt: '2026-03-01T00:00:00Z' }),
        row({ number: 4, path: 'a.ts', mergedAt: '2026-02-01T00:00:00Z' }),
        row({ number: 4, path: 'b.ts', mergedAt: '2026-02-01T00:00:00Z' }),
        row({ number: 5, path: 'a.ts', mergedAt: '2026-04-01T00:00:00Z', author: null, body: '\n\n  A very long first line here\nsecond' }),
      ],
      opts,
    );
    expect(out.map((p) => p.pr_number)).toEqual([4, 5, 3]);
    expect(out[0]!.files_overlap).toEqual(['a.ts', 'b.ts']);
    expect(out[1]).toMatchObject({ author: '', notes: 'A very lon' });
    expect(out[2]!.notes).toBe('');
    expect(mergeHistory([row({ number: 7 }), row({ number: 8 })], { ...opts, maxPrs: 1 })).toHaveLength(1);
  });
});
