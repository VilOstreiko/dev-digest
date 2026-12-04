"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadiusResponse, PrHistoryResponse } from "@devdigest/shared";

export const blastKeys = {
  radius: (prId: string) => ["blast-radius", prId] as const,
  history: (prId: string) => ["pr-history", prId] as const,
};

export function useBlastRadius(prId: string) {
  return useQuery({
    queryKey: blastKeys.radius(prId),
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast-radius`),
    enabled: !!prId,
  });
}

export function usePrHistory(prId: string) {
  return useQuery({
    queryKey: blastKeys.history(prId),
    queryFn: () => api.get<PrHistoryResponse>(`/pulls/${prId}/history`),
    enabled: !!prId,
  });
}
