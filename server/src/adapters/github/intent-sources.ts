import type { GitHubClient, RepoRef } from '@devdigest/shared';
import { ConfigError } from '../../platform/errors.js';

export type IntentSourceResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'no_credentials' | 'not_found' | 'fetch_failed' };

export class GitHubIntentSources {
  constructor(private github: () => Promise<GitHubClient>) {}

  getIssue(repo: RepoRef, number: number): Promise<IntentSourceResult> {
    return this.fetch(async (gh) => {
      const issue = await gh.getIssue(repo, number);
      return `${issue.title}\n\n${issue.body ?? ''}`;
    });
  }

  getFile(repo: RepoRef, path: string, ref: string): Promise<IntentSourceResult> {
    return this.fetch((gh) => gh.getFileContent(repo, path, ref));
  }

  private async fetch(read: (gh: GitHubClient) => Promise<string | null>): Promise<IntentSourceResult> {
    let gh: GitHubClient;
    try {
      gh = await this.github();
    } catch (err) {
      return { ok: false, reason: err instanceof ConfigError ? 'no_credentials' : 'fetch_failed' };
    }
    try {
      const text = await read(gh);
      return text === null ? { ok: false, reason: 'not_found' } : { ok: true, text };
    } catch (err) {
      return { ok: false, reason: (err as { status?: number }).status === 404 ? 'not_found' : 'fetch_failed' };
    }
  }
}
