"use client";

import React from "react";
import { hashKey, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { useRepoIntelStatus, useResyncRepoIntel, type RepoIntelState } from "./repo-intel";

export const RESYNC_TIMEOUT_MS = 120_000;
const UNATTENDED_POLL_MS = 1_500;

export type ResyncPhase = "idle" | "starting" | "pending" | "timeout" | "failed" | "unavailable";

export function isNewerThan(updatedAt: string | null | undefined, baseline: string | null): boolean {
  if (!updatedAt) return false;
  if (!baseline) return true;
  return Date.parse(updatedAt) > Date.parse(baseline);
}

interface Attempt {
  baseline: string | null;
  deadline?: ReturnType<typeof setTimeout>;
  poll?: ReturnType<typeof setTimeout>;
}

function createResyncOwner(qc: QueryClient, repoId: string) {
  const statusKey = ["repo-intel-state", repoId];
  const listeners = new Set<() => void>();
  const staleKeys = new Map<string, QueryKey>();
  let snapshot: { phase: ResyncPhase; finished: number } = { phase: "idle", finished: 0 };
  let attempt: Attempt | null = null;

  const publish = (phase: ResyncPhase, finished = snapshot.finished) => {
    snapshot = { phase, finished };
    listeners.forEach((listener) => listener());
  };

  const release = () => {
    clearTimeout(attempt?.deadline);
    clearTimeout(attempt?.poll);
    attempt = null;
  };

  const end = (phase: ResyncPhase) => {
    release();
    publish(phase);
  };

  const report = (updatedAt: string | null) => {
    if (!attempt || snapshot.phase !== "pending" || !isNewerThan(updatedAt, attempt.baseline)) return;
    release();
    staleKeys.forEach((queryKey) => qc.invalidateQueries({ queryKey, refetchType: "none" }));
    publish("idle", snapshot.finished + 1);
  };

  const pollWhileUnattended = () => {
    const current = attempt;
    if (!current) return;
    clearTimeout(current.poll);
    if (listeners.size > 0 || snapshot.phase !== "pending") return;
    current.poll = setTimeout(async () => {
      await qc.refetchQueries({ queryKey: statusKey, exact: true });
      if (attempt !== current) return;
      report(qc.getQueryData<RepoIntelState>(statusKey)?.updatedAt ?? null);
      pollWhileUnattended();
    }, UNATTENDED_POLL_MS);
  };

  const start = async (
    readBaseline: () => Promise<string | null>,
    send: () => Promise<{ degraded?: boolean }>,
  ) => {
    if (attempt) return;
    const current: Attempt = { baseline: null };
    attempt = current;
    current.deadline = setTimeout(() => end("timeout"), RESYNC_TIMEOUT_MS);
    publish("starting");
    current.baseline = await readBaseline();
    if (attempt !== current) return;
    try {
      const res = await send();
      if (attempt !== current) return;
      if (res.degraded) {
        end("unavailable");
        return;
      }
      publish("pending");
      pollWhileUnattended();
    } catch {
      if (attempt === current) end("failed");
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    pollWhileUnattended();
    return () => {
      listeners.delete(listener);
      pollWhileUnattended();
    };
  };

  return {
    subscribe,
    getSnapshot: () => snapshot,
    keepStale: (queryKey: QueryKey) => staleKeys.set(hashKey(queryKey), queryKey),
    report,
    start,
  };
}

const owners = new WeakMap<QueryClient, Map<string, ReturnType<typeof createResyncOwner>>>();

function resyncOwner(qc: QueryClient, repoId: string) {
  const byRepo = owners.get(qc) ?? new Map<string, ReturnType<typeof createResyncOwner>>();
  owners.set(qc, byRepo);
  const owner = byRepo.get(repoId) ?? createResyncOwner(qc, repoId);
  byRepo.set(repoId, owner);
  return owner;
}

export function useRepoResync(repoId: string, onFinished: () => void, staleKey?: QueryKey) {
  const owner = resyncOwner(useQueryClient(), repoId);
  const resync = useResyncRepoIntel(repoId);
  const { phase, finished } = React.useSyncExternalStore(
    owner.subscribe,
    owner.getSnapshot,
    owner.getSnapshot,
  );
  const status = useRepoIntelStatus(repoId, phase === "pending");
  const updatedAt = status.data?.updatedAt ?? null;
  const seen = React.useRef({ owner, finished });

  React.useEffect(() => {
    if (staleKey) owner.keepStale(staleKey);
  }, [owner, staleKey]);

  React.useEffect(() => {
    if (phase === "pending") owner.report(updatedAt);
  }, [owner, phase, updatedAt]);

  React.useEffect(() => {
    if (seen.current.owner === owner && seen.current.finished !== finished) onFinished();
    seen.current = { owner, finished };
  }, [owner, finished, onFinished]);

  const start = () =>
    owner.start(
      async () => (await status.refetch()).data?.updatedAt ?? null,
      () => resync.mutateAsync(),
    );

  return { phase, start, isStarting: phase === "starting", isReady: status.data !== undefined };
}
