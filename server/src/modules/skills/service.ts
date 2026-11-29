import type {
  Skill,
  SkillImportPreview,
  SkillInput,
  SkillPatch,
  SkillStats,
  SkillVersion,
} from '@devdigest/shared';
import { ConflictError, ValidationError } from '../../platform/errors.js';
import {
  MAX_IMPORT_BYTES,
  MAX_SKILL_BODY_BYTES,
  STATS_WINDOW_DAYS,
} from './constants.js';
import {
  isContentChange,
  isExecutablePath,
  isSafeArchivePath,
  parseSkillMarkdown,
  pickSkillEntry,
} from './domain.js';
import type { ArchiveReader, SkillsRepositoryPort } from './ports.js';

export class SkillsService {
  constructor(
    private repo: SkillsRepositoryPort,
    private archive: ArchiveReader,
  ) {}

  list(workspaceId: string): Promise<Skill[]> {
    return this.repo.list(workspaceId);
  }

  get(workspaceId: string, id: string): Promise<Skill | undefined> {
    return this.repo.getById(workspaceId, id);
  }

  async create(workspaceId: string, input: SkillInput): Promise<Skill> {
    await this.assertNameFree(workspaceId, input.name);
    return this.repo.insert({ workspaceId, ...input });
  }

  async update(workspaceId: string, id: string, patch: SkillPatch): Promise<Skill | undefined> {
    const existing = await this.repo.getById(workspaceId, id);
    if (!existing) return undefined;
    if (patch.name !== undefined && patch.name !== existing.name) {
      await this.assertNameFree(workspaceId, patch.name, id);
    }
    const { message, ...changes } = patch;
    const bump = isContentChange(existing, changes) ? { message: message ?? null } : null;
    return this.repo.update(workspaceId, id, changes, bump);
  }

  delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.delete(workspaceId, id);
  }

  async listVersions(workspaceId: string, id: string): Promise<SkillVersion[] | undefined> {
    if (!(await this.repo.getById(workspaceId, id))) return undefined;
    return this.repo.listVersions(id);
  }

  async getVersion(
    workspaceId: string,
    id: string,
    version: number,
  ): Promise<SkillVersion | undefined> {
    if (!(await this.repo.getById(workspaceId, id))) return undefined;
    return this.repo.getVersion(id, version);
  }

  async restore(workspaceId: string, id: string, version: number): Promise<Skill | undefined> {
    const existing = await this.repo.getById(workspaceId, id);
    if (!existing) return undefined;
    const snap = await this.repo.getVersion(id, version);
    if (!snap) return undefined;
    const name = snap.name ?? existing.name;
    if (name !== existing.name) await this.assertNameFree(workspaceId, name, id);
    const changes = {
      name,
      description: snap.description ?? existing.description,
      type: snap.type ?? existing.type,
      body: snap.body,
    };
    if (!isContentChange(existing, changes)) return existing;
    return this.repo.update(workspaceId, id, changes, { message: `Restored v${version}` });
  }

  async stats(workspaceId: string, id: string): Promise<SkillStats | undefined> {
    if (!(await this.repo.getById(workspaceId, id))) return undefined;
    const since = new Date(Date.now() - STATS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    return this.repo.stats(workspaceId, id, since);
  }

  async importPreview(
    workspaceId: string,
    filename: string,
    contentBase64: string,
  ): Promise<SkillImportPreview> {
    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.byteLength === 0) throw new ValidationError('The uploaded file is empty');
    if (bytes.byteLength > MAX_IMPORT_BYTES) throw new ValidationError('The uploaded file is too large (max 1 MB)');

    const lower = filename.toLowerCase();
    let text: string;
    let sourceFile = filename;
    let ignored: string[] = [];
    const warnings: string[] = [];

    if (lower.endsWith('.zip')) {
      const entries = this.archive.list(bytes);
      const unsafe = entries.filter((e) => !isSafeArchivePath(e.path));
      if (unsafe.length > 0) throw new ValidationError('The archive contains unsafe paths');
      const entry = pickSkillEntry(entries.map((e) => e.path));
      if (!entry) throw new ValidationError('No markdown file (SKILL.md) found in the archive');
      text = this.archive.readText(bytes, entry, MAX_SKILL_BODY_BYTES);
      sourceFile = entry;
      ignored = entries.map((e) => e.path).filter((p) => p !== entry);
      const executables = ignored.filter(isExecutablePath);
      if (executables.length > 0) {
        warnings.push(
          `${executables.length} executable file(s) were ignored and will never run: ${executables.join(', ')}`,
        );
      }
    } else if (/\.(md|markdown)$/.test(lower)) {
      if (bytes.byteLength > MAX_SKILL_BODY_BYTES) throw new ValidationError('The skill file is too large');
      text = bytes.toString('utf8');
    } else {
      throw new ValidationError('Upload a .md file or a .zip archive');
    }

    const fallback = sourceFile.split('/').length > 1 && /SKILL\.md$/i.test(sourceFile)
      ? sourceFile.split('/').slice(-2, -1)[0]!
      : filename;
    const parsed = parseSkillMarkdown(text, fallback);
    return {
      name: parsed.name,
      description: parsed.description,
      type: parsed.type,
      body: parsed.body,
      source_file: sourceFile,
      ignored_files: ignored,
      warnings: [...warnings, ...parsed.warnings],
      name_taken: await this.repo.nameTaken(workspaceId, parsed.name),
    };
  }

  private async assertNameFree(workspaceId: string, name: string, exceptId?: string) {
    if (await this.repo.nameTaken(workspaceId, name, exceptId)) {
      throw new ConflictError(`A skill named "${name}" already exists`);
    }
  }
}
