"use client";

import React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";

export const smartDiffKeys = {
  detail: (prId: string) => ["smart-diff", prId] as const,
};

export function useSmartDiff(prId: string | null | undefined) {
  return useQuery({
    queryKey: smartDiffKeys.detail(prId ?? ""),
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}

export function useRefreshAfterRuns(prId: string | null | undefined, running: boolean) {
  const qc = useQueryClient();
  const wasRunning = React.useRef(running);

  React.useEffect(() => {
    if (wasRunning.current && !running && prId) {
      qc.invalidateQueries({ queryKey: ["reviews", prId] });
      qc.invalidateQueries({ queryKey: smartDiffKeys.detail(prId) });
      qc.invalidateQueries({ queryKey: ["pr-runs", prId] });
    }
    wasRunning.current = running;
  }, [running, prId, qc]);
}
