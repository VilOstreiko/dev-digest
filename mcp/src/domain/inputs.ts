import { z } from 'zod';

export const REPO_SLUG = /^(?!.*\.\.)[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
export const REPO_SLUG_MESSAGE = 'repo must be owner/name, e.g. "acme/api".';
export const MIN_PR = 1;
export const MAX_PR = 10_000_000;

export const RepoSlug = z.string({ error: REPO_SLUG_MESSAGE }).regex(REPO_SLUG, { error: REPO_SLUG_MESSAGE });

export const PrNumber = z
  .number({ error: `pr must be an integer from ${MIN_PR} to ${MAX_PR}.` })
  .int({ error: 'pr must be an integer.' })
  .min(MIN_PR, { error: `pr must be at least ${MIN_PR}.` })
  .max(MAX_PR, { error: `pr must be at most ${MAX_PR}.` });

export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
export const SeverityEnum = z.enum(SEVERITIES, { error: 'severity must be CRITICAL, WARNING or SUGGESTION.' });
export type SeverityLevel = z.infer<typeof SeverityEnum>;

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const Limit = z
  .number({ error: `limit must be an integer from 1 to ${MAX_LIMIT}.` })
  .int({ error: 'limit must be an integer.' })
  .min(1, { error: 'limit must be at least 1.' })
  .max(MAX_LIMIT, { error: `limit must be at most ${MAX_LIMIT}.` });

export const ResponseFormat = z.enum(['concise', 'detailed'], {
  error: 'response_format must be concise or detailed.',
});
export type ResponseFormat = z.infer<typeof ResponseFormat>;

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}
