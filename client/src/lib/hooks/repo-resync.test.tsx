import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRepoResync } from "./repo-resync";

const T1 = "2026-12-22T10:00:00.000Z";
const T2 = "2026-12-22T11:00:00.000Z";
const T3 = "2026-12-22T12:00:00.000Z";

function wrap() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const indexState = (updatedAt: string) => ({
  status: "full",
  filesIndexed: 3,
  filesSkipped: 0,
  lastIndexedSha: "abc",
  updatedAt,
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useRepoResync", () => {
  it("measures completion against the server's index time read just before the resync", async () => {
    let serverUpdatedAt = T1;
    let holdNextGet = false;
    let releaseGet = () => {};
    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        requests.push(`${method} ${new URL(url).pathname}`);
        if (method === "POST") return Promise.resolve(json({ status: "queued" }, 202));
        const response = () => json(indexState(serverUpdatedAt));
        if (!holdNextGet) return Promise.resolve(response());
        holdNextGet = false;
        return new Promise<Response>((resolve) => {
          releaseGet = () => resolve(response());
        });
      }),
    );
    const onFinished = vi.fn();
    const { result } = renderHook(() => useRepoResync("r1", onFinished), { wrapper: wrap() });
    await waitFor(() => expect(result.current.isReady).toBe(true));

    vi.useFakeTimers();
    serverUpdatedAt = T2;
    holdNextGet = true;
    requests.length = 0;

    act(() => {
      void result.current.start();
    });
    await advance(0);
    expect(requests).toEqual(["GET /repos/r1/index-state"]);
    expect(result.current.isStarting).toBe(true);

    await act(async () => releaseGet());
    await advance(0);
    expect(requests.slice(0, 2)).toEqual(["GET /repos/r1/index-state", "POST /repos/r1/resync"]);
    expect(result.current.phase).toBe("pending");

    requests.length = 0;
    await advance(4_600);
    expect(requests).toContain("GET /repos/r1/index-state");
    expect(result.current.phase).toBe("pending");
    expect(onFinished).not.toHaveBeenCalled();

    serverUpdatedAt = T3;
    await advance(1_600);
    expect(result.current.phase).toBe("idle");
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});
