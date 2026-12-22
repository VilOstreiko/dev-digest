"use client";

import { useQueryClient } from "@tanstack/react-query";
import { blastKeys } from "@/lib/hooks/blast";
import { useRepoResync } from "@/lib/hooks/repo-resync";

export function useBlastResync(repoId: string, prId: string) {
  const qc = useQueryClient();
  const queryKey = blastKeys.radius(prId);
  return useRepoResync(repoId, () => qc.invalidateQueries({ queryKey }), queryKey);
}
