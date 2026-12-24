import { describe, it, expect, vi, afterEach } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

const repo = { owner: 'o', name: 'r' };

const pull = (sha: string) => ({
  data: {
    number: 7,
    title: 'Add retries',
    user: { login: 'ann' },
    head: { ref: 'feat/retries', sha },
    base: { ref: 'main' },
    additions: 1,
    deletions: 0,
    changed_files: 1,
    state: 'open',
    merged_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    body: 'Adds a retry loop.',
  },
});

const files = (path: string) => ({
  data: [{ filename: path, additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+a' }],
});

const commits = (sha: string) => ({
  data: [{ sha, commit: { message: `commit ${sha}`, author: null }, author: { login: 'ann' } }],
});

function clientWith(pulls: Record<'get' | 'listFiles' | 'listCommits', ReturnType<typeof vi.fn>>) {
  const client = new OctokitGitHubClient('token');
  (client as any).octokit = { rest: { pulls } };
  return client;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('OctokitGitHubClient.getPullRequest', () => {
  it('returns the newer commit with its own files when the head moves during the read', async () => {
    const client = clientWith({
      get: vi.fn().mockResolvedValueOnce(pull('sha-1')).mockResolvedValue(pull('sha-2')),
      listFiles: vi
        .fn()
        .mockResolvedValueOnce(files('src/old.ts'))
        .mockResolvedValue(files('src/new.ts')),
      listCommits: vi
        .fn()
        .mockResolvedValueOnce(commits('sha-1'))
        .mockResolvedValue(commits('sha-2')),
    });

    const detail = await client.getPullRequest(repo, 7);

    expect(detail.head_sha).toBe('sha-2');
    expect(detail.files.map((f) => f.path)).toEqual(['src/new.ts']);
    expect(detail.commits.map((c) => c.sha)).toEqual(['sha-2']);
  });

  it('returns the files of the commit the head settles on in the third round', async () => {
    const client = clientWith({
      get: vi
        .fn()
        .mockResolvedValueOnce(pull('sha-1'))
        .mockResolvedValueOnce(pull('sha-2'))
        .mockResolvedValue(pull('sha-3')),
      listFiles: vi
        .fn()
        .mockResolvedValueOnce(files('src/first.ts'))
        .mockResolvedValueOnce(files('src/second.ts'))
        .mockResolvedValue(files('src/settled.ts')),
      listCommits: vi
        .fn()
        .mockResolvedValueOnce(commits('sha-1'))
        .mockResolvedValueOnce(commits('sha-2'))
        .mockResolvedValue(commits('sha-3')),
    });

    const detail = await client.getPullRequest(repo, 7);

    expect(detail.head_sha).toBe('sha-3');
    expect(detail.files.map((f) => f.path)).toEqual(['src/settled.ts']);
    expect(detail.commits.map((c) => c.sha)).toEqual(['sha-3']);
  });

  it('gives up after reading the files three times when the head moves on every read', async () => {
    vi.useFakeTimers();
    let reads = 0;
    const listFiles = vi.fn(async () => files('src/a.ts'));
    const client = clientWith({
      get: vi.fn(async () => pull(`sha-${reads++}`)),
      listFiles,
      listCommits: vi.fn(async () => commits('sha')),
    });

    const rejected = expect(client.getPullRequest(repo, 7)).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/kept moving/),
    });
    await vi.runAllTimersAsync();
    await rejected;

    expect(listFiles).toHaveBeenCalledTimes(3);
  });

  it('retries a server error from GitHub', async () => {
    vi.useFakeTimers();
    const client = clientWith({
      get: vi.fn(async () => pull('sha-1')),
      listFiles: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('bad gateway'), { status: 502 }))
        .mockResolvedValue(files('src/a.ts')),
      listCommits: vi.fn(async () => commits('sha-1')),
    });

    const read = client.getPullRequest(repo, 7);
    await vi.runAllTimersAsync();

    expect((await read).files.map((f) => f.path)).toEqual(['src/a.ts']);
  });
});
