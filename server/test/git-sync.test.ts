import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';

const ref = { owner: 'acme', name: 'app' };

describe('SimpleGitClient against a shallow clone', () => {
  let tmp: string;
  let origin: string;
  let client: SimpleGitClient;

  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd: origin, encoding: 'utf8' },
    ).trim();

  const commit = async (file: string) => {
    await writeFile(join(origin, file), file);
    git('add', file);
    git('commit', '-m', file);
    return git('rev-parse', 'HEAD');
  };

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'dd-git-sync-'));
    origin = await mkdtemp(join(tmp, 'origin-'));
    git('init', '-b', 'develop');
    await commit('first.md');
    client = new SimpleGitClient(join(tmp, 'clones'));
    await client.clone(ref, pathToFileURL(origin).href, { depth: 1 });
  });

  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it('reports the remote default branch and syncs the clone to its newest commit', async () => {
    const newest = await commit('second.md');

    const branch = await client.defaultBranch(ref);
    expect(branch).toBe('develop');

    const { head } = await client.sync(ref, branch!);
    expect(head).toBe(newest);
    expect(await readFile(join(client.clonePathFor(ref), 'second.md'), 'utf8')).toBe('second.md');
  });

  it('follows a default branch that changed after the shallow clone', async () => {
    git('checkout', '-b', 'trunk');
    const newest = await commit('on-trunk.md');

    const branch = await client.defaultBranch(ref);
    expect(branch).toBe('trunk');

    const { head } = await client.sync(ref, branch!);
    expect(head).toBe(newest);
    expect(await readFile(join(client.clonePathFor(ref), 'on-trunk.md'), 'utf8')).toBe(
      'on-trunk.md',
    );
  });
});
