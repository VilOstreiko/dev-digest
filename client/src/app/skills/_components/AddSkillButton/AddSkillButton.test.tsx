import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import messages from "../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/skills", () => ({
  useCreateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useImportSkillPreview: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { AddSkillButton } from "./AddSkillButton";

afterEach(cleanup);

describe("AddSkillButton", () => {
  it("offers create and import, and opens the chosen modal", () => {
    renderWithProviders(<AddSkillButton />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: /Add Skill/ }));
    fireEvent.click(screen.getByText("Create from scratch"));
    expect(screen.getByText("Create a skill")).toBeInTheDocument();
  });

  it("opens the import modal", () => {
    renderWithProviders(<AddSkillButton />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: /Add Skill/ }));
    fireEvent.click(screen.getByText("Import from file (.md / .zip)"));
    expect(screen.getByText("Import a skill")).toBeInTheDocument();
  });
});
