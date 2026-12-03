import { z } from 'zod';

export const Severity = z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']);
export type Severity = z.infer<typeof Severity>;

export const Verdict = z.enum(['request_changes', 'approve', 'comment']);
export type Verdict = z.infer<typeof Verdict>;

export const AgentDto = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: z.string(),
  model: z.string(),
  enabled: z.boolean(),
  strategy: z.string().nullish(),
  skill_count: z.number().int().nullish(),
});
export type AgentDto = z.infer<typeof AgentDto>;

export const RepoDto = z.object({
  id: z.string(),
  owner: z.string(),
  name: z.string(),
  full_name: z.string(),
});
export type RepoDto = z.infer<typeof RepoDto>;

export const PullDto = z.object({
  id: z.string().nullish(),
  number: z.number().int(),
  title: z.string(),
});
export type PullDto = z.infer<typeof PullDto>;

export const FindingRecord = z.object({
  id: z.string(),
  severity: Severity,
  category: z.string(),
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  rationale: z.string(),
  suggestion: z.string().nullish(),
  confidence: z.number(),
  scope: z.string().nullish(),
});
export type FindingRecord = z.infer<typeof FindingRecord>;

export const ReviewRecord = z.object({
  id: z.string(),
  pr_id: z.string(),
  agent_id: z.string().nullable(),
  run_id: z.string().nullable(),
  agent_name: z.string().nullish(),
  kind: z.enum(['summary', 'review']),
  verdict: Verdict.nullable(),
  summary: z.string().nullable(),
  score: z.number().int().nullable(),
  created_at: z.string(),
  findings: z.array(FindingRecord),
});
export type ReviewRecord = z.infer<typeof ReviewRecord>;

export const ReviewRunTarget = z.object({
  run_id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  reused: z.boolean(),
});
export type ReviewRunTarget = z.infer<typeof ReviewRunTarget>;

export const ReviewRunResponse = z.object({
  pr_id: z.string(),
  runs: z.array(ReviewRunTarget),
});
export type ReviewRunResponse = z.infer<typeof ReviewRunResponse>;

export const RunSummary = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.string().nullable(),
  error: z.string().nullable(),
  ran_at: z.string().nullable(),
});
export type RunSummary = z.infer<typeof RunSummary>;

export const RunDetail = z.object({
  run_id: z.string(),
  pr_id: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.string().nullable(),
  error: z.string().nullable(),
  ran_at: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  review: ReviewRecord.nullable(),
});
export type RunDetail = z.infer<typeof RunDetail>;

export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const ConventionEvidence = z.object({
  path: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  snippet: z.string(),
});
export type ConventionEvidence = z.infer<typeof ConventionEvidence>;

export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  status: ConventionStatus,
  confidence: z.number(),
  evidence: z.array(ConventionEvidence),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

export const ConventionsList = z.object({
  repo_full_name: z.string(),
  candidates: z.array(ConventionCandidate),
  last_scan: z.object({ created_at: z.string() }).nullable(),
});
export type ConventionsList = z.infer<typeof ConventionsList>;

export const AgentList = z.array(AgentDto);
export const RepoList = z.array(RepoDto);
export const PullList = z.array(PullDto);
export const RunSummaryList = z.array(RunSummary);
export const ReviewList = z.array(ReviewRecord);
