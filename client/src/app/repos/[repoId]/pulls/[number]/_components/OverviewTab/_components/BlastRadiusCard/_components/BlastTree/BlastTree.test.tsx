import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import messages from "../../../../../../../../../../../../messages/en/blast.json";
import { BlastTree } from "./BlastTree";

afterEach(cleanup);

const downstream: DownstreamImpact[] = [
  {
    symbol: "rateLimit",
    file: "src/rate.ts",
    kind: "function",
    callers: [
      { name: "publicApi", file: "src/api/public/index.ts", line: 23, depth: 1 },
      { name: "handler", file: "src/api/handler.ts", line: 9, depth: 2, via: "publicApi" },
    ],
    endpoints_affected: ["GET /v1/items"],
    crons_affected: ["nightly-sync"],
  },
  { symbol: "unused", file: "src/unused.ts", callers: [], endpoints_affected: [], crons_affected: [] },
];

function renderTree(repoFullName: string | null = "acme/app", indexedSha: string | null = "abc123") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <BlastTree downstream={downstream} repoFullName={repoFullName} indexedSha={indexedSha} />
    </NextIntlClientProvider>,
  );
}

describe("BlastTree", () => {
  it("lists callers as safe links, depth-2 via, and endpoints apart from crons", () => {
    renderTree();
    expect(screen.getByText("2 callers")).toBeInTheDocument();
    expect(screen.getByText("No callers")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "src/api/public/index.ts:23" });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/acme/app/blob/abc123/src/api/public/index.ts#L23",
    );
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText("via publicApi")).toBeInTheDocument();
    const endpoint = screen.getByText("GET /v1/items");
    const cron = screen.getByText("nightly-sync");
    expect(endpoint.closest("span[style]")?.parentElement).not.toBe(
      cron.closest("span[style]")?.parentElement,
    );
  });

  it("collapses and expands a symbol with the chevron", () => {
    renderTree();
    const toggle = screen.getByRole("button", { name: "Toggle callers of rateLimit" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("src/api/public/index.ts:23")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText("src/api/public/index.ts:23")).toBeInTheDocument();
  });

  it("names background jobs without a prefix and adds each cron's frequency", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
        <BlastTree
          downstream={[{ ...downstream[0]!, crons_affected: ["job:repo-intel-index", "0 3 * * *", "15 2 1-7 * MON"] }]}
          repoFullName="acme/app"
          indexedSha="abc123"
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("repo-intel-index (on demand)")).toBeInTheDocument();
    expect(screen.getByText("0 3 * * * (daily)")).toBeInTheDocument();
    expect(screen.getByText("15 2 1-7 * MON")).toBeInTheDocument();
    expect(screen.queryByText(/Job:/)).not.toBeInTheDocument();
    expect(screen.queryByText("job:repo-intel-index")).not.toBeInTheDocument();
  });

  it("renders callers as plain text when the repo or sha is unknown", () => {
    renderTree(null, null);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("src/api/public/index.ts:23")).toBeInTheDocument();
  });
});
