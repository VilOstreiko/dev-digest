import type { Dirent } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { RepoRef } from '@devdigest/shared';

export interface MarkdownFile {
  path: string;
  size: number;
  mtimeMs: number;
}

const MARKDOWN_EXT = '.md';
const UNSAFE_SEGMENTS = ['', '.', '..'];

export class CloneMarkdownFiles {
  constructor(
    private clonePathFor: (repo: RepoRef) => string,
    private excludedDirs: readonly string[],
  ) {}

  async list(repo: RepoRef): Promise<MarkdownFile[] | null> {
    const root = this.clonePathFor(repo);
    let entries: Dirent[];
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return null;
    }
    const found: MarkdownFile[] = [];
    await this.collect(root, '', entries, found);
    return found;
  }

  async read(repo: RepoRef, path: string): Promise<string | null> {
    if (path.split('/').some((segment) => UNSAFE_SEGMENTS.includes(segment))) return null;
    try {
      const file = join(await realpath(this.clonePathFor(repo)), path);
      if ((await realpath(file)) !== file) return null;
      return await readFile(file, 'utf8');
    } catch {
      return null;
    }
  }

  private async collect(
    root: string,
    folder: string,
    entries: Dirent[],
    found: MarkdownFile[],
  ): Promise<void> {
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (this.excludedDirs.includes(entry.name)) continue;
        const children = await readdir(join(root, path), { withFileTypes: true }).catch(() => []);
        await this.collect(root, path, children, found);
      } else if (entry.isFile() && entry.name.endsWith(MARKDOWN_EXT)) {
        const stats = await lstat(join(root, path)).catch(() => null);
        if (stats) found.push({ path, size: stats.size, mtimeMs: stats.mtimeMs });
      }
    }
  }
}
