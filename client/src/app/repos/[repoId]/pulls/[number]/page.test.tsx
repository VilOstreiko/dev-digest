import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { api } from "@/lib/api";
import { fakeGet, makeBrief, makeResponse, messages } from "@/test/brief-fixtures";
import { renderWithProviders } from "@/test/render";
import PRDetailPage from "./page";

const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { query: "" };
  return {
    state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    replace: (url: string) => {
      state.query = url.split("?")[1] ?? "";
      listeners.forEach((listener) => listener());
    },
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useParams: () => ({ repoId: "repo1", number: "7" }),
    useRouter: () => ({ replace: nav.replace, push: nav.replace }),
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(nav.subscribe, () => nav.state.query)),
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { full_name: "acme/app" } }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn() },
}));

const PR = {
  id: "pr1",
  number: 7,
  title: "Rate limit logins",
  author: "dev",
  branch: "feat/limit",
  base: "main",
  status: "open",
  head_sha: "abc123",
  body: null,
  additions: 1,
  deletions: 0,
  files_count: 1,
  files: [{ path: "src/limit.ts", additions: 1, deletions: 0, patch: "@@ -1,0 +12,1 @@\n+limited line" }],
  commits: [],
};

const scrolled: Element[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  nav.state.query = "";
  scrolled.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this);
  };
  vi.mocked(api.get)
    .mockReset()
    .mockImplementation(
      fakeGet({
        "/repos/repo1/pulls": () => [PR],
        "/pulls/pr1": () => PR,
        "/pulls/pr1/brief": () => makeResponse({ brief: makeBrief() }),
        "/pulls/pr1/reviews": () => [],
        "/pulls/pr1/runs": () => [],
        "/pulls/pr1/runs/active": () => [],
        "/pulls/pr1/comments": () => [],
        "/pulls/pr1/intent": () => ({ intent: null }),
        "/pulls/pr1/blast-radius": () => ({
          changed_symbols: [],
          downstream: [],
          summary: "",
          degraded: false,
          reason: null,
          index_status: "full",
          indexed_sha: "abc123",
          unindexed_symbols: [],
        }),
        "/pulls/pr1/history": () => ({ history: [], degraded: false, reason: null }),
        "/pulls/pr1/smart-diff": () => ({
          groups: [],
          split_suggestion: { too_big: false, total_lines: 1, proposed_splits: [] },
        }),
        "/agents": () => [],
      }),
    );
});

afterEach(() => {
  cleanup();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
  vi.useRealTimers();
});

const tick = (ms = 1) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function settle() {
  for (let i = 0; i < 4; i += 1) await tick();
}

async function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
}

describe("PR page navigation from the brief", () => {
  it("opens Files changed at the line, and scrolls there again on a second visit", async () => {
    renderWithProviders(<PRDetailPage />, messages);
    await settle();
    expect(screen.queryByText("limited line")).not.toBeInTheDocument();

    await click("src/limit.ts:12");
    expect(nav.state.query).toContain("tab=diff");
    expect(screen.getByText("limited line")).toBeInTheDocument();
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toHaveTextContent("limited line");
    expect(scrolled[0]).not.toHaveTextContent("src/limit.ts");

    await click(/Overview/);
    expect(screen.queryByText("limited line")).not.toBeInTheDocument();

    await click("src/limit.ts:12");
    expect(scrolled).toHaveLength(2);
    expect(scrolled[1]).toHaveTextContent("limited line");

    await click(/Overview/);
    await click(/Files changed/);
    expect(screen.getByText("limited line")).toBeInTheDocument();
    expect(scrolled).toHaveLength(2);
  });
});
