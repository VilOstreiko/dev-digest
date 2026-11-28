import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";

const mutate = vi.fn();
vi.mock("@/lib/hooks/skills", () => ({ useUpdateSkill: () => ({ mutate, isPending: false }) }));

import { ConfigTab } from "./ConfigTab";

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

const SKILL: Skill = {
  id: "s1",
  name: "untested-branches",
  description: "Flag untested branches.",
  type: "rubric",
  source: "manual",
  body: "# Body",
  enabled: true,
  version: 4,
};

describe("Skill ConfigTab", () => {
  it("disables save until something changes, then sends only changed fields with a note", () => {
    renderWithProviders(<ConfigTab skill={SKILL} />, { skills: messages });
    expect(screen.getByRole("button", { name: /Save skill/ })).toBeDisabled();
    expect(screen.queryByText("unsaved")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Skill body"), { target: { value: "# Body v5" } });
    expect(screen.getByText("unsaved")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Change note"), { target: { value: "Tighten rule" } });
    fireEvent.click(screen.getByRole("button", { name: /Save skill/ }));
    expect(mutate.mock.calls[0]![0]).toEqual({ id: "s1", patch: { body: "# Body v5", message: "Tighten rule" } });
  });

  it("toggles enabled immediately without a content change", () => {
    renderWithProviders(<ConfigTab skill={SKILL} />, { skills: messages });
    fireEvent.click(screen.getByRole("switch"));
    expect(mutate.mock.calls[0]![0]).toEqual({ id: "s1", patch: { enabled: false } });
  });

  it("discards local edits", () => {
    renderWithProviders(<ConfigTab skill={SKILL} />, { skills: messages });
    fireEvent.change(screen.getByLabelText("Skill body"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByLabelText("Skill body")).toHaveValue("# Body");
  });
});
