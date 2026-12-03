import type { ReviewKeyRow } from '../_shared/latest-reviews.js';
import type { PullFile, ReviewFinding } from './domain.js';

export type { PullFile, ReviewFinding };

export interface SmartDiffRepositoryPort {
  listPullFiles(workspaceId: string, prId: string): Promise<PullFile[] | undefined>;
  listReviewKeys(prId: string): Promise<ReviewKeyRow[]>;
  listFindings(reviewIds: string[]): Promise<ReviewFinding[]>;
}
