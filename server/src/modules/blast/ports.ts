import type { FileHistoryPr, RepoRef } from '@devdigest/shared';
import type {
  BlastCallerInput,
  BlastPullFile,
  BlastSymbolInput,
  FactsByFile,
  HistoryRow,
  MergeHistoryOptions,
} from './domain.js';
import type { BlastResult, FileRankRow, SymbolRow } from '../repo-intel/types.js';

export type {
  BlastCallerInput,
  BlastPullFile,
  BlastSymbolInput,
  FactsByFile,
  HistoryRow,
  MergeHistoryOptions,
};

export interface BlastPullFileRow extends BlastPullFile {
  additions: number;
  deletions: number;
}

export interface BlastPull {
  repoId: string;
  number: number;
  headSha: string;
  owner: string;
  name: string;
  files: BlastPullFileRow[];
}

export interface BlastRepositoryPort {
  getPull(workspaceId: string, prId: string): Promise<BlastPull | undefined>;
}

export interface BlastIndexPort {
  blast(
    repoId: string,
    changedFiles: string[],
    opts: { changedLines: Record<string, number[]> },
  ): Promise<BlastResult>;
  fileRank(repoId: string, paths: string[]): Promise<FileRankRow[]>;
  indexedSymbols(repoId: string, paths: string[]): Promise<SymbolRow[]>;
}

export type SymbolExtractor = (content: string) => { name: string }[];

export type FileHistoryResult =
  | { ok: true; items: FileHistoryPr[] }
  | { ok: false; reason: 'no_token' | 'github_error' };

export interface FileHistoryPort {
  list(repo: RepoRef, paths: string[], perFile: number): Promise<FileHistoryResult>;
}

export interface BlastEvents {
  info(message: string, data: Record<string, unknown>): void;
}
