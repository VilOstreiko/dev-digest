import type {
  ConventionCandidate,
  ConventionScanSummary,
  ConventionStatus,
  LLMProvider,
  RepoRef,
} from '@devdigest/shared';

export interface ConventionRepo {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  cloned: boolean;
}

export interface NewConventionEvidence {
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
}

export interface NewConvention {
  rule: string;
  ruleKey: string;
  confidence: number;
  evidence: NewConventionEvidence[];
}

export interface NewConventionScan {
  commitSha: string;
  sampleFiles: number;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  added: number;
  merged: number;
  dropped: number;
  skipped: number;
}

export interface ExistingRule {
  id: string;
  rule: string;
  ruleKey: string;
}

export interface ConventionChanges {
  rule?: string;
  status?: ConventionStatus;
}

export interface ConventionsRepositoryPort {
  getRepo(workspaceId: string, repoId: string): Promise<ConventionRepo | undefined>;
  list(workspaceId: string, repoId: string): Promise<ConventionCandidate[]>;
  getById(workspaceId: string, id: string): Promise<ConventionCandidate | undefined>;
  existingRules(workspaceId: string, repoId: string): Promise<ExistingRule[]>;
  lastScan(workspaceId: string, repoId: string): Promise<ConventionScanSummary | null>;
  saveScan(
    workspaceId: string,
    repoId: string,
    candidates: NewConvention[],
    scan: NewConventionScan,
  ): Promise<void>;
  update(workspaceId: string, id: string, changes: ConventionChanges): Promise<ConventionCandidate | undefined>;
  setStatus(workspaceId: string, repoId: string, ids: string[], status: ConventionStatus): Promise<number>;
  deleteEvidence(workspaceId: string, conventionId: string, evidenceId: string): Promise<boolean>;
  findSkillByName(workspaceId: string, name: string): Promise<{ id: string; version: number } | undefined>;
}

export interface RepoFilesPort {
  readFile(repo: RepoRef, path: string): Promise<string | null>;
  currentHead(repo: RepoRef): Promise<string>;
}

export type ConventionSamplesPort = (repoId: string, n: number) => Promise<string[]>;

export interface ResolvedModel {
  provider: string;
  model: string;
  llm: LLMProvider;
}

export type ConventionsModelResolver = (workspaceId: string) => Promise<ResolvedModel>;
