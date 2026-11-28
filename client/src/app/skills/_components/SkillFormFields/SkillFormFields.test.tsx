import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import messages from "../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";
import { SkillFormFields, type SkillDraft } from "./SkillFormFields";

afterEach(cleanup);

const DRAFT: SkillDraft = { name: "mock-discipline", description: "Flag mocks.", type: "rubric", body: "12345678" };

describe("SkillFormFields", () => {
  it("shows the directive hint, file header, token estimate and unsaved badge", () => {
    renderWithProviders(<SkillFormFields value={DRAFT} onChange={() => {}} dirty />, { skills: messages });
    expect(screen.getByText(/Write it as a directive/)).toBeInTheDocument();
    expect(screen.getByText("mock-discipline.md")).toBeInTheDocument();
    expect(screen.getByText("~2 tokens")).toBeInTheDocument();
    expect(screen.getByText("unsaved")).toBeInTheDocument();
  });

  it("emits patches for edits", () => {
    const onChange = vi.fn();
    renderWithProviders(<SkillFormFields value={DRAFT} onChange={onChange} />, { skills: messages });
    fireEvent.change(screen.getByLabelText("Skill body"), { target: { value: "new" } });
    expect(onChange).toHaveBeenCalledWith({ body: "new" });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "security" } });
    expect(onChange).toHaveBeenCalledWith({ type: "security" });
    expect(screen.queryByText("unsaved")).not.toBeInTheDocument();
  });
});
