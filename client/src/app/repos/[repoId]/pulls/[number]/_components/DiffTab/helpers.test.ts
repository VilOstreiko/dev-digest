import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import { buildRoleGroups, latestReviewFindings } from "./helpers";

function finding(id: string): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: id,
    file: "a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "r",
    suggestion: null,
    confidence: 0.5,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r",
    accepted_at: null,
    dismissed_at: null,
  };
}

function review(id: string, agent: string | null, kind: "review" | "summary", at: string, ids: string[]): ReviewRecord {
  return {
    id,
    pr_id: "pr",
    agent_id: agent,
    run_id: null,
    kind,
    verdict: null,
    summary: null,
    score: null,
    model: null,
    created_at: at,
    findings: ids.map(finding),
  };
}

describe("latestReviewFindings", () => {
  it("keeps the newest review per agent and ignores summaries", () => {
    const out = latestReviewFindings([
      review("old", "a1", "review", "2026-06-01T00:00:00Z", ["f-old"]),
      review("new", "a1", "review", "2026-06-02T00:00:00Z", ["f-new"]),
      review("other", "a2", "review", "2026-06-01T00:00:00Z", ["f-other"]),
      review("sum", "a1", "summary", "2026-06-03T00:00:00Z", ["f-sum"]),
    ]);
    expect(out.map((f) => f.id).sort()).toEqual(["f-new", "f-other"]);
  });
});

describe("buildRoleGroups", () => {
  it("keeps pr.files order inside a group and sends unknown paths to core", () => {
    const files = [
      { path: "z.ts", additions: 1, deletions: 0 },
      { path: "pnpm-lock.yaml", additions: 1, deletions: 0 },
      { path: "a.ts", additions: 1, deletions: 0 },
      { path: "new.ts", additions: 1, deletions: 0 },
    ] as PrFile[];
    const smartDiff: SmartDiffResponse = {
      groups: [
        { role: "core", files: [{ path: "a.ts", additions: 1, deletions: 0, finding_lines: [3] }, { path: "z.ts", additions: 1, deletions: 0, finding_lines: [] }] },
        { role: "tests", files: [] },
        { role: "wiring", files: [] },
        { role: "docs", files: [] },
        { role: "boilerplate", files: [{ path: "pnpm-lock.yaml", additions: 1, deletions: 0, finding_lines: [] }] },
      ],
      split_suggestion: { too_big: false, total_lines: 4, proposed_splits: [] },
    };
    const groups = buildRoleGroups(smartDiff, files);
    expect(groups.map((g) => g.role)).toEqual(["core", "tests", "wiring", "docs", "boilerplate"]);
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["z.ts", "a.ts", "new.ts"]);
    expect(groups[0]!.flaggedCount).toBe(1);
    expect(groups[4]!.files.map((f) => f.path)).toEqual(["pnpm-lock.yaml"]);
  });
});
