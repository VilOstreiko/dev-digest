export const INTENT_TEMPERATURE = 0;
export const INTENT_MAX_TOKENS = 1200;
export const INTENT_TIMEOUT_MS = 60_000;

export const MAX_BODY_CHARS = 4000;
export const MAX_SOURCE_CHARS = 3000;
export const MAX_OUTLINE_FILES = 200;
export const MAX_HUNKS_PER_FILE = 20;
export const MAX_ISSUES = 3;
export const MAX_DOCS = 3;

export const DOC_PATH_PATTERNS: readonly RegExp[] = [
  /(^|\/)(specs|plans)\/.+\.mdx?$/i,
  /(^|\/)docs\/adr\//i,
];

export const INTENT_REF_LIMITS = {
  maxIssues: MAX_ISSUES,
  maxDocs: MAX_DOCS,
  docPathPatterns: DOC_PATH_PATTERNS,
} as const;

export const INTENT_OUTLINE_LIMITS = {
  maxFiles: MAX_OUTLINE_FILES,
  maxHunksPerFile: MAX_HUNKS_PER_FILE,
} as const;
