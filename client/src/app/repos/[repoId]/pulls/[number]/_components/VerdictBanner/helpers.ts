import type { FindingRecord } from "@devdigest/shared";

export function reviewCounts(findings: readonly FindingRecord[]): {
  findingsCount: number;
  blockers: number;
} {
  return {
    findingsCount: findings.length,
    blockers: findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length,
  };
}
