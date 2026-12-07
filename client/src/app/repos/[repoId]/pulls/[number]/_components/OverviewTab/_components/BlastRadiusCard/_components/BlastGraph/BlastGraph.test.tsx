import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import messages from "../../../../../../../../../../../../messages/en/blast.json";
import { BlastGraph } from "./BlastGraph";
import { LABEL_FONT_SIZE, LABEL_MAX_CHARS, LABEL_PADDING_X, NODE_WIDTH } from "./constants";
import { layoutGraph } from "./helpers";

afterEach(cleanup);

const downstream: DownstreamImpact[] = [
  {
    symbol: "rateLimit",
    callers: [
      { name: "publicApi", file: "src/api/public/index.ts", line: 23, endpoints: ["GET /v1/items"] },
      { name: "nightly", file: "src/jobs/nightly.ts", line: 4, crons: ["0 3 * * *"] },
    ],
    endpoints_affected: ["GET /v1/items"],
    crons_affected: ["0 3 * * *"],
  },
  { symbol: "unused", callers: [], endpoints_affected: [], crons_affected: [] },
];

function renderGraph(
  items: DownstreamImpact[],
  repoFullName: string | null = "acme/app",
  indexedSha: string | null = "abc123",
) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <BlastGraph downstream={items} repoFullName={repoFullName} indexedSha={indexedSha} />
    </NextIntlClientProvider>,
  );
}

describe("BlastGraph", () => {
  it("draws symbol, caller links, endpoint and cron nodes with a legend", () => {
    renderGraph(downstream);
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(screen.getByText("rateLimit", { selector: "text" })).toBeInTheDocument();
    expect(screen.getByText("GET /v1/items", { selector: "text" })).toBeInTheDocument();
    expect(screen.getByText("0 3 * * * (daily)", { selector: "text" })).toBeInTheDocument();
    const link = screen.getByText("publicApi", { selector: "text" }).closest("a");
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/acme/app/blob/abc123/src/api/public/index.ts#L23",
    );
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("changed symbol")).toBeInTheDocument();
    expect(screen.getByText("callers")).toBeInTheDocument();
    expect(screen.getByText("endpoints affected")).toBeInTheDocument();
  });

  it("labels background job nodes by their kind", () => {
    renderGraph([
      {
        symbol: "cloneRepo",
        callers: [{ name: "runCloneJob", file: "src/repos/service.ts", line: 46, crons: ["job:clone"] }],
        endpoints_affected: [],
        crons_affected: ["job:clone"],
      },
    ]);
    expect(screen.getByText("clone (on demand)", { selector: "text" })).toBeInTheDocument();
    expect(screen.queryByText("job:clone", { selector: "text" })).not.toBeInTheDocument();
    expect(screen.getByText("background jobs")).toBeInTheDocument();
  });

  it("shortens long labels to fit the node and clips the text to it", () => {
    renderGraph([
      {
        symbol: "cloneRepo",
        callers: [{ name: "runCloneJob", file: "src/repos/service.ts", line: 46, crons: ["job:repo-intel-refresh"] }],
        endpoints_affected: [],
        crons_affected: ["job:repo-intel-refresh"],
      },
    ]);
    const text = screen.getByText(/^repo-intel-refresh/, { selector: "text" });
    expect(text.textContent).toMatch(/…$/);
    expect(text.textContent!.length).toBeLessThanOrEqual(LABEL_MAX_CHARS);
    expect(NODE_WIDTH - LABEL_PADDING_X * 2).toBeGreaterThanOrEqual(LABEL_MAX_CHARS * LABEL_FONT_SIZE * 0.6);
    const clip = text.getAttribute("clip-path")?.match(/^url\(#(.+)\)$/)?.[1];
    expect(clip && document.getElementById(clip)?.tagName).toBe("clipPath");
  });

  it("shows the full label in a tooltip only for a shortened node", () => {
    renderGraph([
      {
        symbol: "cloneRepo",
        callers: [{ name: "runCloneJob", file: "src/repos/service.ts", line: 46, crons: ["job:repo-intel-refresh"] }],
        endpoints_affected: [],
        crons_affected: ["job:repo-intel-refresh"],
      },
    ]);
    fireEvent.mouseEnter(screen.getByText("runCloneJob", { selector: "text" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    const shortened = screen.getByText(/^repo-intel-refresh/, { selector: "text" });
    fireEvent.mouseEnter(shortened);
    expect(screen.getByRole("tooltip")).toHaveTextContent("repo-intel-refresh (on demand)");
    fireEvent.mouseLeave(shortened);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows the tooltip on keyboard focus of a shortened caller link", () => {
    const name = "aVeryLongCallerFunctionNameThatOverflows";
    renderGraph([
      {
        symbol: "login",
        callers: [{ name, file: "src/routes.ts", line: 10 }],
        endpoints_affected: [],
        crons_affected: [],
      },
    ]);
    const link = screen.getByRole("link", { name });
    fireEvent.focus(link);
    expect(screen.getByRole("tooltip")).toHaveTextContent(name);
    fireEvent.blur(link);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shows the empty text when no symbol has callers", () => {
    renderGraph([downstream[1]!]);
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("lays out one node per caller and dedupes shared endpoints", () => {
    const layout = layoutGraph(
      [
        {
          symbol: "a",
          callers: [
            { name: "x", file: "x.ts", line: 1, endpoints: ["GET /e"] },
            { name: "y", file: "y.ts", line: 2, endpoints: ["GET /e"] },
          ],
          endpoints_affected: ["GET /e"],
          crons_affected: [],
        },
      ],
      () => null,
    );
    expect(layout.nodes.filter((n) => n.kind === "caller")).toHaveLength(2);
    expect(layout.nodes.filter((n) => n.kind === "endpoint")).toHaveLength(1);
    expect(layout.edges).toHaveLength(4);
  });
});
