import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";
import { ApiError } from "@/lib/api";

const push = vi.fn();
const replace = vi.fn();
const delMutate = vi.fn();
let skillState: { data?: Skill; isLoading: boolean; isError: boolean; error?: unknown };

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams("tab=preview"),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const SKILL: Skill = {
  id: "s1",
  name: "untested-branches",
  description: "Flag untested branches.",
  type: "rubric",
  source: "manual",
  body: "# Body",
  enabled: true,
  version: 3,
  agent_count: 1,
};

vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ data: [SKILL, { ...SKILL, id: "s2", name: "mock-discipline" }] }),
  useSkill: () => ({ ...skillState, refetch: vi.fn() }),
  useUpdateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteSkill: () => ({ mutate: delMutate, isPending: false }),
  useCreateSkill: () => ({ mutate: vi.fn(), isPending: false }),
  useImportSkillPreview: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { SkillDetailView } from "./SkillDetailView";

afterEach(() => {
  cleanup();
  push.mockReset();
  delMutate.mockReset();
  vi.restoreAllMocks();
});

describe("SkillDetailView", () => {
  it("renders the list, header and the tab from the URL", () => {
    skillState = { data: SKILL, isLoading: false, isError: false };
    renderWithProviders(<SkillDetailView id="s1" />, { skills: messages });
    expect(screen.getByText("mock-discipline")).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("Rendered as the reviewing agent receives it.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("mock-discipline"));
    expect(push).toHaveBeenCalledWith("/skills/s2?tab=preview");
  });

  it("deletes after confirmation", () => {
    skillState = { data: SKILL, isLoading: false, isError: false };
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithProviders(<SkillDetailView id="s1" />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(delMutate.mock.calls[0]![0]).toBe("s1");
  });

  it("shows not found for a 404", () => {
    skillState = { isLoading: false, isError: true, error: new ApiError("nope", 404, "not_found") };
    renderWithProviders(<SkillDetailView id="zz" />, { skills: messages });
    expect(screen.getByText("Skill not found")).toBeInTheDocument();
  });
});
