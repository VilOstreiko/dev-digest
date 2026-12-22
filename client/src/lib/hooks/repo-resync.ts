"use client";

import React from "react";
import { useRepoIntelStatus, useResyncRepoIntel } from "./repo-intel";

export const RESYNC_TIMEOUT_MS = 120_000;

export type ResyncPhase = "idle" | "pending" | "timeout" | "unavailable";

export function isNewerThan(updatedAt: string | null | undefined, baseline: string | null): boolean {
  if (!updatedAt) return false;
  if (!baseline) return true;
  return Date.parse(updatedAt) > Date.parse(baseline);
}

export function useRepoResync(repoId: string, onFinished: () => void) {
  const resync = useResyncRepoIntel(repoId);
  const [phase, setPhase] = React.useState<ResyncPhase>("idle");
  const [baseline, setBaseline] = React.useState<string | null>(null);
  const [readingBaseline, setReadingBaseline] = React.useState(false);
  const pending = phase === "pending";
  const status = useRepoIntelStatus(repoId, pending);
  const updatedAt = status.data?.updatedAt ?? null;

  React.useEffect(() => {
    if (pending && isNewerThan(updatedAt, baseline)) {
      setPhase("idle");
      onFinished();
    }
  }, [pending, updatedAt, baseline, onFinished]);

  React.useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPhase("timeout"), RESYNC_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  const start = async () => {
    setReadingBaseline(true);
    const fresh = await status.refetch();
    setReadingBaseline(false);
    setBaseline(fresh.data?.updatedAt ?? null);
    resync.mutate(undefined, {
      onSuccess: (res) => setPhase(res.degraded ? "unavailable" : "pending"),
    });
  };

  return {
    phase,
    start,
    isStarting: readingBaseline || resync.isPending,
    isReady: status.data !== undefined,
  };
}
