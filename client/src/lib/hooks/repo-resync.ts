"use client";

import React from "react";
import { useRepoIntelStatus, useResyncRepoIntel } from "./repo-intel";

export const RESYNC_TIMEOUT_MS = 120_000;

export type ResyncPhase = "idle" | "starting" | "pending" | "timeout" | "failed" | "unavailable";

export function isNewerThan(updatedAt: string | null | undefined, baseline: string | null): boolean {
  if (!updatedAt) return false;
  if (!baseline) return true;
  return Date.parse(updatedAt) > Date.parse(baseline);
}

export function useRepoResync(repoId: string, onFinished: () => void) {
  const resync = useResyncRepoIntel(repoId);
  const [phase, setPhase] = React.useState<ResyncPhase>("idle");
  const [baseline, setBaseline] = React.useState<string | null>(null);
  const attemptRef = React.useRef(0);
  const pending = phase === "pending";
  const running = pending || phase === "starting";
  const status = useRepoIntelStatus(repoId, pending);
  const updatedAt = status.data?.updatedAt ?? null;

  React.useEffect(() => {
    if (pending && isNewerThan(updatedAt, baseline)) {
      setPhase("idle");
      onFinished();
    }
  }, [pending, updatedAt, baseline, onFinished]);

  React.useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      attemptRef.current += 1;
      setPhase("timeout");
    }, RESYNC_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [running]);

  React.useEffect(
    () => () => {
      attemptRef.current += 1;
    },
    [],
  );

  const start = async () => {
    const attempt = ++attemptRef.current;
    setPhase("starting");
    const fresh = await status.refetch();
    if (attempt !== attemptRef.current) return;
    setBaseline(fresh.data?.updatedAt ?? null);
    resync.mutate(undefined, {
      onSuccess: (res) => {
        if (attempt === attemptRef.current) setPhase(res.degraded ? "unavailable" : "pending");
      },
      onError: () => {
        if (attempt === attemptRef.current) setPhase("failed");
      },
    });
  };

  return { phase, start, isStarting: phase === "starting", isReady: status.data !== undefined };
}
