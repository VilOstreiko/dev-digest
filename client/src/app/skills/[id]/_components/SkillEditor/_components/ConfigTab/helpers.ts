import type { Skill } from "@devdigest/shared";
import type { SkillDraft } from "../../../../../_components/SkillFormFields";
import { slugifySkillName } from "@/lib/skill-format";

export function draftFrom(skill: Skill): SkillDraft {
  return { name: skill.name, description: skill.description, type: skill.type, body: skill.body };
}

export function changedFields(skill: Skill, draft: SkillDraft): Partial<SkillDraft> {
  const next: SkillDraft = { ...draft, name: slugifySkillName(draft.name), description: draft.description.trim() };
  const patch: Partial<SkillDraft> = {};
  if (next.name !== skill.name) patch.name = next.name;
  if (next.description !== skill.description) patch.description = next.description;
  if (next.type !== skill.type) patch.type = next.type;
  if (next.body !== skill.body) patch.body = next.body;
  return patch;
}
