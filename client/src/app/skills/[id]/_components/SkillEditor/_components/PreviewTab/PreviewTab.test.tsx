import { describe, it, expect, afterEach } from "vitest";
import { screen, cleanup } from "@testing-library/react";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/skills.json";
import { renderWithProviders } from "@/test/render";
import { PreviewTab } from "./PreviewTab";

afterEach(cleanup);

const SKILL: Skill = {
  id: "s1",
  name: "pr-quality-rubric",
  description: "Evaluate PR quality.",
  type: "rubric",
  source: "manual",
  body: "## Correctness\n\n- Does it **work**?",
  enabled: true,
  version: 1,
};

describe("Skill PreviewTab", () => {
  it("renders the exact block the agent receives", () => {
    renderWithProviders(<PreviewTab skill={SKILL} />, { skills: messages });
    expect(screen.getByRole("heading", { name: "Skill: pr-quality-rubric" })).toBeInTheDocument();
    expect(screen.getByText("Evaluate PR quality.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Correctness" })).toBeInTheDocument();
    expect(screen.getByText(/tokens added to the prompt/)).toBeInTheDocument();
  });
});
