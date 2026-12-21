import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client.js';
import { ResolveError } from '../src/api/resolve.js';
import { toToolError } from '../src/domain/errors.js';
import { InputError } from '../src/domain/inputs.js';

const log = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const base = { apiUrl: 'http://localhost:3001' };

const textOf = (err: unknown, ctx: Partial<Parameters<typeof toToolError>[1]> = {}) => {
  const res = toToolError(err, { ...base, log: log(), ...ctx });
  expect(res.isError).toBe(true);
  return res.content[0]?.text ?? '';
};

describe('toToolError', () => {
  it('maps every known error kind to an actionable message', () => {
    expect(textOf(new ApiError('unreachable', 'x'))).toBe(
      'DevDigest API not reachable at http://localhost:3001. Start it with ./scripts/dev.sh, or set DEVDIGEST_API_URL (try http://127.0.0.1:3001).',
    );
    expect(textOf(new ResolveError('repo_not_found', 'a/b'))).toBe(
      'Repository a/b is not added to DevDigest. Add it in the DevDigest UI (Repos), then retry.',
    );
    expect(textOf(new ResolveError('pr_not_found', '9'), { repo: 'a/b' })).toBe(
      'PR #9 not found in a/b. Check the number; DevDigest lists open and recently closed PRs.',
    );
    expect(textOf(new ResolveError('agent_not_found', 'zed'))).toBe(
      'Agent "zed" not found. Call devdigest_list_agents and pass an id from it.',
    );
    expect(textOf(new ResolveError('agent_ambiguous', 'dup', 2))).toBe(
      'Agent name "dup" matches 2 agents. Pass the id from devdigest_list_agents.',
    );
    expect(textOf(new ApiError('rate_limited', 'x', { status: 429 }), { startingReview: true })).toContain(
      '10 review starts per minute',
    );
    expect(textOf(new ApiError('rate_limited', 'x', { status: 429 }))).toContain('rate limit');
    expect(textOf(new ResolveError('run_not_found', 'rid'), { repo: 'acme/api', pr: 7 })).toBe(
      'Run rid not found on acme/api#7. Call devdigest_get_findings without run_id to see the latest reviews.',
    );
    expect(textOf(new ApiError('contract', 'x', { method: 'GET', path: '/pulls/1/runs' }))).toBe(
      'Unexpected response from the DevDigest API (GET /pulls/1/runs). The API and devdigest-mcp may be out of sync: rebuild mcp/ and restart the API.',
    );
    expect(textOf(new ApiError('server', 'x', { status: 500 }))).toContain('HTTP 500');
    expect(textOf(new ApiError('validation', 'bad id'))).toContain('bad id');
    expect(textOf(new InputError('pr must be at least 1.'))).toBe('pr must be at least 1.');
  });

  it('hides unexpected errors and sends the stack only to stderr', () => {
    const l = log();
    const boom = new Error('secret internals');
    const res = toToolError(boom, { ...base, log: l });
    const text = res.content[0]?.text ?? '';
    expect(text).toBe('Unexpected error in devdigest-mcp; details are in its stderr log.');
    expect(text).not.toMatch(/secret|at .*\(/);
    expect(l.error).toHaveBeenCalledWith('unexpected error', expect.objectContaining({ stack: expect.any(String) }));
  });
});
