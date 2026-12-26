"use client";

import { blastKeys } from "@/lib/hooks/blast";
import { useRepoResync } from "@/lib/hooks/repo-resync";

export function useBlastResync(repoId: string, prId: string) {
  return useRepoResync(repoId, undefined, blastKeys.radius(prId));
}
