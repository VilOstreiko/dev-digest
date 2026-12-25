import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import { FindingCard } from "./FindingCard";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });

  it("shows the out-of-scope chip only for scope 'out'", () => {
    const { rerender } = renderWithIntl(<FindingCard f={{ ...FINDING, scope: "out" }} />);
    expect(screen.getByText("Out of scope")).toBeInTheDocument();
    for (const scope of ["in", null, undefined] as const) {
      rerender(
        <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
          <FindingCard f={{ ...FINDING, scope }} />
        </NextIntlClientProvider>,
      );
      expect(screen.queryByText("Out of scope")).not.toBeInTheDocument();
    }
  });

  it("inline variant shows the line, collapses with the x button and expands on header click", () => {
    renderWithIntl(<FindingCard f={FINDING} variant="inline" onAction={() => {}} />);
    expect(screen.getByText("line 11")).toBeInTheDocument();
    expect(screen.queryByText("src/config.ts:11")).not.toBeInTheDocument();
    expect(screen.getByText("Accept")).toBeInTheDocument();
    expect(screen.getByText(/live/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse finding" }));
    expect(screen.queryByText("Accept")).not.toBeInTheDocument();
    expect(screen.queryByText(/live/)).not.toBeInTheDocument();
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Hardcoded Stripe secret key"));
    expect(screen.getByText("Accept")).toBeInTheDocument();
    expect(screen.getByText(/live/)).toBeInTheDocument();
  });

  it("shows a document path named in the rationale exactly as written", () => {
    renderWithIntl(
      <FindingCard
        f={{ ...FINDING, rationale: "This import breaks the rule in `specs/__init__.md`." }}
        defaultExpanded
      />,
    );
    expect(screen.getByText("specs/__init__.md")).toBeInTheDocument();
  });

  it("inline variant starts collapsed for a dismissed finding", () => {
    renderWithIntl(
      <FindingCard f={{ ...FINDING, dismissed_at: "2026-06-01T00:00:00Z" }} variant="inline" />,
    );
    expect(screen.queryByText("Accept")).not.toBeInTheDocument();
  });
});
