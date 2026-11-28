import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { ConventionsSkillDraft } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";
import skillsMessages from "../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const createMutate = vi.fn();
const updateMutate = vi.fn();
let draft: ConventionsSkillDraft;

vi.mock("@/lib/hooks/conventions", () => ({
  useConventionsSkillDraft: () => ({ data: draft, isError: false }),
}));
vi.mock("@/lib/hooks/skills", () => ({
  useCreateSkill: () => ({ mutate: createMutate, isPending: false }),
  useUpdateSkill: () => ({ mutate: updateMutate, isPending: false }),
}));

import { CreateConventionsSkillModal } from "./CreateConventionsSkillModal";

const baseDraft: ConventionsSkillDraft = {
  name: "payments-api-conventions",
  description: "1 house convention extracted from payments-api",
  type: "convention",
  body: "# payments-api-conventions\n\n## use-async-await\nUse async/await.\n",
  accepted_count: 1,
  existing_skill_id: null,
  existing_skill_version: null,
};

const onSaved = vi.fn();
const render = () =>
  renderWithProviders(
    <CreateConventionsSkillModal repoId="r1" repoName="payments-api" onClose={vi.fn()} onSaved={onSaved} />,
    { conventions: messages, skills: skillsMessages },
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CreateConventionsSkillModal", () => {
  it("prefills from the accepted conventions and creates an extracted skill with edits", () => {
    draft = baseDraft;
    render();
    expect(screen.getByText(/Merged from 1 accepted convention in payments-api/)).toBeInTheDocument();
    expect(screen.getByText("Saved as v1 · added to Skills Lab")).toBeInTheDocument();
    const body = screen.getByRole("textbox", { name: "Skill body" }) as HTMLTextAreaElement;
    expect(body.value).toContain("## use-async-await");
    fireEvent.change(body, { target: { value: body.value + "\nExtra line" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Edited description" } });
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    expect(createMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "payments-api-conventions",
        description: "Edited description",
        type: "convention",
        source: "extracted",
        enabled: false,
        body: expect.stringContaining("Extra line"),
      }),
      expect.anything(),
    );
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("saves a new version when the repo's conventions skill already exists", () => {
    draft = { ...baseDraft, existing_skill_id: "s1", existing_skill_version: 2 };
    render();
    expect(screen.getByText("Saved as v3 of the existing skill")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save new version" }));
    expect(updateMutate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "s1", patch: expect.objectContaining({ type: "convention" }) }),
      expect.anything(),
    );
    expect(createMutate).not.toHaveBeenCalled();
  });

  it("hands the saved skill to onSaved", () => {
    draft = baseDraft;
    createMutate.mockImplementation((_input, opts) => opts.onSuccess({ id: "s9", name: "payments-api-conventions" }));
    render();
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "s9" }));
  });
});
