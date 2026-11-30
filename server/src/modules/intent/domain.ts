import type {
  IntentConfidence,
  IntentSource,
  IntentSourceKind,
  IntentSourceReason,
  UnifiedDiff,
} from '@devdigest/shared';

export interface RepoOwner {
  owner: string;
  name: string;
}

export interface IssueRef {
  owner: string;
  name: string;
  number: number;
  ref: string;
}

export interface DocRef {
  path: string;
  ref: string;
}

export interface IntentRefs {
  issues: IssueRef[];
  docs: DocRef[];
  unavailable: IntentSource[];
}

export interface IntentRefLimits {
  maxIssues: number;
  maxDocs: number;
  docPathPatterns: readonly RegExp[];
}

export interface OutlineFile {
  path: string;
  additions: number;
  deletions: number;
  label: string;
  hunks: string[];
}

export interface FileOutline {
  files: OutlineFile[];
  omittedFiles: number;
}

export interface OutlineLimits {
  maxFiles: number;
  maxHunksPerFile: number;
}

export interface SourceLogEntry {
  kind: IntentSourceKind;
  url_host: string | null;
  status: IntentSource['status'];
  reason: IntentSourceReason | null;
}

const GITHUB_HOST = 'github.com';
const DOC_EXTENSION = /\.(md|mdx|txt)$/i;
const MAX_DOC_PATH_LENGTH = 300;
const JIRA_KEY = '[A-Z][A-Z0-9]+-\\d+';
const NOT_JIRA_PREFIXES = new Set([
  'UTF', 'ISO', 'SHA', 'MD', 'RFC', 'HTTP', 'TLS', 'SSL', 'AES', 'RSA', 'CVE', 'IPV', 'ES', 'PEP', 'HS', 'RS',
]);
const URL_PATTERN = /https?:\/\/[^\s<>()[\]"'`]+/gi;
const CLOSING_REF =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+((?:[\w.-]+\/[\w.-]+)?#\d+)/gi;
const BARE_REF = /(^|[^\w&/#])((?:[\w.-]+\/[\w.-]+)?#\d+)(?![\w-])/g;
const RELATIVE_DOC = /(^|[\s`'"(\[])((?:[\w.-]+\/)+[\w.-]+\.(?:md|mdx|txt))(?![\w/-])/gi;
const EXTERNAL_DOC_PATH = /\.mdx?$|(?:^|[/_.-])(?:spec|plan|design|rfc|adr)s?(?:[/_.-]|$)/i;

const sameOwner = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const jiraKeyAllowed = (key: string): boolean => {
  const prefix = key.slice(0, key.indexOf('-'));
  return !NOT_JIRA_PREFIXES.has(prefix);
};

const unavailable = (
  kind: IntentSourceKind,
  ref: string,
  urlHost: string | null,
  reason: IntentSourceReason,
): IntentSource => ({ kind, ref, url_host: urlHost, status: 'unavailable', reason });

const parseUrl = (raw: string): URL | null => {
  try {
    const url = new URL(raw.replace(/[.,;:!?]+$/, ''));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
};

const decodeVariants = (path: string): string[] | null => {
  const variants = [path];
  let current = path;
  for (let i = 0; i < 3; i++) {
    if (!current.includes('%')) break;
    try {
      current = decodeURIComponent(current);
    } catch {
      return null;
    }
    variants.push(current);
  }
  return variants;
};

export function isSafeDocPath(path: string): boolean {
  if (typeof path !== 'string' || path.length === 0 || path.length > MAX_DOC_PATH_LENGTH) return false;
  const variants = decodeVariants(path);
  if (!variants) return false;
  for (const v of variants) {
    if (v.startsWith('/') || v.includes('\\') || v.includes(':')) return false;
    if (/[\u0000-\u001f\u007f]/.test(v)) return false;
    const segments = v.split('/');
    if (segments.some((s) => s === '' || s === '.' || s === '..')) return false;
  }
  const last = variants[variants.length - 1] as string;
  return DOC_EXTENSION.test(last);
}

class RefCollector {
  readonly issues = new Map<string, IssueRef>();
  readonly docs = new Map<string, DocRef>();
  readonly rejected = new Map<string, IntentSource>();

  constructor(private readonly repo: RepoOwner) {}

  addIssue(owner: string, name: string, number: number): void {
    const ref = `${owner}/${name}#${number}`;
    const key = ref.toLowerCase();
    if (this.rejected.has(`github_issue:${key}`) || this.issues.has(key)) return;
    if (!sameOwner(owner, this.repo.owner) || !Number.isSafeInteger(number) || number <= 0) {
      this.rejected.set(`github_issue:${key}`, unavailable('github_issue', ref, GITHUB_HOST, 'rejected'));
      return;
    }
    this.issues.set(key, { owner, name, number, ref });
  }

  addShortIssue(token: string): void {
    const hash = token.lastIndexOf('#');
    const number = Number(token.slice(hash + 1));
    if (hash === 0) {
      this.addIssue(this.repo.owner, this.repo.name, number);
      return;
    }
    const [owner, name] = token.slice(0, hash).split('/') as [string, string];
    this.addIssue(owner, name, number);
  }

  addDoc(path: string): void {
    const key = `repo_doc:${path.toLowerCase()}`;
    if (this.docs.has(path) || this.rejected.has(key)) return;
    if (!isSafeDocPath(path)) {
      this.rejected.set(key, unavailable('repo_doc', path, GITHUB_HOST, 'rejected'));
      return;
    }
    this.docs.set(path, { path, ref: path });
  }

  addRejectedDoc(ref: string): void {
    const key = `repo_doc:${ref.toLowerCase()}`;
    if (!this.rejected.has(key)) this.rejected.set(key, unavailable('repo_doc', ref, GITHUB_HOST, 'rejected'));
  }

  addExternal(kind: 'jira' | 'external_link', ref: string, host: string | null): void {
    const key = `${kind}:${ref.toLowerCase()}`;
    if (!this.rejected.has(key)) this.rejected.set(key, unavailable(kind, ref, host, 'unsupported'));
  }
}

function collectUrl(c: RefCollector, repo: RepoOwner, raw: string): void {
  const url = parseUrl(raw);
  if (!url) return;
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter((s) => s.length > 0);

  if (host === GITHUB_HOST || host === `www.${GITHUB_HOST}`) {
    const [owner, name, kind, third, ...rest] = segments;
    if (!owner || !name || !kind || !third) return;
    if (kind === 'issues' || kind === 'pull') {
      if (/^\d+$/.test(third)) c.addIssue(owner, name, Number(third));
      return;
    }
    if (kind === 'blob' && rest.length > 0) {
      const path = rest.map((s) => safeDecode(s)).join('/');
      if (!DOC_EXTENSION.test(path)) return;
      if (!sameOwner(owner, repo.owner) || name.toLowerCase() !== repo.name.toLowerCase()) {
        c.addRejectedDoc(`${owner}/${name}:${path}`);
        return;
      }
      c.addDoc(path);
    }
    return;
  }

  if (host.endsWith('.atlassian.net')) {
    const m = url.pathname.match(new RegExp(`^/browse/(${JIRA_KEY})(?:[/?#]|$)`));
    if (m && jiraKeyAllowed(m[1] as string)) c.addExternal('jira', m[1] as string, host);
    return;
  }

  if (EXTERNAL_DOC_PATH.test(url.pathname)) {
    c.addExternal('external_link', `${host}${url.pathname}`, host);
  }
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function extractIntentRefs(
  body: string | null | undefined,
  title: string | null | undefined,
  branch: string | null | undefined,
  repo: RepoOwner,
  changedPaths: readonly string[],
  limits: IntentRefLimits,
): IntentRefs {
  const c = new RefCollector(repo);
  const text = body ?? '';
  const titleText = title ?? '';

  for (const m of text.matchAll(CLOSING_REF)) c.addShortIssue(m[1] as string);

  const urls = text.match(URL_PATTERN) ?? [];
  for (const raw of urls) collectUrl(c, repo, raw);
  const withoutUrls = text.replace(URL_PATTERN, ' ');

  for (const m of withoutUrls.matchAll(BARE_REF)) c.addShortIssue(m[2] as string);
  for (const m of withoutUrls.matchAll(RELATIVE_DOC)) c.addDoc(m[2] as string);

  for (const path of changedPaths) {
    if (limits.docPathPatterns.some((p) => p.test(path))) c.addDoc(path);
  }

  const titleKey = titleText.match(new RegExp(`^\\s*\\[(${JIRA_KEY})\\]`));
  if (titleKey && jiraKeyAllowed(titleKey[1] as string)) c.addExternal('jira', titleKey[1] as string, null);
  const branchKey = (branch ?? '').match(new RegExp(`(?:^|[/_])(${JIRA_KEY})(?=$|[-_/])`));
  if (branchKey && jiraKeyAllowed(branchKey[1] as string)) c.addExternal('jira', branchKey[1] as string, null);

  const allIssues = [...c.issues.values()];
  const allDocs = [...c.docs.values()];
  const overflow: IntentSource[] = [
    ...allIssues.slice(limits.maxIssues).map((i) => unavailable('github_issue', i.ref, GITHUB_HOST, 'limit')),
    ...allDocs.slice(limits.maxDocs).map((d) => unavailable('repo_doc', d.ref, GITHUB_HOST, 'limit')),
  ];

  return {
    issues: allIssues.slice(0, limits.maxIssues),
    docs: allDocs.slice(0, limits.maxDocs),
    unavailable: [...c.rejected.values(), ...overflow],
  };
}

export function buildFileOutline(diff: UnifiedDiff, limits: OutlineLimits): FileOutline {
  const files = diff.files.slice(0, limits.maxFiles).map((f): OutlineFile => ({
    path: f.path,
    additions: f.additions,
    deletions: f.deletions,
    label: `${f.path} (+${f.additions}/-${f.deletions})`,
    hunks: f.hunks
      .slice(0, limits.maxHunksPerFile)
      .map((h) => `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`),
  }));
  return { files, omittedFiles: Math.max(0, diff.files.length - limits.maxFiles) };
}

export function deriveConfidence(hasDescription: boolean, sources: readonly IntentSource[]): IntentConfidence {
  const fetched = sources.some((s) => s.status === 'fetched');
  if (!hasDescription && !fetched) return 'low';
  const anyUnavailable = sources.some((s) => s.status === 'unavailable');
  if (hasDescription && fetched && !anyUnavailable) return 'high';
  return 'medium';
}

export function isIntentStale(storedSha: string | null | undefined, headSha: string | null | undefined): boolean {
  if (!storedSha || !headSha) return true;
  return storedSha !== headSha;
}

export function buildIntentFingerprint(
  title: string | null | undefined,
  body: string | null | undefined,
  changedPaths: readonly string[],
  refs: IntentRefs,
): string {
  const refKeys = [
    ...refs.issues.map((i) => `issue:${i.ref}`),
    ...refs.docs.map((d) => `doc:${d.ref}`),
    ...refs.unavailable.map((u) => `${u.kind}:${u.ref}:${u.reason ?? ''}`),
  ].sort();
  return JSON.stringify({
    title: title ?? '',
    body: body ?? '',
    paths: [...changedPaths].sort(),
    refs: refKeys,
  });
}

export function toSourceLog(source: IntentSource): SourceLogEntry {
  return {
    kind: source.kind,
    url_host: source.url_host,
    status: source.status,
    reason: source.reason,
  };
}
