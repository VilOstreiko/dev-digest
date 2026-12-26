import type { PrDetail } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { TransactionRunner } from '../../platform/ports.js';
import type { PullDetailSource, PullsRepositoryPort } from './ports.js';

export class PullsService {
  constructor(
    private repo: PullsRepositoryPort,
    private tx: TransactionRunner<PullsRepositoryPort>,
    private loadDetail: PullDetailSource,
  ) {}

  async refreshDetail(workspaceId: string, prId: string): Promise<PrDetail> {
    const target = await this.repo.findTarget(workspaceId, prId);
    if (!target) throw new NotFoundError('Pull request not found');
    const detail = await this.loadDetail(target.repo, target.number);
    await this.tx.run((pulls) => pulls.replaceDetail(target.id, detail));
    return detail;
  }
}
