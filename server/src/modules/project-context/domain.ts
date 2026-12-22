import type { ContextDocumentStatus, InheritedDocument } from '@devdigest/shared';

export interface DocumentFile {
  path: string;
  size: number;
  mtimeMs: number;
}

export type SkillRef = InheritedDocument['skills'][number];

export interface SkillAttachment {
  skill: SkillRef;
  paths: string[];
}

export interface AgentAttachment {
  agentId: string;
  paths: string[];
}

export interface InheritedPath {
  path: string;
  skills: SkillRef[];
}

export function documentType(path: string, roots: readonly string[]): string | null {
  const folders = path.split('/').slice(0, -1);
  return folders.reverse().find((folder) => roots.includes(folder)) ?? null;
}

export function attachmentStatus(
  size: number | undefined,
  maxBytes: number,
): ContextDocumentStatus {
  if (size === undefined) return 'missing';
  return size > maxBytes ? 'too_large' : 'ok';
}

export function rejectedPaths(
  next: readonly string[],
  saved: readonly string[],
  documents: readonly { path: string; size: number }[],
  maxBytes: number,
): string[] {
  const sizes = new Map(documents.map((d) => [d.path, d.size]));
  const kept = new Set(saved);
  return next.filter(
    (path) => !kept.has(path) && attachmentStatus(sizes.get(path), maxBytes) !== 'ok',
  );
}

export function mergeInherited(attachments: readonly SkillAttachment[]): InheritedPath[] {
  const byPath = new Map<string, SkillRef[]>();
  for (const { skill, paths } of attachments) {
    for (const path of paths) {
      const skills = byPath.get(path);
      if (skills) skills.push(skill);
      else byPath.set(path, [skill]);
    }
  }
  return [...byPath].map(([path, skills]) => ({ path, skills }));
}

export function countAgentsByPath(attachments: readonly AgentAttachment[]): Map<string, number> {
  const agentsByPath = new Map<string, Set<string>>();
  for (const { agentId, paths } of attachments) {
    for (const path of paths) {
      const agents = agentsByPath.get(path);
      if (agents) agents.add(agentId);
      else agentsByPath.set(path, new Set([agentId]));
    }
  }
  return new Map([...agentsByPath].map(([path, agents]) => [path, agents.size]));
}
