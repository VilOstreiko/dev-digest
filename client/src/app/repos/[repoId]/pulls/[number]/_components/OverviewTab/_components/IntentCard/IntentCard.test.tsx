import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntentRecord } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/prReview.json";
import { IntentCard } from "./IntentCard";

const mutate = vi.fn();
const state: {
  query: { data?: { intent: PrIntentRecord | null }; isLoading: boolean; isError: boolean };
  pending: boolean;
} = { query: { isLoading: false, isError: false }, pending: false };

vi.mock("@/lib/hooks/intent", () => ({
  usePrIntent: () => ({ ...state.query, refetch: vi.fn() }),
  useDeriveIntent: () => ({ mutate, isPending: state.pending }),
}));

afterEach(cleanup);
beforeEach(() => {
  mutate.mockReset();
  state.query = { isLoading: false, isError: false };
  state.pending = false;
});

function record(o: Partial<PrIntentRecord> = {}): PrIntentRecord {
  return {
    summary: "Add rate limiting to the login endpoint",
    in_scope: ["Limit login attempts", "Return 429"],
    out_of_scope: ["Refactor sessions"],
    pr_id: "pr1",
    head_sha: "abc",
    confidence: "high",
    sources: [
      { kind: "github_issue", ref: "#12", url_host: null, status: "fetched", reason: null },
      { kind: "jira", ref: "ABC-1", url_host: "jira.example.com", status: "unavailable", reason: "unsupported" },
    ],
    model: "deepseek/deepseek-v4-flash",
    derived_at: new Date().toISOString(),
    stale: false,
    ...o,
  };
}

function card(footer?: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <IntentCard prId="pr1" footer={footer} />
    </NextIntlClientProvider>
  );
}

function renderCard(footer?: React.ReactNode) {
  return render(card(footer));
}

function Toggle() {
  const [open, setOpen] = React.useState(false);
  return (
    <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      Footer toggle
    </button>
  );
}

describe("IntentCard footer", () => {
  it.each<[string, () => void]>([
    ["loading", () => (state.query = { isLoading: true, isError: false })],
    ["error", () => (state.query = { isLoading: false, isError: true })],
    ["empty", () => (state.query.data = { intent: null })],
    ["ready", () => (state.query.data = { intent: record() })],
  ])("shows the footer inside the card in the %s state", (_name, arrange) => {
    arrange();
    renderCard(<span>Footer content</span>);
    expect(screen.getByText("Footer content").closest("section")).toHaveTextContent("Intent");
  });

  it("keeps the footer's own state when the intent finishes loading", () => {
    state.query = { isLoading: true, isError: false };
    const { rerender } = renderCard(<Toggle />);
    fireEvent.click(screen.getByRole("button", { name: "Footer toggle" }));

    state.query = { isLoading: false, isError: false, data: { intent: record() } };
    rerender(card(<Toggle />));

    expect(screen.getByText("Add rate limiting to the login endpoint")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Footer toggle" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
});

describe("IntentCard", () => {
  it("shows summary, scope lists, confidence and an unavailable source with its reason", () => {
    state.query.data = { intent: record() };
    renderCard();
    expect(screen.getByText("Add rate limiting to the login endpoint")).toBeInTheDocument();
    expect(screen.getByText("Limit login attempts")).toBeInTheDocument();
    expect(screen.getByText("Limit login attempts").closest("li")).not.toBeNull();
    expect(screen.getByText("Refactor sessions").closest("ul")).not.toBeNull();
    expect(screen.getByText("Refactor sessions")).toBeInTheDocument();
    expect(screen.getByText("High confidence")).toBeInTheDocument();
    expect(screen.getByText("fetched")).toBeInTheDocument();
    expect(screen.getByText(/unavailable · unsupported/)).toBeInTheDocument();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /re-derive/i }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("stale intent shows the badge and Re-derive triggers a derive", () => {
    state.query.data = { intent: record({ stale: true, confidence: "low" }) };
    renderCard();
    expect(screen.getByText("Stale")).toBeInTheDocument();
    expect(screen.getByText(/rough guess/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /re-derive/i }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("disables Re-derive and shows the pending label while deriving", () => {
    state.query.data = { intent: record({ stale: true }) };
    state.pending = true;
    renderCard();
    expect(screen.getByRole("button", { name: /deriving/i })).toBeDisabled();
  });

  it("empty state offers Derive", () => {
    state.query.data = { intent: null };
    renderCard();
    expect(screen.getByText(/No intent derived/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /derive intent/i }));
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});
