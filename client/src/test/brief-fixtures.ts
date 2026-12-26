import type {
  FindingRecord,
  PrBrief,
  PrBriefResponse,
  ReviewRecord,
  RunSummary,
} from "@devdigest/shared";
import blast from "../../messages/en/blast.json";
import brief from "../../messages/en/brief.json";
import prReview from "../../messages/en/prReview.json";
import shell from "../../messages/en/shell.json";

export const messages = { blast, brief, prReview, shell };

export function fakeGet(routes: Record<string, () => unknown>) {
  return async <T>(path: string): Promise<T> => {
    const handler = routes[path];
    if (!handler) throw new Error(`no fake for GET ${path}`);
    return (await handler()) as T;
  };
}

export function makeBrief(overrides: Partial<PrBrief> = {}): PrBrief {
  return {
    summary: "Adds rate limiting to the login endpoint so that brute force attempts fail.",
    risks: [
      {
        kind: "security",
        title: "Limiter can be bypassed",
        explanation: "The key is taken from a header the client controls.",
        severity: "high",
        file_refs: ["src/limit.ts:12-18", "src/login.ts"],
      },
    ],
    review_focus: [{ file: "src/limit.ts", line: 12, reason: "The limiter key is built here." }],
    intent: null,
    blast: null,
    missing: [],
    head_sha: "abc123",
    stale: false,
    generated_at: "2026-12-23T10:00:00.000Z",
    ...overrides,
  };
}

export function makeResponse(overrides: Partial<PrBriefResponse> = {}): PrBriefResponse {
  return { generating: false, error: null, brief: null, ...overrides };
}

export function makeFinding(overrides: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: "f1",
    severity: "WARNING",
    category: "security",
    title: "Finding",
    file: "src/limit.ts",
    start_line: 12,
    end_line: 12,
    rationale: "rationale",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...overrides,
  };
}

export function makeReview(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: "r1",
    pr_id: "pr1",
    agent_id: "a1",
    agent_name: "Security Reviewer",
    run_id: "run-1",
    kind: "review",
    verdict: "request_changes",
    summary: "Summary written by the review.",
    score: 42,
    model: null,
    created_at: "2026-12-22T10:00:00.000Z",
    findings: [],
    ...overrides,
  };
}

export function makeRun(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    run_id: "run-1",
    agent_id: "a1",
    agent_name: "Security Reviewer",
    provider: "openrouter",
    model: "deepseek/deepseek-v4-flash",
    status: "done",
    error: null,
    duration_ms: 8200,
    tokens_in: 8200,
    tokens_out: 1300,
    cost_usd: 0.014,
    findings_count: 1,
    grounding: "1/1 passed",
    ran_at: "2026-12-22T10:00:00.000Z",
    score: 42,
    blockers: 1,
    ...overrides,
  };
}
