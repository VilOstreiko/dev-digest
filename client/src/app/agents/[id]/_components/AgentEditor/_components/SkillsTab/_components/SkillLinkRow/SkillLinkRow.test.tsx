import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { LinkedSkill } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../../../messages/en/agents.json";
import skillsMessages from "../../../../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";
import { SkillLinkRow } from "./SkillLinkRow";

afterEach(cleanup);

const LINK: LinkedSkill = {
  agent_id: "ag1",
  skill_id: "s1",
  order: 0,
  enabled: false,
  skill: { id: "s1", name: "secret-leakage-gate", description: "d", type: "security", source: "community", enabled: true, version: 1 },
};

describe("SkillLinkRow", () => {
  it("renders the skill and reports the link toggle", () => {
    const onToggle = vi.fn();
    renderWithProviders(
      <SkillLinkRow link={LINK} draggable onToggle={onToggle} />,
      { agents: agentsMessages, skills: skillsMessages },
    );
    expect(screen.getByText("secret-leakage-gate")).toBeInTheDocument();
    expect(screen.getByText("security")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onToggle).toHaveBeenCalledWith(true);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
