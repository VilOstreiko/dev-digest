import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';

export interface RoleRule {
  role: SmartDiffRole;
  patterns: readonly RegExp[];
}

export interface PullFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface ReviewFinding {
  file: string;
  startLine: number;
  dismissedAt: Date | null;
}

export interface SmartDiffOptions {
  rules: readonly RoleRule[];
  roleOrder: readonly SmartDiffRole[];
  fallbackRole: SmartDiffRole;
  tooBigLines: number;
}

export function classifyPath(
  path: string,
  rules: readonly RoleRule[],
  fallback: SmartDiffRole,
): SmartDiffRole {
  for (const rule of rules) {
    if (rule.patterns.some((pattern) => pattern.test(path))) return rule.role;
  }
  return fallback;
}

export function isCountedFinding(finding: { dismissedAt: Date | null }): boolean {
  return finding.dismissedAt === null;
}

function findingLinesByPath(findings: readonly ReviewFinding[]): Map<string, Set<number>> {
  const lines = new Map<string, Set<number>>();
  for (const finding of findings) {
    if (!isCountedFinding(finding)) continue;
    const set = lines.get(finding.file) ?? new Set<number>();
    set.add(finding.startLine);
    lines.set(finding.file, set);
  }
  return lines;
}

export function buildSmartDiff(
  files: readonly PullFile[],
  findings: readonly ReviewFinding[],
  options: SmartDiffOptions,
): SmartDiff {
  const linesByPath = findingLinesByPath(findings);
  const buckets = new Map<SmartDiffRole, SmartDiffFile[]>(
    options.roleOrder.map((role) => [role, []]),
  );
  let totalLines = 0;

  for (const file of files) {
    const role = classifyPath(file.path, options.rules, options.fallbackRole);
    const lines = [...(linesByPath.get(file.path) ?? [])].sort((a, b) => a - b);
    buckets.get(role)?.push({
      path: file.path,
      pseudocode_summary: null,
      additions: file.additions,
      deletions: file.deletions,
      finding_lines: lines,
    });
    totalLines += file.additions + file.deletions;
  }

  return {
    groups: options.roleOrder.map((role) => ({ role, files: buckets.get(role) ?? [] })),
    split_suggestion: {
      total_lines: totalLines,
      too_big: totalLines > options.tooBigLines,
      proposed_splits: [],
    },
  };
}
