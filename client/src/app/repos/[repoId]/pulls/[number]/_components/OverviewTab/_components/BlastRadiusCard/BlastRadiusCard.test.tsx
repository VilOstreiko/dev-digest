import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/blast.json";
import { RESYNC_TIMEOUT_MS } from "@/lib/hooks/repo-resync";
import { BlastRadiusCard } from "./BlastRadiusCard";

const refetch = vi.fn();
const mutate = vi.fn();
const state: {
  query: { data?: BlastRadiusResponse; isLoading: boolean; isError: boolean };
  status: { data?: { updatedAt: string } };
  polling: boolean[];
} = { query: { isLoading: false, isError: false }, status: {}, polling: [] };

vi.mock("@/lib/hooks/blast", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/blast")>()),
  useBlastRadius: () => ({ ...state.query, refetch }),
  usePrHistory: () => ({
    data: { history: [], reason: null },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: (_repoId: string, poll: boolean) => {
    state.polling.push(poll);
    return { ...state.status, refetch: async () => state.status };
  },
  useResyncRepoIntel: () => ({
    mutateAsync: () =>
      new Promise((onSuccess, onError) => mutate(undefined, { onSuccess, onError })),
    isPending: false,
  }),
}));

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient();
  state.query = { isLoading: false, isError: false };
  state.status = { data: { updatedAt: "2026-01-01T00:00:00.000Z" } };
  state.polling = [];
  refetch.mockReset();
  mutate.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function radius(o: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse {
  return {
    changed_symbols: [
      { name: "login", file: "src/auth.ts", kind: "function" },
      { name: "logout", file: "src/auth.ts", kind: "function" },
    ],
    downstream: [
      {
        symbol: "login",
        callers: [
          { name: "handler", file: "src/routes.ts", line: 10, endpoints: ["POST /login"], crons: ["nightly"] },
          { name: "other", file: "src/other.ts", line: 3, endpoints: ["POST /login", "GET /me"] },
        ],
        endpoints_affected: ["POST /login"],
        crons_affected: [],
      },
      {
        symbol: "logout",
        callers: [{ name: "handler", file: "src/routes.ts", line: 20 }],
        endpoints_affected: [],
        crons_affected: [],
      },
    ],
    summary: "",
    degraded: false,
    reason: null,
    index_status: "full",
    indexed_sha: "abc",
    unindexed_symbols: [],
    ...o,
  };
}

function stat(text: string) {
  return screen.getAllByText((_, el) => el?.tagName === "SPAN" && el.textContent === text)[0];
}

function renderCard() {
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
        <BlastRadiusCard prId="pr1" repoId="repo1" repoFullName="acme/app" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("BlastRadiusCard", () => {
  it("shows distinct counts, the tree by default and switches to the graph", () => {
    state.query.data = radius({ unindexed_symbols: [{ file: "src/new.ts", name: "fresh" }] });
    renderCard();
    expect(stat("2 symbols")).toBeInTheDocument();
    expect(stat("2 callers")).toBeInTheDocument();
    expect(stat("2 endpoints")).toBeInTheDocument();
    expect(stat("1 background job")).toBeInTheDocument();
    expect(screen.getByText("New in this PR, not indexed yet: fresh")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tree" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("img", { name: "Blast radius graph" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.getByRole("button", { name: "Graph" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
  });

  it("keeps the title and the prior PRs accordion inside the card", () => {
    state.query.data = radius();
    renderCard();
    const card = screen.getByText("Blast radius").closest("section");
    const priorPrs = screen.getByRole("button", { name: /Prior PRs touching these files/ });
    expect(card).toContainElement(screen.getByRole("button", { name: "Tree" }));
    expect(card).toContainElement(priorPrs);
    expect(priorPrs).toHaveAttribute("aria-expanded", "false");
  });

  it("shows a skeleton while loading and a retry on error", () => {
    state.query = { isLoading: true, isError: false };
    const { rerender } = renderCard();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    state.query = { isLoading: false, isError: true };
    rerender(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
          <BlastRadiusCard prId="pr1" repoId="repo1" repoFullName="acme/app" />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Could not load the blast radius.")).toBeInTheDocument();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("shows noDownstream and noSymbols texts", () => {
    state.query.data = radius({
      downstream: [{ symbol: "login", callers: [], endpoints_affected: [], crons_affected: [] }],
    });
    const { unmount } = renderCard();
    expect(screen.getByText("2 changed symbols, no downstream callers found.")).toBeInTheDocument();
    unmount();
    state.query.data = radius({ changed_symbols: [], downstream: [] });
    renderCard();
    expect(screen.getByText("No changed symbols in indexed files.")).toBeInTheDocument();
  });

  it("renders the reason badge for every degraded reason, with Resync except flag_off", () => {
    const reasons = ["flag_off", "index_failed", "repo_too_large", "no_data"] as const;
    for (const reason of reasons) {
      state.query.data = radius({ degraded: true, reason, downstream: [], changed_symbols: [] });
      const { unmount } = renderCard();
      expect(screen.getByText(messages.reason[reason])).toBeInTheDocument();
      expect(screen.queryByText("No changed symbols in indexed files.")).toBeNull();
      expect(screen.queryByRole("button", { name: "Re-sync index" })).toBe(
        reason === "flag_off" ? null : screen.getByRole("button", { name: "Re-sync index" }),
      );
      unmount();
    }
  });

  it("shows the index_partial badge together with the data", () => {
    state.query.data = radius({ degraded: true, reason: "index_partial" });
    renderCard();
    expect(screen.getByText(messages.reason.index_partial)).toBeInTheDocument();
    expect(stat("2 callers")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-sync index" })).toBeInTheDocument();
  });

  it("resyncs, polls until updatedAt moves, then refetches the radius", async () => {
    state.query.data = radius({ degraded: true, reason: "no_data", downstream: [], changed_symbols: [] });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { rerender } = renderCard();
    mutate.mockImplementation((_v, opts) => opts.onSuccess({ status: "queued", jobId: "j1" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Re-sync index" }));
    });
    expect(screen.getByRole("button", { name: "Re-syncing the index…" })).toBeDisabled();
    expect(state.polling.at(-1)).toBe(true);
    expect(invalidate).not.toHaveBeenCalled();
    state.status = { data: { updatedAt: "2026-01-01T00:00:00.000Z" } };
    state.status = { data: { updatedAt: "2026-01-02T00:00:00.000Z" } };
    rerender(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
          <BlastRadiusCard prId="pr1" repoId="repo1" repoFullName="acme/app" />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["blast-radius", "pr1"] });
    expect(state.polling.at(-1)).toBe(false);
  });

  it("reports an unavailable job runner for a degraded 202", async () => {
    state.query.data = radius({ degraded: true, reason: "no_data", downstream: [], changed_symbols: [] });
    renderCard();
    mutate.mockImplementation((_v, opts) =>
      opts.onSuccess({ status: "no_handler", degraded: true, reason: "no_handler" }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Re-sync index" }));
    });
    expect(
      screen.getByText("The job runner is not available, so the index cannot be re-synced."),
    ).toBeInTheDocument();
    expect(state.polling.at(-1)).toBe(false);
  });

  it("reports a resync that did not complete when the request fails", async () => {
    state.query.data = radius({ degraded: true, reason: "no_data", downstream: [], changed_symbols: [] });
    renderCard();
    mutate.mockImplementation((_v, opts) => opts.onError?.(new Error("boom")));
    expect(screen.queryByText(messages.resync.failed)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Re-sync index" }));
    });
    expect(screen.getByText(messages.resync.failed)).toBeInTheDocument();
    expect(state.polling.at(-1)).toBe(false);
  });

  it("times out when updatedAt never moves", async () => {
    vi.useFakeTimers();
    state.query.data = radius({ degraded: true, reason: "no_data", downstream: [], changed_symbols: [] });
    renderCard();
    mutate.mockImplementation((_v, opts) => opts.onSuccess({ status: "queued" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Re-sync index" }));
    });
    expect(screen.queryByText(messages.resync.timeout)).toBeNull();
    act(() => {
      vi.advanceTimersByTime(RESYNC_TIMEOUT_MS);
    });
    expect(screen.getByText("The re-sync is taking too long. Try again later.")).toBeInTheDocument();
    expect(state.polling.at(-1)).toBe(false);
  });
});
