import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { readRun } from '../api/read-run.js';
import { ResolveError } from '../api/resolve.js';
import { toToolError, type ErrorContext } from '../domain/errors.js';
import { formatRunResult } from '../domain/format.js';
import { waitForRun } from '../domain/wait.js';
import {
  CountsSchema,
  FindingSchema,
  RUN_ANNOTATIONS,
  ok,
  prField,
  repoField,
  responseFormatField,
  type ToolDeps,
} from './shared.js';

export const RUN_AGENT_ON_PR = 'devdigest_run_agent_on_pr';

const outputSchema = z.object({
  status: z.enum(['done', 'running', 'failed', 'cancelled']),
  run_id: z.string(),
  reused: z.boolean(),
  repo: z.string(),
  pr: z.number(),
  agent_name: z.string(),
  verdict: z.enum(['request_changes', 'approve', 'comment']).optional(),
  score: z.number().optional(),
  summary: z.string().optional(),
  findings: z.array(FindingSchema).optional(),
  total_findings: z.number().optional(),
  counts: CountsSchema.optional(),
  truncated: z.boolean().optional(),
  error: z.string().optional(),
  next: z.string().optional(),
});

export function registerRunAgentOnPr(server: McpServer, deps: ToolDeps): void {
  const inputSchema = z.object({
    repo: repoField,
    pr: prField,
    agent: z
      .string()
      .min(1)
      .describe('Agent id from devdigest_list_agents (an exact, unique agent name also works).'),
    wait_seconds: z
      .number()
      .int()
      .min(0)
      .max(120)
      .default(deps.config.waitSeconds)
      .describe('How long to wait for the review to finish. 0 returns run_id immediately.'),
    response_format: responseFormatField,
  });

  server.registerTool(
    RUN_AGENT_ON_PR,
    {
      title: 'Run a reviewer agent on a pull request',
      description:
        'Run one DevDigest reviewer agent on a GitHub pull request and return its finished review: verdict, score, summary and findings. It costs LLM calls and waits up to wait_seconds (default 90); if the review is still running it returns run_id, so call devdigest_get_findings later instead of running again. If this agent is already reviewing the PR, that run is reused, not duplicated. Get a valid agent id from devdigest_list_agents.',
      inputSchema,
      outputSchema,
      annotations: RUN_ANNOTATIONS,
    },
    async ({ repo, pr, agent, wait_seconds, response_format }): Promise<CallToolResult> => {
      const ctx: ErrorContext = { apiUrl: deps.config.apiUrl, log: deps.log, repo, pr };
      try {
        const resolvedRepo = await deps.resolver.resolveRepo(repo);
        const resolvedAgent = await deps.resolver.resolveAgent(agent);
        ctx.repo = resolvedRepo.full_name;
        ctx.startingReview = true;
        const { prId, target } = await deps.resolver.withPr(resolvedRepo.id, pr, async (id) => ({
          prId: id,
          target: await deps.api.startReview(id, resolvedAgent.id),
        }));
        ctx.startingReview = false;

        const outcome = await waitForRun(
          async () => {
            const view = await readRun(deps.api, prId, target.run_id);
            if (!view) throw new ResolveError('run_not_found', target.run_id);
            return view;
          },
          {
            timeoutMs: wait_seconds * 1000,
            ...(deps.clock.sleep ? { sleep: deps.clock.sleep } : {}),
            ...(deps.clock.now ? { now: deps.clock.now } : {}),
          },
        );
        const run = outcome.kind === 'finished' ? outcome.run : outcome.last;

        return ok(
          formatRunResult({
            repo: resolvedRepo.full_name,
            pr,
            agentName: target.agent_name,
            runId: target.run_id,
            reused: target.reused,
            run,
            format: response_format,
          }),
        );
      } catch (err) {
        return toToolError(err, ctx);
      }
    },
  );
}
