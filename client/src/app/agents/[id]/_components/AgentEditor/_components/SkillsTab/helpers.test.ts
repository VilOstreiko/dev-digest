import { describe, it, expect } from "vitest";
import type { LinkedSkill, Skill } from "@devdigest/shared";
import { moveItem } from "@/lib/move-item";
import { buildRows, toggleRow } from "./helpers";

describe("moveItem", () => {
  it("moves an item forward and backward", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });

  it("ignores out-of-range moves", () => {
    expect(moveItem(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });
});

describe("buildRows", () => {
  const sk = (id: string, name: string): Skill => ({
    id,
    name,
    description: "",
    type: "custom",
    source: "manual",
    body: "b",
    enabled: true,
    version: 1,
  });
  const skills = [sk("z", "zeta"), sk("a", "alpha"), sk("m", "mid")];
  const link = (s: Skill, order: number): LinkedSkill => ({
    agent_id: "ag",
    skill_id: s.id,
    order,
    enabled: true,
    skill: { id: s.id, name: s.name, description: "", type: "custom", source: "manual", enabled: true, version: 1 },
  });

  it("puts links first in their order and appends unlinked skills by name, unchecked", () => {
    const rows = buildRows("ag", [link(skills[0]!, 0)], skills);
    expect(rows.map((r) => [r.skill.name, r.enabled])).toEqual([
      ["zeta", true],
      ["alpha", false],
      ["mid", false],
    ]);
  });

  it("drops links to skills that no longer exist", () => {
    expect(buildRows("ag", [link(sk("gone", "gone"), 0)], skills)).toHaveLength(3);
  });
});

describe("toggleRow", () => {
  const row = (id: string, enabled: boolean): LinkedSkill => ({
    agent_id: "ag",
    skill_id: id,
    order: 0,
    enabled,
    skill: { id, name: id, description: "", type: "custom", source: "manual", enabled: true, version: 1 },
  });
  const state = (rows: LinkedSkill[]) => rows.map((r) => `${r.skill_id}${r.enabled ? "+" : "-"}`);

  it("moves a newly checked skill to the top when nothing is checked", () => {
    const rows = [row("a", false), row("b", false), row("c", false), row("d", false)];
    expect(state(toggleRow(rows, "d", true))).toEqual(["d+", "a-", "b-", "c-"]);
  });

  it("places the next checked skill right after the last checked one", () => {
    const rows = [row("d", true), row("a", false), row("b", false), row("c", false)];
    expect(state(toggleRow(rows, "c", true))).toEqual(["d+", "c+", "a-", "b-"]);
  });

  it("moves an unchecked skill to the top of the unchecked block", () => {
    const rows = [row("d", true), row("c", true), row("a", false), row("b", false)];
    expect(state(toggleRow(rows, "d", false))).toEqual(["c+", "d-", "a-", "b-"]);
  });
});
