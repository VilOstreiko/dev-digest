import type { Finding } from '@devdigest/shared';

export interface ScopeFilterResult {
  kept: Finding[];
  dropped: Finding[];
}

const SEVERITY_RANK: Record<Finding['severity'], number> = {
  CRITICAL: 2,
  WARNING: 1,
  SUGGESTION: 0,
};

function isExempt(f: Finding): boolean {
  if (f.severity === 'CRITICAL') return true;
  return f.category === 'security' && f.severity === 'WARNING';
}

function outranks(a: Finding, b: Finding): boolean {
  const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (bySeverity !== 0) return bySeverity > 0;
  return a.confidence > b.confidence;
}

export function applyScopeFilter(
  findings: Finding[],
  opts: { enabled: boolean },
): ScopeFilterResult {
  if (!opts.enabled) return { kept: findings, dropped: [] };

  let keep: Finding | undefined;
  for (const f of findings) {
    if (f.scope !== 'out' || !isExempt(f)) continue;
    if (!keep || outranks(f, keep)) keep = f;
  }

  const kept: Finding[] = [];
  const dropped: Finding[] = [];
  for (const f of findings) {
    if (f.scope === 'out' && f !== keep) dropped.push(f);
    else kept.push(f);
  }
  return { kept, dropped };
}
