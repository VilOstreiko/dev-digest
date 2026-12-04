import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/modules/repo-intel/constants.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/modules/repo-intel/constants.js')>()),
  MAX_CALLERS_PER_SYMBOL: 3,
  BFS_DEPTH: 1,
}));

import { RepoIntelService } from '../src/modules/repo-intel/service.js';

describe('getBlastRadius limits from constants', () => {
  it('caps callers at MAX_CALLERS_PER_SYMBOL and skips depth 2 when BFS_DEPTH is 1', async () => {
    const container = { config: { repoIntelEnabled: true }, db: {} as never } as never;
    const svc = new RepoIntelService(container);
    const refs = Array.from({ length: 6 }, (_, i) => ({
      fromPath: `src/c${i}.ts`,
      declFile: 'src/a.ts',
      toSymbol: 'alpha',
      line: 1,
      rank: i,
    }));
    const getResolvedCallers = vi.fn(async (_id: string, declFiles: string[]) =>
      declFiles.includes('src/a.ts') ? refs : [],
    );
    (svc as unknown as { repo: Record<string, unknown> }).repo = {
      tryGetIndexState: async () => ({ status: 'full', lastIndexedSha: 'sha1' }),
      getSymbolRows: async (_id: string, paths: string[]) =>
        paths.includes('src/a.ts')
          ? [{ path: 'src/a.ts', name: 'alpha', kind: 'function', line: 1, endLine: 5, exported: true, signature: null }]
          : [],
      getResolvedCallers,
      getFileFacts: async () => [],
    };
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.callers).toHaveLength(3);
    expect(res.callers.map((c) => c.rank)).toEqual([5, 4, 3]);
    expect(res.callers.every((c) => c.depth === 1)).toBe(true);
    expect(getResolvedCallers).toHaveBeenCalledTimes(1);
  });
});
