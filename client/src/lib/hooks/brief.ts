"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { blastKeys } from "./blast";
import { pullKeys } from "./core";
import { intentKeys } from "./intent";
import { smartDiffKeys } from "./smart-diff";
import type { PrBriefResponse, PrDetail } from "@devdigest/shared";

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
    meta: { toastOncePerOutage: true },
    refetchInterval: (query) =>
      query.state.data?.generating ? GENERATING_POLL_MS : IDLE_POLL_MS,
  });
}

export function useRefreshAfterGeneration(
  prId: string | null | undefined,
  state: PrBriefResponse | undefined,
) {
  const qc = useQueryClient();
  const previous = React.useRef<{
    prId: string | null | undefined;
    state: PrBriefResponse | undefined;
  }>({ prId, state: undefined });

  React.useEffect(() => {
    const before = previous.current;
    previous.current = { prId, state };
    if (!prId || !state) return;
    if (before.state && before.prId === prId) {
      const finished = before.state.generating && !state.generating;
      const replaced =
        state.brief !== null && state.brief.generated_at !== before.state.brief?.generated_at;
      if (!finished && !replaced) return;
    } else {
      const pull = qc.getQueryState<PrDetail>(pullKeys.detail(prId));
      if (state.generating || !state.brief || !pull?.data) return;
      const { head_sha, generated_at } = state.brief;
      if (head_sha === null || head_sha === pull.data.head_sha) return;
      if (Date.parse(generated_at) <= pull.dataUpdatedAt) return;
    }
    qc.invalidateQueries({ queryKey: pullKeys.detail(prId) });
    qc.invalidateQueries({ queryKey: blastKeys.radius(prId) });
    qc.invalidateQueries({ queryKey: blastKeys.history(prId) });
    qc.invalidateQueries({ queryKey: intentKeys.detail(prId) });
    qc.resetQueries({ queryKey: smartDiffKeys.detail(prId) });
  }, [prId, state, qc]);
}

export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  const queryKey = briefKeys.detail(prId ?? "");
  return useMutation({
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    onMutate: () => qc.cancelQueries({ queryKey }),
    onSuccess: async (data) => {
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<PrBriefResponse>(queryKey, data);
    },
  });
}
