import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefResponse } from "@devdigest/shared";
import { api, ApiError } from "@/lib/api";
import { usePulls } from "@/lib/hooks/core";
import { Providers } from "@/lib/providers";
import { fakeGet, makeBrief, makeResponse, messages } from "@/test/brief-fixtures";
import PRDetailPage from "./page";

const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { number: "7", query: "" };
  const notify = () => listeners.forEach((listener) => listener());
  return {
    state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    replace: (url: string) => {
      state.query = url.split("?")[1] ?? "";
      notify();
    },
    openPr: (number: string) => {
      state.number = number;
      state.query = "";
      notify();
    },
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useParams: () => ({
      repoId: "repo1",
      number: useSyncExternalStore(nav.subscribe, () => nav.state.number),
    }),
    useRouter: () => ({ replace: nav.replace, push: nav.replace }),
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(nav.subscribe, () => nav.state.query)),
    usePathname: () => "/repos/repo1/pulls/7",
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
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
  files: [{ path: "src/limit.ts", additions: 1, deletions: 0, patch: null }],
  commits: [],
};

const NEXT_PR = { ...PR, id: "pr2", number: 8, title: "Second change" };

const BRIEF = "/pulls/pr1/brief";
const REVIEWS = "/pulls/pr1/reviews";
const RUNS = "/pulls/pr1/runs";
const PULLS = "/repos/repo1/pulls";

let brief: PrBriefResponse;
let down: string[];
const raised = new Set<Element>();

