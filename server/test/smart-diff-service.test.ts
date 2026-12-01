import { describe, it, expect } from 'vitest';
import { NotFoundError } from '../src/platform/errors.js';
import { SmartDiffService } from '../src/modules/smart-diff/service.js';
import type { PullFile, ReviewFinding, SmartDiffRepositoryPort } from '../src/modules/smart-diff/ports.js';
import type { ReviewKeyRow } from '../src/modules/_shared/latest-reviews.js';

const PR = 'pr-1';

function fakeRepo(opts: {
  files?: PullFile[] | undefined;
  keys?: ReviewKeyRow[];
  findingsByReview?: Record<string, ReviewFinding[]>;
}): SmartDiffRepositoryPort & { requested: string[][] } {
  const requested: string[][] = [];
  return {
    requested,
    listPullFiles: async () => opts.files,
    listReviewKeys: async () => opts.keys ?? [],
    listFindings: async (ids) => {
      requested.push(ids);
      return ids.flatMap((id) => opts.findingsByReview?.[id] ?? []);
    },
  };
}

const f = (startLine: number): ReviewFinding => ({ file: 'src/a.ts', startLine, dismissedAt: null });
const files: PullFile[] = [{ path: 'src/a.ts', additions: 3, deletions: 1 }];

describe('SmartDiffService', () => {
  it('counts only the newest review of each agent', async () => {
    const repo = fakeRepo({
      files,
      keys: [
        { id: 'new', prId: PR, agentId: 'a1' },
        { id: 'old', prId: PR, agentId: 'a1' },
        { id: 'other', prId: PR, agentId: 'a2' },
      ],
      findingsByReview: { new: [f(7)], old: [f(3)], other: [f(9)] },
    });
    const out = await new SmartDiffService(repo).get('ws', PR);
    expect(repo.requested[0]).toEqual(['new', 'other']);
    expect(out.groups[0]!.files[0]!.finding_lines).toEqual([7, 9]);
  });

  it('returns five groups without reading findings when nothing was reviewed', async () => {
    const repo = fakeRepo({ files });
    const out = await new SmartDiffService(repo).get('ws', PR);
    expect(out.groups).toHaveLength(5);
    expect(out.groups[0]!.files[0]!.finding_lines).toEqual([]);
    expect(repo.requested).toEqual([]);
  });

  it('throws NotFoundError for a missing PR', async () => {
    await expect(new SmartDiffService(fakeRepo({ files: undefined })).get('ws', PR)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
