import { describe, it, expect } from 'vitest';
import type { FileHistoryPr, GitHubClient } from '@devdigest/shared';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { GitHubFileHistory } from '../src/adapters/github/file-history.js';
import { ConfigError } from '../src/platform/errors.js';

const REPO = { owner: 'acme', name: 'api' };

const row = (path: string, number: number): FileHistoryPr => ({
  path,
  number,
  title: `PR ${number}`,
  mergedAt: '2026-01-01T00:00:00Z',
  author: 'dev',
  body: null,
});

describe('GitHubFileHistory', () => {
  it('returns the history rows for the requested paths', async () => {
    const history = [row('a.ts', 1), row('b.ts', 2)];
    const adapter = new GitHubFileHistory(async () => new MockGitHubClient({ history }));
    expect(await adapter.list(REPO, ['a.ts'], 5)).toEqual({ ok: true, items: [row('a.ts', 1)] });
  });

  it('maps a missing token and SDK failures to failure reasons', async () => {
    const noToken = new GitHubFileHistory(async () => {
      throw new ConfigError('GITHUB_TOKEN is not configured');
    });
    expect(await noToken.list(REPO, ['a.ts'], 5)).toEqual({ ok: false, reason: 'no_token' });

    const other = new GitHubFileHistory(async () => {
      throw new Error('boom');
    });
    expect(await other.list(REPO, ['a.ts'], 5)).toEqual({ ok: false, reason: 'github_error' });

    const failing = new GitHubFileHistory(async () =>
      Object.assign(new MockGitHubClient({}), {
        listFileHistoryPrs: async () => {
          throw new Error('graphql down');
        },
      }) as GitHubClient,
    );
    expect(await failing.list(REPO, ['a.ts'], 5)).toEqual({ ok: false, reason: 'github_error' });
  });
});
