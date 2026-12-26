import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { contextKeys, useContextDocuments } from "./project-context";
import { useRepoResync } from "./repo-resync";

const T1 = "2026-12-22T10:00:00.000Z";
const T2 = "2026-12-22T11:00:00.000Z";
const T3 = "2026-12-22T12:00:00.000Z";

function wrap({
  onMutationError,
  onQueryError,
}: {
  strict?: boolean;
  onMutationError?: (error: Error) => void;
  onQueryError?: (error: Error) => void;
} = {}) {
  const qc = new QueryClient({
    queryCache: new QueryCache({ onError: onQueryError }),
    mutationCache: new MutationCache({ onError: onMutationError }),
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
    failPosts: false,
    offline: false,
    degraded: false,
    documents: ["specs/old.md"],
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
      if (new URL(url).pathname.endsWith("/context")) {
        return Promise.resolve(
          json({ search_roots: ["specs"], documents: server.documents.map((path) => ({ path })) }),
        );
      }
      if (method === "POST") server.posts += 1;
      else server.gets += 1;
      const response = () => {
        const failed = method === "POST" ? server.failPosts : server.failGets;
        if (failed) return json({ error: { code: "internal", message: "boom" } }, 500);
        if (method === "POST") {
          return json({ status: "queued", degraded: server.degraded }, 202);
        }
        return json(indexState(server.repoUpdatedAt[repoId] ?? server.updatedAt));
      };
      if (server.offline && method === "GET") return Promise.reject(new TypeError("Failed to fetch"));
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
  const view = renderHook(() => useRepoResync("r1", onFinished), {
    wrapper: wrap(options),
    reactStrictMode: options?.strict,
  });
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
  const open = async (repoId = "r1", staleKey?: readonly unknown[]) => {
    const onFinished = vi.fn();
    const view = renderHook(() => useRepoResync(repoId, onFinished, staleKey), {
      wrapper,
      reactStrictMode: options?.strict,
    });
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
  return { server, open, release, wrapper };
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

const BLAST_KEY = ["blast-radius", "pr1"] as const;

type ResyncServer = ReturnType<typeof stubResyncServer>;

const endings = [
  { outcome: "timeout", respond: null },
  { outcome: "failed", respond: (server: ResyncServer) => (server.failPosts = true) },
  { outcome: "unavailable", respond: (server: ResyncServer) => (server.degraded = true) },
].flatMap((ending) => [
  { ...ending, mode: "without StrictMode", strict: false },
  { ...ending, mode: "under StrictMode", strict: true },
]);

describe("useRepoResync ended attempts", () => {
  it.each(endings)(
    "shows a $outcome attempt only to the consumer that started it, and only once, $mode",
    async ({ outcome, respond, strict }) => {
      const { server, open, release } = sharedClientPages({ strict });
      const other = await open("r1", contextKeys.all);
      let starter = await open("r1", BLAST_KEY);
      vi.useFakeTimers();
      const startHeld = async () => {
        server.failPosts = false;
        server.degraded = false;
        server.hold.POST = true;
        await starter.click();
      };
      const end = async () => {
        if (!respond) return advance(120_000);
        respond(server);
        await release(server.held.length - 1);
      };
      const leave = async () => {
        starter.unmount();
        await advance(0);
      };

      await startHeld();
      await end();
      expect(starter.result.current.phase).toBe(outcome);
      expect(other.result.current.phase).toBe("idle");
      await leave();
      starter = await open("r1", BLAST_KEY);
      expect(starter.result.current.phase).toBe("idle");

      await startHeld();
      await leave();
      await end();
      expect(other.result.current.phase).toBe("idle");
      starter = await open("r1", BLAST_KEY);
      expect(starter.result.current.phase).toBe(outcome);
      await leave();
      starter = await open("r1", BLAST_KEY);
      expect(starter.result.current.phase).toBe("idle");
    },
  );

  it("keeps a consumer with another stale key busy while the attempt runs and sends no second resync", async () => {
    const { server, open, release } = sharedClientPages();
    const card = await open("r1", BLAST_KEY);
    const page = await open("r1", contextKeys.all);
    vi.useFakeTimers();

    server.hold.GET = true;
    await card.click();
    expect(page.result.current.isStarting).toBe(true);
    await page.click();
    await release(0);

    expect(page.result.current.phase).toBe("pending");
    await page.click();
    expect(server.posts).toBe(1);
  });
});

describe("useRepoResync with no page open", () => {
  it("refreshes a document list that is mounted when the refresh finishes", async () => {
    const { server, open, wrapper } = sharedClientPages();
    const page = await open("r1", contextKeys.all);
    vi.useFakeTimers();
    await page.click();
    page.unmount();

    const tab = renderHook(() => useContextDocuments("r1"), { wrapper });
    await advance(0);
    const paths = () => tab.result.current.data?.documents.map((d) => d.path);
    expect(paths()).toEqual(["specs/old.md"]);

    server.documents = ["specs/new.md"];
    server.updatedAt = T2;
    await advance(1_600);

    expect(paths()).toEqual(["specs/new.md"]);
  });

  it.each([
    { failure: "a 500", set: (server: ResyncServer, on: boolean) => (server.failGets = on) },
    { failure: "a network error", set: (server: ResyncServer, on: boolean) => (server.offline = on) },
  ])("keeps reading without reporting after $failure, until a good read or 120 s", async ({ set }) => {
    const onQueryError = vi.fn();
    const { server, open } = sharedClientPages({ onQueryError });
    let page = await open();
    vi.useFakeTimers();

    await page.click();
    set(server, true);
    await advance(1_600);
    expect(onQueryError).toHaveBeenCalled();

    page.unmount();
    onQueryError.mockClear();
    const atLeave = server.gets;
    await advance(4_600);
    expect(server.gets).toBeGreaterThan(atLeave + 1);

    set(server, false);
    server.updatedAt = T2;
    await advance(1_600);
    const atFinish = server.gets;
    await advance(10_000);
    expect(server.gets).toBe(atFinish);

    page = await open();
    expect(page.result.current.phase).toBe("idle");
    await page.click();
    expect(server.posts).toBe(2);
    set(server, true);
    page.unmount();
    await advance(120_000);
    const atLimit = server.gets;
    await advance(10_000);
    expect(server.gets).toBe(atLimit);
    expect(onQueryError).not.toHaveBeenCalled();
  });
});
