import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { formatBlastRadius } from '../domain/format.js';
import { READ_ANNOTATIONS, ok, prField, repoField } from './shared.js';

export const GET_BLAST_RADIUS = 'devdigest_get_blast_radius';

const inputSchema = z.object({ repo: repoField, pr: prField });

const outputSchema = z.object({
  status: z.literal('not_implemented'),
  repo: z.string(),
  pr: z.number(),
  message: z.string(),
  summary: z.string().optional(),
  changed_symbols: z.array(z.string()).optional(),
});

export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    GET_BLAST_RADIUS,
    {
      title: 'Get PR blast radius (not implemented)',
      description:
        'Planned: map which symbols a pull request changes and which code, endpoints and cron jobs depend on them. Not implemented yet — it always returns status not_implemented and calls nothing, so do not retry it; use devdigest_get_findings for review results instead.',
      inputSchema,
      outputSchema,
      annotations: READ_ANNOTATIONS,
    },
    async ({ repo, pr }) => ok(formatBlastRadius(repo, pr)),
  );
}
