import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

vi.mock("@/lib/hooks/skills", () => ({
  useUpdateSkill: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { SkillEditor } from "./SkillEditor";

afterEach(cleanup);

const SKILL: Skill = {
  id: "s1",
  name: "x",
  description: "d",
  type: "custom",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
};

describe("SkillEditor", () => {
  it("renders the five tabs and switches through onTab", () => {
    const onTab = vi.fn();
    renderWithProviders(<SkillEditor skill={SKILL} tab="config" onTab={onTab} />, { skills: messages });
    for (const label of ["Config", "Context", "Preview", "Versions", "Stats"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(onTab).toHaveBeenCalledWith("preview");
  });
});
