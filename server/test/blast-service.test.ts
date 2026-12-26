import { describe, it, expect } from 'vitest';
import { BlastRadiusResponse, PrHistoryResponse } from '@devdigest/shared';
import { NotFoundError } from '../src/platform/errors.js';
import { BlastService } from '../src/modules/blast/service.js';
import type {
  BlastEvents,
  BlastIndexPort,
  BlastPull,
  BlastRepositoryPort,
  FileHistoryPort,
  FileHistoryResult,
} from '../src/modules/blast/ports.js';
import type { BlastResult } from '../src/modules/repo-intel/types.js';

const PATCH = ['@@ -1,2 +1,3 @@', ' keep', '-old', '+export function fresh() {', '+  return 1;', '+}'].join('\n');

function pull(overrides: Partial<BlastPull> = {}): BlastPull {
  return {
    repoId: 'repo-1',
    number: 7,
    headSha: 'abc',
    owner: 'acme',
    name: 'app',
    files: [{ path: 'src/a.ts', patch: PATCH, additions: 3, deletions: 1 }],
    ...overrides,
  };
}

const served: BlastResult = {
  changedSymbols: [{ file: 'src/a.ts', name: 'save', kind: 'function', line: 1, endLine: 5 }],
  callers: [
    { file: 'src/b.ts', symbol: 'run', viaSymbol: 'save', symbolFile: 'src/a.ts', depth: 1, via: null, line: 4, rank: 1 },
  ],
  impactedEndpoints: ['GET /x'],
  factsByFile: { 'src/b.ts': { endpoints: ['GET /x'], crons: [] } },
  indexStatus: 'full',
  indexedSha: 'abc',
};

function build(opts: {
  pull?: BlastPull | undefined;
  blast?: BlastResult;
  history?: FileHistoryResult;
  indexedNames?: string[];
}) {
  const calls = { blast: [] as unknown[][], history: [] as unknown[][] };
  const repo: BlastRepositoryPort = { getPull: async () => ('pull' in opts ? opts.pull : pull()) };
  const index: BlastIndexPort = {
    blast: async (...args) => {
      calls.blast.push(args);
      return opts.blast ?? served;
    },
    fileRank: async (_r, paths) => paths.map((path) => ({ path, percentile: 0.5 })),
    indexedSymbols: async (_r, paths) =>
      (opts.indexedNames ?? ['save']).map((name) => ({
        file: paths[0]!,
        name,
        kind: 'function',
        exported: true,
        startLine: 1,
        endLine: 2,
        signature: null,
      })),
  };
  const history: FileHistoryPort = {
    list: async (...args) => {
      calls.history.push(args);
      return opts.history ?? { ok: true, items: [] };
    },
  };
  const extract = (content: string) =>
    [...content.matchAll(/function\s+(\w+)/g)].map((m) => ({ name: m[1]! }));
  const logs: { message: string; data: Record<string, unknown> }[] = [];
  const events: BlastEvents = { info: (message, data) => logs.push({ message, data }) };
  return { service: new BlastService(repo, index, history, extract), calls, logs, events };
}

