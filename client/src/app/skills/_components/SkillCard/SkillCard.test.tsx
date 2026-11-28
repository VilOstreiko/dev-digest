import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const deleteMutate = vi.fn();
vi.mock("@/lib/hooks/skills", () => ({ useDeleteSkill: () => ({ mutate: deleteMutate, isPending: false }) }));

import { SkillCard } from "./SkillCard";

afterEach(() => {
  cleanup();
  deleteMutate.mockReset();
  vi.restoreAllMocks();
});

const SKILL: Skill = {
  id: "s1",
  name: "untested-branches",
  description: "Flag new branches without tests.",
  type: "rubric",
  source: "imported",
  body: "# Body",
  enabled: true,
  version: 2,
  agent_count: 3,
};

describe("SkillCard", () => {
  it("renders name, description, type, source and agent count", () => {
    renderWithProviders(<SkillCard skill={SKILL} />, { skills: messages });
    expect(screen.getByText("untested-branches")).toBeInTheDocument();
    expect(screen.getByText("Flag new branches without tests.")).toBeInTheDocument();
    expect(screen.getByText("rubric")).toBeInTheDocument();
    expect(screen.getByText("Imported")).toBeInTheDocument();
    expect(screen.getByText("3 agents")).toBeInTheDocument();
  });

  it("toggles without triggering the card click", () => {
    const onClick = vi.fn();
    const onToggle = vi.fn();
    renderWithProviders(<SkillCard skill={SKILL} onClick={onClick} onToggle={onToggle} />, { skills: messages });
    fireEvent.click(screen.getByRole("switch"));
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("falls back to a placeholder description", () => {
    renderWithProviders(<SkillCard skill={{ ...SKILL, description: "", agent_count: 0 }} />, { skills: messages });
    expect(screen.getByText("No description")).toBeInTheDocument();
    expect(screen.getByText("no agents")).toBeInTheDocument();
  });

  it("deletes after confirmation without triggering the card click", () => {
    const onClick = vi.fn();
    const onDeleted = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    deleteMutate.mockImplementation((_id: string, opts: { onSuccess: () => void }) => opts.onSuccess());
    renderWithProviders(<SkillCard skill={SKILL} onClick={onClick} onDeleted={onDeleted} />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: "Delete skill" }));
    expect(deleteMutate).toHaveBeenCalledWith("s1", expect.anything());
    expect(onDeleted).toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does nothing when the confirmation is cancelled", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithProviders(<SkillCard skill={SKILL} />, { skills: messages });
    fireEvent.click(screen.getByRole("button", { name: "Delete skill" }));
    expect(deleteMutate).not.toHaveBeenCalled();
  });
});
