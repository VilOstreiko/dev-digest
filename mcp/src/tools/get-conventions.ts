import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { toToolError } from '../domain/errors.js';
import { formatConventions } from '../domain/format.js';
import { READ_ANNOTATIONS, limitField, ok, repoField, responseFormatField, type ToolDeps } from './shared.js';

export const GET_CONVENTIONS = 'devdigest_get_conventions';

const inputSchema = z.object({
  repo: repoField,
  status: z.enum(['accepted', 'pending', 'rejected', 'all']).default('accepted'),
  limit: limitField(30),
  response_format: responseFormatField,
});

const outputSchema = z.object({
  repo: z.string(),
  status_filter: z.string(),
  conventions: z.array(
    z.object({
      rule: z.string(),
      confidence: z.number(),
      status: z.string().optional(),
      id: z.string().optional(),
      evidence: z.array(z.object({ location: z.string(), snippet: z.string().optional() })).optional(),
    }),
  ),
  total: z.number(),
  counts: z.object({ accepted: z.number(), pending: z.number(), rejected: z.number() }),
  last_scan_at: z.string().optional(),
  truncated: z.boolean().optional(),
  hint: z.string().optional(),
});

export function registerGetConventions(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    GET_CONVENTIONS,
    {
      title: 'Get repository conventions',
      description:
        "Get the coding conventions DevDigest extracted from a repository — the same rules its reviewer agents check code against — so code you write or review follows them. Read-only and free. Returns accepted rules by default; use status to see pending or rejected candidates. In detailed mode each rule includes file:line evidence.",
      inputSchema,
      outputSchema,
      annotations: READ_ANNOTATIONS,
    },
    async ({ repo, status, limit, response_format }): Promise<CallToolResult> => {
      try {
        const resolved = await deps.resolver.resolveRepo(repo);
        const list = await deps.api.listConventions(resolved.id);
        return ok(
          formatConventions({
            repo: resolved.full_name,
            statusFilter: status,
            list,
            limit,
            format: response_format,
          }),
        );
      } catch (err) {
        return toToolError(err, { apiUrl: deps.config.apiUrl, log: deps.log, repo });
      }
    },
  );
}
