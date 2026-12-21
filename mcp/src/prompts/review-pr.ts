import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { RepoSlug } from '../domain/inputs.js';
import { GET_FINDINGS } from '../tools/get-findings.js';
import { LIST_AGENTS } from '../tools/list-agents.js';
import { RUN_AGENT_ON_PR } from '../tools/run-agent-on-pr.js';

export const REVIEW_PR_PROMPT = 'review-pr';

const argsSchema = z.object({
  repo: RepoSlug.describe('Repository as owner/name, e.g. "acme/api".'),
  pr: z.string().regex(/^\d{1,8}$/, { error: 'pr must be a pull request number (digits only).' }).describe('Pull request number, e.g. 123.'),
  agent: z.string().min(1).describe('Optional agent id or exact name; omit to choose from the list.').optional(),
});

export function buildReviewPrText(args: { repo: string; pr: string; agent?: string | undefined }): string {
  const { repo, pr, agent } = args;
  const pick = agent
    ? `Use the agent "${agent}".`
    : 'Pick the enabled agent that best fits the change (ask me if it is unclear).';
  return [
    `Review pull request ${repo}#${pr} with DevDigest.`,
    `1. Call ${LIST_AGENTS} to see the available reviewer agents. ${pick}`,
    `2. Call ${RUN_AGENT_ON_PR} with repo="${repo}", pr=${pr} and the agent id. It costs LLM calls, so run each agent once.`,
    `3. If the result status is "running", call ${GET_FINDINGS} with the returned run_id after about a minute until it finishes. Do not start the run again.`,
    '4. Summarise the verdict, the score and the CRITICAL and WARNING findings with file:line, and say what you would fix first.',
  ].join('\n');
}

export function registerReviewPrPrompt(server: McpServer): void {
  server.registerPrompt(
    REVIEW_PR_PROMPT,
    {
      title: 'Review a pull request with DevDigest',
      description:
        'Run a DevDigest reviewer agent on a pull request, wait for the review and summarise the verdict and key findings.',
      argsSchema,
    },
    (args) => ({
      messages: [{ role: 'user', content: { type: 'text', text: buildReviewPrText(args) } }],
    }),
  );
}
