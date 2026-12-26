import type { FeatureModelChoice } from '@devdigest/shared';

export const BRIEF_MAX_INPUT_TOKENS = 12_000;
export const BRIEF_DOCUMENT_TOKENS = { perDocument: 1500, total: 5000 };
export const BRIEF_ANSWER_LIMITS = { risks: 6, focus: 6, files: 3 };
export const BRIEF_TRANSPORT_RETRIES = 2;
export const BRIEF_MAX_OUTPUT_TOKENS = 12_000;
export const BRIEF_DEADLINE_MS = 115_000;
export const BRIEF_FILES_LOAD_MS = 20_000;
export const BRIEF_LOGGED_REFERENCE_CHARS = 200;

export const BRIEF_KEY_NAMES: Record<FeatureModelChoice['provider'], string> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
};
