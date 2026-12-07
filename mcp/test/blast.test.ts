import { describe, it, expect } from "vitest";
import type { BlastRadiusDto } from "../src/api/schemas.js";
import {
  HISTORY_TEXT,
  REASON_TEXT,
  RESYNC_HINT,
  blastStats,
  canResync,
  formatBlastRadius,
  historyText,
  jobLabel,
  reasonText,
} from "../src/domain/blast.js";
import { BUDGET_CHARS } from "../src/domain/format.js";
import { blastFixture, historyFixture } from "./helpers.js";

describe("jobLabel", () => {
  it.each([
    ["job:clone", "clone (on demand)"],
    ["* * * * *", "* * * * * (every minute)"],
    ["*/5 * * * *", "*/5 * * * * (every 5 minutes)"],
    ["*/1 * * * *", "*/1 * * * * (every minute)"],
    ["0 * * * *", "0 * * * * (hourly)"],
    ["30 */6 * * *", "30 */6 * * * (every 6 hours)"],
    ["0 */1 * * *", "0 */1 * * * (hourly)"],
    ["0 3 * * *", "0 3 * * * (daily)"],
    ["0 9 * * 1", "0 9 * * 1 (weekly)"],
    ["0 0 1 * *", "0 0 1 * * (monthly)"],
  ])("labels %s as %s", (cron, label) => {
    expect(jobLabel(cron)).toBe(label);
  });

  it.each(["15 2 1-7 * MON", "0 0 1 1 *", "0 0 * * * *", "nightly"])("keeps %s raw", (expr) => {
    expect(jobLabel(expr)).toBe(expr);
  });

  it("never leaks the job prefix", () => {
    expect(jobLabel("job:index-repo")).not.toContain("job:");
  });
});

describe("reasonText and canResync", () => {
  it("maps known reasons and falls back for unknown ones", () => {
    for (const reason of Object.keys(REASON_TEXT)) expect(reasonText(reason)).toBe(REASON_TEXT[reason]);
    expect(reasonText("flag_off")).toBe("Code indexing is turned off, so callers cannot be listed.");
    expect(reasonText("weird")).toBe("Blast radius is degraded (weird).");
  });

  it("blocks re-sync only when indexing is switched off", () => {
    expect(canResync("flag_off")).toBe(false);
    expect(canResync(null)).toBe(true);
    expect(canResync("index_failed")).toBe(true);
    expect(canResync("no_data")).toBe(true);
  });
});

describe("historyText", () => {
  it("maps statuses and falls back to unavailable", () => {
    expect(historyText("no_token")).toBe(HISTORY_TEXT["no_token"]);
    expect(historyText("github_error")).toBe("Could not load prior PRs.");
    expect(historyText("other")).toBe("Prior PRs could not be loaded.");
    expect(HISTORY_TEXT["empty"]).toBe("No prior PRs touched these files.");
  });
});

const blast = (over: Partial<BlastRadiusDto> = {}): BlastRadiusDto => blastFixture(over);
const run = (over: Partial<Parameters<typeof formatBlastRadius>[0]> = {}) =>
  formatBlastRadius({
    repo: "acme/api",
    pr: 123,
    blast: blast(),
    history: historyFixture(),
    limit: 20,
    format: "concise",
    ...over,
  });

describe("blastStats", () => {
  it("counts duplicate caller sites and raw job strings once", () => {
    const b = blast({
      changed_symbols: [
        { name: "a", file: "x.ts", kind: "function" },
        { name: "a", file: "x.ts", kind: "function" },
        { name: "a", file: "y.ts", kind: "function" },
      ],
      downstream: [
        {
          symbol: "a",
          callers: [
            { name: "c1", file: "c.ts", line: 1, endpoints: ["GET /a"], crons: ["job:x"] },
            { name: "c1", file: "c.ts", line: 1 },
          ],
          endpoints_affected: ["GET /a", "GET /b"],
          crons_affected: ["job:x", "0 3 * * *"],
        },
        { symbol: "b", callers: [{ name: "c2", file: "c.ts", line: 1 }], endpoints_affected: [], crons_affected: [] },
      ],
    });
    expect(blastStats(b.changed_symbols, b.downstream)).toEqual({
      symbols: 2,
      callers: 1,
      endpoints: 2,
      background_jobs: 2,
    });
  });
});

