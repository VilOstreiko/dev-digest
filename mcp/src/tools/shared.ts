import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { DevDigestApi } from '../api/client.js';
import type { Resolver } from '../api/resolve.js';
import type { Config } from '../config.js';
import type { Formatted } from '../domain/format.js';
import { Limit, PrNumber, RepoSlug, ResponseFormat } from '../domain/inputs.js';
import type { Logger } from '../logger.js';

export type Api = Pick<
  DevDigestApi,
  'listAgents' | 'startReview' | 'listRuns' | 'listReviews' | 'listConventions' | 'getBlastRadius' | 'getPrHistory'
>;

export interface Clock {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface ToolDeps {
  api: Api;
  resolver: Resolver;
  config: Pick<Config, 'apiUrl' | 'waitSeconds'>;
  log: Logger;
  clock: Clock;
}

export const READ_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const RUN_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const;

export const repoField = RepoSlug.describe('Repository as owner/name, e.g. "acme/api".');
export const prField = PrNumber.describe('Pull request number, e.g. 123.');
export const responseFormatField = ResponseFormat.default('concise').describe(
  'concise (default): key fields only. detailed: adds rationale, suggestions and ids.',
);
export const limitField = (fallback: number) => Limit.default(fallback);

export const SeverityOut = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);

export const CountsSchema = z.object({
  CRITICAL: z.number(),
  WARNING: z.number(),
  SUGGESTION: z.number(),
});

export const FindingSchema = z.object({
  severity: SeverityOut,
  title: z.string(),
  location: z.string(),
  id: z.string().optional(),
  category: z.string().optional(),
  rationale: z.string().optional(),
  suggestion: z.string().optional(),
  confidence: z.number().optional(),
  scope: z.string().optional(),
});

export function ok<S extends object>(formatted: Formatted<S>): CallToolResult {
  return {
    content: [{ type: 'text', text: formatted.text }],
    structuredContent: { ...formatted.structured },
  };
}
