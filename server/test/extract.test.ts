import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  extractSymbols,
  extractReferences,
  extractEndpoints,
  extractCrons,
  extractStringConstants,
} from '../src/adapters/codeindex/extract.js';

function readSrc(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
}

/**
 * A3 — unit tests for the enhanced TS/JS symbol/reference extractor (L04).
 * Pure (no DB/network) — the core of blast-radius accuracy.
 */
describe('extractSymbols', () => {
  it('finds functions, arrows, classes, methods, interfaces, types', () => {
    const src = `
export function rateLimit(req) { return true; }
const helper = (x) => x + 1;
export const compute = async (n: number) => n * 2;
export class Bucket {
  refill(now: number) { return now; }
  static make() { return new Bucket(); }
}
export interface Config { port: number }
export type Id = string;
`;
    const syms = extractSymbols(src);
    const names = syms.map((s) => s.name);
    expect(names).toContain('rateLimit');
    expect(names).toContain('helper');
    expect(names).toContain('compute');
    expect(names).toContain('Bucket');
    expect(names).toContain('refill'); // class method (bare)
    expect(names).toContain('Bucket.refill'); // class method (qualified)
    expect(names).toContain('Config');
    expect(names).toContain('Id');
    expect(syms.find((s) => s.name === 'Bucket')?.kind).toBe('class');
    expect(syms.find((s) => s.name === 'Config')?.kind).toBe('interface');
  });

  it('ignores keywords and comment lines', () => {
    const src = `
// function notReal(x) {}
/* class AlsoNot {} */
if (x) { doThing(); }
`;
    const syms = extractSymbols(src);
    expect(syms.map((s) => s.name)).not.toContain('notReal');
    expect(syms.map((s) => s.name)).not.toContain('AlsoNot');
    expect(syms.map((s) => s.name)).not.toContain('if');
  });
});

describe('extractReferences (downstream callers)', () => {
  it('finds call sites and excludes the declaration', () => {
    const caller = `
import { rateLimit } from './mw';
export function handler(req) {
  if (!rateLimit(req)) return 429;
  return 200;
}
`;
    const refs = extractReferences(caller, 'rateLimit');
    // exactly the call site on the if-line, NOT the import line
    expect(refs.length).toBe(1);
    expect(refs[0]!.line).toBe(4);
  });

  it('matches member calls, new, and JSX usage', () => {
    expect(extractReferences('obj.compute(1)', 'compute').length).toBe(1);
    expect(extractReferences('const b = new Bucket()', 'Bucket').length).toBe(1);
    expect(extractReferences('return <Widget id={1} />', 'Widget').length).toBe(1);
  });

  it('does not count the declaration line as a reference', () => {
    const decl = `export function rateLimit(req) { return true; }`;
    expect(extractReferences(decl, 'rateLimit').length).toBe(0);
  });
});

