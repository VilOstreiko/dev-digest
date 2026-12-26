import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CloneMarkdownFiles } from '../src/adapters/clone-files/markdown.js';
import { EXCLUDED_DIRS } from '../src/modules/repo-intel/constants.js';

const ref = { owner: 'acme', name: 'app' };
const excluded = ['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', 'out', 'vendor'];

const kept = [
  '.devdigest/specs/hidden.md',
  'a/b/c/insights/deep.md',
  'docs/specs/api.md',
  'specs/top.md',
];

describe('CloneMarkdownFiles', () => {
  let tmp: string;
  let root: string;
  let files: CloneMarkdownFiles;

  const put = async (base: string, path: string, content: string) => {
    await mkdir(dirname(join(base, path)), { recursive: true });
    await writeFile(join(base, path), content);
  };

  beforeAll(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'dd-clone-md-'));
    root = join(tmp, 'clone');
    for (const path of kept) await put(root, path, `# ${path}`);
    for (const folder of excluded) {
      await put(root, `${folder}/specs/skipped.md`, 'skipped');
      await put(root, `docs/${folder}/skipped.md`, 'skipped');
    }
    await put(root, 'docs/notes.txt', 'not markdown');
    await put(tmp, 'outside/secret.md', 'secret');
    await symlink(join(tmp, 'outside/secret.md'), join(root, 'docs/linked-file.md'));
    await symlink(join(tmp, 'outside'), join(root, 'docs/linked-folder'));
    await symlink(join(root, 'specs/top.md'), join(root, 'docs/alias.md'));
    files = new CloneMarkdownFiles(() => root, EXCLUDED_DIRS);
  });

  afterAll(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it('lists markdown at any depth, keeping hidden folders and skipping excluded folders and symlinks', async () => {
    const listed = await files.list(ref);

    expect(listed?.map((f) => f.path).sort()).toEqual(kept);
    expect(listed?.find((f) => f.path === 'specs/top.md')?.size).toBe(
      Buffer.byteLength('# specs/top.md'),
    );
  });

  it('reads a listed file but nothing outside the clone or behind a symlink', async () => {
    expect(await files.read(ref, 'docs/specs/api.md')).toBe('# docs/specs/api.md');

    expect(await files.read(ref, '../outside/secret.md')).toBeNull();
    expect(await files.read(ref, 'docs/../../outside/secret.md')).toBeNull();
    expect(await files.read(ref, 'docs/linked-file.md')).toBeNull();
    expect(await files.read(ref, 'docs/linked-folder/secret.md')).toBeNull();
    expect(await files.read(ref, 'docs/alias.md')).toBeNull();
  });

  it('reports a clone folder that cannot be read as null', async () => {
    const missing = new CloneMarkdownFiles(() => join(tmp, 'absent'), EXCLUDED_DIRS);

    expect(await missing.list(ref)).toBeNull();
  });
});
