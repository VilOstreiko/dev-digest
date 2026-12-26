import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, configure, fireEvent, screen } from "@testing-library/react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { fakeGet, makeBrief, makeFinding, makeResponse, makeReview, messages } from "@/test/brief-fixtures";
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
  grouping: Promise.resolve() as Promise<unknown>,
  reviews: [] as unknown[],
  comments: [] as unknown[],
  agents: [] as unknown[],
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
  server.grouping = Promise.resolve();
  server.reviews = [];
  server.comments = [];
  server.agents = [];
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
        "/pulls/pr1/reviews": () => server.reviews,
        "/pulls/pr1/runs": () => [],
        "/pulls/pr1/runs/active": () => [],
        "/pulls/pr1/comments": () => server.comments,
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
        "/pulls/pr1/smart-diff": async () => {
          await server.grouping;
          return {
            groups: server.groups,
            split_suggestion: { too_big: false, total_lines: 1, proposed_splits: [] },
          };
        },
        "/agents": () => server.agents,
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

const present = (text: string) => screen.queryByText(text) !== null;

describe("PR page after a reference was opened", () => {
  afterEach(() => configure({ reactStrictMode: false }));

  it("scrolls once, so later order and group changes neither scroll nor expand again", async () => {
    server.pr = () => ({ ...PR, files: [{ ...PR.files[0]!, additions: 5_000 }] });
    server.groups = [groupOf("docs", "src/limit.ts")];
    renderWithProviders(<PRDetailPage />, messages);
    await settle();

    await click("src/limit.ts:12");
    expect(present("limited line")).toBe(true);
    expect(scrolled).toHaveLength(1);

    await click("Original order");
    expect(present("src/limit.ts")).toBe(true);
    expect(present("limited line")).toBe(false);

    await click("Smart order");
    expect(present("src/limit.ts")).toBe(false);
    await click(/^Docs/);
    expect(present("src/limit.ts")).toBe(true);
    expect(present("limited line")).toBe(false);

    await click(/^Docs/);
    await click(/^Docs/);
    expect(present("limited line")).toBe(false);
    expect(scrolled).toHaveLength(1);

    await click(/Overview/);
    await click("src/limit.ts:12");
    expect(present("limited line")).toBe(true);
    expect(scrolled).toHaveLength(2);
    expect(scrolled[1]).toHaveTextContent("limited line");
  });

  it.each<[string, boolean, number, boolean]>([
    ["the line", false, 12, false],
    ["the file header for a line that is not shown", false, 99, true],
    ["the line in Strict Mode", true, 12, false],
    ["the file header in Strict Mode", true, 99, true],
  ])(
    "still scrolls to %s when the grouping arrives after the click",
    async (_case, strict, line, header) => {
      configure({ reactStrictMode: strict });
      server.brief = makeResponse({
        brief: makeBrief({ review_focus: [{ file: "src/limit.ts", line, reason: "Key." }] }),
      });
      server.groups = [groupOf("docs", "src/limit.ts")];
      let arrive = () => {};
      server.grouping = new Promise<void>((resolve) => {
        arrive = resolve;
      });
      renderWithProviders(<PRDetailPage />, messages);
      await settle();

      await click(`src/limit.ts:${line}`);
      expect(present("limited line")).toBe(false);
      expect(scrolled).toHaveLength(0);

      await act(async () => arrive());
      await settle();

      expect(present("limited line")).toBe(true);
      expect(scrolled.length).toBeGreaterThan(0);
      for (const element of scrolled) {
        expect(element).toHaveTextContent("limited line");
        if (header) expect(element).toHaveTextContent("src/limit.ts");
        else expect(element).not.toHaveTextContent("src/limit.ts");
      }
      const scrolls = scrolled.length;

      await click("Original order");
      await click("Smart order");
      expect(scrolled).toHaveLength(scrolls);
    },
  );
});

const LIMIT = "src/limit.ts";
const OTHER_DOC = { path: "docs/other.md", additions: 1, deletions: 0, patch: null };

const group = (role: string, ...paths: string[]) => ({
  role,
  files: paths.flatMap((path) => groupOf(role, path).files),
});

function holdGrouping() {
  let release = () => {};
  let fail = () => {};
  server.grouping = new Promise<void>((resolve, reject) => {
    release = () => resolve();
    fail = () => reject(new Error("grouping failed"));
  });
  return { release, fail };
}

let client: QueryClient;

function CaptureClient() {
  client = useQueryClient();
  return null;
}

async function activateOnCachedGroups(cached: ReturnType<typeof group>[]) {
  server.pr = () => ({
    ...PR,
    files_count: 2,
    files: [{ ...PR.files[0]!, additions: 5_000 }, OTHER_DOC],
  });
  server.groups = cached;
  renderWithProviders(
    <>
      <CaptureClient />
      <PRDetailPage />
    </>,
    messages,
  );
  await settle();
  await click(/Files changed/);
  await click(/Overview/);
  const refetch = holdGrouping();
  await click(`${LIMIT}:12`);
  return refetch;
}