describe("formatBlastRadius", () => {
  it("renders the concise map with labelled jobs and never the job prefix", () => {
    const out = run();
    expect(out.text).toBe(
      [
        "acme/api#123 blast radius: 2 symbols · 2 callers · 1 endpoint · 2 background jobs",
        "1. createUser (function) src/users.ts — 2 callers",
        "   - src/routes/signup.ts:12",
        "   - src/seed.ts:40 via signup",
        "   endpoints: POST /signup",
        "   background jobs: reindex (on demand), 0 3 * * * (daily)",
        "Prior PRs touching these files (1):",
        "- #98 Add signup — ann, merged 2026-11-20 — touched the same table",
      ].join("\n"),
    );
    expect(out.text).not.toContain("job:");
    expect(JSON.stringify(out.structured)).not.toContain("job:");
    expect(out.structured.prior_prs_status).toBe("ok");
    expect(out.structured.symbols[0]?.callers[1]).toEqual({ location: "src/seed.ts:40", via: "signup" });
    expect(out.structured.index_status).toBeUndefined();
    expect(out.structured.prior_prs[0]?.files_overlap).toBeUndefined();
  });

  it("adds callers' detail, index info and files overlap when detailed", () => {
    const out = run({ format: "detailed" });
    expect(out.text.split("\n")[0]).toBe(
      "acme/api#123 blast radius: 2 symbols · 2 callers · 1 endpoint · 2 background jobs · index ready @ abcdef1",
    );
    expect(out.text).toContain(
      "   - signup src/routes/signup.ts:12 (depth 1) — endpoints: POST /signup; jobs: reindex (on demand)",
    );
    expect(out.text).toContain("   - seed src/seed.ts:40 (depth 2 via signup) — jobs: 0 3 * * * (daily)");
    expect(out.structured).toMatchObject({ index_status: "ready", indexed_sha: "abcdef1234567890" });
    expect(out.structured.prior_prs[0]?.files_overlap).toEqual(["src/users.ts"]);
    expect(out.structured.symbols[0]?.callers[0]?.background_jobs).toEqual(["reindex (on demand)"]);
  });

  it("explains a degraded index with the resync hint, and skips the list without callers", () => {
    const out = run({
      blast: blast({ degraded: true, reason: "index_failed", downstream: [], index_status: "failed" }),
    });
    expect(out.text).toContain("Degraded: The last code index run failed, so callers cannot be listed.");
    expect(out.text).toContain(RESYNC_HINT);
    expect(out.text).not.toContain("no downstream callers found");
    expect(out.structured).toMatchObject({ degraded: true, reason: "index_failed", symbols: [], hint: RESYNC_HINT });
  });

  it("gives an unknown reason a generic text and omits the hint for flag_off", () => {
    const weird = run({ blast: blast({ degraded: true, reason: "brand_new" }) });
    expect(weird.structured.reason_text).toBe("Blast radius is degraded (brand_new).");
    expect(weird.structured.hint).toBe(RESYNC_HINT);
    const off = run({ blast: blast({ degraded: true, reason: "flag_off" }) });
    expect(off.text).toContain("Degraded: Code indexing is turned off, so callers cannot be listed.");
    expect(off.text).not.toContain("Re-sync");
    expect(off.structured.hint).toBeUndefined();
  });

  it("uses the empty states and the unindexed line", () => {
    const none = run({ blast: blast({ changed_symbols: [], downstream: [] }) });
    expect(none.text).toContain("No changed symbols in indexed files.");
    const noCallers = run({
      blast: blast({
        changed_symbols: [{ name: "a", file: "x.ts", kind: "function" }],
        downstream: [{ symbol: "a", callers: [], endpoints_affected: [], crons_affected: [] }],
        unindexed_symbols: [
          { file: "n.ts", name: "fresh" },
          { file: "m.ts", name: "newer" },
        ],
      }),
    });
    expect(noCallers.text).toContain("1 changed symbol, no downstream callers found.");
    expect(noCallers.text).toContain("New in this PR, not indexed yet: fresh, newer");
    expect(noCallers.structured.unindexed_symbols).toEqual(["fresh", "newer"]);
  });

  it("keeps the no-callers line for a degraded index that still returned downstream, as the card does", () => {
    const partial = run({
      blast: blast({
        degraded: true,
        reason: "index_partial",
        changed_symbols: [{ name: "a", file: "x.ts", kind: "function" }],
        downstream: [{ symbol: "a", callers: [], endpoints_affected: [], crons_affected: [] }],
      }),
    });
    expect(partial.text).toContain("1 changed symbol, no downstream callers found.");
  });

  it("lists per-symbol endpoints and jobs exactly as the server's affected lists", () => {
    const out = run({
      blast: blast({
        downstream: [
          {
            symbol: "a",
            callers: [{ name: "c1", file: "c.ts", line: 1, endpoints: ["GET /caller-only"], crons: ["job:caller"] }],
            endpoints_affected: ["POST /b", "GET /a"],
            crons_affected: ["*/5 * * * *", "job:x"],
          },
        ],
      }),
    });
    expect(out.structured.symbols[0]?.endpoints).toEqual(["POST /b", "GET /a"]);
    expect(out.structured.symbols[0]?.background_jobs).toEqual(["*/5 * * * * (every 5 minutes)", "x (on demand)"]);
    expect(out.text).toContain("   endpoints: POST /b, GET /a");
    expect(out.text).not.toContain("caller-only");
  });

  it("reports prior PR statuses", () => {
    expect(run({ history: historyFixture({ history: [] }) }).text).toContain("No prior PRs touched these files.");
    const noToken = run({ history: historyFixture({ history: [], degraded: true, reason: "no_token" }) });
    expect(noToken.text).toContain(HISTORY_TEXT["no_token"]!);
    expect(noToken.structured.prior_prs_status).toBe("no_token");
    const failed = run({ history: { failed: true } });
    expect(failed.text).toContain("Prior PRs could not be loaded.");
    expect(failed.structured).toMatchObject({ prior_prs_status: "unavailable", prior_prs: [] });
  });

  it("applies limit and trims to the budget", () => {
    const item = (i: number) => ({
      symbol: `sym${i}`,
      callers: [{ name: "c", file: `f${i}.ts`, line: i + 1 }],
      endpoints_affected: [],
      crons_affected: [],
    });
    const limited = run({ blast: blast({ downstream: [item(1), item(2), item(3)] }), limit: 1 });
    expect(limited.structured).toMatchObject({ truncated: true, total_symbols: 3 });
    expect(limited.structured.symbols).toHaveLength(1);
    expect(limited.text).toContain("Showing 1 of 3 symbols. Raise limit (max 100) to see more.");

    const huge = Array.from({ length: 100 }, (_, i) => ({
      symbol: `symbol${i}`,
      callers: Array.from({ length: 20 }, (_, j) => ({
        name: `caller${j}`,
        file: `src/some/long/path/to/module${i}/file${j}.ts`,
        line: j + 1,
        endpoints: [`GET /a/long/endpoint/${i}/${j}`],
      })),
      endpoints_affected: [],
      crons_affected: [],
    }));
    const big = run({ blast: blast({ downstream: huge }), limit: 100, format: "detailed" });
    expect(big.text.length + JSON.stringify(big.structured).length).toBeLessThanOrEqual(BUDGET_CHARS);
    expect(big.structured.truncated).toBe(true);
    expect(big.structured.symbols.length).toBeLessThan(100);
    expect(big.structured.hint).toContain("Raise limit");
  });
});
