import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import shell from "../../../../messages/en/shell.json";
import { FileCard } from "./FileCard";
import type { DiffFindingApi } from "../findings";

afterEach(cleanup);

const PATCH = ["@@ -10,2 +10,3 @@", " keep = 1", "+const key = 'sk_live';", " tail = 2"].join("\n");

const FILE: PrFile = {
  path: "src/config.ts",
  additions: 1,
  deletions: 0,
  patch: PATCH,
} as PrFile;

function finding(over: Partial<FindingRecord>): FindingRecord {
  return {
    id: "f1",
    severity: "CRITICAL",
    category: "security",
    title: "Hardcoded key",
    file: "src/config.ts",
    start_line: 11,
    end_line: 11,
    rationale: "r",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

function api(findings: FindingRecord[], over: Partial<DiffFindingApi> = {}): DiffFindingApi {
  return {
    findings,
    flaggedPaths: new Set(["src/config.ts"]),
    show: true,
    renderFinding: (f) => <div data-testid="card">{f.title}</div>,
    ...over,
  };
}

function renderCard(file: PrFile, findings: DiffFindingApi, defaultOpen?: boolean) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ shell }}>
      <FileCard file={file} findings={findings} defaultOpen={defaultOpen} />
    </NextIntlClientProvider>,
  );
}

describe("FileCard findings", () => {
  it("renders a finding under its line, and one outside the patch in the end block", () => {
    renderCard(FILE, api([finding({}), finding({ id: "f2", title: "Far away", start_line: 99, end_line: 99 })]));
    expect(screen.getByText("Hardcoded key")).toBeInTheDocument();
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Has findings" })).toBeInTheDocument();
    expect(screen.getByText("1 finding outside the diff")).toBeInTheDocument();
    expect(screen.getByText("Far away")).toBeInTheDocument();
  });

  it("puts every finding in the end block when the patch is null", () => {
    renderCard({ ...FILE, patch: null } as PrFile, api([finding({})]));
    expect(screen.getByText("1 finding outside the diff")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded key")).toBeInTheDocument();
    expect(screen.queryByText("Critical")).not.toBeInTheDocument();
  });

  it("hides cards and labels with show=false but keeps the dot", () => {
    renderCard(FILE, api([finding({})], { show: false }));
    expect(screen.queryByText("Hardcoded key")).not.toBeInTheDocument();
    expect(screen.queryByText("Critical")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Has findings" })).toBeInTheDocument();
  });

  it("starts collapsed when defaultOpen is false", () => {
    renderCard(FILE, api([finding({})]), false);
    expect(screen.queryByText("Hardcoded key")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Has findings" })).toBeInTheDocument();
  });
});
