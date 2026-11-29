"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  ConventionCandidate,
  ConventionsList,
  ConventionsSkillDraft,
  ConventionStatus,
  ExtractResult,
} from "@devdigest/shared";

export const conventionKeys = {
  list: (repoId: string) => ["conventions", repoId] as const,
  draft: (repoId: string) => ["conventions", repoId, "skill-draft"] as const,
};

export function useConventions(repoId: string) {
  return useQuery({
    queryKey: conventionKeys.list(repoId),
    queryFn: () => api.get<ConventionsList>(`/repos/${repoId}/conventions`),
    enabled: !!repoId,
  });
}

export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ExtractResult>(`/repos/${repoId}/conventions/extract`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: conventionKeys.list(repoId) });
    },
  });
}

function replaceCandidate(qc: ReturnType<typeof useQueryClient>, repoId: string, next: ConventionCandidate) {
  qc.setQueryData<ConventionsList>(conventionKeys.list(repoId), (prev) =>
    prev
      ? { ...prev, candidates: prev.candidates.map((c) => (c.id === next.id ? next : c)) }
      : prev,
  );
}

export interface UpdateConventionInput {
  id: string;
  patch: { rule?: string; status?: ConventionStatus };
}

export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateConventionInput) =>
      api.patch<ConventionCandidate>(`/conventions/${id}`, patch),
    onSuccess: (data) => replaceCandidate(qc, repoId, data),
  });
}

export function useSetConventionsStatus(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids: string[]; status: ConventionStatus }) =>
      api.post<{ updated: number }>(`/repos/${repoId}/conventions/status`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: conventionKeys.list(repoId) });
    },
  });
}

export function useDeleteConventionEvidence(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, evidenceId }: { id: string; evidenceId: string }) =>
      api.del<ConventionCandidate>(`/conventions/${id}/evidence/${evidenceId}`),
    onSuccess: (data) => replaceCandidate(qc, repoId, data),
  });
}

export function useConventionsSkillDraft(repoId: string, enabled: boolean) {
  return useQuery({
    queryKey: conventionKeys.draft(repoId),
    queryFn: () => api.get<ConventionsSkillDraft>(`/repos/${repoId}/conventions/skill-draft`),
    enabled: enabled && !!repoId,
    staleTime: 0,
    gcTime: 0,
  });
}
