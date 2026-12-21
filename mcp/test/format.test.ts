import { describe, expect, it } from 'vitest';
import type { RunView } from '../src/api/read-run.js';
import type { AgentDto, ConventionsList, FindingRecord, ReviewRecord } from '../src/api/schemas.js';
import {
  BUDGET_CHARS,
  dropEmpty,
  formatAgents,
  formatBlastRadius,
  formatConventions,
  formatFindingsResult,
  formatRunResult,
  sortFindings,
} from '../src/domain/format.js';

const finding = (over: Partial<FindingRecord> = {}): FindingRecord => ({
  id: 'f1',
  severity: 'WARNING',
  category: 'bug',
  title: 'A title',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 10,
  rationale: 'because',
  suggestion: null,
  confidence: 0.5,
  scope: null,
  ...over,
});

const review = (findings: FindingRecord[], over: Partial<ReviewRecord> = {}): ReviewRecord => ({
  id: 'rev',
  pr_id: 'pr',
  agent_id: 'a',
  run_id: '7f3c0000-0000-4000-8000-000000000000',
  agent_name: 'sec',
  kind: 'review',
  verdict: 'request_changes',
  summary: 'S'.repeat(500),
  score: 42,
  created_at: 't',
  findings,
  ...over,
});

const RUN_ID = '7f3c0000-0000-4000-8000-000000000000';
const done = (r: ReviewRecord): RunView => ({
  run_id: RUN_ID,
  agent_id: 'a',
  agent_name: 'sec',
  status: 'done',
  error: null,
  ran_at: null,
  review: r,
});

