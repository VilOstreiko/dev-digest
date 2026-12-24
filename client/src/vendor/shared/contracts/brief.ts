import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  summary: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentSourceKind = z.enum(['github_issue', 'repo_doc', 'jira', 'external_link']);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

export const IntentSourceStatus = z.enum(['fetched', 'unavailable']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

export const IntentSourceReason = z.enum([
  'no_credentials',
  'not_found',
  'fetch_failed',
  'unsupported',
  'rejected',
  'limit',
]);
export type IntentSourceReason = z.infer<typeof IntentSourceReason>;

export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string(),
  url_host: z.string().nullable(),
  status: IntentSourceStatus,
  reason: IntentSourceReason.nullable(),
});
export type IntentSource = z.infer<typeof IntentSource>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
  depth: z.union([z.literal(1), z.literal(2)]).optional(),
  via: z.string().nullable().optional(),
  endpoints: z.array(z.string()).optional(),
  crons: z.array(z.string()).optional(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
  file: z.string().optional(),
  kind: z.string().optional(),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

export const BlastReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastReason = z.infer<typeof BlastReason>;

export const BlastIndexStatus = z.enum(['full', 'partial', 'degraded', 'failed', 'none']);
export type BlastIndexStatus = z.infer<typeof BlastIndexStatus>;

export const BlastRadiusResponse = BlastRadius.extend({
  degraded: z.boolean(),
  reason: BlastReason.nullable(),
  index_status: BlastIndexStatus,
  indexed_sha: z.string().nullable(),
  unindexed_symbols: z.array(z.object({ file: z.string(), name: z.string() })),
});
export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponse>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

export const PrHistoryReason = z.enum(['no_token', 'github_error']);
export type PrHistoryReason = z.infer<typeof PrHistoryReason>;

export const PrHistoryResponse = PrHistory.extend({
  degraded: z.boolean(),
  reason: PrHistoryReason.nullable(),
});
export type PrHistoryResponse = z.infer<typeof PrHistoryResponse>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json) ----
export const BriefRisk = Risk.extend({
  file_refs: z.array(z.string()).min(1).max(3),
});
export type BriefRisk = z.infer<typeof BriefRisk>;

export const ReviewFocusItem = z.object({
  file: z.string(),
  line: z.number().int(),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

export const BriefInputKind = z.enum(['intent', 'blast', 'description', 'files', 'document']);
export type BriefInputKind = z.infer<typeof BriefInputKind>;

export const BriefInputReason = z.enum([
  'missing',
  'unreadable',
  'too_large',
  'not_cloned',
  'outdated',
  'incomplete',
  'shortened',
  'left_out',
]);
export type BriefInputReason = z.infer<typeof BriefInputReason>;

export const BriefInput = z.object({
  kind: BriefInputKind,
  path: z.string().nullable(),
  reason: BriefInputReason,
});
export type BriefInput = z.infer<typeof BriefInput>;

export const PrBriefErrorCode = z.enum([
  'missing_api_key',
  'rate_limited',
  'provider_error',
  'timeout',
  'invalid_answer',
  'internal_error',
]);
export type PrBriefErrorCode = z.infer<typeof PrBriefErrorCode>;

export const PrBriefError = z.object({
  code: PrBriefErrorCode,
  key: z.string().nullable(),
});
export type PrBriefError = z.infer<typeof PrBriefError>;

export const PrBrief = z.object({
  summary: z.string().min(1),
  risks: z.array(BriefRisk).max(6),
  review_focus: z.array(ReviewFocusItem).max(6),
  intent: Intent.nullable(),
  blast: BlastRadius.nullable(),
  missing: z.array(BriefInput),
  head_sha: z.string().nullable(),
  stale: z.boolean(),
  generated_at: z.string(),
  history: PrHistory.optional(),
});
export type PrBrief = z.infer<typeof PrBrief>;

export const PrBriefResponse = z.object({
  generating: z.boolean(),
  error: PrBriefError.nullable(),
  brief: PrBrief.nullable(),
});
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