async function finish(end: () => void) {
  await act(async () => end());
  await settle();
}

async function refetchEverything() {
  server.grouping = Promise.resolve();
  await act(async () => void client.invalidateQueries());
  await settle();
}

function expectScrolledToTheLineOnScreen() {
  const last = scrolled.at(-1)!;
  expect(last.isConnected).toBe(true);
  expect(last).toHaveTextContent("limited line");
  expect(last).not.toHaveTextContent(LIMIT);
}

const roleButton = (name: RegExp) => screen.getByRole("button", { name });

describe("PR page when the cached grouping is fetched again after a reference", () => {
  afterEach(() => configure({ reactStrictMode: false }));

  it.each([
    ["", false],
    [" in Strict Mode", true],
  ])("opens the file in the flat list when the fetch fails%s", async (_case, strict) => {
    configure({ reactStrictMode: strict });
    const refetch = await activateOnCachedGroups([group("core", LIMIT)]);

    await finish(refetch.fail);

    expect(screen.getByText(/Smart grouping is unavailable/)).toBeInTheDocument();
    expect(present("limited line")).toBe(true);
    expectScrolledToTheLineOnScreen();
  });

  it.each<[string, ReturnType<typeof group>[], ReturnType<typeof group>[], RegExp, boolean]>([
    ["an empty collapsed group", [group("core", LIMIT)], [group("docs", LIMIT)], /^Docs/, false],
    [
      "a collapsed group that had files",
      [group("core", LIMIT), group("docs", OTHER_DOC.path)],
      [group("docs", OTHER_DOC.path, LIMIT)],
      /^Docs/,
      false,
    ],
    ["an empty open group", [group("docs", LIMIT)], [group("tests", LIMIT)], /^Tests/, false],
    [
      "an empty collapsed group in Strict Mode",
      [group("core", LIMIT)],
      [group("boilerplate", LIMIT)],
      /^Boilerplate/,
      true,
    ],
    [
      "a collapsed group that had files in Strict Mode",
      [group("core", LIMIT), group("docs", OTHER_DOC.path)],
      [group("docs", OTHER_DOC.path, LIMIT)],
      /^Docs/,
      true,
    ],
  ])("follows the file into %s", async (_case, cached, fresh, role, strict) => {
    configure({ reactStrictMode: strict });
    const refetch = await activateOnCachedGroups(cached);
    server.groups = fresh;

    await finish(refetch.release);

    expect(roleButton(role)).toHaveAttribute("aria-expanded", "true");
    expect(present("limited line")).toBe(true);
    expectScrolledToTheLineOnScreen();
  });

  it("keeps the file open when the fetch returns the same grouping", async () => {
    const refetch = await activateOnCachedGroups([group("docs", LIMIT)]);

    await finish(refetch.release);

    expect(roleButton(/^Docs/)).toHaveAttribute("aria-expanded", "true");
    expect(present("limited line")).toBe(true);
    expectScrolledToTheLineOnScreen();
  });

  it("leaves the reader alone once the grouping has settled", async () => {
    const refetch = await activateOnCachedGroups([group("core", LIMIT)]);
    server.groups = [group("docs", LIMIT)];
    await finish(refetch.release);
    const scrolls = scrolled.length;

    fireEvent.click(screen.getByText(LIMIT));
    await settle();
    expect(present("limited line")).toBe(false);

    server.comments = [
      {
        id: 1,
        path: LIMIT,
        line: 12,
        original_line: 12,
        side: "RIGHT",
        body: "Why this limit?",
        user: "dev",
        created_at: "2026-12-23T10:00:00.000Z",
        html_url: "",
        in_reply_to_id: null,
        is_outdated: false,
      },
    ];
    server.reviews = [makeReview({ findings: [makeFinding()] })];
    await refetchEverything();
    expect(screen.getByRole("button", { name: "Hide comments (2)" })).toBeInTheDocument();
    expect(present("limited line")).toBe(false);

    await click(/^Docs/);
    server.groups = [group("docs", LIMIT, OTHER_DOC.path)];
    await refetchEverything();
    expect(roleButton(/^Docs/)).toHaveAttribute("aria-expanded", "false");

    server.groups = [group("boilerplate", LIMIT)];
    await refetchEverything();
    expect(roleButton(/^Boilerplate/)).toHaveAttribute("aria-expanded", "false");
    await click(/^Boilerplate/);
    expect(present("limited line")).toBe(false);

    await click("Original order");
    await click("Smart order");
    expect(present("limited line")).toBe(false);
    expect(scrolled).toHaveLength(scrolls);

    await click(/Overview/);
    await click(`${LIMIT}:12`);
    expect(present("limited line")).toBe(true);
    expect(scrolled.length).toBeGreaterThan(scrolls);
    expectScrolledToTheLineOnScreen();
  });

  const chooseOverview = () => click(/Overview/);
  const startReview = async () => {
    await click(/Run Review/);
    fireEvent.click(screen.getByText("Run all enabled agents"));
    await settle();
    expect(nav.state.query).toContain("tab=findings");
  };
  const byTab = () => click(/Files changed/);
  const byUrl = async () => {
    await act(async () => nav.replace("/repos/repo1/pulls/7?tab=diff"));
    await settle();
  };

  it.each<[string, string, () => Promise<void>, () => Promise<void>]>([
    ["another tab is chosen", "its tab", chooseOverview, byTab],
    ["another tab is chosen", "the address", chooseOverview, byUrl],
    ["a review is started from the header", "its tab", startReview, byTab],
    ["a review is started from the header", "the address", startReview, byUrl],
  ])("forgets the reference when %s and the user returns by %s", async (_case, _way, leave, back) => {
    server.agents = [{ id: "a1", name: "Security", model: "m", enabled: true }];
    vi.mocked(api.post).mockResolvedValue({ runs: [] });
    const refetch = await activateOnCachedGroups([group("docs", LIMIT)]);
    const scrolls = scrolled.length;

    await leave();
    await back();
    expect(roleButton(/^Docs/)).toHaveAttribute("aria-expanded", "false");
    await finish(refetch.release);

    expect(present("limited line")).toBe(false);
    expect(scrolled).toHaveLength(scrolls);
  });
});

