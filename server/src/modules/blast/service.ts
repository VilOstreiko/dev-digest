import type { BlastRadiusResponse, PrHistoryResponse } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import {
  BLAST_SOURCE_EXT,
  HISTORY_PER_FILE,
  MAX_HISTORY_FILES,
  MAX_NOTE_CHARS,
  MAX_PRIOR_PRS,
} from './constants.js';
import {
  addedSource,
  changedLinesByFile,
  mergeHistory,
  orderDownstream,
  summarize,
  toDownstream,
  unindexedSymbols,
} from './domain.js';
import type {
  BlastEvents,
  BlastIndexPort,
  BlastPull,
  BlastPullFileRow,
  BlastRepositoryPort,
  FileHistoryPort,
  SymbolExtractor,
} from './ports.js';

const hasSourceExt = (path: string): boolean => BLAST_SOURCE_EXT.some((ext) => path.endsWith(ext));

function groupNames(rows: readonly { file: string; name: string }[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const row of rows) (out[row.file] ??= []).push(row.name);
  return out;
}

export class BlastService {
  constructor(
    private repo: BlastRepositoryPort,
    private index: BlastIndexPort,
    private history: FileHistoryPort,
    private extractSymbols: SymbolExtractor,
  ) {}

  private async loadPull(workspaceId: string, prId: string): Promise<BlastPull> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  async getBlastRadius(
    workspaceId: string,
    prId: string,
    events: BlastEvents,
    files?: BlastPullFileRow[],
  ): Promise<BlastRadiusResponse> {
    const pull = await this.loadPull(workspaceId, prId);
    const changed = files ?? pull.files;
    const paths = changed.map((f) => f.path);
    const result = await this.index.blast(pull.repoId, paths, {
      changedLines: changedLinesByFile(changed),
    });
    const hasData = result.factsByFile !== undefined;
    const reason = result.degraded ? (result.reason ?? null) : null;

    let downstream: BlastRadiusResponse['downstream'] = [];
    let unindexed: BlastRadiusResponse['unindexed_symbols'] = [];
    if (hasData) {
      const symbolFiles = [...new Set(result.changedSymbols.map((s) => s.file))];
      const ranks = symbolFiles.length ? await this.index.fileRank(pull.repoId, symbolFiles) : [];
      const rankByFile: Record<string, number> = {};
      for (const r of ranks) rankByFile[r.path] = r.percentile;
      downstream = orderDownstream(
        toDownstream(result.changedSymbols, result.callers, result.factsByFile ?? {}),
        rankByFile,
      );

      const sourceFiles = changed.filter((f) => hasSourceExt(f.path));
      const extracted: Record<string, string[]> = {};
      for (const f of sourceFiles) {
        const source = addedSource(f.patch);
        if (source) extracted[f.path] = this.extractSymbols(source).map((s) => s.name);
      }
      const extractedFiles = Object.keys(extracted);
      const indexed = extractedFiles.length
        ? await this.index.indexedSymbols(pull.repoId, extractedFiles)
        : [];
      unindexed = unindexedSymbols(extracted, groupNames(indexed));
    }

    events.info(hasData ? 'blast radius served from index' : 'blast radius not served from index', {
      prId,
      repoId: pull.repoId,
      source: hasData ? 'index' : 'none',
      indexStatus: result.indexStatus,
      indexedSha: result.indexedSha,
      symbolCount: result.changedSymbols.length,
      callerCount: result.callers.length,
      ...(reason ? { reason } : {}),
    });

    return {
      changed_symbols: result.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
      downstream,
      summary: summarize(downstream),
      degraded: result.degraded === true,
      reason,
      index_status: result.indexStatus,
      indexed_sha: result.indexedSha,
      unindexed_symbols: unindexed,
    };
  }

  async getHistory(workspaceId: string, prId: string): Promise<PrHistoryResponse> {
    const pull = await this.loadPull(workspaceId, prId);
    const paths = [...pull.files]
      .sort(
        (a, b) =>
          b.additions + b.deletions - (a.additions + a.deletions) ||
          (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
      )
      .slice(0, MAX_HISTORY_FILES)
      .map((f) => f.path);
    if (paths.length === 0) return { history: [], degraded: false, reason: null };
    const result = await this.history.list(
      { owner: pull.owner, name: pull.name },
      paths,
      HISTORY_PER_FILE,
    );
    if (!result.ok) return { history: [], degraded: true, reason: result.reason };
    return {
      history: mergeHistory(result.items, {
        currentPr: pull.number,
        maxPrs: MAX_PRIOR_PRS,
        maxNoteChars: MAX_NOTE_CHARS,
      }),
      degraded: false,
      reason: null,
    };
  }
}
