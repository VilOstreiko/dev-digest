"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type {
  AgentContext,
  ContextDocumentContent,
  ContextDocumentList,
  SetContextInput,
  SkillContext,
} from "@devdigest/shared";

export const contextKeys = {
  all: ["context"] as const,
  documents: (repoId: string) => ["context", "documents", repoId] as const,
  repoDocument: (repoId: string) => ["context", "document", repoId] as const,
  document: (repoId: string, path: string) => ["context", "document", repoId, path] as const,
  agents: ["context", "agent"] as const,
  agent: (agentId: string, repoId: string) => ["context", "agent", agentId, repoId] as const,
  skill: (skillId: string, repoId: string) => ["context", "skill", skillId, repoId] as const,
};

export function useContextDocuments(repoId: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.documents(repoId ?? ""),
    queryFn: () => api.get<ContextDocumentList>(`/repos/${repoId}/context`),
    enabled: !!repoId,
  });
}

export function useContextDocument(
  repoId: string | null | undefined,
  path: string | null | undefined,
) {
  return useQuery({
    queryKey: contextKeys.document(repoId ?? "", path ?? ""),
    queryFn: () =>
      api.get<ContextDocumentContent>(
        `/repos/${repoId}/context/document?path=${encodeURIComponent(path ?? "")}`,
      ),
    enabled: !!repoId && !!path,
  });
}

export function useAgentContext(
  agentId: string | null | undefined,
  repoId: string | null | undefined,
) {
  return useQuery({
    queryKey: contextKeys.agent(agentId ?? "", repoId ?? ""),
    queryFn: () => api.get<AgentContext>(`/agents/${agentId}/context?repo_id=${repoId}`),
    enabled: !!agentId && !!repoId,
  });
}

export function useSkillContext(
  skillId: string | null | undefined,
  repoId: string | null | undefined,
) {
  return useQuery({
    queryKey: contextKeys.skill(skillId ?? "", repoId ?? ""),
    queryFn: () => api.get<SkillContext>(`/skills/${skillId}/context?repo_id=${repoId}`),
    enabled: !!skillId && !!repoId,
  });
}

function invalidateDocuments(qc: QueryClient, repoId: string) {
  qc.invalidateQueries({ queryKey: contextKeys.documents(repoId) });
  qc.invalidateQueries({ queryKey: contextKeys.repoDocument(repoId) });
}

export function useSaveAgentContext(agentId: string, repoId: string) {
  const qc = useQueryClient();
  const queryKey = contextKeys.agent(agentId, repoId);
  return useMutation({
    scope: { id: `context:agent:${agentId}:${repoId}` },
    mutationFn: (paths: string[]) =>
      api.put<AgentContext>(`/agents/${agentId}/context`, {
        repo_id: repoId,
        paths,
      } satisfies SetContextInput),
    onMutate: () => qc.cancelQueries({ queryKey }),
    onSuccess: async (data) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData(queryKey, data);
      invalidateDocuments(qc, repoId);
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey });
    },
  });
}

export function useSaveSkillContext(skillId: string, repoId: string) {
  const qc = useQueryClient();
  const queryKey = contextKeys.skill(skillId, repoId);
  return useMutation({
    scope: { id: `context:skill:${skillId}:${repoId}` },
    mutationFn: (paths: string[]) =>
      api.put<SkillContext>(`/skills/${skillId}/context`, {
        repo_id: repoId,
        paths,
      } satisfies SetContextInput),
    onMutate: () => qc.cancelQueries({ queryKey }),
    onSuccess: async (data) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData(queryKey, data);
      invalidateDocuments(qc, repoId);
      qc.invalidateQueries({ queryKey: contextKeys.agents });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey });
    },
  });
}

export function isRepoNotCloned(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  return (error.details as { reason?: unknown } | undefined)?.reason === "not_cloned";
}
