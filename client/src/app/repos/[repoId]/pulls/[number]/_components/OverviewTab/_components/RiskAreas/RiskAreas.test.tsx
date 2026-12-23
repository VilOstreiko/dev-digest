import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { BriefRisk } from "@devdigest/shared";
import { messages } from "@/test/brief-fixtures";
import { renderWithProviders } from "@/test/render";
import { RiskAreas } from "./RiskAreas";

afterEach(cleanup);

function risk(overrides: Partial<BriefRisk>): BriefRisk {
  return {
    kind: "security",
    title: "Limiter can be bypassed",
    explanation: "The key is taken from a header the client controls.",
    severity: "high",
    file_refs: ["src/limit.ts:12-18"],
    ...overrides,
  };
}

function renderRisks(risks: BriefRisk[], generating = false) {
  const onOpenFile = vi.fn();
  renderWithProviders(
    <RiskAreas risks={risks} generating={generating} onOpenFile={onOpenFile} />,
    messages,
  );
  return onOpenFile;
}

describe("RiskAreas", () => {
  it("shows each risk with its severity, first file and a separate expand button", () => {
    const onOpenFile = renderRisks([
      risk({ file_refs: ["src/limit.ts:12-18", "src/login.ts:7", "src/session.ts"] }),
      risk({ title: "Retries stack up", severity: "medium", file_refs: ["src/retry.ts"] }),
      risk({ title: "Log noise", severity: "low", file_refs: ["src/log.ts:3"] }),
    ]);

    const icons = ["High severity", "Medium severity", "Low severity"].map((name) =>
      screen.getByRole("img", { name }),
    );
    expect(new Set(icons.map((icon) => icon.style.color)).size).toBe(3);

    expect(screen.getByText("Limiter can be bypassed")).toBeInTheDocument();
    expect(screen.queryByText(/header the client controls/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "src/login.ts:7" })).not.toBeInTheDocument();

    const expand = screen.getByRole("button", { name: "Details of Limiter can be bypassed" });
    expect(expand.tagName).toBe("BUTTON");
    expect(expand).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: "src/limit.ts:12-18" }));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/limit.ts", line: 12 });
    expect(expand).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(expand);
    expect(expand).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/header the client controls/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "src/login.ts:7" }));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/login.ts", line: 7 });
    fireEvent.click(screen.getByRole("button", { name: "src/session.ts" }));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/session.ts", line: null });

    fireEvent.click(expand);
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/header the client controls/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "src/session.ts" })).not.toBeInTheDocument();
  });

  it("shows markup from the model as plain text", () => {
    const title = "<b>Bold</b> [link](https://evil.example)";
    const explanation = '**Bold** <img src="x"> <a href="https://evil.example">click</a>';
    renderRisks([risk({ title, explanation })]);
    fireEvent.click(screen.getByRole("button", { name: `Details of ${title}` }));

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(explanation)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(document.querySelector("img[src='x'], b, strong, a")).toBeNull();
  });

  it("says nothing was flagged when the brief has no risks", () => {
    renderRisks([]);
    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows a skeleton instead of the risks while generating", () => {
    renderRisks([risk({})], true);
    expect(document.querySelector(".skeleton")).not.toBeNull();
    expect(screen.queryByText("Limiter can be bypassed")).not.toBeInTheDocument();
    expect(screen.queryByText("No notable risks flagged.")).not.toBeInTheDocument();
  });
});
