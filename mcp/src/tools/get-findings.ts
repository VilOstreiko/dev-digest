import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ReviewRecord, RunSummary } from '../api/schemas.js';
import { toToolError, type ErrorContext } from '../domain/errors.js';
import {
  formatFindingsResult,
  runStatusOf,
  type ReviewInput,
  type UnfinishedRun,
} from '../domain/format.js';
import { ResolveError } from '../api/resolve.js';
import { SeverityEnum } from '../domain/inputs.js';
import {
  CountsSchema,
  FindingSchema,
  READ_ANNOTATIONS,
  SeverityOut,
  limitField,
  ok,
  prField,
  repoField,
  responseFormatField,
  type ToolDeps,
} from './shared.js';

export const GET_FINDINGS = 'devdigest_get_findings';

const inputSchema = z.object({
  repo: repoField,
  pr: prField,
  run_id: z
    .string()
    .uuid()
    .describe('Optional: run_id returned by devdigest_run_agent_on_pr, to get only that run.')
    .optional(),
  agent: z.string().describe('Only this agent (id or exact name).').optional(),
  severity: SeverityEnum.describe('Minimum severity; WARNING means WARNING and CRITICAL.').optional(),
  limit: limitField(20),
  response_format: responseFormatField,
});

const outputSchema = z.object({
  repo: z.string(),
  pr: z.number(),
  reviews: z.array(
    z.object({
      run_id: z.string(),
      agent_name: z.string(),
      verdict: z.string(),
      score: z.number(),
      summary: z.string(),
      findings: z.array(FindingSchema),
      total_findings: z.number(),
      counts: CountsSchema,
    }),
  ),
  unfinished_runs: z.array(
    z.object({
      run_id: z.string(),
      agent_name: z.string(),
      status: z.enum(['running', 'failed', 'cancelled']),
      error: z.string().optional(),
    }),
  ),
  truncated: z.boolean().optional(),
  hint: z.string().optional(),
});

const time = (iso: string | null): number => {
  const t = iso === null ? Number.NaN : Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

function newestReviewPerAgent(
  reviews: readonly ReviewRecord[],
  agentId: string | undefined,
  runId: string | undefined,
): ReviewInput[] {
  const latest = new Map<string, ReviewRecord>();
  for (const r of reviews) {
    if (r.kind !== 'review') continue;
    if (agentId !== undefined && r.agent_id !== agentId) continue;
    if (runId !== undefined && r.run_id !== runId) continue;
    const key = r.agent_id ?? r.agent_name ?? r.id;
    const current = latest.get(key);
    if (!current || time(r.created_at) > time(current.created_at)) latest.set(key, r);
  }
  return [...latest.values()]
    .map((review) => ({
      run_id: review.run_id ?? review.id,
      agent_name: review.agent_name ?? 'unknown agent',
      review,
    }))
    .sort((a, b) => a.agent_name.localeCompare(b.agent_name));
}

function unfinishedRuns(
  runs: readonly RunSummary[],
  reviews: readonly ReviewInput[],
  agentId: string | undefined,
  runId: string | undefined,
): UnfinishedRun[] {
  const lastReviewAt = new Map<string, number>();
  for (const { review } of reviews) {
    if (review.agent_id) lastReviewAt.set(review.agent_id, time(review.created_at));
  }
  const out: UnfinishedRun[] = [];
  const failedSeen = new Set<string>();
  const newestFirst = [...runs].sort((a, b) => time(b.ran_at) - time(a.ran_at));
  for (const run of newestFirst) {
    if (agentId !== undefined && run.agent_id !== agentId) continue;
    if (runId !== undefined && run.run_id !== runId) continue;
    const status = runStatusOf(run.status);
    if (status === 'done') continue;
    const agentKey = run.agent_id ?? run.run_id;
    if (status !== 'running') {
      if (failedSeen.has(agentKey)) continue;
      failedSeen.add(agentKey);
      const reviewedAt = lastReviewAt.get(agentKey);
      if (reviewedAt !== undefined && time(run.ran_at) <= reviewedAt) continue;
    }
    out.push({
      run_id: run.run_id,
      agent_name: run.agent_name ?? 'unknown agent',
      status,
      ...(run.error ? { error: run.error } : {}),
    });
  }
  return out;
}

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    GET_FINDINGS,
    {
      title: 'Get review findings',
      description:
        'Get the verdict and findings of DevDigest reviews that already ran on a pull request: pass repo + pr for the latest review of each agent, and add run_id from devdigest_run_agent_on_pr to get that one run. Read-only and free; a run that is still going is reported as running instead of results. Filter with severity (that level and above), agent and limit; findings come sorted by severity.',
      inputSchema,
      outputSchema,
      annotations: READ_ANNOTATIONS,
    },
    async (args): Promise<CallToolResult> => {
      const ctx: ErrorContext = { apiUrl: deps.config.apiUrl, log: deps.log, repo: args.repo, pr: args.pr };
      const common = { limit: args.limit, format: args.response_format, minSeverity: args.severity };
      try {
        const repo = await deps.resolver.resolveRepo(args.repo);
        ctx.repo = repo.full_name;
        const agentId = args.agent ? (await deps.resolver.resolveAgent(args.agent)).id : undefined;
        const { records, runs } = await deps.resolver.withPr(repo.id, args.pr, async (prId) => {
          const [records, runs] = await Promise.all([deps.api.listReviews(prId), deps.api.listRuns(prId)]);
          return { records, runs };
        });
        if (args.run_id !== undefined && !runs.some((r) => r.run_id === args.run_id)) {
          throw new ResolveError('run_not_found', args.run_id);
        }
        const reviews = newestReviewPerAgent(records, agentId, args.run_id);
        return ok(
          formatFindingsResult({
            ...common,
            repo: repo.full_name,
            pr: args.pr,
            reviews,
            unfinished: unfinishedRuns(runs, reviews, agentId, args.run_id),
          }),
        );
      } catch (err) {
        return toToolError(err, ctx);
      }
    },
  );
}
