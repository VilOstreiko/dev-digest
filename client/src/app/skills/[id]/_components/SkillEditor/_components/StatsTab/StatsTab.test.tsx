import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import type { Skill, SkillStats } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

let stats: SkillStats;
vi.mock("@/lib/hooks/skills", () => ({
  useSkillStats: () => ({ data: stats, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { StatsTab } from "./StatsTab";

afterEach(cleanup);

const SKILL: Skill = {
  id: "s1",
  name: "x",
  description: "",
  type: "custom",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
};

describe("Skill StatsTab", () => {
  it("shows metrics, agents and findings by category", () => {
    stats = {
      agents: [{ id: "a1", name: "Test Quality Reviewer", enabled: true }],
      runs_30d: 7,
      findings_30d: 12,
      accepted: 3,
      dismissed: 1,
      accept_rate: 75,
      findings_by_category: [{ category: "tests", count: 9 }, { category: "bug", count: 3 }],
    };
    renderWithProviders(<StatsTab skill={SKILL} />, { skills: messages });
    expect(screen.getByText("75")).toBeInTheDocument();
    expect(screen.getByText("Test Quality Reviewer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/agents/a1?tab=skills");
    expect(screen.getByText("tests")).toBeInTheDocument();
    expect(screen.getByText("3 accepted · 1 dismissed")).toBeInTheDocument();
  });

  it("handles a skill with no usage", () => {
    stats = { agents: [], runs_30d: 0, findings_30d: 0, accepted: 0, dismissed: 0, accept_rate: null, findings_by_category: [] };
    renderWithProviders(<StatsTab skill={SKILL} />, { skills: messages });
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("Not attached to any agent yet.")).toBeInTheDocument();
  });
});
