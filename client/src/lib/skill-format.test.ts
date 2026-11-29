import { describe, it, expect } from "vitest";
import { approxTokens, renderSkillBlock, skillTint, skillTypeColor, slugifySkillName } from "./skill-format";

describe("skill-format", () => {
  it("renders the block the agent receives", () => {
    expect(renderSkillBlock({ name: "a", description: "Flag X.", body: "# Body" })).toBe(
      "### Skill: a\n> Flag X.\n\n# Body",
    );
  });

  it("omits the description line when empty", () => {
    expect(renderSkillBlock({ name: "a", description: "  ", body: "b" })).toBe("### Skill: a\n\nb");
  });

  it("estimates tokens as ceil(chars / 4)", () => {
    expect(approxTokens("")).toBe(0);
    expect(approxTokens("12345")).toBe(2);
  });

  it("slugifies names", () => {
    expect(slugifySkillName("  My Skill_Name! ")).toBe("my-skill-name");
  });

  it("maps types to colors and tints with color-mix", () => {
    expect(skillTypeColor("security")).toBe("var(--crit)");
    expect(skillTint("var(--ok)")).toBe("color-mix(in srgb, var(--ok) 14%, transparent)");
  });
});
