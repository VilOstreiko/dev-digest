import type {
  IntentConfidence,
  IntentSource,
  LLMProvider,
  RepoRef,
  UnifiedDiff,
} from '@devdigest/shared';

export interface IntentPull {
  id: string;
  workspaceId: string;
  repo: RepoRef;
  number: number;
  title: string;
  body: string | null;
  branch: string;
  headSha: string;
}

export interface StoredIntent {
  prId: string;
  summary: string;
  inScope: string[];
  outOfScope: string[];
  headSha: string | null;
  inputHash: string | null;
  confidence: IntentConfidence;
  sources: IntentSource[];
  provider: string | null;
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  derivedAt: Date;
}

export interface IntentRepositoryPort {
  getPull(workspaceId: string, prId: string): Promise<IntentPull | undefined>;
  get(prId: string): Promise<StoredIntent | undefined>;
  save(intent: StoredIntent): Promise<void>;
}

export type SourceFetchFailure = 'no_credentials' | 'not_found' | 'fetch_failed';

export type SourceFetchResult = { ok: true; text: string } | { ok: false; reason: SourceFetchFailure };

export interface IntentSourcesPort {
  getIssue(repo: RepoRef, number: number): Promise<SourceFetchResult>;
  getFile(repo: RepoRef, path: string, ref: string): Promise<SourceFetchResult>;
}

export type PrDiffPort = (workspaceId: string, pull: IntentPull) => Promise<UnifiedDiff>;

export interface ResolvedIntentModel {
  provider: string;
  model: string;
  llm: LLMProvider;
}

export type IntentModelResolver = (workspaceId: string) => Promise<ResolvedIntentModel>;

export type TokenCounter = (text: string) => number;

export interface IntentEvents {
  info(message: string, data?: Record<string, unknown>): void;
}
