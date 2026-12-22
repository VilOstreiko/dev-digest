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

function stubResyncServer() {
  const server = {
    updatedAt: T1,
    failGets: false,
    hold: { GET: false, POST: false },
    held: [] as Array<() => void>,
    gets: 0,
    posts: 0,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) => {
      const method = init?.method === "POST" ? "POST" : "GET";
      if (method === "POST") server.posts += 1;
      else server.gets += 1;
      const response = () => {
        if (method === "POST") return json({ status: "queued" }, 202);
        if (server.failGets) return json({ error: { code: "internal", message: "boom" } }, 500);
        return json(indexState(server.updatedAt));
      };
      if (!server.hold[method]) return Promise.resolve(response());
      server.hold[method] = false;
      return new Promise<Response>((resolve) => server.held.push(() => resolve(response())));
    }),
  );
  return server;
}

async function mountResync() {
  const server = stubResyncServer();
  const onFinished = vi.fn();
  const view = renderHook(() => useRepoResync("r1", onFinished), { wrapper: wrap() });
  await waitFor(() => expect(view.result.current.isReady).toBe(true));
  vi.useFakeTimers();
  const click = async () => {
    act(() => {
      void view.result.current.start();
    });
    await advance(0);
  };
  const release = async (index: number) => {
    await act(async () => server.held[index]!());
    await advance(0);
  };
  return { ...view, server, onFinished, click, release };
}

describe("useRepoResync limits", () => {
  it("gives up 120 s after the click when the index-state read hangs, and ignores its late answer", async () => {
    const { result, server, click, release } = await mountResync();

    server.hold.GET = true;
    await click();
    await advance(119_000);
    expect(result.current.phase).toBe("starting");
    expect(result.current.isStarting).toBe(true);
    await advance(1_000);
    expect(result.current.phase).toBe("timeout");
    expect(result.current.isStarting).toBe(false);

    await release(0);
    expect(server.posts).toBe(0);
    expect(result.current.phase).toBe("timeout");

    server.hold.GET = true;
    await click();
    await advance(120_000);
    expect(result.current.phase).toBe("timeout");
    await click();
    expect(result.current.phase).toBe("pending");
    await release(1);
    expect(server.posts).toBe(1);
    expect(result.current.phase).toBe("pending");
  });

  it("gives up 120 s after the click when the resync request hangs, and stays there after a late 202", async () => {
    const { result, server, click, release } = await mountResync();

    server.hold.POST = true;
    await click();
    expect(server.posts).toBe(1);
    await advance(119_000);
    expect(result.current.isStarting).toBe(true);
    await advance(1_000);
    expect(result.current.phase).toBe("timeout");
    expect(result.current.isStarting).toBe(false);

    await release(0);
    expect(result.current.phase).toBe("timeout");
  });

  it("counts the 120 s from the click, not from the accepted resync", async () => {
    const { result, server, click, release } = await mountResync();

    server.hold.GET = true;
    await click();
    await advance(100_000);
    await release(0);
    expect(result.current.phase).toBe("pending");

    await advance(19_000);
    expect(result.current.phase).toBe("pending");
    await advance(1_000);
    expect(result.current.phase).toBe("timeout");
  });

  it("still resyncs when the index-state read fails and waits for a value newer than the cached one", async () => {
    const { result, server, onFinished, click } = await mountResync();

    server.failGets = true;
    await click();
    expect(server.posts).toBe(1);
    expect(result.current.phase).toBe("pending");

    server.failGets = false;
    await advance(3_100);
    expect(result.current.phase).toBe("pending");
    expect(onFinished).not.toHaveBeenCalled();

    server.updatedAt = T2;
    await advance(1_600);
    expect(result.current.phase).toBe("idle");
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("sends no resync when the page is left before the index-state read answers", async () => {
    const { server, unmount, click, release } = await mountResync();

    server.hold.GET = true;
    await click();
    expect(server.held).toHaveLength(1);
    unmount();
    await release(0);

    expect(server.posts).toBe(0);
  });
});
