import { describe, expect, it } from "vitest";
import { buildRows, filterRows, isOverWarning, totalTokens } from "./helpers";

const doc = (path: string, tokens: number, size = tokens * 4) => ({
  path,
  type: "docs",
  size,
  tokens,
  used_by_agents: 0,
});

const saved = (path: string, tokens: number, status: "ok" | "missing" | "too_large" = "ok") => ({
  path,
  type: "docs",
  tokens,
  status,
});

const inherited = (path: string, tokens: number, status: "ok" | "missing" | "too_large" = "ok") => ({
  ...saved(path, tokens, status),
  skills: [{ id: "s1", name: "Security" }],
});

describe("context document helpers", () => {
  it("puts attached documents first in their saved order and the others by path", () => {
    const documents = [doc("docs/d.md", 1), doc("docs/a.md", 1), doc("docs/c.md", 1), doc("docs/b.md", 1)];
    const attached = [saved("docs/c.md", 1), saved("docs/a.md", 1)];

    const rows = buildRows(documents, attached, ["docs/c.md", "docs/a.md"]);

    expect(rows.map((r) => [r.path, r.attached])).toEqual([
      ["docs/c.md", true],
      ["docs/a.md", true],
      ["docs/b.md", false],
      ["docs/d.md", false],
    ]);
  });

  it("matches the filter against the path ignoring letter case", () => {
    const rows = buildRows([doc("Docs/API.md", 1), doc("specs/auth.md", 1)], [], []);

    expect(filterRows(rows, "api").map((r) => r.path)).toEqual(["Docs/API.md"]);
    expect(filterRows(rows, "SPECS/").map((r) => r.path)).toEqual(["specs/auth.md"]);
  });

  it("totals own and inherited documents once each, leaving out missing and too large ones", () => {
    const documents = [doc("docs/both.md", 100), doc("docs/own.md", 20), doc("docs/unused.md", 5_000)];
    const attached = [
      saved("docs/both.md", 100),
      saved("docs/own.md", 20),
      saved("docs/gone.md", 700, "missing"),
      saved("docs/huge.md", 900, "too_large"),
    ];
    const fromSkills = [
      inherited("docs/both.md", 100),
      inherited("docs/skill.md", 3),
      inherited("docs/skill-gone.md", 800, "missing"),
      inherited("docs/skill-huge.md", 600, "too_large"),
    ];
    const paths = attached.map((d) => d.path);

    expect(totalTokens(buildRows(documents, attached, paths, fromSkills))).toBe(123);
    expect(totalTokens(buildRows(documents, attached, paths))).toBe(120);
  });

  it("warns above 20,000 tokens only", () => {
    expect(isOverWarning(20_000)).toBe(false);
    expect(isOverWarning(20_001)).toBe(true);
  });
});
