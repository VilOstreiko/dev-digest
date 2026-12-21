import { McpServer } from '@modelcontextprotocol/server';
import type { Resolver } from './api/resolve.js';
import type { Config } from './config.js';
import { SERVER_INSTRUCTIONS } from './instructions.js';
import { logger } from './logger.js';
import { registerReviewPrPrompt } from './prompts/review-pr.js';
import { GET_BLAST_RADIUS, registerGetBlastRadius } from './tools/get-blast-radius.js';
import { GET_CONVENTIONS, registerGetConventions } from './tools/get-conventions.js';
import { GET_FINDINGS, registerGetFindings } from './tools/get-findings.js';
import { LIST_AGENTS, registerListAgents } from './tools/list-agents.js';
import { RUN_AGENT_ON_PR, registerRunAgentOnPr } from './tools/run-agent-on-pr.js';
import type { Api, Clock, ToolDeps } from './tools/shared.js';

export const TOOL_ORDER = [
  LIST_AGENTS,
  RUN_AGENT_ON_PR,
  GET_FINDINGS,
  GET_CONVENTIONS,
  GET_BLAST_RADIUS,
] as const;

export type ToolName = (typeof TOOL_ORDER)[number];

export const SERVER_NAME = 'devdigest';
export const SERVER_VERSION = '0.1.0';

export interface CreateServerOptions {
  api: Api;
  resolver: Resolver;
  config: Pick<Config, 'apiUrl' | 'waitSeconds'>;
  clock?: Clock;
}

export function createServer(options: CreateServerOptions): McpServer {
  const deps: ToolDeps = {
    api: options.api,
    resolver: options.resolver,
    config: options.config,
    log: logger,
    clock: options.clock ?? {},
  };
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  const registrars: Record<ToolName, () => void> = {
    [LIST_AGENTS]: () => registerListAgents(server, deps),
    [RUN_AGENT_ON_PR]: () => registerRunAgentOnPr(server, deps),
    [GET_FINDINGS]: () => registerGetFindings(server, deps),
    [GET_CONVENTIONS]: () => registerGetConventions(server, deps),
    [GET_BLAST_RADIUS]: () => registerGetBlastRadius(server, deps),
  };
  for (const name of TOOL_ORDER) registrars[name]();
  registerReviewPrPrompt(server);
  return server;
}