describe("PR page while a regeneration is requested", () => {
  it("ignores a late answer of a poll sent during the request", async () => {
    const loadPr = vi.fn(() => PR);
    server.pr = loadPr;
    renderWithProviders(<PRDetailPage />, messages);
    await settle();
    expect(screen.getByText(makeBrief().summary)).toBeInTheDocument();
    expect(document.querySelector(".skeleton")).toBeNull();

    let accept = () => {};
    vi.mocked(api.post).mockImplementation(
      <T,>() =>
        new Promise<T>((resolve) => {
          accept = () => resolve(makeResponse({ generating: true, brief: makeBrief() }) as T);
        }),
    );
    let answerPoll = () => {};
    const latePoll = vi.fn(
      () =>
        new Promise((resolve) => {
          answerPoll = () => resolve(makeResponse({ brief: makeBrief() }));
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh brief" }));
    await settle();
    Object.defineProperty(server, "brief", { configurable: true, get: latePoll });
    await tick(15_000);
    expect(latePoll).toHaveBeenCalled();

    await act(async () => accept());
    await settle();
    expect(document.querySelector(".skeleton")).not.toBeNull();
    Object.defineProperty(server, "brief", {
      configurable: true,
      writable: true,
      value: makeResponse({ generating: true, brief: makeBrief() }),
    });
    await act(async () => answerPoll());
    await settle();

    expect(document.querySelector(".skeleton")).not.toBeNull();
    expect(screen.queryByText(makeBrief().summary)).not.toBeInTheDocument();
    expect(loadPr).toHaveBeenCalledTimes(1);

    server.brief = makeResponse({
      brief: makeBrief({ summary: "New summary.", generated_at: "2026-12-23T11:00:00.000Z" }),
    });
    await tick(3_000);
    await settle();

    expect(screen.getByText("New summary.")).toBeInTheDocument();
    expect(document.querySelector(".skeleton")).toBeNull();
    expect(loadPr).toHaveBeenCalledTimes(2);
  });
});

describe("PR page on the first visit of Overview after a generation", () => {
  it("opens a file the generation loaded while Files changed was open", async () => {
    vi.setSystemTime(new Date("2026-12-23T09:00:00.000Z"));
    nav.state.query = "tab=diff";
    server.brief = makeResponse({ generating: true });
    server.groups = [groupOf("core", "src/limit.ts")];
    renderWithProviders(<PRDetailPage />, messages);
    await settle();
    expect(screen.getByText("limited line")).toBeInTheDocument();
    expect(screen.queryByText("docs/limits.md")).not.toBeInTheDocument();

    finishGeneration();
    const loaded = { ...(server.pr() as typeof PR), head_sha: "def456" };
    server.pr = () => loaded;
    server.brief = makeResponse({ brief: { ...server.brief.brief!, head_sha: "def456" } });
    await tick(20_000);

    await click(/Overview/);
    await click("docs/limits.md:3");

    expect(nav.state.query).toContain("tab=diff");
    expect(screen.getByText("documented limit")).toBeInTheDocument();
    expect(screen.queryByText("File not in this PR's diff")).not.toBeInTheDocument();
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
