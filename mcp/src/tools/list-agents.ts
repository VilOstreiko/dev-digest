import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { toToolError } from '../domain/errors.js';
import { formatAgents } from '../domain/format.js';
import { READ_ANNOTATIONS, ok, responseFormatField, type ToolDeps } from './shared.js';

export const LIST_AGENTS = 'devdigest_list_agents';

const inputSchema = z.object({ response_format: responseFormatField });

const outputSchema = z.object({
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      enabled: z.boolean(),
      description: z.string().optional(),
      provider: z.string().optional(),
      model: z.string().optional(),
      strategy: z.string().optional(),
      skill_count: z.number().optional(),
    }),
  ),
  total: z.number(),
});

export function registerListAgents(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    LIST_AGENTS,
    {
      title: 'List reviewer agents',
      description:
        "List the AI code-review agents configured in DevDigest, with the id to pass as `agent` to devdigest_run_agent_on_pr. Read-only and free: it calls no LLM. Disabled agents are included and marked. Returns each agent's id, name, short description and whether it is enabled.",
      inputSchema,
      outputSchema,
      annotations: READ_ANNOTATIONS,
    },
    async ({ response_format }): Promise<CallToolResult> => {
      try {
        const agents = await deps.api.listAgents();
        return ok(formatAgents(agents, response_format));
      } catch (err) {
        return toToolError(err, { apiUrl: deps.config.apiUrl, log: deps.log });
      }
    },
  );
}
