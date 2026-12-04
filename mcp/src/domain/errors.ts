import { ApiError } from '../api/client.js';
import { ResolveError } from '../api/resolve.js';
import type { Logger } from '../logger.js';
import { InputError } from './inputs.js';

export type ToolError = {
  isError: true;
  content: Array<{ type: 'text'; text: string }>;
};

export interface ErrorContext {
  apiUrl: string;
  log: Logger;
  repo?: string;
  pr?: number;
  startingReview?: boolean;
}

const fail = (text: string): ToolError => ({ isError: true, content: [{ type: 'text', text }] });

export function describeError(err: unknown, ctx: ErrorContext): string | undefined {
  if (err instanceof InputError) return err.message;

  if (err instanceof ResolveError) {
    switch (err.kind) {
      case 'repo_not_found':
        return `Repository ${err.subject} is not added to DevDigest. Add it in the DevDigest UI (Repos), then retry.`;
      case 'pr_not_found':
        return `PR #${err.subject} not found in ${ctx.repo ?? 'the repository'}. Check the number; DevDigest lists open and recently closed PRs.`;
      case 'run_not_found':
        return `Run ${err.subject} not found on ${ctx.repo ?? 'the repository'}#${ctx.pr ?? '?'}. Call devdigest_get_findings without run_id to see the latest reviews.`;
      case 'agent_not_found':
        return `Agent "${err.subject}" not found. Call devdigest_list_agents and pass an id from it.`;
      case 'agent_ambiguous':
        return `Agent name "${err.subject}" matches ${err.count ?? 'several'} agents. Pass the id from devdigest_list_agents.`;
    }
  }

  if (err instanceof ApiError) {
    switch (err.kind) {
      case 'unreachable':
        return `DevDigest API not reachable at ${ctx.apiUrl}. Start it with ./scripts/dev.sh, or set DEVDIGEST_API_URL (try http://127.0.0.1:3001).`;
      case 'rate_limited':
        return ctx.startingReview
          ? 'DevDigest allows 10 review starts per minute. Wait a minute, or read existing results with devdigest_get_findings(repo, pr).'
          : 'DevDigest API rate limit reached. Wait a minute, then retry.';
      case 'not_found':
        if (ctx.repo !== undefined && ctx.pr !== undefined) {
          return `PR #${ctx.pr} not found in ${ctx.repo}. Check the number; DevDigest lists open and recently closed PRs.`;
        }
        return `Not found in the DevDigest API (${err.path ?? 'unknown path'}). Check the inputs.`;
      case 'contract':
        return `Unexpected response from the DevDigest API (${err.method ?? 'GET'} ${err.path ?? ''}). The API and devdigest-mcp may be out of sync: rebuild mcp/ and restart the API.`;
      case 'validation':
        return `The DevDigest API rejected the request: ${err.message}`;
      case 'server':
        return `The DevDigest API returned an error${err.status !== undefined ? ` (HTTP ${err.status})` : ''}. Check the API logs, then retry.`;
    }
  }

  return undefined;
}

export function toToolError(err: unknown, ctx: ErrorContext): ToolError {
  const text = describeError(err, ctx);
  if (text !== undefined) {
    if (err instanceof ApiError && err.kind !== 'unreachable') {
      ctx.log.warn('tool call failed', { kind: err.kind, status: err.status, path: err.path });
    }
    return fail(text);
  }
  ctx.log.error('unexpected error', {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  return fail('Unexpected error in devdigest-mcp; details are in its stderr log.');
}
