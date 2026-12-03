import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { vi } from 'vitest';
import { Resolver } from '../src/api/resolve.js';
import type {
  AgentDto,
  ConventionsList,
  FindingRecord,
  PullDto,
  RepoDto,
  ReviewRecord,
  ReviewRunTarget,
  RunDetail,
  RunSummary,
} from '../src/api/schemas.js';
import { createServer } from '../src/server.js';

export const REPO: RepoDto = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', owner: 'acme', name: 'api', full_name: 'acme/api' };
export const PR_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const AGENT: AgentDto = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  name: 'security',
  description: 'Finds security bugs',
  provider: 'openrouter',
  model: 'm',
  enabled: true,
  strategy: 'single-pass',
  skill_count: 2,
};
export const RUN_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

export const finding = (over: Partial<FindingRecord> = {}): FindingRecord => ({
  id: 'f1',
  severity: 'WARNING',
  category: 'bug',
  title: 'A title',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 10,
  rationale: 'because',
  suggestion: null,
  confidence: 0.5,
  scope: null,
  ...over,
});

export const review = (findings: FindingRecord[], over: Partial<ReviewRecord> = {}): ReviewRecord => ({
  id: 'rev1',
  pr_id: PR_ID,
  agent_id: AGENT.id,
  run_id: RUN_ID,
  agent_name: 'security',
  kind: 'review',
  verdict: 'request_changes',
  summary: 'Needs work.',
  score: 42,
  created_at: '2026-12-03T10:00:00.000Z',
  findings,
  ...over,
});

export const runDetail = (over: Partial<RunDetail> = {}): RunDetail => ({
  run_id: RUN_ID,
  pr_id: PR_ID,
  agent_id: AGENT.id,
  agent_name: 'security',
  status: 'running',
  error: null,
  ran_at: '2026-12-03T09:59:00.000Z',
  duration_ms: null,
  review: null,
  ...over,
});

export interface FakeData {
  repos?: RepoDto[];
  pulls?: PullDto[];
  agents?: AgentDto[];
  target?: ReviewRunTarget;
  runs?: RunSummary[];
  reviews?: ReviewRecord[];
  conventions?: ConventionsList;
}

export function makeApi(data: FakeData = {}) {
  return {
    listRepos: vi.fn(async () => data.repos ?? [REPO]),
    listPulls: vi.fn(async () => data.pulls ?? [{ id: PR_ID, number: 123, title: 'PR' }]),
    listAgents: vi.fn(async () => data.agents ?? [AGENT]),
    startReview: vi.fn(async () => data.target ?? { run_id: RUN_ID, agent_id: AGENT.id, agent_name: 'security', reused: false }),
    listRuns: vi.fn(async () => data.runs ?? []),
    listReviews: vi.fn(async () => data.reviews ?? []),
    getRun: vi.fn(async (): Promise<RunDetail> => runDetail()),
    listConventions: vi.fn(async (): Promise<ConventionsList> => data.conventions ?? { repo_full_name: 'acme/api', candidates: [], last_scan: null }),
  };
}

export type FakeApi = ReturnType<typeof makeApi>;

export async function connect(api: FakeApi = makeApi()) {
  let t = 0;
  const server = createServer({
    api,
    resolver: new Resolver(api),
    config: { apiUrl: 'http://localhost:3001', waitSeconds: 90 },
    clock: {
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
    },
  });
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return {
    api,
    client,
    server,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

export type Connected = Awaited<ReturnType<typeof connect>>;

export interface ToolOut {
  isError?: boolean | undefined;
  text: string;
  structured: Record<string, unknown> | undefined;
}

export async function call(c: Connected, name: string, args: Record<string, unknown>): Promise<ToolOut> {
  const res = await c.client.callTool({ name, arguments: args });
  const first = res.content[0];
  return {
    isError: res.isError,
    text: first && first.type === 'text' ? first.text : '',
    structured: res.structuredContent as Record<string, unknown> | undefined,
  };
}
