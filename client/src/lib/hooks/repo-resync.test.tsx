import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRepoResync } from "./repo-resync";

const T1 = "2026-12-22T10:00:00.000Z";
const T2 = "2026-12-22T11:00:00.000Z";
const T3 = "2026-12-22T12:00:00.000Z";

function wrap({
  strict = false,
  onMutationError,
}: { strict?: boolean; onMutationError?: (error: Error) => void } = {}) {
  const qc = new QueryClient({
    mutationCache: new MutationCache({ onError: onMutationError }),
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const Mode = strict ? React.StrictMode : React.Fragment;
  return ({ children }: { children: React.ReactNode }) => (
    <Mode>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </Mode>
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
    failPosts: false,
    repoUpdatedAt: {} as Record<string, string>,
    hold: { GET: false, POST: false },
    held: [] as Array<() => void>,
    gets: 0,
    posts: 0,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method === "POST" ? "POST" : "GET";
      const repoId = new URL(url).pathname.split("/")[2]!;
      if (method === "POST") server.posts += 1;
      else server.gets += 1;
      const response = () => {
        const failed = method === "POST" ? server.failPosts : server.failGets;
        if (failed) return json({ error: { code: "internal", message: "boom" } }, 500);
        if (method === "POST") return json({ status: "queued" }, 202);
        return json(indexState(server.repoUpdatedAt[repoId] ?? server.updatedAt));
      };
      if (!server.hold[method]) return Promise.resolve(response());
      server.hold[method] = false;
      return new Promise<Response>((resolve) => server.held.push(() => resolve(response())));
    }),
  );
  return server;
}

async function mountResync(options?: Parameters<typeof wrap>[0]) {
  const server = stubResyncServer();
  const onFinished = vi.fn();
  const view = renderHook(() => useRepoResync("r1", onFinished), { wrapper: wrap(options) });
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

  it.each([
    { read: "succeeds", request: "is accepted", failGets: false, failPosts: false, reported: 0 },
    { read: "fails", request: "fails", failGets: true, failPosts: true, reported: 1 },
  ])(
    "still sends one resync when the page is left and the index-state read then $read and the request $request",
    async ({ failGets, failPosts, reported }) => {
      const onMutationError = vi.fn();
      const { result, server, onFinished, unmount, click, release } = await mountResync({
        onMutationError,
      });

      server.hold.GET = true;
      await click();
      expect(result.current.phase).toBe("starting");
      expect(server.posts).toBe(0);
      unmount();

      server.failGets = failGets;
      server.failPosts = failPosts;
      await release(0);
      server.updatedAt = T2;
      await advance(4_600);

      expect(server.posts).toBe(1);
      expect(onMutationError).toHaveBeenCalledTimes(reported);
      expect(onFinished).not.toHaveBeenCalled();
    },
  );

  it("sends no resync when the read answers after the timeout and the page is left", async () => {
    const { result, server, unmount, click, release } = await mountResync();

    server.hold.GET = true;
    await click();
    await advance(120_000);
    expect(result.current.phase).toBe("timeout");
    unmount();
    await release(0);

    expect(server.posts).toBe(0);
  });

  it("sends one resync per click and still times out under StrictMode", async () => {
    const { result, server, click } = await mountResync({ strict: true });

    await click();
    expect(server.posts).toBe(1);
    expect(result.current.phase).toBe("pending");

    await advance(120_000);
    expect(result.current.phase).toBe("timeout");
    expect(server.posts).toBe(1);
  });
});

function sharedClientPages(options?: Parameters<typeof wrap>[0]) {
  const server = stubResyncServer();
  const wrapper = wrap(options);
  const open = async (repoId = "r1") => {
    const onFinished = vi.fn();
    const view = renderHook(() => useRepoResync(repoId, onFinished), { wrapper });
    if (vi.isFakeTimers()) await advance(0);
    else await waitFor(() => expect(view.result.current.isReady).toBe(true));
    const click = async () => {
      act(() => {
        void view.result.current.start();
      });
      await advance(0);
    };
    return { ...view, onFinished, click };
  };
  const release = async (index: number) => {
    await act(async () => server.held[index]!());
    await advance(0);
  };
  return { server, open, release };
}

describe("useRepoResync across pages of one client", () => {
  it("sends no resync when the page was left and the read answers only after 120 s", async () => {
    const { server, open, release } = sharedClientPages();
    const page = await open();
    vi.useFakeTimers();

    server.hold.GET = true;
    await page.click();
    expect(server.held).toHaveLength(1);
    page.unmount();
    await advance(120_000);
    await release(0);

    expect(server.posts).toBe(0);
  });

  it("keeps one running attempt per repository and accepts a new one once it has ended", async () => {
    const { server, open, release } = sharedClientPages();
    const first = await open();
    vi.useFakeTimers();

    server.hold.GET = true;
    await first.click();
    const second = await open();
    await second.click();
    await release(0);
    expect(server.posts).toBe(1);

    first.unmount();
    second.unmount();
    const returned = await open();
    expect(returned.result.current.phase).toBe("pending");
    await returned.click();
    expect(server.posts).toBe(1);

    server.updatedAt = T2;
    await advance(1_600);
    expect(returned.result.current.phase).toBe("idle");
    await returned.click();
    expect(server.posts).toBe(2);
    expect(returned.result.current.phase).toBe("pending");
  });

  it("keeps the attempts of two repositories apart", async () => {
    const { server, open } = sharedClientPages();
    server.repoUpdatedAt = { r1: T1, r2: T1 };
    const one = await open("r1");
    const two = await open("r2");
    vi.useFakeTimers();

    await one.click();
    expect(one.result.current.phase).toBe("pending");
    expect(two.result.current.phase).toBe("idle");
    await two.click();
    expect(server.posts).toBe(2);

    server.repoUpdatedAt.r2 = T2;
    await advance(1_600);
    expect(two.result.current.phase).toBe("idle");
    expect(two.onFinished).toHaveBeenCalledTimes(1);
    expect(one.result.current.phase).toBe("pending");
    expect(one.onFinished).not.toHaveBeenCalled();
  });

  it.each([
    { mode: "without StrictMode", strict: false },
    { mode: "under StrictMode", strict: true },
  ])("stops reading the index state 120 s after the click when no page is open, $mode", async ({ strict }) => {
    const { server, open } = sharedClientPages({ strict });
    const page = await open();
    vi.useFakeTimers();

    await page.click();
    expect(page.result.current.phase).toBe("pending");
    page.unmount();
    const atLeave = server.gets;
    await advance(4_600);
    expect(server.gets).toBeGreaterThan(atLeave);

    await advance(120_000);
    const atLimit = server.gets;
    await advance(10_000);
    expect(server.gets).toBe(atLimit);
    expect(server.posts).toBe(1);
  });
});
