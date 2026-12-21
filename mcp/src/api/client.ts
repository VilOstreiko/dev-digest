import type { z } from 'zod';
import type { Config } from '../config.js';
import {
  AgentList,
  BlastRadiusDto,
  ConventionsList,
  PrHistoryDto,
  PullList,
  RepoList,
  ReviewList,
  ReviewRunResponse,
  RunSummaryList,
  type AgentDto,
  type PullDto,
  type RepoDto,
  type ReviewRecord,
  type ReviewRunTarget,
  type RunSummary,
} from './schemas.js';

export type ApiErrorKind =
  | 'unreachable'
  | 'not_found'
  | 'rate_limited'
  | 'validation'
  | 'server'
  | 'contract';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly method: string | undefined;
  readonly path: string | undefined;

  constructor(
    kind: ApiErrorKind,
    message: string,
    extra: { status?: number; code?: string; method?: string; path?: string } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = extra.status;
    this.code = extra.code;
    this.method = extra.method;
    this.path = extra.path;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_CAP = 200;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function cap(text: string): string {
  return text.length > MESSAGE_CAP ? `${text.slice(0, MESSAGE_CAP)}…` : text;
}

function uuidSegment(value: string, what: string): string {
  if (!isUuid(value)) throw new ApiError('validation', `${what} must be a UUID`);
  return value;
}

function readErrorEnvelope(raw: string): { code: string | undefined; message: string | undefined } {
  try {
    const body: unknown = JSON.parse(raw);
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const err = (body as { error: unknown }).error;
      if (typeof err === 'object' && err !== null) {
        const { code, message } = err as { code?: unknown; message?: unknown };
        return {
          code: typeof code === 'string' ? cap(code) : undefined,
          message: typeof message === 'string' ? cap(message) : undefined,
        };
      }
    }
  } catch {
    return { code: undefined, message: undefined };
  }
  return { code: undefined, message: undefined };
}

export class DevDigestApi {
  private readonly base: URL;

  constructor(
    private readonly config: Pick<Config, 'apiUrl' | 'httpTimeoutMs'>,
    private readonly fetchImpl: FetchLike = (input, init) => fetch(input, init),
  ) {
    this.base = new URL(config.apiUrl);
  }

  private buildUrl(segments: readonly string[]): URL {
    const prefix = this.base.pathname.replace(/\/+$/, '');
    const path = segments.map((s) => encodeURIComponent(s)).join('/');
    const url = new URL(`${prefix}/${path}`, this.base.origin);
    if (url.origin !== this.base.origin) {
      throw new ApiError('validation', 'refusing to call an origin other than the configured API');
    }
    return url;
  }

  private async request<S extends z.ZodType>(
    method: 'GET' | 'POST',
    segments: readonly string[],
    schema: S,
    body?: unknown,
  ): Promise<z.infer<S>> {
    const url = this.buildUrl(segments);
    const path = url.pathname;
    const init: RequestInit = {
      method,
      signal: AbortSignal.timeout(this.config.httpTimeoutMs),
      ...(body !== undefined
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    };

    let status: number;
    let raw: string;
    try {
      const res = await this.fetchImpl(url.toString(), init);
      status = res.status;
      raw = await res.text();
    } catch {
      throw new ApiError('unreachable', `DevDigest API not reachable at ${this.config.apiUrl}`, {
        method,
        path,
      });
    }

    if (status < 200 || status >= 300) {
      const { code, message } = readErrorEnvelope(raw);
      const kind: ApiErrorKind =
        status === 404
          ? 'not_found'
          : status === 429
            ? 'rate_limited'
            : status === 400 || status === 422
              ? 'validation'
              : 'server';
      throw new ApiError(kind, message ?? `HTTP ${status}`, {
        status,
        method,
        path,
        ...(code !== undefined ? { code } : {}),
      });
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new ApiError('contract', `non-JSON response from ${method} ${path}`, { status, method, path });
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new ApiError('contract', `unexpected response shape from ${method} ${path}`, {
        status,
        method,
        path,
      });
    }
    return parsed.data;
  }

  async listAgents(): Promise<AgentDto[]> {
    return this.request('GET', ['agents'], AgentList);
  }

  async listRepos(): Promise<RepoDto[]> {
    return this.request('GET', ['repos'], RepoList);
  }

  async listPulls(repoId: string): Promise<PullDto[]> {
    return this.request('GET', ['repos', uuidSegment(repoId, 'repo id'), 'pulls'], PullList);
  }

  async startReview(prId: string, agentId: string): Promise<ReviewRunTarget> {
    const res = await this.request(
      'POST',
      ['pulls', uuidSegment(prId, 'PR id'), 'review'],
      ReviewRunResponse,
      { agentId: uuidSegment(agentId, 'agent id') },
    );
    const target = res.runs[0];
    if (!target) {
      throw new ApiError('contract', 'review start returned no run', {
        method: 'POST',
        path: `/pulls/${prId}/review`,
      });
    }
    return target;
  }

  async listRuns(prId: string): Promise<RunSummary[]> {
    return this.request('GET', ['pulls', uuidSegment(prId, 'PR id'), 'runs'], RunSummaryList);
  }

  async listReviews(prId: string): Promise<ReviewRecord[]> {
    return this.request('GET', ['pulls', uuidSegment(prId, 'PR id'), 'reviews'], ReviewList);
  }

  async listConventions(repoId: string): Promise<z.infer<typeof ConventionsList>> {
    return this.request(
      'GET',
      ['repos', uuidSegment(repoId, 'repo id'), 'conventions'],
      ConventionsList,
    );
  }

  async getBlastRadius(prId: string): Promise<BlastRadiusDto> {
    return this.request(
      'GET',
      ['pulls', uuidSegment(prId, 'PR id'), 'blast-radius'],
      BlastRadiusDto,
    );
  }

  async getPrHistory(prId: string): Promise<PrHistoryDto> {
    return this.request('GET', ['pulls', uuidSegment(prId, 'PR id'), 'history'], PrHistoryDto);
  }
}
