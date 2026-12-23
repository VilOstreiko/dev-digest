"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrBriefResponse } from "@devdigest/shared";

const GENERATING_POLL_MS = 3_000;
const IDLE_POLL_MS = 15_000;

export const briefKeys = {
  detail: (prId: string) => ["pr-brief", prId] as const,
};

export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.detail(prId ?? ""),
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data?.generating ? GENERATING_POLL_MS : IDLE_POLL_MS,
  });
}

export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  const queryKey = briefKeys.detail(prId ?? "");
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    onMutate: () => qc.cancelQueries({ queryKey }),
    onSuccess: (data) => qc.setQueryData<PrBriefResponse>(queryKey, data),
  });
}
