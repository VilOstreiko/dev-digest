"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrIntentRecord, PrIntentResponse } from "@devdigest/shared";

export const intentKeys = {
  detail: (prId: string) => ["pr-intent", prId] as const,
};

export function usePrIntent(prId: string) {
  return useQuery({
    queryKey: intentKeys.detail(prId),
    queryFn: () => api.get<PrIntentResponse>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

export function useDeriveIntent(prId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentRecord>(`/pulls/${prId}/intent/derive`),
    onSuccess: (intent) =>
      qc.setQueryData<PrIntentResponse>(intentKeys.detail(prId), { intent }),
  });
}
