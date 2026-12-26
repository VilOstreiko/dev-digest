import { z } from 'zod';

export const ContextDocument = z.object({
  path: z.string(),
  type: z.string(),
  size: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
  used_by_agents: z.number().int().nonnegative(),
});
export type ContextDocument = z.infer<typeof ContextDocument>;

export const ContextDocumentList = z.object({
  search_roots: z.array(z.string()),
  documents: z.array(ContextDocument),
});
export type ContextDocumentList = z.infer<typeof ContextDocumentList>;

export const ContextDocumentContent = ContextDocument.extend({
  content: z.string(),
});
export type ContextDocumentContent = z.infer<typeof ContextDocumentContent>;

export const ContextDocumentStatus = z.enum(['ok', 'missing', 'too_large']);
export type ContextDocumentStatus = z.infer<typeof ContextDocumentStatus>;

export const AttachedDocument = z.object({
  path: z.string(),
  type: z.string().nullable(),
  tokens: z.number().int().nonnegative(),
  status: ContextDocumentStatus,
});
export type AttachedDocument = z.infer<typeof AttachedDocument>;

export const InheritedDocument = AttachedDocument.extend({
  skills: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type InheritedDocument = z.infer<typeof InheritedDocument>;

export const SkillContext = z.object({
  documents: z.array(AttachedDocument),
});
export type SkillContext = z.infer<typeof SkillContext>;

export const AgentContext = SkillContext.extend({
  inherited: z.array(InheritedDocument),
});
export type AgentContext = z.infer<typeof AgentContext>;

export const SetContextInput = z.object({
  repo_id: z.string().uuid(),
  paths: z.array(z.string().min(1)),
});
export type SetContextInput = z.infer<typeof SetContextInput>;
