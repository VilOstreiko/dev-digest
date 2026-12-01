import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";
import { DiffTab } from "./DiffTab";

const mutate = vi.fn();
const state: { reviews: ReviewRecord[]; smartDiff: SmartDiffResponse } = {
  reviews: [],
  smartDiff: { groups: [], split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] } },
};

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  usePrReviews: () => ({ data: state.reviews }),
  useFindingAction: () => ({ mutate, isPending: false, variables: undefined }),
}));
vi.mock("@/lib/hooks/smart-diff", () => ({
  useSmartDiff: () => ({ data: state.smartDiff, isLoading: false, isError: false }),
}));

afterEach(cleanup);

const FILES = [
  { path: "pnpm-lock.yaml", additions: 1, deletions: 0, patch: null },
  { path: "src/config.ts", additions: 1, deletions: 0, patch: "@@ -10,1 +10,2 @@\n keep\n+const key = 1" },
  { path: "src/a.test.ts", additions: 1, deletions: 0, patch: null },
] as PrFile[];

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "rationale text",
  suggestion: null,
  confidence: 0.9,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function smartDiff(lines: number[]): SmartDiffResponse {
  const f = (path: string, finding_lines: number[] = []) => ({ path, additions: 1, deletions: 0, finding_lines });
  return {
    groups: [
      { role: "core", files: [f("src/config.ts", lines)] },
      { role: "tests", files: [f("src/a.test.ts")] },
      { role: "wiring", files: [] },
      { role: "docs", files: [] },
      { role: "boilerplate", files: [f("pnpm-lock.yaml")] },
    ],
    split_suggestion: { too_big: false, total_lines: 3, proposed_splits: [] },
  };
}

function reviewed(): ReviewRecord[] {
  return [
    {
      id: "r1",
      pr_id: "pr1",
      agent_id: "a1",
      run_id: null,
      kind: "review",
      verdict: null,
      summary: null,
      score: null,
      model: null,
      created_at: "2026-06-01T00:00:00Z",
      findings: [FINDING],
    },
  ];
}

const onOrderChange = vi.fn();

function ui(order: "smart" | "original") {
  return (
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <DiffTab prId="pr1" filesCount={3} files={FILES} canComment order={order} onOrderChange={onOrderChange} />
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  mutate.mockReset();
  onOrderChange.mockReset();
  state.reviews = reviewed();
  state.smartDiff = smartDiff([11]);
});

describe("DiffTab smart groups", () => {
  it("groups by role, flags findings, shows them inline and lets the user act and hide them", () => {
    render(ui("smart"));

    const core = screen.getByText("Core logic");
    const tests = screen.getByText("Tests");
    const boiler = screen.getByText("Boilerplate");
    expect(core.compareDocumentPosition(tests) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tests.compareDocumentPosition(boiler) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Wiring")).not.toBeInTheDocument();
    expect(screen.getAllByText("1 file")).toHaveLength(3);

    expect(screen.getByLabelText("1 file with findings")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Has findings" })).toBeInTheDocument();
    expect(screen.getByText("Hardcoded key")).toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();

    fireEvent.click(boiler);
    expect(screen.getByText("pnpm-lock.yaml")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Accept"));
    expect(mutate).toHaveBeenCalledWith({ findingId: "f1", action: "accept", prId: "pr1" });

    fireEvent.click(screen.getByRole("button", { name: /Hide comments/ }));
    expect(screen.queryByText("Hardcoded key")).not.toBeInTheDocument();
    expect(screen.getByLabelText("1 file with findings")).toBeInTheDocument();
  });

  it("switches to the flat GitHub order", () => {
    const { rerender } = render(ui("smart"));
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(onOrderChange).toHaveBeenCalledWith("original");

    rerender(ui("original"));
    expect(screen.queryByText("Core logic")).not.toBeInTheDocument();
    const paths = screen.getAllByText(/\.(ts|yaml)$/).map((n) => n.textContent);
    expect(paths).toEqual(["pnpm-lock.yaml", "src/config.ts", "src/a.test.ts"]);
  });

  it("shows the review-not-run state without counters before any review", () => {
    state.reviews = [];
    state.smartDiff = smartDiff([]);
    render(ui("smart"));
    expect(screen.getByText("Review not run yet")).toBeInTheDocument();
    expect(screen.queryByLabelText(/with findings/)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Has findings" })).not.toBeInTheDocument();
  });
});
