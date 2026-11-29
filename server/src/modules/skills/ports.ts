import type { Skill, SkillSource, SkillStats, SkillType, SkillVersion } from '@devdigest/shared';

export interface NewSkill {
  workspaceId: string;
  name: string;
  description: string;
  type: SkillType;
  source: SkillSource;
  body: string;
  enabled: boolean;
}

export interface SkillChanges {
  name?: string;
  description?: string;
  type?: SkillType;
  body?: string;
  enabled?: boolean;
}

export interface SkillsRepositoryPort {
  list(workspaceId: string): Promise<Skill[]>;
  getById(workspaceId: string, id: string): Promise<Skill | undefined>;
  nameTaken(workspaceId: string, name: string, exceptId?: string): Promise<boolean>;
  insert(values: NewSkill): Promise<Skill>;
  update(
    workspaceId: string,
    id: string,
    changes: SkillChanges,
    bump: { message: string | null } | null,
  ): Promise<Skill | undefined>;
  delete(workspaceId: string, id: string): Promise<boolean>;
  listVersions(skillId: string): Promise<SkillVersion[]>;
  getVersion(skillId: string, version: number): Promise<SkillVersion | undefined>;
  stats(workspaceId: string, skillId: string, since: Date): Promise<SkillStats>;
}

export interface ArchiveEntry {
  path: string;
  size: number;
}

export interface ArchiveReader {
  list(archive: Uint8Array): ArchiveEntry[];
  readText(archive: Uint8Array, path: string, maxBytes: number): string;
}
