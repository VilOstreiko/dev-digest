import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  AgentAttachment,
  ContextRepo,
  ProjectContextRepositoryPort,
  SkillAttachment,
} from './ports.js';

export class ProjectContextRepository implements ProjectContextRepositoryPort {
  constructor(private db: Db) {}

  async findRepo(workspaceId: string, repoId: string): Promise<ContextRepo | undefined> {
    const [row] = await this.db
      .select({ owner: t.repos.owner, name: t.repos.name, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row ? { owner: row.owner, name: row.name, clonePath: row.clonePath } : undefined;
  }

  async agentExists(workspaceId: string, agentId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
    return rows.length > 0;
  }

  async skillExists(workspaceId: string, skillId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, skillId)));
    return rows.length > 0;
  }

  async listEnabledAgentIds(workspaceId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.enabled, true)))
      .orderBy(asc(t.agents.name), asc(t.agents.id));
    return rows.map((r) => r.id);
  }

  async getAgentPaths(agentId: string, repoId: string): Promise<string[]> {
    const [row] = await this.db
      .select({ paths: t.agentContext.paths })
      .from(t.agentContext)
      .where(and(eq(t.agentContext.agentId, agentId), eq(t.agentContext.repoId, repoId)));
    return row?.paths ?? [];
  }

  async setAgentPaths(agentId: string, repoId: string, paths: string[]): Promise<void> {
    await this.db
      .insert(t.agentContext)
      .values({ agentId, repoId, paths })
      .onConflictDoUpdate({
        target: [t.agentContext.agentId, t.agentContext.repoId],
        set: { paths, updatedAt: new Date() },
      });
  }

  async getSkillPaths(skillId: string, repoId: string): Promise<string[]> {
    const [row] = await this.db
      .select({ paths: t.skillContext.paths })
      .from(t.skillContext)
      .where(and(eq(t.skillContext.skillId, skillId), eq(t.skillContext.repoId, repoId)));
    return row?.paths ?? [];
  }

  async setSkillPaths(skillId: string, repoId: string, paths: string[]): Promise<void> {
    await this.db
      .insert(t.skillContext)
      .values({ skillId, repoId, paths })
      .onConflictDoUpdate({
        target: [t.skillContext.skillId, t.skillContext.repoId],
        set: { paths, updatedAt: new Date() },
      });
  }

  async listInheritedPaths(
    workspaceId: string,
    agentId: string,
    repoId: string,
  ): Promise<SkillAttachment[]> {
    const rows = await this.db
      .select({ id: t.skills.id, name: t.skills.name, paths: t.skillContext.paths })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .innerJoin(
        t.skillContext,
        and(eq(t.skillContext.skillId, t.skills.id), eq(t.skillContext.repoId, repoId)),
      )
      .where(
        and(
          eq(t.agentSkills.agentId, agentId),
          eq(t.agentSkills.enabled, true),
          eq(t.skills.enabled, true),
          eq(t.skills.workspaceId, workspaceId),
        ),
      )
      .orderBy(asc(t.agentSkills.order), asc(t.skills.name));
    return rows.map((r) => ({ skill: { id: r.id, name: r.name }, paths: r.paths }));
  }

  async listAttachmentsByAgent(workspaceId: string, repoId: string): Promise<AgentAttachment[]> {
    const own = await this.db
      .select({ agentId: t.agentContext.agentId, paths: t.agentContext.paths })
      .from(t.agentContext)
      .innerJoin(t.agents, eq(t.agents.id, t.agentContext.agentId))
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agentContext.repoId, repoId)));
    const inherited = await this.db
      .select({ agentId: t.agentSkills.agentId, paths: t.skillContext.paths })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .innerJoin(
        t.skillContext,
        and(eq(t.skillContext.skillId, t.skills.id), eq(t.skillContext.repoId, repoId)),
      )
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(t.agentSkills.enabled, true),
          eq(t.skills.enabled, true),
        ),
      );
    return [...own, ...inherited].map((r) => ({ agentId: r.agentId, paths: r.paths }));
  }
}
