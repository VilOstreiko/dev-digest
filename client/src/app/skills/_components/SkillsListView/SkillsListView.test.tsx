import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const push = vi.fn();
const updateMutate = vi.fn();
let skillsState: { data?: Skill[]; isLoading: boolean; isError: boolean } = { isLoading: false, isError: false };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ ...skillsState, refetch: vi.fn() }),
  useUpdateSkill: () => ({ mutate: updateMutate }),
  useDeleteSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useImportSkillPreview: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { SkillsListView } from "./SkillsListView";

afterEach(() => {
  cleanup();
  push.mockReset();
  updateMutate.mockReset();
});

const mk = (id: string, name: string, extra: Partial<Skill> = {}): Skill => ({
  id,
  name,
  description: `${name} description`,
  type: "rubric",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
  agent_count: 1,
  ...extra,
});

describe("SkillsListView", () => {
  it("renders cards, filters by search and opens a skill", () => {
    skillsState = { data: [mk("a", "untested-branches"), mk("b", "mock-discipline", { type: "security" })], isLoading: false, isError: false };
    renderWithProviders(<SkillsListView />, { skills: messages });
    expect(screen.getByText("untested-branches")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search skills…"), { target: { value: "mock" } });
    expect(screen.queryByText("untested-branches")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("mock-discipline"));
    expect(push).toHaveBeenCalledWith("/skills/b?tab=config");
  });

  it("toggles a skill globally", () => {
    skillsState = { data: [mk("a", "untested-branches")], isLoading: false, isError: false };
    renderWithProviders(<SkillsListView />, { skills: messages });
    fireEvent.click(screen.getByRole("switch"));
    expect(updateMutate).toHaveBeenCalledWith({ id: "a", patch: { enabled: false } });
  });

  it("shows the empty state with a create CTA", () => {
    skillsState = { data: [], isLoading: false, isError: false };
    renderWithProviders(<SkillsListView />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: "Create a skill" }));
    expect(screen.getByText("Text-only instructions. Skills cannot run tools or code.")).toBeInTheDocument();
  });
});
