import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRefreshAfterRuns } from "./smart-diff";

function setup(initial: boolean) {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const hook = renderHook(({ running }) => useRefreshAfterRuns("pr-1", running), {
    wrapper,
    initialProps: { running: initial },
  });
  return { spy, hook };
}

describe("useRefreshAfterRuns", () => {
  it("invalidates reviews, smart diff and run history only when a run settles", () => {
    const { spy, hook } = setup(false);
    hook.rerender({ running: false });
    expect(spy).not.toHaveBeenCalled();

    hook.rerender({ running: true });
    expect(spy).not.toHaveBeenCalled();

    hook.rerender({ running: false });
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toEqual([["reviews", "pr-1"], ["smart-diff", "pr-1"], ["pr-runs", "pr-1"]]);
  });
});
