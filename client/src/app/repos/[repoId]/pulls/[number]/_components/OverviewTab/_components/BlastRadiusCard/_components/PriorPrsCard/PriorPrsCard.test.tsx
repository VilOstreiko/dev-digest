import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrHistoryResponse } from "@devdigest/shared";
import messages from "../../../../../../../../../../../../messages/en/blast.json";
import { PriorPrsCard } from "./PriorPrsCard";

const refetch = vi.fn();
const state: {
  data?: PrHistoryResponse;
  isLoading: boolean;
  isError: boolean;
} = { isLoading: false, isError: false };

vi.mock("@/lib/hooks/blast", () => ({
  usePrHistory: () => ({ ...state, refetch }),
}));

afterEach(cleanup);
beforeEach(() => {
  refetch.mockReset();
  state.data = undefined;
  state.isLoading = false;
  state.isError = false;
});

function response(o: Partial<PrHistoryResponse> = {}): PrHistoryResponse {
  return {
    history: [
      {
        pr_number: 401,
        title: "Harden session cookies",
        merged_at: new Date().toISOString(),
        author: "ada lovelace",
        files_overlap: ["src/session.ts"],
        notes: "Touched the same cookie options",
      },
      {
        pr_number: 388,
        title: "Rename helper",
        merged_at: new Date().toISOString(),
        author: "grace",
        files_overlap: ["src/session.ts"],
        notes: "",
      },
    ],
    degraded: false,
    reason: null,
    ...o,
  };
}

function renderCard(repoFullName: string | null = "acme/app") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <PriorPrsCard prId="pr1" repoFullName={repoFullName} />
    </NextIntlClientProvider>,
  );
}

describe("PriorPrsCard", () => {
  it("is collapsed by default with a count, then expands to linked rows", () => {
    state.data = response();
    renderCard();
    const toggle = screen.getByRole("button", { name: /Prior PRs touching these files/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("2");
    expect(screen.queryByText(/Harden session cookies/)).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const link = screen.getByRole("link", { name: /#401 Harden session cookies/ });
    expect(link).toHaveAttribute("href", "https://github.com/acme/app/pull/401");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("AL")).toBeInTheDocument();
    expect(screen.getByText(/ada lovelace · /)).toBeInTheDocument();
    expect(screen.getByText("Touched the same cookie options")).toBeInTheDocument();
  });

  it("shows the empty text when there is no history", () => {
    state.data = response({ history: [] });
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    expect(screen.getByText("No prior PRs touched these files.")).toBeInTheDocument();
  });

  it("shows a hint for a missing token and for a GitHub error", () => {
    state.data = response({ history: [], degraded: true, reason: "no_token" });
    const first = renderCard();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    expect(screen.getByText(/No GitHub token configured/)).toBeInTheDocument();
    first.unmount();

    state.data = response({ history: [], degraded: true, reason: "github_error" });
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    expect(screen.getByText("Could not load prior PRs.")).toBeInTheDocument();
  });

  it("offers Retry when the request fails", () => {
    state.isError = true;
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /Prior PRs/ }));
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
