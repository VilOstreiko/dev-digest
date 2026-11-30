import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { applyScopeFilter } from '../src/index.js';

function f(id: string, over: Partial<Finding>): Finding {
  return {
    id,
    severity: 'WARNING',
    category: 'bug',
    title: id,
    file: 'a.ts',
    start_line: 1,
    end_line: 1,
    rationale: 'r',
    confidence: 0.5,
    ...over,
  };
}

describe('applyScopeFilter', () => {
  it('passes everything through when disabled', () => {
    const all = [f('a', { scope: 'out' }), f('b', { scope: 'out' })];
    const r = applyScopeFilter(all, { enabled: false });
    expect(r.kept).toEqual(all);
    expect(r.dropped).toEqual([]);
  });

  it('keeps only the single most serious out-of-scope finding', () => {
    const crit = f('crit', { scope: 'out', severity: 'CRITICAL' });
    const sec = f('sec', { scope: 'out', severity: 'WARNING', category: 'security' });
    const style = f('style', { scope: 'out', severity: 'SUGGESTION', category: 'style' });
    const inScope = f('in', { scope: 'in' });
    const r = applyScopeFilter([style, sec, crit, inScope], { enabled: true });
    expect(r.kept.map((x) => x.id)).toEqual(['crit', 'in']);
    expect(r.dropped.map((x) => x.id)).toEqual(['style', 'sec']);
  });

  it('breaks severity ties by confidence and keeps none when nothing qualifies', () => {
    const lo = f('lo', { scope: 'out', severity: 'CRITICAL', confidence: 0.4 });
    const hi = f('hi', { scope: 'out', severity: 'CRITICAL', confidence: 0.9 });
    expect(applyScopeFilter([lo, hi], { enabled: true }).kept).toEqual([hi]);

    const plain = f('plain', { scope: 'out', severity: 'WARNING', category: 'perf' });
    expect(applyScopeFilter([plain], { enabled: true })).toEqual({ kept: [], dropped: [plain] });
  });

  it('treats a missing or null scope as in scope', () => {
    const a = f('a', {});
    const b = f('b', { scope: null });
    const r = applyScopeFilter([a, b], { enabled: true });
    expect(r.kept).toEqual([a, b]);
    expect(r.dropped).toEqual([]);
  });
});
