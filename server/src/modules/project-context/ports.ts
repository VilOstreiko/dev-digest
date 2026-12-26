import type { RepoRef } from '@devdigest/shared';
import type { AgentAttachment, DocumentFile, SkillAttachment } from './domain.js';

export type { AgentAttachment, DocumentFile, SkillAttachment };

export type ProjectDocument =
  | { path: string; content: string }
  | { path: string; reason: 'missing' | 'unreadable' | 'too_large' | 'not_cloned' };

export interface ContextRepo extends RepoRef {
  clonePath: string | null;
}

export interface ProjectContextRepositoryPort {
  findRepo(workspaceId: string, repoId: string): Promise<ContextRepo | undefined>;
  agentExists(workspaceId: string, agentId: string): Promise<boolean>;
  skillExists(workspaceId: string, skillId: string): Promise<boolean>;
  listEnabledAgentIds(workspaceId: string): Promise<string[]>;
  getAgentPaths(agentId: string, repoId: string): Promise<string[]>;
  setAgentPaths(agentId: string, repoId: string, paths: string[]): Promise<void>;
  getSkillPaths(skillId: string, repoId: string): Promise<string[]>;
  setSkillPaths(skillId: string, repoId: string, paths: string[]): Promise<void>;
  listInheritedPaths(
    workspaceId: string,
    agentId: string,
    repoId: string,
  ): Promise<SkillAttachment[]>;
  listAttachmentsByAgent(workspaceId: string, repoId: string): Promise<AgentAttachment[]>;
}

export interface ContextFilesPort {
  list(repo: RepoRef): Promise<DocumentFile[] | null>;
  read(repo: RepoRef, path: string): Promise<string | null>;
}

export interface TokenCounterPort {
  count(text: string): number;
}
