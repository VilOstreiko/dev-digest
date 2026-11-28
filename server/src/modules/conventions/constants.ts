export const SAMPLE_FILE_COUNT = 12;
export const MAX_SAMPLE_FILE_CHARS = 8_000;
export const MAX_CONFIG_FILE_CHARS = 4_000;
export const MAX_RULES_PER_SCAN = 12;
export const MAX_EVIDENCE_PER_RULE = 5;
export const MIN_SNIPPET_CHARS = 8;
export const MAX_SNIPPET_CHARS = 1_200;
export const EXTRACTION_TEMPERATURE = 0;
export const EXTRACTION_MAX_TOKENS = 4_000;
export const EXTRACTION_TIMEOUT_MS = 120_000;
export const CONFIG_FILE_CANDIDATES = [
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.yml',
  '.eslintrc.yaml',
  'tsconfig.json',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.js',
  '.prettierrc.cjs',
  '.prettierrc.yml',
  '.prettierrc.yaml',
  'prettier.config.js',
  'prettier.config.mjs',
  'prettier.config.cjs',
] as const;
