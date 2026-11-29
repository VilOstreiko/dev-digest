import type { ConventionCandidate } from '@devdigest/shared';

export interface RawEvidence {
  path: string;
  snippet: string;
}

export interface RawConvention {
  rule: string;
  confidence: number;
  evidence: RawEvidence[];
}

export interface MergedConvention extends RawConvention {
  ruleKey: string;
}

export interface LineRange {
  start: number;
  end: number;
}

export function normalizeRule(rule: string): string {
  return rule
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizeSnippet(snippet: string): string {
  return snippet.replace(/\s+/g, ' ').trim();
}

export function mergeDuplicates(raw: RawConvention[]): {
  merged: MergedConvention[];
  mergedCount: number;
} {
  const byKey = new Map<string, MergedConvention>();
  let mergedCount = 0;
  for (const item of raw) {
    const rule = item.rule.trim();
    const ruleKey = normalizeRule(rule);
    if (!ruleKey) continue;
    const existing = byKey.get(ruleKey);
    if (!existing) {
      byKey.set(ruleKey, {
        rule,
        ruleKey,
        confidence: item.confidence,
        evidence: uniqueEvidence(item.evidence),
      });
      continue;
    }
    mergedCount += 1;
    existing.confidence = Math.max(existing.confidence, item.confidence);
    existing.evidence = uniqueEvidence([...existing.evidence, ...item.evidence]);
  }
  return { merged: [...byKey.values()], mergedCount };
}

function uniqueEvidence(evidence: RawEvidence[]): RawEvidence[] {
  const seen = new Set<string>();
  const out: RawEvidence[] = [];
  for (const e of evidence) {
    const key = `${e.path.trim()}\u0000${normalizeSnippet(e.snippet)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ path: e.path.trim(), snippet: e.snippet });
  }
  return out;
}

export function isSafeRepoPath(path: string): boolean {
  if (!path || path.length > 500) return false;
  if (path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) return false;
  if (path.includes('\0')) return false;
  return !path.split(/[\\/]/).some((seg) => seg === '..');
}

export function locateSnippet(content: string, snippet: string, minChars = 1): LineRange | null {
  const wanted = snippet
    .split(/\r?\n/)
    .map((l) => normalizeSnippet(l))
    .filter((l) => l.length > 0);
  if (wanted.length === 0 || wanted.join('').length < minChars) return null;
  const lines = content.split(/\r?\n/).map((l) => normalizeSnippet(l));
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i]!.includes(wanted[0]!)) continue;
    let j = i;
    let k = 1;
    while (k < wanted.length) {
      j += 1;
      while (j < lines.length && lines[j]!.length === 0) j += 1;
      if (j >= lines.length || !lines[j]!.includes(wanted[k]!)) break;
      k += 1;
    }
    if (k === wanted.length) return { start: i + 1, end: j + 1 };
  }
  return null;
}

export function ruleSlug(rule: string): string {
  const slug = normalizeRule(rule)
    .replace(/[^a-z0-9 ]/g, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 6)
    .join('-');
  return slug || 'convention';
}

export function defaultSkillName(repoName: string): string {
  const base = repoName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'repo'}-conventions`.slice(0, 80);
}

export function buildSkillBody(
  skillName: string,
  repoName: string,
  candidates: ConventionCandidate[],
): string {
  const accepted = candidates.filter((c) => c.status === 'accepted');
  const parts: string[] = [
    `# ${skillName}`,
    '',
    `House conventions for \`${repoName}\`. Flag changes that violate any rule below and cite the offending \`file:line\`.`,
  ];
  const usedSlugs = new Set<string>();
  for (const c of accepted) {
    let slug = ruleSlug(c.rule);
    for (let n = 2; usedSlugs.has(slug); n += 1) slug = `${ruleSlug(c.rule)}-${n}`;
    usedSlugs.add(slug);
    parts.push('', `## ${slug}`, c.rule);
    const [first, ...rest] = c.evidence;
    if (first) {
      parts.push(
        '',
        `Detected in \`${first.path}:${first.start_line}-${first.end_line}\`:`,
        '',
        '```',
        first.snippet.trimEnd(),
        '```',
      );
    }
    if (rest.length > 0) {
      parts.push('', 'Also seen in:');
      for (const e of rest) parts.push(`- \`${e.path}:${e.start_line}-${e.end_line}\``);
    }
  }
  return parts.join('\n') + '\n';
}

export function skillDescription(repoName: string, count: number): string {
  return `${count} house ${count === 1 ? 'convention' : 'conventions'} extracted from ${repoName}`;
}
