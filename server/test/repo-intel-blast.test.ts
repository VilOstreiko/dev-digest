import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';

interface Sym {
  path: string;
  name: string;
  line: number;
  endLine: number;
}
interface Ref {
  fromPath: string;
  declFile: string | null;
  toSymbol: string;
  line: number;
  rank: number;
}

function state(over: Partial<IndexState> = {}): IndexState {
  return {
    repoId: 'r1',
    status: 'full',
    filesIndexed: 1,
    filesSkipped: 0,
    durationMs: 0,
    lastIndexedSha: 'sha1',
    indexerVersion: 3,
    updatedAt: new Date(0),
    ...over,
  };
}

function build(opts: {
  flag?: boolean;
  state?: IndexState | null;
  symbols?: Sym[];
  refs?: Ref[];
  facts?: Record<string, { endpoints: string[]; crons: string[] }>;
}) {
  const throwing = () => {
    throw new Error('clone path must not be used');
  };
  const container = {
    config: { repoIntelEnabled: opts.flag ?? true },
    db: {} as never,
    codeIndex: { symbols: throwing, references: throwing },
    git: { readFile: throwing, listFiles: throwing },
  } as never;
  const svc = new RepoIntelService(container);
  const symbols = opts.symbols ?? [];
  const refs = opts.refs ?? [];
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    getRepoBasics: throwing,
    tryGetIndexState: async () => (opts.state === undefined ? state() : opts.state),
    getSymbolRows: async (_id: string, paths: string[]) =>
      symbols
        .filter((s) => paths.includes(s.path))
        .map((s) => ({ ...s, kind: 'function', exported: true, signature: null })),
    getResolvedCallers: async (_id: string, declFiles: string[], names: string[]) =>
      refs.filter(
        (r) => r.declFile !== null && declFiles.includes(r.declFile) && names.includes(r.toSymbol),
      ),
    getFileFacts: async (_id: string, files: string[]) =>
      files
        .filter((f) => opts.facts?.[f])
        .map((f) => ({ filePath: f, ...opts.facts![f]! })),
  };
  return svc;
}

const decl: Sym = { path: 'src/a.ts', name: 'alpha', line: 1, endLine: 10 };

describe('getBlastRadius reasons', () => {
  it('still reports an index-served answer when no changed symbol is hit', async () => {
    const res = await build({ symbols: [decl] }).getBlastRadius('r1', ['src/new.ts']);
    expect(res).toMatchObject({ degraded: false, indexStatus: 'full', changedSymbols: [], factsByFile: {} });
  });

  it('maps every index state to its reason and status', async () => {
    const off = await build({ flag: false }).getBlastRadius('r1', ['src/a.ts']);
    expect(off).toMatchObject({ degraded: true, reason: 'flag_off', indexStatus: 'none', indexedSha: null });
    expect(off.callers).toEqual([]);

    const none = await build({ state: null }).getBlastRadius('r1', ['src/a.ts']);
    expect(none).toMatchObject({ degraded: true, reason: 'no_data', indexStatus: 'none' });

    const noSha = await build({ state: state({ lastIndexedSha: '' }) }).getBlastRadius('r1', ['src/a.ts']);
    expect(noSha).toMatchObject({ reason: 'no_data', indexedSha: null });

    const degraded = await build({ state: state({ status: 'degraded' }) }).getBlastRadius('r1', ['src/a.ts']);
    expect(degraded).toMatchObject({ reason: 'no_data', indexStatus: 'degraded' });

    const failed = await build({ state: state({ status: 'failed' }), symbols: [decl] }).getBlastRadius('r1', ['src/a.ts']);
    expect(failed).toMatchObject({ reason: 'index_failed', indexStatus: 'failed', changedSymbols: [] });

    const partial = await build({ state: state({ status: 'partial' }), symbols: [decl] }).getBlastRadius('r1', ['src/a.ts']);
    expect(partial).toMatchObject({ degraded: true, reason: 'index_partial', indexStatus: 'partial', indexedSha: 'sha1' });
    expect(partial.changedSymbols).toHaveLength(1);

    const tooLarge = await build({
      state: state({ status: 'partial', degradedReason: 'repo_too_large' }),
      symbols: [decl],
    }).getBlastRadius('r1', ['src/a.ts']);
    expect(tooLarge).toMatchObject({ degraded: true, reason: 'repo_too_large' });

    const full = await build({ symbols: [decl] }).getBlastRadius('r1', ['src/a.ts']);
    expect(full.degraded).toBe(false);
    expect(full.reason).toBeUndefined();
    expect(full).toMatchObject({ indexStatus: 'full', indexedSha: 'sha1' });
  });
});

