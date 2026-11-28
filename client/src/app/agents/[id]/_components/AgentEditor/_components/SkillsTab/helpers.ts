import type { LinkedSkill, Skill } from "@devdigest/shared";

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function buildRows(agentId: string, links: readonly LinkedSkill[], skills: readonly Skill[]): LinkedSkill[] {
  const known = new Set(skills.map((sk) => sk.id));
  const linked = links.filter((l) => known.has(l.skill_id));
  const linkedIds = new Set(linked.map((l) => l.skill_id));
  const unlinked = skills
    .filter((sk) => !linkedIds.has(sk.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((sk, i) => ({
      agent_id: agentId,
      skill_id: sk.id,
      order: linked.length + i,
      enabled: false,
      skill: {
        id: sk.id,
        name: sk.name,
        description: sk.description,
        type: sk.type,
        source: sk.source,
        enabled: sk.enabled,
        version: sk.version,
      },
    }));
  return [...linked, ...unlinked];
}

export function toLinksPayload(rows: readonly LinkedSkill[]): { skill_id: string; enabled: boolean }[] {
  return rows.map((r) => ({ skill_id: r.skill_id, enabled: r.enabled }));
}

export function filterLinks(rows: readonly LinkedSkill[], query: string): LinkedSkill[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((r) => `${r.skill.name} ${r.skill.description} ${r.skill.type}`.toLowerCase().includes(q));
}

export function rowsKey(rows: readonly LinkedSkill[]): string {
  return rows
    .map((r) => `${r.skill_id}:${r.enabled ? 1 : 0}:${r.skill.enabled ? 1 : 0}:${r.skill.name}:${r.skill.type}`)
    .join("|");
}

export function toggleRow(rows: readonly LinkedSkill[], skillId: string, enabled: boolean): LinkedSkill[] {
  const row = rows.find((r) => r.skill_id === skillId);
  if (!row) return [...rows];
  const rest = rows.filter((r) => r.skill_id !== skillId);
  let lastEnabled = -1;
  rest.forEach((r, i) => {
    if (r.enabled) lastEnabled = i;
  });
  rest.splice(lastEnabled + 1, 0, { ...row, enabled });
  return rest;
}
