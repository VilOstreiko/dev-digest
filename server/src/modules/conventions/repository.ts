import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  ConventionCandidate,
  ConventionScanSummary,
  ConventionStatus,
} from '@devdigest/shared';
import type {
  ConventionChanges,
  ConventionRepo,
  ConventionsRepositoryPort,
  ExistingRule,
  NewConvention,
  NewConventionScan,
} from './ports.js';

type ConventionRow = typeof t.conventions.$inferSelect;
type EvidenceRow = typeof t.conventionEvidence.$inferSelect;

function toCandidate(row: ConventionRow, evidence: EvidenceRow[]): ConventionCandidate {
  return {
    id: row.id,
    repo_id: row.repoId,
    rule: row.rule,
    status: row.status as ConventionStatus,
    confidence: row.confidence,
    evidence: evidence
      .sort((a, b) => a.ord - b.ord)
      .map((e) => ({
        id: e.id,
        path: e.path,
        start_line: e.startLine,
        end_line: e.endLine,
        snippet: e.snippet,
        commit_sha: e.commitSha,
      })),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export class ConventionsRepository implements ConventionsRepositoryPort {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<ConventionRepo | undefined> {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    if (!row) return undefined;
    return {
      id: row.id,
      owner: row.owner,
      name: row.name,
      fullName: row.fullName,
      cloned: Boolean(row.clonePath),
    };
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionCandidate[]> {
    const rows = await this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)))
      .orderBy(desc(t.conventions.createdAt), desc(t.conventions.confidence), asc(t.conventions.id));
    return this.withEvidence(rows);
  }

  async getById(workspaceId: string, id: string): Promise<ConventionCandidate | undefined> {
    const rows = await this.db
      .select()
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)));
    const [candidate] = await this.withEvidence(rows);
    return candidate;
  }

  async existingRules(workspaceId: string, repoId: string): Promise<ExistingRule[]> {
    return this.db
      .select({ id: t.conventions.id, rule: t.conventions.rule, ruleKey: t.conventions.ruleKey })
      .from(t.conventions)
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId)));
  }

  async lastScan(workspaceId: string, repoId: string): Promise<ConventionScanSummary | null> {
    const [row] = await this.db
      .select()
      .from(t.conventionScans)
      .where(
        and(eq(t.conventionScans.workspaceId, workspaceId), eq(t.conventionScans.repoId, repoId)),
      )
      .orderBy(desc(t.conventionScans.createdAt))
      .limit(1);
    if (!row) return null;
    return {
      created_at: row.createdAt.toISOString(),
      commit_sha: row.commitSha,
      sample_files: row.sampleFiles,
      model: row.model,
    };
  }

  async saveScan(
    workspaceId: string,
    repoId: string,
    candidates: NewConvention[],
    scan: NewConventionScan,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const c of candidates) {
        const [row] = await tx
          .insert(t.conventions)
          .values({
            workspaceId,
            repoId,
            rule: c.rule,
            ruleKey: c.ruleKey,
            confidence: c.confidence,
          })
          .onConflictDoNothing({ target: [t.conventions.repoId, t.conventions.ruleKey] })
          .returning({ id: t.conventions.id });
        if (!row) continue;
        await tx.insert(t.conventionEvidence).values(
          c.evidence.map((e, ord) => ({
            conventionId: row.id,
            path: e.path,
            startLine: e.startLine,
            endLine: e.endLine,
            snippet: e.snippet,
            commitSha: scan.commitSha,
            ord,
          })),
        );
      }
      await tx.insert(t.conventionScans).values({ workspaceId, repoId, ...scan });
    });
  }

  async update(
    workspaceId: string,
    id: string,
    changes: ConventionChanges,
  ): Promise<ConventionCandidate | undefined> {
    const [row] = await this.db
      .update(t.conventions)
      .set({ ...changes, updatedAt: new Date() })
      .where(and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.id, id)))
      .returning({ id: t.conventions.id });
    return row ? this.getById(workspaceId, row.id) : undefined;
  }

  async setStatus(
    workspaceId: string,
    repoId: string,
    ids: string[],
    status: ConventionStatus,
  ): Promise<number> {
    const rows = await this.db
      .update(t.conventions)
      .set({ status, updatedAt: new Date() })
      .where(
        and(
          eq(t.conventions.workspaceId, workspaceId),
          eq(t.conventions.repoId, repoId),
          inArray(t.conventions.id, ids),
        ),
      )
      .returning({ id: t.conventions.id });
    return rows.length;
  }

  async deleteEvidence(workspaceId: string, conventionId: string, evidenceId: string): Promise<boolean> {
    const owner = await this.getById(workspaceId, conventionId);
    if (!owner) return false;
    const rows = await this.db
      .delete(t.conventionEvidence)
      .where(
        and(
          eq(t.conventionEvidence.conventionId, conventionId),
          eq(t.conventionEvidence.id, evidenceId),
        ),
      )
      .returning({ id: t.conventionEvidence.id });
    return rows.length > 0;
  }

  async findSkillByName(
    workspaceId: string,
    name: string,
  ): Promise<{ id: string; version: number } | undefined> {
    const [row] = await this.db
      .select({ id: t.skills.id, version: t.skills.version })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.name, name)))
      .limit(1);
    return row;
  }

  private async withEvidence(rows: ConventionRow[]): Promise<ConventionCandidate[]> {
    if (rows.length === 0) return [];
    const evidence = await this.db
      .select()
      .from(t.conventionEvidence)
      .where(inArray(t.conventionEvidence.conventionId, rows.map((r) => r.id)));
    const byConvention = new Map<string, EvidenceRow[]>();
    for (const e of evidence) {
      const list = byConvention.get(e.conventionId) ?? [];
      list.push(e);
      byConvention.set(e.conventionId, list);
    }
    return rows.map((r) => toCandidate(r, byConvention.get(r.id) ?? []));
  }
}
