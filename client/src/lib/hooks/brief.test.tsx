import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { api } from "@/lib/api";
import { makeBrief, makeResponse } from "@/test/brief-fixtures";
import { useGenerateBrief, usePrBrief, useRefreshAfterGeneration } from "./brief";
import { usePullDetail } from "./core";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn() },
}));

let server: PrBriefResponse;

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(api.get).mockReset().mockImplementation(async <T,>() => server as T);
  vi.mocked(api.post).mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms = 1) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function renderBriefHooks() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => ({ query: usePrBrief("pr1"), generate: useGenerateBrief("pr1") }), {
    wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  });
}

function renderRefreshingPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(
    () => {
      const brief = usePrBrief("pr1");
      useRefreshAfterGeneration("pr1", brief.data);
      return { brief, pull: usePullDetail("pr1") };
    },
    {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    },
  );
}

describe("useRefreshAfterGeneration", () => {
  let title: string;

  beforeEach(() => {
    title = "files of the old commit";
    vi.mocked(api.get).mockImplementation(
      async <T,>(path: string) => (path === "/pulls/pr1" ? { title } : server) as T,
    );
  });

  const older = makeBrief();
  const newer = makeBrief({ generated_at: "2026-12-23T11:00:00.000Z" });

  it.each<[string, PrBriefResponse, PrBriefResponse, number]>([
    [
      "a generation ends",
      makeResponse({ generating: true }),
      makeResponse({ brief: newer }),
      3_000,
    ],
    [
      "a generation fails",
      makeResponse({ generating: true, brief: older }),
      makeResponse({ brief: older, error: { code: "timeout", key: null } }),
      3_000,
    ],
    [
      "a brief made in another tab arrives",
      makeResponse({ brief: older }),
      makeResponse({ brief: newer }),
      15_000,
    ],
  ])("loads the PR again when %s", async (_case, before, after, interval) => {
    server = before;
    const { result } = renderRefreshingPage();
    await tick();
    expect(result.current.pull.data?.title).toBe("files of the old commit");

    title = "files of the new commit";
    server = after;
    await tick(interval);
    await tick();

    expect(result.current.pull.data?.title).toBe("files of the new commit");
  });

  it("leaves the PR alone on the first load and on unchanged polls", async () => {
    server = makeResponse({ brief: older });
    const { result } = renderRefreshingPage();
    await tick();
    expect(result.current.brief.data?.brief).not.toBeNull();

    title = "files of the new commit";
    await tick(15_000);
    await tick(15_000);
    await tick();

    expect(result.current.pull.data?.title).toBe("files of the old commit");
  });
});

describe("useRefreshAfterGeneration on the first state", () => {
  let headSha: string;
  let loads: number;

  beforeEach(() => {
    headSha = "abc123";
    loads = 0;
    vi.mocked(api.get).mockImplementation(async <T,>(path: string) => {
      if (path !== "/pulls/pr1") return server as T;
      loads += 1;
      return { head_sha: headSha } as T;
    });
  });

  async function loadPrThenBrief(loadedAt: string) {
    vi.setSystemTime(new Date(loadedAt));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => usePullDetail("pr1"), { wrapper });
    await tick();
    expect(loads).toBe(1);

    const mountBrief = async () => {
      const hook = renderHook(
        () => {
          const brief = usePrBrief("pr1");
          useRefreshAfterGeneration("pr1", brief.data);
          return brief;
        },
        { wrapper },
      );
      await tick();
      await tick();
      expect(hook.result.current.data?.brief).not.toBeNull();
      return hook;
    };
    return { qc, mountBrief };
  }

  it("loads the PR once when the brief is newer and made for another commit", async () => {
    server = makeResponse({ brief: makeBrief({ head_sha: "def456" }) });
    const { qc, mountBrief } = await loadPrThenBrief("2026-12-23T09:00:00.000Z");
    headSha = "def456";
    const first = await mountBrief();
    expect(loads).toBe(2);

    first.unmount();
    qc.removeQueries({ queryKey: ["pr-brief", "pr1"] });
    await mountBrief();
    expect(loads).toBe(2);
  });

  it.each<[string, string | null, string]>([
    ["is for the same commit", "abc123", "2026-12-23T09:00:00.000Z"],
    ["has no commit", null, "2026-12-23T09:00:00.000Z"],
    ["was generated before the PR was loaded", "def456", "2026-12-23T11:00:00.000Z"],
  ])("does not load the PR again when the brief %s", async (_case, briefSha, loadedAt) => {
    server = makeResponse({ brief: makeBrief({ head_sha: briefSha, stale: true }) });
    const { mountBrief } = await loadPrThenBrief(loadedAt);

    await mountBrief();

    expect(loads).toBe(1);
  });
});

describe("usePrBrief", () => {
  it("shows a stored brief on mount with GET requests only", async () => {
    server = makeResponse({ brief: makeBrief() });
    const { result } = renderBriefHooks();
    await tick();

    expect(result.current.query.data?.brief?.summary).toBe(makeBrief().summary);
    expect(api.get).toHaveBeenCalledWith("/pulls/pr1/brief");
    await tick(60_000);
    expect(api.post).not.toHaveBeenCalled();
  });

  it("picks up a generation started elsewhere and polls until the brief arrives", async () => {
    server = makeResponse();
    const { result } = renderBriefHooks();
    await tick();
    expect(result.current.query.data?.generating).toBe(false);

    server = makeResponse({ generating: true });
    await tick(15_000);
    expect(result.current.query.data?.generating).toBe(true);

    server = makeResponse({ brief: makeBrief() });
    await tick(3_000);
    expect(result.current.query.data).toEqual(server);
  });

  it("puts the generating state of the accepted request into the cache at once", async () => {
    server = makeResponse();
    const { result } = renderBriefHooks();
    await tick();
    vi.mocked(api.post).mockImplementation(async <T,>() => {
      server = makeResponse({ generating: true });
      return server as T;
    });

    await act(async () => void (await result.current.generate.mutateAsync()));
    await tick();

    expect(api.post).toHaveBeenCalledWith("/pulls/pr1/brief");
    expect(result.current.query.data?.generating).toBe(true);
  });
});
