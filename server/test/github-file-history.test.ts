import { describe, it, expect, vi } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';

const repo = { owner: 'o', name: 'r' };

function clientWith(graphql: ReturnType<typeof vi.fn>) {
  const client = new OctokitGitHubClient('token');
  (client as any).octokit = { graphql };
  return client;
}

describe('OctokitGitHubClient.listFileHistoryPrs', () => {
  it('sends paths as variables, aliases each file and maps the rows', async () => {
    const graphql = vi.fn().mockResolvedValue({
      repository: {
        defaultBranchRef: {
          target: {
            f0: {
              nodes: [
                {
                  associatedPullRequests: {
                    nodes: [
                      {
                        number: 7,
                        title: 'Fix',
                        mergedAt: '2026-01-01T00:00:00Z',
                        body: 'b',
                        author: { login: 'ann' },
                      },
                    ],
                  },
                },
                { associatedPullRequests: { nodes: [] } },
              ],
            },
            f1: {
              nodes: [
                {
                  associatedPullRequests: {
                    nodes: [{ number: 8, title: 'Ghost', mergedAt: null, body: null, author: null }],
                  },
                },
              ],
            },
          },
        },
      },
    });
    const client = clientWith(graphql);

    const rows = await client.listFileHistoryPrs(repo, ['src/a.ts', 'src/b "x".ts'], {
      perFile: 5,
    });

    const [query, variables] = graphql.mock.calls[0]!;
    expect(query).toContain('f0: history(path: $p0, first: $first)');
    expect(query).toContain('f1: history(path: $p1, first: $first)');
    expect(query).not.toContain('src/a.ts');
    expect(query).not.toContain('src/b');
    expect(variables).toMatchObject({
      owner: 'o',
      name: 'r',
      first: 5,
      p0: 'src/a.ts',
      p1: 'src/b "x".ts',
    });
    expect(rows).toEqual([
      {
        path: 'src/a.ts',
        number: 7,
        title: 'Fix',
        mergedAt: '2026-01-01T00:00:00Z',
        author: 'ann',
        body: 'b',
      },
      {
        path: 'src/b "x".ts',
        number: 8,
        title: 'Ghost',
        mergedAt: null,
        author: null,
        body: null,
      },
    ]);
  });

  it('returns an empty list without a call for empty paths', async () => {
    const graphql = vi.fn();
    expect(await clientWith(graphql).listFileHistoryPrs(repo, [], { perFile: 3 })).toEqual([]);
    expect(graphql).not.toHaveBeenCalled();
  });
});

describe('MockGitHubClient.listFileHistoryPrs', () => {
  it('filters fixture rows by path and defaults to empty', async () => {
    const row = (path: string, number: number) => ({
      path,
      number,
      title: 't',
      mergedAt: null,
      author: null,
      body: null,
    });
    const mock = new MockGitHubClient({ history: [row('a.ts', 1), row('b.ts', 2)] });
    expect(await mock.listFileHistoryPrs(repo, ['b.ts'], { perFile: 1 })).toEqual([row('b.ts', 2)]);
    expect(await new MockGitHubClient().listFileHistoryPrs(repo, ['a.ts'], { perFile: 1 })).toEqual([]);
  });
});