describe('format', () => {
  it('drops null, undefined, empty arrays and empty strings only', () => {
    expect(dropEmpty({ a: null, b: undefined, c: [], d: '', e: 0, f: false, g: [1] })).toEqual({ e: 0, f: false, g: [1] });
  });

  it('sorts by severity then confidence', () => {
    const sorted = sortFindings([
      finding({ id: 'a', severity: 'SUGGESTION', confidence: 0.9 }),
      finding({ id: 'b', severity: 'CRITICAL', confidence: 0.2 }),
      finding({ id: 'c', severity: 'WARNING', confidence: 0.4 }),
      finding({ id: 'd', severity: 'WARNING', confidence: 0.8 }),
    ]);
    expect(sorted.map((f) => f.id)).toEqual(['b', 'd', 'c', 'a']);
  });

  it('formats concise vs detailed run results', () => {
    const r = review([finding({ id: 'x', severity: 'CRITICAL', start_line: 42, end_line: 48, rationale: 'R'.repeat(900), suggestion: 'fix' })]);
    const concise = formatRunResult({ repo: 'acme/api', pr: 123, agentName: 'sec', runId: RUN_ID, reused: true, run: done(r), format: 'concise' });
    expect(concise.structured.summary?.length).toBe(300);
    expect(concise.structured.findings?.[0]).toEqual({ severity: 'CRITICAL', title: 'A title', location: 'src/a.ts:42-48' });
    expect(concise.structured.reused).toBe(true);
    expect(concise.text).toContain('acme/api#123 — sec: request_changes (score 42) · run 7f3c0000…');
    expect(concise.text).toContain('1. CRITICAL src/a.ts:42-48 — A title');
    expect(concise.text).toContain(`devdigest_get_findings(repo="acme/api", pr=123, run_id="${RUN_ID}", response_format="detailed")`);

    const detailed = formatRunResult({ repo: 'acme/api', pr: 123, agentName: 'sec', runId: RUN_ID, reused: false, run: done(r), format: 'detailed' });
    const f = detailed.structured.findings?.[0];
    expect(f?.rationale?.length).toBe(600);
    expect(f).toMatchObject({ id: 'x', category: 'bug', confidence: 0.5, suggestion: 'fix' });
    expect(f).not.toHaveProperty('scope');
    expect(detailed.structured.summary?.length).toBe(500);
  });

  it('reports running, failed and cancelled runs as normal results with next steps', () => {
    const running = formatRunResult({ repo: 'a/b', pr: 1, agentName: 'sec', runId: RUN_ID, reused: false, run: undefined, format: 'concise' });
    expect(running.structured.status).toBe('running');
    expect(running.structured.next).toBe(`Review still running. Call devdigest_get_findings(repo="a/b", pr=1, run_id="${RUN_ID}") in about a minute; do not start it again.`);
    const failed = formatRunResult({
      repo: 'a/b', pr: 1, agentName: 'sec', runId: RUN_ID, reused: false, format: 'concise',
      run: { ...done(review([])), status: 'failed', error: 'LLM down', review: null },
    });
    expect(failed.structured).toMatchObject({ status: 'failed', error: 'LLM down' });
    expect(failed.structured.next).toContain('devdigest_get_findings(repo, pr)');
    const cancelled = formatRunResult({
      repo: 'a/b', pr: 1, agentName: 'sec', runId: RUN_ID, reused: false, format: 'concise',
      run: { ...done(review([])), status: 'cancelled', review: null },
    });
    expect(cancelled.structured.status).toBe('cancelled');
  });

  it('caps findings at the limit and writes the truncation hint', () => {
    const many = Array.from({ length: 57 }, (_, i) => finding({ id: `f${i}`, title: `T${i}` }));
    const out = formatFindingsResult({
      repo: 'a/b', pr: 1, limit: 20, format: 'concise', unfinished: [],
      reviews: [{ run_id: RUN_ID, agent_name: 'sec', review: review(many) }],
    });
    expect(out.structured.reviews[0]?.findings).toHaveLength(20);
    expect(out.structured.reviews[0]?.total_findings).toBe(57);
    expect(out.structured.truncated).toBe(true);
    expect(out.structured.hint).toBe('Showing 20 of 57. Narrow with severity="CRITICAL" or agent, or raise limit (max 100).');
  });

  it('filters by minimum severity and reports hints for empty results', () => {
    const r = review([finding({ severity: 'SUGGESTION' }), finding({ id: 'w', severity: 'WARNING' }), finding({ id: 'c', severity: 'CRITICAL' })]);
    const out = formatFindingsResult({
      repo: 'a/b', pr: 1, limit: 20, format: 'concise', minSeverity: 'WARNING', unfinished: [],
      reviews: [{ run_id: RUN_ID, agent_name: 'sec', review: r }],
    });
    expect(out.structured.reviews[0]?.counts).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 0 });
    const none = formatFindingsResult({ repo: 'a/b', pr: 7, limit: 20, format: 'concise', reviews: [], unfinished: [] });
    expect(none.structured.hint).toBe('No reviews yet for a/b#7. Run one with devdigest_run_agent_on_pr.');
    const running = formatFindingsResult({
      limit: 20, format: 'concise', reviews: [],
      unfinished: [{ run_id: RUN_ID, agent_name: 'sec', status: 'running' }],
    });
    expect(running.structured.hint).toBeUndefined();
    expect(running.text).toContain('is running');
  });

  it('keeps 100 findings with 2k-char rationales within the size budget', () => {
    const big = Array.from({ length: 100 }, (_, i) => finding({ id: `f${i}`, title: `Title ${i}`, rationale: 'x'.repeat(2000), suggestion: 'y'.repeat(2000) }));
    const out = formatFindingsResult({
      repo: 'a/b', pr: 1, limit: 100, format: 'detailed', unfinished: [],
      reviews: [{ run_id: RUN_ID, agent_name: 'sec', review: review(big) }],
    });
    expect(out.text.length + JSON.stringify(out.structured).length).toBeLessThanOrEqual(BUDGET_CHARS);
    const shown = out.structured.reviews[0]?.findings.length ?? 0;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(100);
    expect(out.structured.truncated).toBe(true);
    expect(out.structured.hint).toMatch(/^Showing \d+ of 100\./);
  });

  it('formats agents without system prompts and handles the empty list', () => {
    const agent: AgentDto = { id: 'a1', name: 'sec', description: 'D'.repeat(200), provider: 'openrouter', model: 'm', enabled: false, strategy: 'single-pass', skill_count: null };
    const concise = formatAgents([agent], 'concise');
    expect(concise.structured.agents[0]?.description?.length).toBe(120);
    expect(concise.structured.agents[0]).not.toHaveProperty('provider');
    expect(concise.text).toContain('[disabled]');
    const detailed = formatAgents([agent], 'detailed');
    expect(detailed.structured.agents[0]).toMatchObject({ provider: 'openrouter', model: 'm', strategy: 'single-pass' });
    expect(detailed.structured.agents[0]).not.toHaveProperty('skill_count');
    expect(JSON.stringify(detailed.structured)).not.toContain('system_prompt');
    expect(formatAgents([], 'concise').text).toBe('No agents configured. Create one on the Agents page in the DevDigest UI.');
  });

  it('formats conventions with status filter, hints and evidence', () => {
    const ev = (n: number) => ({ path: 'src/x.ts', start_line: n, end_line: n + 1, snippet: 's'.repeat(300) });
    const list: ConventionsList = {
      repo_full_name: 'a/b',
      last_scan: { created_at: 'then' },
      candidates: [
        { id: 'c1', rule: 'Use zod', status: 'pending', confidence: 0.9, evidence: [ev(1), ev(2), ev(3), ev(4)] },
        { id: 'c2', rule: 'No any', status: 'accepted', confidence: 0.7, evidence: [] },
      ],
    };
    const def = formatConventions({ repo: 'a/b', statusFilter: 'accepted', list, limit: 30, format: 'concise' });
    expect(def.structured.conventions).toEqual([{ rule: 'No any', confidence: 0.7 }]);
    expect(def.structured.counts).toEqual({ accepted: 1, pending: 1, rejected: 0 });
    const all = formatConventions({ repo: 'a/b', statusFilter: 'all', list, limit: 30, format: 'detailed' });
    expect(all.structured.conventions[0]).toMatchObject({ status: 'pending', id: 'c1' });
    expect(all.structured.conventions[0]?.evidence).toHaveLength(3);
    expect(all.structured.conventions[0]?.evidence?.[0]?.snippet?.length).toBe(200);
    expect(all.structured.last_scan_at).toBe('then');
    const pendingOnly = formatConventions({ repo: 'a/b', statusFilter: 'accepted', list: { ...list, candidates: [list.candidates[0] as never] }, limit: 30, format: 'concise' });
    expect(pendingOnly.structured.hint).toBe('0 accepted, 1 pending. Call again with status="pending", or review them in the DevDigest UI.');
    const empty = formatConventions({ repo: 'a/b', statusFilter: 'accepted', list: { ...list, candidates: [], last_scan: null }, limit: 30, format: 'concise' });
    expect(empty.structured.hint).toContain('No conventions extracted yet for a/b.');
  });

  it('returns the fixed blast radius stub', () => {
    expect(formatBlastRadius('a/b', 3).structured).toEqual({
      status: 'not_implemented', repo: 'a/b', pr: 3, message: 'Blast radius is not implemented yet.',
    });
  });
});
