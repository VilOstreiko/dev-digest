import type { PrDetail, RepoRef } from '@devdigest/shared';

export interface PullTarget {
  id: string;
  number: number;
  repo: RepoRef;
}

export interface PullsRepositoryPort {
  findTarget(workspaceId: string, prId: string): Promise<PullTarget | undefined>;
  replaceDetail(prId: string, detail: PrDetail): Promise<void>;
}

export type PullDetailSource = (repo: RepoRef, number: number) => Promise<PrDetail>;
