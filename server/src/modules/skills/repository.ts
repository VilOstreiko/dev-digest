import { and, asc, count, countDistinct, desc, eq, gte, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { Skill, SkillSource, SkillStats, SkillType, SkillVersion } from '@devdigest/shared';
import { INITIAL_SKILL_VERSION } from './constants.js';
import { acceptRate } from './domain.js';
import type { NewSkill, SkillChanges, SkillsRepositoryPort } from './ports.js';

type SkillRow = typeof t.skills.$inferSelect;
type SkillVersionRow = typeof t.skillVersions.$inferSelect;

function toSkill(row: SkillRow, agentCount?: number): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type as SkillType,
    source: row.source as SkillSource,
    body: row.body,
    enabled: row.enabled,
    version: row.version,
    evidence_files: row.evidenceFiles ?? null,
    agent_count: agentCount ?? null,
    updated_at: row.updatedAt.toISOString(),
  };
}

function toSkillVersion(row: SkillVersionRow): SkillVersion {
  return {
    skill_id: row.skillId,
    version: row.version,
    name: row.name,
    description: row.description,
    type: (row.type as SkillType | null) ?? null,
    body: row.body,
    message: row.message,
    created_at: row.createdAt.toISOString(),
  };
}

export class SkillsRepository implements SkillsRepositoryPort {
  constructor(private db: Db) {}

  async list(workspaceId: string): Promise<Skill[]> {
    const rows = await this.db
      .select({ skill: t.skills, agents: count(t.agentSkills.agentId) })
      .from(t.skills)
      .leftJoin(
        t.agentSkills,
        and(eq(t.agentSkills.skillId, t.skills.id), eq(t.agentSkills.enabled, true)),
      )
      .where(eq(t.skills.workspaceId, workspaceId))
      .groupBy(t.skills.id)
      .orderBy(asc(t.skills.name));
    return rows.map((r) => toSkill(r.skill, Number(r.agents)));
  }

  async getById(workspaceId: string, id: string): Promise<Skill | undefined> {
    const [row] = await this.db
      .select({ skill: t.skills, agents: count(t.agentSkills.agentId) })
      .from(t.skills)
      .leftJoin(
        t.agentSkills,
        and(eq(t.agentSkills.skillId, t.skills.id), eq(t.agentSkills.enabled, true)),
      )
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .groupBy(t.skills.id);
    return row ? toSkill(row.skill, Number(row.agents)) : undefined;
  }

  async nameTaken(workspaceId: string, name: string, exceptId?: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(
        and(
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skills.name, name),
          ...(exceptId ? [ne(t.skills.id, exceptId)] : []),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async insert(values: NewSkill): Promise<Skill> {
    const [row] = await this.db
      .insert(t.skills)
      .values({ ...values, version: INITIAL_SKILL_VERSION })
      .returning();
    await this.snapshot(row!, values.source === 'manual' ? 'Created' : 'Imported');
    return toSkill(row!, 0);
  }

  async update(
    workspaceId: string,
    id: string,
    changes: SkillChanges,
    bump: { message: string | null } | null,
  ): Promise<Skill | undefined> {
    const [updated] = await this.db
      .update(t.skills)
      .set({
        ...changes,
        updatedAt: new Date(),
        ...(bump ? { version: sql`${t.skills.version} + 1` } : {}),
      })
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning();
    if (updated && bump) await this.snapshot(updated, bump.message);
    return updated ? this.getById(workspaceId, updated.id) : undefined;
  }

  private async snapshot(row: SkillRow, message: string | null): Promise<void> {
    await this.db
      .insert(t.skillVersions)
      .values({
        skillId: row.id,
        version: row.version,
        name: row.name,
        description: row.description,
        type: row.type,
        body: row.body,
        message,
      })
      .onConflictDoNothing();
  }

  async delete(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning({ id: t.skills.id });
    return rows.length > 0;
  }

  async listVersions(skillId: string): Promise<SkillVersion[]> {
    const rows = await this.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skillId))
      .orderBy(desc(t.skillVersions.version));
    return rows.map(toSkillVersion);
  }

  async getVersion(skillId: string, version: number): Promise<SkillVersion | undefined> {
    const [row] = await this.db
      .select()
      .from(t.skillVersions)
      .where(and(eq(t.skillVersions.skillId, skillId), eq(t.skillVersions.version, version)));
    return row ? toSkillVersion(row) : undefined;
  }

  async stats(workspaceId: string, skillId: string, since: Date): Promise<SkillStats> {
    const agents = await this.db
      .select({ id: t.agents.id, name: t.agents.name, enabled: t.agentSkills.enabled })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .where(
        and(
          eq(t.agentSkills.skillId, skillId),
          eq(t.agentSkills.enabled, true),
          eq(t.agents.workspaceId, workspaceId),
        ),
      )
      .orderBy(asc(t.agents.name));

    const recentRuns = and(
      eq(t.runSkills.skillId, skillId),
      eq(t.agentRuns.workspaceId, workspaceId),
      gte(t.agentRuns.ranAt, since),
    );

    const [runs] = await this.db
      .select({ n: countDistinct(t.runSkills.runId) })
      .from(t.runSkills)
      .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.runSkills.runId))
      .where(recentRuns);

    const byCategory = await this.db
      .select({
        category: t.findings.category,
        n: count(t.findings.id),
        accepted: count(t.findings.acceptedAt),
        dismissed: count(t.findings.dismissedAt),
      })
      .from(t.runSkills)
      .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.runSkills.runId))
      .innerJoin(t.reviews, eq(t.reviews.runId, t.runSkills.runId))
      .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
      .where(recentRuns)
      .groupBy(t.findings.category)
      .orderBy(desc(count(t.findings.id)));

    const total = byCategory.reduce((s, r) => s + Number(r.n), 0);
    const accepted = byCategory.reduce((s, r) => s + Number(r.accepted), 0);
    const dismissed = byCategory.reduce((s, r) => s + Number(r.dismissed), 0);

    return {
      agents,
      runs_30d: Number(runs?.n ?? 0),
      findings_30d: total,
      accepted,
      dismissed,
      accept_rate: acceptRate(accepted, dismissed),
      findings_by_category: byCategory.map((r) => ({ category: r.category, count: Number(r.n) })),
    };
  }
}
