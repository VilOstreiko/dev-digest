import { z } from 'zod';
import { logger as defaultLogger, type Logger } from './logger.js';

export interface Config {
  apiUrl: string;
  waitSeconds: number;
  httpTimeoutMs: number;
}

export const DEFAULT_API_URL = 'http://localhost:3001';
export const DEFAULT_WAIT_SECONDS = 90;
export const MAX_WAIT_SECONDS = 120;
export const DEFAULT_HTTP_TIMEOUT_MS = 15_000;

const HttpUrl = z
  .string()
  .trim()
  .pipe(z.url({ protocol: /^https?$/, error: 'DEVDIGEST_API_URL must be a valid http or https URL' }));

const IntString = z.string().trim().regex(/^\d+$/, { error: 'must be a non-negative integer' });

function warn(log: Logger, name: string, raw: string, fallback: unknown, reason: string): void {
  log.warn('invalid config value, using default', { name, reason, fallback, received: raw.slice(0, 80) });
}

function readApiUrl(env: NodeJS.ProcessEnv, log: Logger): string {
  const raw = env.DEVDIGEST_API_URL;
  if (raw === undefined || raw.trim() === '') return DEFAULT_API_URL;
  const parsed = HttpUrl.safeParse(raw);
  if (!parsed.success) {
    warn(log, 'DEVDIGEST_API_URL', raw, DEFAULT_API_URL, parsed.error.issues[0]?.message ?? 'invalid');
    return DEFAULT_API_URL;
  }
  return parsed.data.replace(/\/+$/, '');
}

function readInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  log: Logger,
  clamp: (n: number) => number,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = IntString.safeParse(raw);
  if (!parsed.success) {
    warn(log, name, raw, fallback, parsed.error.issues[0]?.message ?? 'invalid');
    return fallback;
  }
  return clamp(Number(parsed.data));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, log: Logger = defaultLogger): Config {
  return {
    apiUrl: readApiUrl(env, log),
    waitSeconds: readInt(env, 'DEVDIGEST_MCP_WAIT_SECONDS', DEFAULT_WAIT_SECONDS, log, (n) =>
      Math.min(MAX_WAIT_SECONDS, Math.max(0, n)),
    ),
    httpTimeoutMs: readInt(env, 'DEVDIGEST_MCP_HTTP_TIMEOUT_MS', DEFAULT_HTTP_TIMEOUT_MS, log, (n) =>
      n < 1 ? DEFAULT_HTTP_TIMEOUT_MS : n,
    ),
  };
}