describe('getBlastRadius callers', () => {
  it('drops declaring-file and test-path callers, keeps the rest', async () => {
    const svc = build({
      symbols: [decl, { path: 'src/b.ts', name: 'beta', line: 1, endLine: 5 }],
      refs: [
        { fromPath: 'src/a.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 3, rank: 9 },
        { fromPath: 'src/b.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 5 },
        { fromPath: 'src/a.test.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 5 },
        { fromPath: 'src/x.spec.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 5 },
        { fromPath: 'test/helper.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 5 },
        { fromPath: 'pkg/__tests__/h.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 5 },
        { fromPath: 'e2e/flow.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 5 },
        { fromPath: 'src/other.ts', declFile: 'src/z.ts', toSymbol: 'alpha', line: 2, rank: 5 },
      ],
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.callers.map((c) => c.file)).toEqual(['src/b.ts']);
    expect(res.callers[0]).toMatchObject({
      symbol: 'beta',
      viaSymbol: 'alpha',
      symbolFile: 'src/a.ts',
      depth: 1,
      via: null,
    });
  });

  it('caps callers per changed symbol, not for the whole list', async () => {
    const symbols: Sym[] = [
      decl,
      { path: 'src/a.ts', name: 'gamma', line: 11, endLine: 20 },
    ];
    const refs: Ref[] = [];
    for (const name of ['alpha', 'gamma']) {
      for (let i = 0; i < 15; i += 1) {
        refs.push({ fromPath: `src/c-${name}-${i}.ts`, declFile: 'src/a.ts', toSymbol: name, line: 1, rank: i });
      }
    }
    const res = await build({ symbols, refs }).getBlastRadius('r1', ['src/a.ts']);
    expect(res.callers).toHaveLength(30);
    expect(res.callers.filter((c) => c.viaSymbol === 'alpha')).toHaveLength(15);
  });

  it('adds depth-2 callers after depth 1, with via, and covers them in factsByFile', async () => {
    const svc = build({
      symbols: [
        decl,
        { path: 'src/b.ts', name: 'beta', line: 1, endLine: 5 },
        { path: 'src/routes.ts', name: 'handler', line: 1, endLine: 9 },
      ],
      refs: [
        { fromPath: 'src/b.ts', declFile: 'src/a.ts', toSymbol: 'alpha', line: 2, rank: 1 },
        { fromPath: 'src/routes.ts', declFile: 'src/b.ts', toSymbol: 'beta', line: 3, rank: 99 },
        { fromPath: 'src/b.ts', declFile: 'src/b.ts', toSymbol: 'beta', line: 4, rank: 99 },
        { fromPath: 'src/a.ts', declFile: 'src/b.ts', toSymbol: 'beta', line: 4, rank: 99 },
      ],
      facts: {
        'src/b.ts': { endpoints: [], crons: [] },
        'src/routes.ts': { endpoints: ['GET /x'], crons: ['0 * * * *'] },
      },
    });
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.callers.map((c) => [c.file, c.depth, c.via])).toEqual([
      ['src/b.ts', 1, null],
      ['src/routes.ts', 2, 'beta'],
    ]);
    expect(res.callers[1]).toMatchObject({ symbol: 'handler', viaSymbol: 'alpha' });
    expect(Object.keys(res.factsByFile ?? {}).sort()).toEqual(['src/b.ts', 'src/routes.ts']);
    expect(res.impactedEndpoints).toEqual(['GET /x']);
  });

  it('filters changed symbols by changedLines and keeps files missing from the record', async () => {
    const symbols: Sym[] = [
      { path: 'src/a.ts', name: 'alpha', line: 1, endLine: 10 },
      { path: 'src/a.ts', name: 'gamma', line: 20, endLine: 30 },
      { path: 'src/n.ts', name: 'nu', line: 1, endLine: 2 },
    ];
    const svc = build({ symbols });
    const res = await svc.getBlastRadius('r1', ['src/a.ts', 'src/n.ts'], {
      changedLines: { 'src/a.ts': [25] },
    });
    expect(res.changedSymbols.map((s) => [s.name, s.line, s.endLine])).toEqual([
      ['gamma', 20, 30],
      ['nu', 1, 2],
    ]);
  });
});
