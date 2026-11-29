import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent, within } from "@testing-library/react";
import type { Agent, LinkedSkill, Skill } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import skillsMessages from "../../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const setMutate = vi.fn();
let links: LinkedSkill[] = [];
let skills: Skill[] = [];
vi.mock("@/lib/hooks/agents", () => ({
  useAgentSkills: () => ({ data: links, isLoading: false, isError: false, refetch: vi.fn() }),
  useSetAgentSkills: () => ({ mutate: setMutate }),
}));
vi.mock("@/lib/hooks/skills", () => ({ useSkills: () => ({ data: skills }) }));

import { SkillsTab } from "./SkillsTab";

afterEach(() => {
  cleanup();
  setMutate.mockReset();
});

const AGENT = { id: "ag1", name: "Test Quality Reviewer" } as Agent;

const skill = (id: string, name: string, extra: Partial<Skill> = {}): Skill => ({
  id,
  name,
  description: `${name} desc`,
  type: "rubric",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
  ...extra,
});

const link = (sk: Skill, order: number, enabled = true): LinkedSkill => ({
  agent_id: "ag1",
  skill_id: sk.id,
  order,
  enabled,
  skill: { id: sk.id, name: sk.name, description: sk.description, type: sk.type, source: sk.source, enabled: sk.enabled, version: sk.version },
});

const A = skill("a", "untested-branches");
const B = skill("b", "corner-cases", { type: "convention" });
const C = skill("c", "mock-discipline", { enabled: false });
const D = skill("d", "flaky-test-gate");

function setup() {
  links = [link(A, 0), link(B, 1, false), link(C, 2)];
  skills = [A, B, C, D];
  renderWithProviders(<SkillsTab agent={AGENT} />, { agents: agentsMessages, skills: skillsMessages });
}

const payload = () => setMutate.mock.calls.at(-1)![0];

describe("Agent SkillsTab", () => {
  it("lists every workspace skill: linked ones in order, then the rest by name", () => {
    setup();
    expect(screen.getByText("2 of 4 enabled")).toBeInTheDocument();
    const names = screen.getAllByTestId(/skill-row-/).map((r) => r.getAttribute("data-testid"));
    expect(names).toEqual([
      "skill-row-untested-branches",
      "skill-row-corner-cases",
      "skill-row-mock-discipline",
      "skill-row-flaky-test-gate",
    ]);
    expect(within(screen.getByTestId("skill-row-flaky-test-gate")).getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByText("disabled globally")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /detach/i })).toBeNull();
    expect(screen.queryByText("Manage skills")).toBeNull();
  });

  it("links an unlinked skill by checking it and moves it after the last checked one", () => {
    setup();
    fireEvent.click(within(screen.getByTestId("skill-row-flaky-test-gate")).getByRole("checkbox"));
    expect(payload()).toEqual({
      agentId: "ag1",
      links: [
        { skill_id: "a", enabled: true },
        { skill_id: "b", enabled: false },
        { skill_id: "c", enabled: true },
        { skill_id: "d", enabled: true },
      ],
    });
  });

  it("unlinks a skill by unchecking it", () => {
    setup();
    fireEvent.click(within(screen.getByTestId("skill-row-untested-branches")).getByRole("checkbox"));
    expect(payload().links).toEqual([
      { skill_id: "b", enabled: false },
      { skill_id: "c", enabled: true },
      { skill_id: "a", enabled: false },
      { skill_id: "d", enabled: false },
    ]);
  });

  it("reorders by drag and drop", () => {
    setup();
    fireEvent.dragStart(screen.getByTestId("skill-row-flaky-test-gate"));
    fireEvent.dragOver(screen.getByTestId("skill-row-untested-branches"));
    fireEvent.drop(screen.getByTestId("skill-row-untested-branches"));
    expect(payload().links.map((l: { skill_id: string }) => l.skill_id)).toEqual(["d", "a", "b", "c"]);
  });

  it("filters rows without allowing drag", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Filter skills…"), { target: { value: "corner" } });
    expect(screen.getAllByTestId(/skill-row-/)).toHaveLength(1);
    expect(screen.getByTestId("skill-row-corner-cases")).toHaveAttribute("draggable", "false");
  });
});
