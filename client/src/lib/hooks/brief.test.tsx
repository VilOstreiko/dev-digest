import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { api } from "@/lib/api";
import { makeBrief, makeResponse } from "@/test/brief-fixtures";
import { useGenerateBrief, usePrBrief } from "./brief";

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