describe('extractEndpoints / extractCrons', () => {
  it('detects fastify/express route registrations', () => {
    const src = `
app.get('/users', handler);
router.post("/users/:id", update);
app.get<{ Params: { id: string } }>('/pulls/:id/blast', blast);
`;
    const eps = extractEndpoints(src);
    expect(eps).toContain('GET /users');
    expect(eps).toContain('POST /users/:id');
    expect(eps).toContain('GET /pulls/:id/blast');
  });

  it('detects cron expressions and background job kinds', () => {
    const src = `
cron.schedule('*/5 * * * *', poll);
jobs.register('poll_repo', handler);
`;
    const crons = extractCrons(src);
    expect(crons.some((c) => c.includes('*/5'))).toBe(true);
    expect(crons).toContain('job:poll_repo');
  });

  it('finds registrations that span several lines', () => {
    expect(extractEndpoints("app.get(\n  '/m', h)")).toEqual(['GET /m']);
    expect(
      extractEndpoints("app.get<{\n  Params: { id: string }\n}>(\n  '/x/:id', h)"),
    ).toEqual(['GET /x/:id']);
    expect(
      extractEndpoints("route({\n  method: 'POST',\n  url: '/y',\n  handler: h,\n})"),
    ).toEqual(['POST /y']);
  });

  it('keeps the route object match inside one object literal', () => {
    expect(
      extractEndpoints("route({ method: 'POST', handler: h }); route({ url: '/z', handler: h });"),
    ).toEqual([]);
    expect(
      extractEndpoints("route({\n  method: 'POST',\n  handler: h,\n});\nroute({\n  url: '/z',\n  handler: h,\n});"),
    ).toEqual([]);
  });

  it('ignores registrations and crons inside comments', () => {
    const src = [
      "// app.get('/line', h)",
      "/* app.post('/block', h) */",
      '/**',
      " * app.put('/jsdoc', h)",
      " * cron.schedule('0 3 * * *', x)",
      " * jobs.register('poll_x', h)",
      ' */',
    ].join('\n');
    expect(extractEndpoints(src)).toEqual([]);
    expect(extractCrons(src)).toEqual([]);
    expect(extractEndpoints("/* c */ app.get(\n'/real', h)")).toEqual(['GET /real']);
  });

  it('does not treat // inside strings or templates as a comment', () => {
    expect(extractEndpoints("app.get('http://x//y', h)")).toEqual(['GET http://x//y']);
    expect(extractEndpoints("const u = 'http://h'; app.get(\n  '/after', h)")).toEqual(['GET /after']);
    const tpl = ['const t = `${f({ a: \'}\' })}//t`;', "app.post(", "'/tpl', h)"].join('\n');
    expect(extractEndpoints(tpl)).toEqual(['POST /tpl']);
  });

  it('survives a regex literal that contains quote characters', () => {
    const src = [
      'const re = /["\'`]/g;',
      "/* app.get('/hidden', h) */",
      "app.post(",
      "  '/real', h)",
    ].join('\n');
    expect(extractEndpoints(src)).toEqual(['POST /real']);
    expect(extractEndpoints("x = y\nreturn /a'b/; // app.get('/c', h)")).toEqual([]);
  });

  it('does not count client api.* calls as endpoints', () => {
    expect(extractEndpoints("api.get('/agents')")).toEqual([]);
    expect(extractEndpoints('api.post<Agent>("/agents", input)')).toEqual([]);
  });

  it('resolves job kinds passed as constants', () => {
    const constants = new Map([
      ['CLONE_JOB_KIND', 'clone'],
      ['INDEX_JOB_KIND', 'repo-intel-index'],
    ]);
    const src = [
      'this.container.jobs.register(CLONE_JOB_KIND, async (p) => run(p));',
      'await this.container.jobs.enqueue(workspaceId, INDEX_JOB_KIND, {',
      '  repoId,',
      '});',
    ].join('\n');
    expect(extractCrons(src, constants)).toEqual(['job:clone', 'job:repo-intel-index']);
  });

  it('falls back to the identifier when a constant kind is unknown', () => {
    expect(extractCrons('jobs.enqueue(ws, DIGEST_JOB_KIND, {});')).toEqual(['job:DIGEST_JOB_KIND']);
  });

  it('accepts hyphenated literal kinds', () => {
    expect(extractCrons("register('repo-intel-index', h)")).toEqual(['job:repo-intel-index']);
  });

  it('ignores job method declarations and plugin registrations', () => {
    expect(
      extractCrons(
        [
          'register(kind: string, handler: JobHandler): void {',
          'async enqueue(workspaceId: string, kind: string, payload: unknown): Promise<EnqueuedJob> {',
        ].join('\n'),
      ),
    ).toEqual([]);
    expect(extractCrons('await app.register(helmet);\nawait app.register(cors, { origin });')).toEqual([]);
    expect(extractCrons(readSrc('../src/platform/jobs.ts'))).toEqual([]);
    expect(extractCrons(readSrc('../src/app.ts'))).toEqual([]);
  });

  it('collects exported string constants', () => {
    const src = [
      "export const A_KIND = 'a-kind';",
      'export const B: string = "b";',
      "export const C = 'c' as const;",
      "export const D = 'd' + x;",
      'export const E = `e-${x}`;',
      "const LOCAL = 'local';",
      "// export const F = 'f';",
    ].join('\n');
    expect(extractStringConstants(src)).toEqual([
      ['A_KIND', 'a-kind'],
      ['B', 'b'],
      ['C', 'c'],
    ]);
  });

  it('resolves the job kinds of the real job modules', () => {
    const constants = new Map([
      ...extractStringConstants(readSrc('../src/modules/repos/constants.ts')),
      ...extractStringConstants(readSrc('../src/modules/repo-intel/constants.ts')),
    ]);
    const kinds = (rel: string) => extractCrons(readSrc(rel), constants).sort();
    expect(kinds('../src/modules/repos/service.ts')).toEqual([
      'job:clone',
      'job:repo-intel-index',
      'job:repo-intel-refresh',
    ]);
    expect(kinds('../src/modules/repo-intel/service.ts')).toEqual([
      'job:repo-intel-index',
      'job:repo-intel-refresh',
      'job:repo-intel-resync',
    ]);
    expect(kinds('../src/modules/repo-intel/routes.ts')).toEqual(['job:repo-intel-resync']);
  });

  it('finds nothing in its own source', () => {
    const own = readSrc('../src/adapters/codeindex/extract.ts');
    expect(extractEndpoints(own)).toEqual([]);
    expect(extractCrons(own)).toEqual([]);
  });

  it('finds multi-line registrations in real route files', () => {
    const agents = extractEndpoints(readSrc('../src/modules/agents/routes.ts'));
    expect(agents).toContain('PUT /agents/:id');
    expect(agents).toContain('GET /agents/:id/versions/:version');
    expect(agents).toContain('DELETE /agents/:id/skills/:skillId');
    const pulls = extractEndpoints(readSrc('../src/modules/pulls/routes.ts'));
    expect(pulls).toContain('GET /pulls/:id/comments');
    expect(pulls).toContain('POST /pulls/:id/comments');
    expect(extractEndpoints(readSrc('../src/modules/settings/routes.ts'))).toContain(
      'POST /settings/test-connection',
    );
  });
});
