import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PromptAssembly } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/runs.json";
import { SkillBlocks } from "./SkillBlocks";

afterEach(cleanup);

function renderBlocks(assembly: PromptAssembly) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <SkillBlocks assembly={assembly} />
    </NextIntlClientProvider>,
  );
}

const BASE: PromptAssembly = { system: "sys", user: "diff" };

describe("SkillBlocks", () => {
  it("renders one block per skill with its tokens and the total", () => {
    renderBlocks({
      ...BASE,
      skills: "joined",
      skills_tokens: 150,
      skill_blocks: [
        { skill_id: "a", name: "untested-branches", version: 2, tokens: 100, text: "### Skill: untested-branches\nbody" },
        { skill_id: "b", name: "corner-cases", version: 1, tokens: 50, text: "### Skill: corner-cases\nbody" },
      ],
    });
    expect(screen.getByText("Skills — 2 blocks · ~150 tokens")).toBeInTheDocument();
    expect(screen.getByText("untested-branches · v2 · 100 tokens")).toBeInTheDocument();
    fireEvent.click(screen.getByText("corner-cases · v1 · 50 tokens"));
    expect(screen.getByText(/### Skill: corner-cases/)).toBeInTheDocument();
  });

  it("falls back to the joined skills text for older traces", () => {
    renderBlocks({ ...BASE, skills: "### legacy" });
    expect(screen.getByText("Skills (dynamic)")).toBeInTheDocument();
  });

  it("renders nothing when the run had no skills", () => {
    const { container } = renderBlocks({ ...BASE, skills: null });
    expect(container).toBeEmptyDOMElement();
  });
});
