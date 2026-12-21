import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blastKeys, useBlastRadius, usePrHistory } from "./blast";

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

function mockFetch(body: unknown) {
  const spy = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
  vi.stubGlobal("fetch", spy);
  return spy;
}

afterEach(() => vi.unstubAllGlobals());

describe("blast hooks", () => {
  it("keys hold the pull request id", () => {
    expect(blastKeys.radius("pr-1")).toEqual(["blast-radius", "pr-1"]);
    expect(blastKeys.history("pr-1")).toEqual(["pr-history", "pr-1"]);
    expect(blastKeys.radius("pr-2")).not.toEqual(blastKeys.radius("pr-1"));
  });

  it("makes no request without a prId", () => {
    const spy = mockFetch({});
    const wrapper = wrap();
    renderHook(() => useBlastRadius(""), { wrapper });
    renderHook(() => usePrHistory(""), { wrapper });
    expect(spy).not.toHaveBeenCalled();
  });

  it("fetches the blast radius and the history for a prId", async () => {
    const spy = mockFetch({ ok: true });
    const wrapper = wrap();
    const radius = renderHook(() => useBlastRadius("pr-1"), { wrapper });
    const history = renderHook(() => usePrHistory("pr-1"), { wrapper });
    await waitFor(() => expect(radius.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(history.result.current.isSuccess).toBe(true));
    const urls = spy.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(urls.some((u) => u.endsWith("/pulls/pr-1/blast-radius"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/pulls/pr-1/history"))).toBe(true);
  });
});
