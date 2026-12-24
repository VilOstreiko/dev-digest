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

const DOC_FILE = {
  path: "docs/limits.md",
  additions: 1,
  deletions: 0,
  patch: "@@ -1,0 +3,1 @@\n+documented limit",
};

const groupOf = (role: string, path: string) => ({
  role,
  files: [{ path, additions: 1, deletions: 0, finding_lines: [] }],
});

const server = {
  pr: (): unknown => PR,
  brief: makeResponse(),
  groups: [] as ReturnType<typeof groupOf>[],
};

function finishGeneration() {
  server.pr = () => ({ ...PR, files_count: 2, files: [...PR.files, DOC_FILE] });
  server.groups = [groupOf("core", "src/limit.ts"), groupOf("docs", DOC_FILE.path)];
  server.brief = makeResponse({
    brief: makeBrief({ review_focus: [{ file: DOC_FILE.path, line: 3, reason: "Documented." }] }),
  });
}

beforeEach(() => {
  server.pr = () => PR;
  server.brief = makeResponse({ brief: makeBrief() });
  server.groups = [];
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
        "/pulls/pr1": () => server.pr(),
        "/pulls/pr1/brief": () => server.brief,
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
          groups: server.groups,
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

describe("PR page after a generation", () => {
  it.each([
    ["was not opened before", false],
    ["was opened before", true],
  ])(
    "opens a file the generation loaded, expanded, when Files changed %s",
    async (_case, openedBefore) => {
      server.brief = makeResponse({ generating: true });
      server.groups = [groupOf("core", "src/limit.ts")];
      renderWithProviders(<PRDetailPage />, messages);
      await settle();
      if (openedBefore) {
        await click(/Files changed/);
        expect(screen.getByText("limited line")).toBeInTheDocument();
        expect(screen.queryByText("docs/limits.md")).not.toBeInTheDocument();
        await click(/Overview/);
      }

      finishGeneration();
      await tick(3_000);
      await settle();
      await click("docs/limits.md:3");

      expect(nav.state.query).toContain("tab=diff");
      expect(screen.getByText("documented limit")).toBeInTheDocument();
      expect(scrolled.at(-1)).toHaveTextContent("documented limit");
    },
  );

  it("waits for the new file list when the file is clicked while the page loads it", async () => {
    server.brief = makeResponse({ generating: true });
    renderWithProviders(<PRDetailPage />, messages);
    await settle();

    finishGeneration();
    const loaded = server.pr();
    let deliver = () => {};
    const pending = new Promise((resolve) => {
      deliver = () => resolve(loaded);
    });
    server.pr = () => pending;
    await tick(3_000);
    await settle();
    await click("docs/limits.md:3");

    expect(nav.state.query).not.toContain("tab=diff");
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();

    await act(async () => deliver());
    await settle();

    expect(nav.state.query).toContain("tab=diff");
    expect(screen.getByText("documented limit")).toBeInTheDocument();
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
  });

  it("keeps the page when loading the PR again fails", async () => {
    server.brief = makeResponse({ generating: true });
    renderWithProviders(<PRDetailPage />, messages);
    await settle();
    expect(screen.getByText("Rate limit logins")).toBeInTheDocument();

    const failingLoad = vi.fn(() => Promise.reject(new Error("GitHub is down")));
    server.pr = failingLoad;
    server.brief = makeResponse({ brief: makeBrief() });
    await tick(3_000);
    await settle();

    expect(failingLoad).toHaveBeenCalled();
    expect(screen.getByText("Rate limit logins")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load this pull request")).not.toBeInTheDocument();
    await click("src/limit.ts:12");
    expect(screen.getByText("limited line")).toBeInTheDocument();
  });
});
