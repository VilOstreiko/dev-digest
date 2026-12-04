import type { DevDigestApi } from './client.js';
import type { ReviewRecord } from './schemas.js';

export interface RunView {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  status: string | null;
  error: string | null;
  ran_at: string | null;
  review: ReviewRecord | null;
}

export async function readRun(
  api: Pick<DevDigestApi, 'listRuns' | 'listReviews'>,
  prId: string,
  runId: string,
): Promise<RunView | undefined> {
  const runs = await api.listRuns(prId);
  const run = runs.find((r) => r.run_id === runId);
  if (!run) return undefined;
  const review =
    run.status === 'done'
      ? ((await api.listReviews(prId)).find((r) => r.run_id === runId && r.kind === 'review') ?? null)
      : null;
  return {
    run_id: run.run_id,
    agent_id: run.agent_id,
    agent_name: run.agent_name,
    status: run.status,
    error: run.error,
    ran_at: run.ran_at,
    review,
  };
}
