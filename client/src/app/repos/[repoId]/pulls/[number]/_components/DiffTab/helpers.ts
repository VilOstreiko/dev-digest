import type {
  FindingRecord,
  PrFile,
  ReviewRecord,
  SmartDiffResponse,
  SmartDiffRole,
} from "@devdigest/shared";
import { SMART_DIFF_ROLE_ORDER } from "./constants";

export interface RoleGroupData {
  role: SmartDiffRole;
  files: PrFile[];
  flaggedCount: number;
}

export function hasReviewRun(reviews: readonly ReviewRecord[] | undefined): boolean {
  return (reviews ?? []).some((r) => r.kind === "review");
}

export function latestReviewFindings(reviews: readonly ReviewRecord[] | undefined): FindingRecord[] {
  const newestFirst = (reviews ?? [])
    .filter((r) => r.kind === "review")
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seen = new Set<string>();
  const out: FindingRecord[] = [];
  for (const review of newestFirst) {
    const key = review.agent_id ?? "";
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...review.findings);
  }
  return out;
}

export function flaggedPathsOf(smartDiff: SmartDiffResponse | undefined): Set<string> {
  const paths = new Set<string>();
  for (const group of smartDiff?.groups ?? []) {
    for (const file of group.files) {
      if (file.finding_lines.length > 0) paths.add(file.path);
    }
  }
  return paths;
}

export function buildRoleGroups(
  smartDiff: SmartDiffResponse | undefined,
  files: readonly PrFile[],
): RoleGroupData[] {
  const roleByPath = new Map<string, SmartDiffRole>();
  for (const group of smartDiff?.groups ?? []) {
    for (const file of group.files) roleByPath.set(file.path, group.role);
  }
  const flagged = flaggedPathsOf(smartDiff);
  const buckets = new Map<SmartDiffRole, PrFile[]>(SMART_DIFF_ROLE_ORDER.map((role) => [role, []]));
  for (const file of files) {
    buckets.get(roleByPath.get(file.path) ?? "core")?.push(file);
  }
  return SMART_DIFF_ROLE_ORDER.map((role) => {
    const roleFiles = buckets.get(role) ?? [];
    return {
      role,
      files: roleFiles,
      flaggedCount: roleFiles.filter((f) => flagged.has(f.path)).length,
    };
  });
}

export function diffTotals(files: readonly PrFile[]): { additions: number; deletions: number } {
  return files.reduce(
    (acc, f) => ({ additions: acc.additions + f.additions, deletions: acc.deletions + f.deletions }),
    { additions: 0, deletions: 0 },
  );
}