describe('BlastService.getBlastRadius', () => {
  it('serves from the index, logs once and reports unindexed symbols', async () => {
    const { service, calls, logs, events } = build({});
    const out = await service.getBlastRadius('ws', 'pr-1', events);
    expect(BlastRadiusResponse.safeParse(out).success).toBe(true);
    expect(calls.blast[0]).toEqual(['repo-1', ['src/a.ts'], { changedLines: { 'src/a.ts': [2] } }]);
    expect(out.downstream[0]!.callers[0]).toMatchObject({ name: 'run', endpoints: ['GET /x'] });
    expect(out.degraded).toBe(false);
    expect(out.reason).toBeNull();
    expect(out.index_status).toBe('full');
    expect(out.unindexed_symbols).toEqual([{ file: 'src/a.ts', name: 'fresh' }]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toEqual({
      message: 'blast radius served from index',
      data: {
        prId: 'pr-1',
        repoId: 'repo-1',
        source: 'index',
        indexStatus: 'full',
        indexedSha: 'abc',
        symbolCount: 1,
        callerCount: 1,
      },
    });
  });

  it('uses the given files instead of the stored ones', async () => {
    const { service, calls, events } = build({});
    const out = await service.getBlastRadius('ws', 'pr-1', events, [
      { path: 'src/z.ts', patch: PATCH, additions: 3, deletions: 1 },
    ]);
    expect(calls.blast).toEqual([['repo-1', ['src/z.ts'], { changedLines: { 'src/z.ts': [2] } }]]);
    expect(out.unindexed_symbols).toEqual([{ file: 'src/z.ts', name: 'fresh' }]);
  });

  it('maps a partial index to degraded data with the reason in the log', async () => {
    const { service, logs, events } = build({
      blast: { ...served, degraded: true, reason: 'index_partial', indexStatus: 'partial' },
    });
    const out = await service.getBlastRadius('ws', 'pr-1', events);
    expect(out).toMatchObject({ degraded: true, reason: 'index_partial', index_status: 'partial' });
    expect(out.downstream).toHaveLength(1);
    expect(logs[0]!.data).toMatchObject({ source: 'index', reason: 'index_partial' });
  });

  it('returns empty downstream and a summary when the facade has no data', async () => {
    const { service, logs, events } = build({
      blast: {
        changedSymbols: [],
        callers: [],
        impactedEndpoints: [],
        degraded: true,
        reason: 'no_data',
        indexStatus: 'none',
        indexedSha: null,
      },
    });
    const out = await service.getBlastRadius('ws', 'pr-1', events);
    expect(BlastRadiusResponse.safeParse(out).success).toBe(true);
    expect(out).toMatchObject({
      downstream: [],
      unindexed_symbols: [],
      summary: 'No changed symbols found.',
      degraded: true,
      reason: 'no_data',
      index_status: 'none',
      indexed_sha: null,
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.data).toMatchObject({ source: 'none', reason: 'no_data', indexStatus: 'none' });
  });

  it('throws NotFoundError for a pull request outside the workspace', async () => {
    const { service, logs, events } = build({ pull: undefined });
    await expect(service.getBlastRadius('ws', 'missing', events)).rejects.toBeInstanceOf(NotFoundError);
    expect(logs).toEqual([]);
  });
});

describe('BlastService.getHistory', () => {
  it('sends at most ten paths, most changed lines first, and merges the rows', async () => {
    const files = Array.from({ length: 12 }, (_, i) => ({
      path: `src/f${i}.ts`,
      patch: null,
      additions: i,
      deletions: 0,
    }));
    const { service, calls } = build({
      pull: pull({ files }),
      history: {
        ok: true,
        items: [
          { path: 'src/f11.ts', number: 7, title: 'current', mergedAt: '2026-01-01T00:00:00Z', author: 'a', body: null },
          { path: 'src/f11.ts', number: 3, title: 'older', mergedAt: '2026-01-02T00:00:00Z', author: 'b', body: '\nfirst line\nsecond' },
        ],
      },
    });
    const out = await service.getHistory('ws', 'pr-1');
    const [repo, paths, perFile] = calls.history[0]!;
    expect(repo).toEqual({ owner: 'acme', name: 'app' });
    expect(paths).toEqual(files.slice(2).reverse().map((f) => f.path));
    expect(perFile).toBe(10);
    expect(PrHistoryResponse.safeParse(out).success).toBe(true);
    expect(out.degraded).toBe(false);
    expect(out.history).toEqual([
      {
        pr_number: 3,
        title: 'older',
        merged_at: '2026-01-02T00:00:00Z',
        author: 'b',
        files_overlap: ['src/f11.ts'],
        notes: 'first line',
      },
    ]);
  });

  it.each(['no_token', 'github_error'] as const)('degrades with %s and an empty list', async (reason) => {
    const { service } = build({ history: { ok: false, reason } });
    expect(await service.getHistory('ws', 'pr-1')).toEqual({ history: [], degraded: true, reason });
  });

  it('throws NotFoundError for an unknown pull request', async () => {
    const { service } = build({ pull: undefined });
    await expect(service.getHistory('ws', 'missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('BlastService constructor', () => {
  it('takes only repository, index, history and extractor ports', () => {
    expect(BlastService.length).toBe(4);
  });
});
