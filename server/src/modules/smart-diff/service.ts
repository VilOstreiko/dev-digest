import type { SmartDiff } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { latestReviewIdsByPrAgent } from '../_shared/latest-reviews.js';
import { SMART_DIFF_OPTIONS } from './constants.js';
import { buildSmartDiff } from './domain.js';
import type { SmartDiffRepositoryPort } from './ports.js';

export class SmartDiffService {
  constructor(private repo: SmartDiffRepositoryPort) {}

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    const files = await this.repo.listPullFiles(workspaceId, prId);
    if (!files) throw new NotFoundError('Pull request not found');
    const keys = await this.repo.listReviewKeys(prId);
    const ids = latestReviewIdsByPrAgent(keys).get(prId) ?? [];
    const findings = ids.length > 0 ? await this.repo.listFindings(ids) : [];
    return buildSmartDiff(files, findings, SMART_DIFF_OPTIONS);
  }
}
