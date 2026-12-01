import type { SmartDiffRole } from '@devdigest/shared';
import type { RoleRule, SmartDiffOptions } from './domain.js';

export const SMART_DIFF_ROLE_ORDER = [
  'core',
  'tests',
  'wiring',
  'docs',
  'boilerplate',
] as const satisfies readonly SmartDiffRole[];

export const FALLBACK_ROLE: SmartDiffRole = 'core';

export const SPLIT_TOO_BIG_LINES = 1000;

export const ROLE_RULES: readonly RoleRule[] = [
  {
    role: 'boilerplate',
    patterns: [
      /\.lock$/,
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/,
      /(^|\/)(dist|build)\//,
      /(^|\/)__snapshots__\//,
      /\.snap$/,
      /\.generated\.[^/]+$/,
      /\.min\.js$/,
    ],
  },
  {
    role: 'tests',
    patterns: [
      /\.(test|spec)\.[cm]?[jt]sx?$/,
      /(^|\/)(test|tests|__tests__)\//,
      /^e2e\//,
    ],
  },
  {
    role: 'wiring',
    patterns: [
      /(^|\/)index\.[jt]s$/,
      /\.config\.[^/]+$/,
      /(^|\/)tsconfig[^/]*\.json$/,
      /(^|\/)\.eslintrc[^/]*$/,
      /(^|\/)\.env[^/]*$/,
      /(^|\/)docker-compose[^/]*\.ya?ml$/,
      /^\.github\//,
      /^\.claude\//,
    ],
  },
  {
    role: 'docs',
    patterns: [
      /\.md$/,
      /^docs\//,
      /(^|\/)README[^/]*$/,
      /(^|\/)CHANGELOG[^/]*$/,
      /(^|\/)LICENSE[^/]*$/,
    ],
  },
];

export const SMART_DIFF_OPTIONS: SmartDiffOptions = {
  rules: ROLE_RULES,
  roleOrder: SMART_DIFF_ROLE_ORDER,
  fallbackRole: FALLBACK_ROLE,
  tooBigLines: SPLIT_TOO_BIG_LINES,
};
