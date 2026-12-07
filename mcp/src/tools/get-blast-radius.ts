import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ApiError } from '../api/client.js';
import { formatBlastRadius } from '../domain/blast.js';
import { toToolError, type ErrorContext } from '../domain/errors.js';
import {
  READ_ANNOTATIONS,
  limitField,
  ok,
  prField,
  repoField,
  responseFormatField,
  type ToolDeps,
} from './shared.js';

export const GET_BLAST_RADIUS = 'devdigest_get_blast_radius';

const inputSchema = z.object({
  repo: repoField,
  pr: prField,
  limit: limitField(20).describe('Maximum number of changed symbols to list (1-100, default 20).'),
  response_format: responseFormatField,
});

const callerSchema = z.object({
  location: z.string(),
  via: z.string().optional(),
  name: z.string().optional(),
  depth: z.number().optional(),
  endpoints: z.array(z.string()).optional(),
  background_jobs: z.array(z.string()).optional(),
});

const outputSchema = z.object({
  repo: z.string(),
  pr: z.number(),
  degraded: z.boolean(),
  reason: z.string().optional(),
  reason_text: z.string().optional(),
  index_status: z.string().optional(),
  indexed_sha: z.string().optional(),
  stats: z.object({
    symbols: z.number(),
    callers: z.number(),
    endpoints: z.number(),
    background_jobs: z.number(),
  }),
  symbols: z.array(
    z.object({
      symbol: z.string(),
      file: z.string().optional(),
      kind: z.string().optional(),
      caller_count: z.number(),
      callers: z.array(callerSchema),
      endpoints: z.array(z.string()),
      background_jobs: z.array(z.string()),
    }),
  ),
  total_symbols: z.number(),
  unindexed_symbols: z.array(z.string()).optional(),
  prior_prs: z.array(
    z.object({
      number: z.number(),
      title: z.string(),
      author: z.string(),
      merged_at: z.string(),
      notes: z.string().optional(),
      files_overlap: z.array(z.string()).optional(),
    }),
  ),
  prior_prs_status: z.string(),
  truncated: z.boolean().optional(),
  hint: z.string().optional(),
});

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    GET_BLAST_RADIUS,
    {
      title: 'Get PR blast radius',
      description:
        'Map what a pull request can break: its changed symbols, the callers of each, the API endpoints and background jobs they reach, and earlier PRs that touched the same files. Same data as the Blast radius block on the PR page. Read-only and free. degraded=true means the repo code index is missing or partial: the result explains why and says to press "Re-sync index" on the PR page; do not retry before that. Use devdigest_get_findings for review results.',
      inputSchema,
      outputSchema,
      annotations: READ_ANNOTATIONS,
    },
    async (args): Promise<CallToolResult> => {
      const ctx: ErrorContext = { apiUrl: deps.config.apiUrl, log: deps.log, repo: args.repo, pr: args.pr };
      try {
        const repo = await deps.resolver.resolveRepo(args.repo);
        ctx.repo = repo.full_name;
        const { blast, history } = await deps.resolver.withPr(repo.id, args.pr, async (prId) => {
          const [blast, history] = await Promise.all([
            deps.api.getBlastRadius(prId),
            deps.api.getPrHistory(prId).catch((err: unknown) => {
              if (!(err instanceof ApiError)) throw err;
              deps.log.warn(`prior PRs unavailable for ${repo.full_name}#${args.pr}: ${err.message}`);
              return { failed: true } as const;
            }),
          ]);
          return { blast, history };
        });
        return ok(
          formatBlastRadius({
            repo: repo.full_name,
            pr: args.pr,
            blast,
            history,
            limit: args.limit,
            format: args.response_format,
          }),
        );
      } catch (err) {
        return toToolError(err, ctx);
      }
    },
  );
}
