import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DocumentContent } from "./DocumentContent";

afterEach(cleanup);

const HOSTILE = [
  "# Guide",
  "<script>window.__pwned = true</script>",
  '<img src="x" onerror="window.__pwned = true">',
  '<iframe src="https://evil.test"></iframe>',
  '<a href="javascript:alert(1)">raw link</a>',
  "[markdown link](javascript:alert(1))",
  "[safe link](https://example.com/rules)",
].join("\n\n");

describe("DocumentContent", () => {
  it("renders the Markdown without creating anything that could execute", () => {
    const { container } = render(<DocumentContent content={HOSTILE} />);

    expect(screen.getByRole("heading", { name: "Guide" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "safe link" })).toHaveAttribute("href", "https://example.com/rules");
    expect(screen.getByText("markdown link")).toBeInTheDocument();

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    const elements = Array.from(container.querySelectorAll("*"));
    const handlers = elements.flatMap((el) => el.getAttributeNames().filter((n) => n.startsWith("on")));
    expect(handlers).toEqual([]);
    const hrefs = elements.map((el) => el.getAttribute("href") ?? "");
    expect(hrefs.filter((h) => h.trim().toLowerCase().startsWith("javascript:"))).toEqual([]);
  });
});
