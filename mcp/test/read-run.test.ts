import { describe, expect, it } from 'vitest';
import { readRun } from '../src/api/read-run.js';
import { PR_ID, RUN_ID, finding, makeApi, review, runSummary } from './helpers.js';

describe('readRun', () => {
  it('returns undefined when the run is not among the PR runs', async () => {
    const api = makeApi({ runs: [runSummary({ run_id: 'other' })] });
    await expect(readRun(api, PR_ID, RUN_ID)).resolves.toBeUndefined();
    expect(api.listReviews).not.toHaveBeenCalled();
  });

  it('reads reviews only for done runs and matches the review by run_id', async () => {
    const api = makeApi({
      runs: [runSummary({ status: 'done' })],
      reviews: [review([], { id: 'x', run_id: 'other' }), review([finding()], { id: 'mine' })],
    });
    const view = await readRun(api, PR_ID, RUN_ID);
    expect(view).toMatchObject({ run_id: RUN_ID, status: 'done', review: { id: 'mine' } });

    api.listRuns.mockResolvedValue([runSummary({ status: 'failed', error: 'boom' })]);
    api.listReviews.mockClear();
    await expect(readRun(api, PR_ID, RUN_ID)).resolves.toMatchObject({ status: 'failed', error: 'boom', review: null });
    expect(api.listReviews).not.toHaveBeenCalled();
  });
});
