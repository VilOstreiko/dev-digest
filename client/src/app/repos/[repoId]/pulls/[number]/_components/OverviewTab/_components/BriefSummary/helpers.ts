import type { ReviewRecord, RunSummary, Verdict } from "@devdigest/shared";

export type ReviewWithVerdict = ReviewRecord & { verdict: Verdict };

export function newestReviewWithVerdict(
  reviews: readonly ReviewRecord[] | undefined,
): ReviewWithVerdict | null {
  const withVerdict = (reviews ?? []).filter((r): r is ReviewWithVerdict => r.verdict != null);
  return withVerdict.sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}

export function runOfReview(
  runs: readonly RunSummary[] | undefined,
  review: ReviewRecord | null,
): RunSummary | null {
  if (!review?.run_id) return null;
  return runs?.find((r) => r.run_id === review.run_id) ?? null;
}
