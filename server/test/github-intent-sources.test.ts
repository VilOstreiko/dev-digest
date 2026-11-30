import { describe, it, expect } from 'vitest';
import type { GitHubClient } from '@devdigest/shared';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { GitHubIntentSources } from '../src/adapters/github/intent-sources.js';
import { ConfigError } from '../src/platform/errors.js';

const REPO = { owner: 'acme', name: 'api' };

const stub = (overrides: Partial<GitHubClient>): GitHubClient =>
  Object.assign(new MockGitHubClient({ files: { 'docs/a.md': 'DOC' } }), overrides);

describe('GitHubIntentSources', () => {
  it('maps successful reads to text', async () => {
    const sources = new GitHubIntentSources(async () => stub({}));
    expect(await sources.getIssue(REPO, 5)).toEqual({ ok: true, text: 'Issue #5\n\nmock issue' });
    expect(await sources.getFile(REPO, 'docs/a.md', 'sha')).toEqual({ ok: true, text: 'DOC' });
    expect(await sources.getFile(REPO, 'missing.md', 'sha')).toEqual({ ok: false, reason: 'not_found' });
  });

  it('maps SDK and credential errors to failure reasons', async () => {
    const notFound = new GitHubIntentSources(async () =>
      stub({
        getIssue: async () => {
          throw Object.assign(new Error('nope'), { status: 404 });
        },
      }),
    );
    expect(await notFound.getIssue(REPO, 1)).toEqual({ ok: false, reason: 'not_found' });

    const boom = new GitHubIntentSources(async () =>
      stub({
        getFileContent: async () => {
          throw Object.assign(new Error('boom'), { status: 500 });
        },
      }),
    );
    expect(await boom.getFile(REPO, 'a', 'sha')).toEqual({ ok: false, reason: 'fetch_failed' });

    const noCreds = new GitHubIntentSources(async () => {
      throw new ConfigError('GITHUB_TOKEN is not configured');
    });
    expect(await noCreds.getIssue(REPO, 1)).toEqual({ ok: false, reason: 'no_credentials' });

    const noClient = new GitHubIntentSources(async () => {
      throw new Error('init failed');
    });
    expect(await noClient.getFile(REPO, 'a', 'sha')).toEqual({ ok: false, reason: 'fetch_failed' });
  });
});
