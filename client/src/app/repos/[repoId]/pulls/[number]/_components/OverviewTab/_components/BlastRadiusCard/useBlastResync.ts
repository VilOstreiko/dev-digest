"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { blastKeys } from "@/lib/hooks/blast";
import { useRepoIntelStatus, useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { RESYNC_TIMEOUT_MS } from "./constants";
import { isNewerThan } from "./helpers";

export type ResyncPhase = "idle" | "pending" | "timeout" | "unavailable";

export function useBlastResync(repoId: string, prId: string) {
  const qc = useQueryClient();
  const resync = useResyncRepoIntel(repoId);
  const [phase, setPhase] = React.useState<ResyncPhase>("idle");
  const [baseline, setBaseline] = React.useState<string | null>(null);
  const pending = phase === "pending";
  const status = useRepoIntelStatus(repoId, pending);
  const updatedAt = status.data?.updatedAt ?? null;

  React.useEffect(() => {
    if (pending && isNewerThan(updatedAt, baseline)) {
      setPhase("idle");
      qc.invalidateQueries({ queryKey: blastKeys.radius(prId) });
    }
  }, [pending, updatedAt, baseline, prId, qc]);

  React.useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPhase("timeout"), RESYNC_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  const start = () => {
    setBaseline(updatedAt);
    resync.mutate(undefined, {
      onSuccess: (res) => setPhase(res.degraded ? "unavailable" : "pending"),
    });
  };

  return { phase, start, isStarting: resync.isPending };
}
