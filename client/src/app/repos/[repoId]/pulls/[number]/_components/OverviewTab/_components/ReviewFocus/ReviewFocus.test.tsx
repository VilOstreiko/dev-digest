import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReviewFocusItem } from "@devdigest/shared";
import { messages } from "@/test/brief-fixtures";
import { renderWithProviders } from "@/test/render";
import { ReviewFocus } from "./ReviewFocus";

afterEach(cleanup);

const ITEMS: ReviewFocusItem[] = [
  { file: "src/z-limit.ts", line: 40, reason: "The limiter key is built here." },
  { file: "src/a-login.ts", line: 7, reason: '<a href="https://evil.example">**Click**</a>' },
  { file: "src/m-session.ts", line: 19, reason: "Callers depend on this value." },
];

function renderFocus(items: ReviewFocusItem[], generating = false) {
  const onOpenFile = vi.fn();
  renderWithProviders(
    <ReviewFocus items={items} generating={generating} onOpenFile={onOpenFile} />,
    messages,
  );
  return onOpenFile;
}

describe("ReviewFocus", () => {
  it("lists file:line and reason in the model's order, as plain text, and opens a line", () => {
    const onOpenFile = renderFocus(ITEMS);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("src/z-limit.ts:40");
    expect(rows[0]).toHaveTextContent("The limiter key is built here.");
    expect(rows[1]).toHaveTextContent("src/a-login.ts:7");
    expect(rows[1]).toHaveTextContent('<a href="https://evil.example">**Click**</a>');
    expect(rows[2]).toHaveTextContent("src/m-session.ts:19");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "src/a-login.ts:7" }));
    expect(onOpenFile).toHaveBeenCalledWith({ path: "src/a-login.ts", line: 7 });
  });

  it("says nothing was flagged when the list is empty", () => {
    renderFocus([]);
    expect(screen.getByText("Nothing was flagged to read first.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows a skeleton instead of the items while generating", () => {
    renderFocus(ITEMS, true);
    expect(document.querySelector(".skeleton")).not.toBeNull();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Nothing was flagged to read first.")).not.toBeInTheDocument();
  });
});
