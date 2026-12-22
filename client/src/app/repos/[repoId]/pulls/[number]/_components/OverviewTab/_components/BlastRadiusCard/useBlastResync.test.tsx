import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBlastRadius } from "@/lib/hooks/blast";
import { useBlastResync } from "./useBlastResync";

const T1 = "2026-12-22T10:00:00.000Z";
const T2 = "2026-12-22T11:00:00.000Z";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useBlastResync", () => {
  it("reads the blast radius exactly once more when the resync finishes", async () => {
    const server = { updatedAt: T1, radiusReads: 0 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") return json({ status: "queued" }, 202);
        if (new URL(url).pathname === "/pulls/pr1/blast-radius") {
          server.radiusReads += 1;
          return json({ indexed_sha: server.updatedAt });
        }
        return json({ status: "full", updatedAt: server.updatedAt });
      }),
    );
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
    });
    const { result } = renderHook(
      () => ({ radius: useBlastRadius("pr1"), resync: useBlastResync("r1", "pr1") }),
      {
        wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
      },
    );
    await waitFor(() => expect(result.current.radius.data?.indexed_sha).toBe(T1));
    await waitFor(() => expect(result.current.resync.isReady).toBe(true));
    vi.useFakeTimers();

    act(() => {
      void result.current.resync.start();
    });
    await advance(0);
    expect(result.current.resync.phase).toBe("pending");
    expect(server.radiusReads).toBe(1);

    server.updatedAt = T2;
    await advance(5_000);

    expect(result.current.radius.data?.indexed_sha).toBe(T2);
    expect(server.radiusReads).toBe(2);
  });
});
