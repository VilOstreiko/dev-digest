import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import messages from "../../../../../../../../../../../../messages/en/blast.json";
import { BlastGraph } from "./BlastGraph";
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
    expect(screen.getByText("0 3 * * *", { selector: "text" })).toBeInTheDocument();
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
    expect(screen.getByText("Job: clone", { selector: "text" })).toBeInTheDocument();
    expect(screen.queryByText("job:clone", { selector: "text" })).not.toBeInTheDocument();
    expect(screen.getByText("background jobs")).toBeInTheDocument();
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
