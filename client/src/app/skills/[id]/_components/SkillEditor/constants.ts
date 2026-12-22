import type { IconName } from "@devdigest/ui";

export interface SkillEditorTab {
  key: SkillTabKey;
  icon: IconName;
}

export const SKILL_TABS = ["config", "context", "preview", "versions", "stats"] as const;
export type SkillTabKey = (typeof SKILL_TABS)[number];

export const TABS: readonly SkillEditorTab[] = [
  { key: "config", icon: "Settings" },
  { key: "context", icon: "FileText" },
  { key: "preview", icon: "Eye" },
  { key: "versions", icon: "History" },
  { key: "stats", icon: "BarChart" },
];

export function isSkillTab(value: string | null | undefined): value is SkillTabKey {
  return (SKILL_TABS as readonly string[]).includes(value ?? "");
}
