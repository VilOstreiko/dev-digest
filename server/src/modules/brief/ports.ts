import type {
  BlastRadiusResponse,
  FeatureModelChoice,
  LLMProvider,
  PrBriefError,
  PrIntentRecord,
  SmartDiffRole,
} from '@devdigest/shared';
import type { BriefContent, BriefDocument, BriefPullFile, StoredBrief } from './domain.js';

export type { BriefContent, BriefDocument, BriefPullFile, StoredBrief };

export interface BriefPull {
  id: string;
  workspaceId: string;
  repoId: string;
  title: string;
  body: string | null;
  headSha: string;
}

export interface BriefRepositoryPort {
  getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined>;
  getFiles(prId: string): Promise<BriefPullFile[]>;
  get(prId: string): Promise<StoredBrief | undefined>;
  saveBrief(prId: string, content: BriefContent, headSha: string, generatedAt: Date): Promise<void>;
  saveError(prId: string, error: PrBriefError): Promise<void>;
}

export interface BriefEvents {
  info(message: string, data: Record<string, unknown>): void;
}

export type IntentPort = (
  workspaceId: string,
  prId: string,
) => Promise<Pick<PrIntentRecord, 'summary' | 'in_scope' | 'out_of_scope' | 'stale'> | null>;

export type BlastPort = (
  workspaceId: string,
  prId: string,
  events: BriefEvents,
) => Promise<BlastRadiusResponse>;

export type DocumentsPort = (workspaceId: string, repoId: string) => Promise<BriefDocument[]>;

export type RoleClassifier = (path: string) => SmartDiffRole;

export interface BriefModel {
  provider: FeatureModelChoice['provider'];
  model: string;
  connect(): Promise<LLMProvider>;
}

export type BriefModelResolver = (workspaceId: string) => Promise<BriefModel>;

export type TokenCounter = (text: string) => number;
