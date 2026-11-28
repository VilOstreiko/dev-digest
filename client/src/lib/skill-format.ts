import type { IconName } from "@devdigest/ui";
import type { SkillSource, SkillType } from "@devdigest/shared";

export const SKILL_TYPES = ["rubric", "convention", "security", "custom"] as const satisfies readonly SkillType[];

const TYPE_COLOR = {
  rubric: "var(--accent)",
  convention: "var(--ok)",
  security: "var(--crit)",
  custom: "var(--text-secondary)",
} as const satisfies Record<SkillType, string>;

const SOURCE_ICON = {
  manual: "Edit",
  imported: "Upload",
  imported_url: "Link",
  extracted: "Wrench",
  community: "Globe",
} as const satisfies Record<SkillSource, IconName>;

export function skillTypeColor(type: SkillType): string {
  return TYPE_COLOR[type] ?? TYPE_COLOR.custom;
}

export function skillTint(color: string, percent = 14): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

export function skillSourceIcon(source: SkillSource): IconName {
  return SOURCE_ICON[source] ?? "Edit";
}

export function renderSkillBlock(skill: { name: string; description: string; body: string }): string {
  const description = skill.description.trim();
  const head = `### Skill: ${skill.name}`;
  return description ? `${head}\n> ${description}\n\n${skill.body}` : `${head}\n\n${skill.body}`;
}

export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function slugifySkillName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