function answer(path: string, value: unknown) {
  return () => {
    if (down.includes(path)) throw new ApiError(`unreachable ${path};`, 0, "network_error");
    return value;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  brief = makeResponse({ brief: makeBrief() });
  down = [];
  raised.clear();
  nav.state.number = "7";
  nav.state.query = "";
  vi.mocked(api.get)
    .mockReset()
    .mockImplementation(async <T,>(path: string) => {
      const routes: Record<string, () => unknown> = {
        "/repos": answer("/repos", [{ id: "repo1", full_name: "acme/app" }]),
        [PULLS]: answer(PULLS, [PR, NEXT_PR]),
        "/pulls/pr2": () => NEXT_PR,
        "/pulls/pr2/brief": () => makeResponse(),
        "/pulls/pr2/reviews": () => [],
        "/pulls/pr2/runs": () => [],
        "/pulls/pr2/runs/active": () => [],
        "/pulls/pr2/comments": () => [],
        "/pulls/pr2/intent": () => ({ intent: null }),
        "/pulls/pr2/blast-radius": () => ({
          changed_symbols: [],
          downstream: [],
          summary: "",
          degraded: false,
          reason: null,
          index_status: "full",
          indexed_sha: "abc123",
          unindexed_symbols: [],
        }),
        "/pulls/pr2/history": () => ({ history: [], degraded: false, reason: null }),
        "/pulls/pr1/smart-diff": () => ({
          groups: [],
          split_suggestion: { too_big: false, total_lines: 1, proposed_splits: [] },
        }),
        "/pulls/pr1": answer("/pulls/pr1", PR),
        [BRIEF]: answer(BRIEF, brief),
        [REVIEWS]: answer(REVIEWS, []),
        [RUNS]: answer(RUNS, []),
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
        "/agents": () => [],
      };
      return fakeGet(routes)<T>(path);
    });
  vi.mocked(api.post)
    .mockReset()
    .mockImplementation(async () => {
      throw new ApiError("unreachable generate;", 0, "network_error");
    });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function pass(seconds: number) {
  for (let i = 0; i < seconds; i += 1) {
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
    document
      .querySelectorAll('[aria-label="Dismiss"]')
      .forEach((dismiss) => raised.add(dismiss.parentElement!));
  }
}

const toasts = (path: string) =>
  [...raised].filter((toast) => toast.textContent?.includes(`unreachable ${path};`)).length;
const requests = (path: string) =>
  vi.mocked(api.get).mock.calls.filter(([called]) => called === path).length;

async function openPage() {
  render(
    <Providers>
      <NextIntlClientProvider locale="en" messages={messages}>
        <PRDetailPage />
      </NextIntlClientProvider>
    </Providers>,
  );
  await pass(3);
}

async function press(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass(6);
}

describe("PR page while the API is unreachable", () => {
  it("reports each polled query once per outage and keeps polling", async () => {
    await openPage();
    expect(screen.getByText(makeBrief().summary)).toBeInTheDocument();

    down = [BRIEF, REVIEWS, RUNS];
    const before = requests(BRIEF);
    await pass(70);
    expect([toasts(BRIEF), toasts(REVIEWS), toasts(RUNS)]).toEqual([1, 1, 1]);
    expect(requests(BRIEF) - before).toBeGreaterThanOrEqual(6);

    down = [];
    await pass(20);
    down = [BRIEF, REVIEWS, RUNS];
    await pass(50);
    expect([toasts(BRIEF), toasts(REVIEWS), toasts(RUNS)]).toEqual([2, 2, 2]);
  });

  it("reports a failed first load once, and the next outage after a successful load", async () => {
    down = [BRIEF];
    await openPage();
    await pass(60);
    expect(toasts(BRIEF)).toBe(1);

    down = [];
    await pass(20);
    expect(screen.getByText(makeBrief().summary)).toBeInTheDocument();

    down = [BRIEF];
    await pass(50);
    expect(toasts(BRIEF)).toBe(2);
  });

  it.each<[string, string, PrBriefResponse]>([
    ["Generate brief", "Generate brief", makeResponse()],
    ["refresh", "Refresh brief", makeResponse({ brief: makeBrief() })],
  ])("reports every failed click on %s and shows its error", async (_case, name, stored) => {
    brief = stored;
    await openPage();
    down = [BRIEF];
    await pass(40);
    expect(toasts(BRIEF)).toBe(1);

    await press(name);
    expect(toasts("generate")).toBe(1);
    await press(name);
    expect(toasts("generate")).toBe(2);
  });

  it("reports every failed Retry after a failed load of the brief", async () => {
    down = [BRIEF];
    await openPage();
    await pass(6);
    expect(toasts(BRIEF)).toBe(1);

    await press("Retry");
    expect(toasts(BRIEF)).toBe(2);
    await press("Retry");
    expect(toasts(BRIEF)).toBe(3);
  });

  it("reports reviews and runs that never loaded again when the page is opened again", async () => {
    down = [REVIEWS, RUNS];
    let setShown = (_shown: boolean) => {};
    function App() {
      const [shown, set] = React.useState(true);
      setShown = set;
      return shown ? <PRDetailPage /> : <p>Elsewhere</p>;
    }
    render(
      <Providers>
        <NextIntlClientProvider locale="en" messages={messages}>
          <App />
        </NextIntlClientProvider>
      </Providers>,
    );
    await pass(10);
    expect([toasts(REVIEWS), toasts(RUNS)]).toEqual([1, 1]);

    await act(async () => setShown(false));
    await pass(60);
    expect(screen.getByText("Elsewhere")).toBeInTheDocument();
    await act(async () => setShown(true));
    await pass(10);

    expect([toasts(REVIEWS), toasts(RUNS)]).toEqual([2, 2]);
  });

  it("reports them again after another PR was opened from the page", async () => {
    down = [REVIEWS, RUNS];
    await openPage();
    await pass(10);
    expect([toasts(REVIEWS), toasts(RUNS)]).toEqual([1, 1]);

    await act(async () => nav.openPr("8"));
    await pass(10);
    expect(screen.getByText("Second change")).toBeInTheDocument();
    await act(async () => nav.openPr("7"));
    await pass(10);

    expect([toasts(REVIEWS), toasts(RUNS)]).toEqual([2, 2]);
  });

  it("adds no toast on polls or tab switches while the page stays open", async () => {
    down = [REVIEWS, RUNS];
    await openPage();
    await pass(10);
    const before = requests(REVIEWS);

    await pass(40);
    for (const tab of [/Agent runs/, /Files changed/, /Overview/, /Files changed/, /Overview/]) {
      await press(tab);
    }

    expect(requests(REVIEWS) - before).toBeGreaterThanOrEqual(3);
    expect([toasts(REVIEWS), toasts(RUNS)]).toEqual([1, 1]);
  });

  it("still reports every failure of a query that is not one of these polls", async () => {
    renderHook(() => usePulls("repo1"), { wrapper: Providers });
    await pass(3);
    down = [PULLS];

    await pass(200);

    expect(toasts(PULLS)).toBe(3);
  });
});
