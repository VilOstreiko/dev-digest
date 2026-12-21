import type { FileHistoryPr, GitHubClient, RepoRef } from '@devdigest/shared';
import { ConfigError } from '../../platform/errors.js';

export type FileHistoryResult =
  | { ok: true; items: FileHistoryPr[] }
  | { ok: false; reason: 'no_token' | 'github_error' };

export class GitHubFileHistory {
  constructor(private github: () => Promise<GitHubClient>) {}

  async list(repo: RepoRef, paths: string[], perFile: number): Promise<FileHistoryResult> {
    let gh: GitHubClient;
    try {
      gh = await this.github();
    } catch (err) {
      return { ok: false, reason: err instanceof ConfigError ? 'no_token' : 'github_error' };
    }
    try {
      const items = await gh.listFileHistoryPrs(repo, paths, { perFile });
      return { ok: true, items };
    } catch {
      return { ok: false, reason: 'github_error' };
    }
  }
}
