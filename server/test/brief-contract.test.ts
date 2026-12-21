import { describe, it, expect } from 'vitest';
import { BlastRadius, BlastRadiusResponse, PrHistoryResponse } from '@devdigest/shared';

const oldBlast = {
  changed_symbols: [{ name: 'f', file: 'a.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'f',
      callers: [{ name: 'g', file: 'b.ts', line: 3 }],
      endpoints_affected: ['GET /x'],
      crons_affected: [],
    },
  ],
  summary: 'one caller',
};

const fullResponse = {
  changed_symbols: oldBlast.changed_symbols,
  downstream: [
    {
      symbol: 'f',
      file: 'a.ts',
      kind: 'function',
      callers: [
        { name: 'g', file: 'b.ts', line: 3, depth: 2, via: 'h', endpoints: ['GET /x'], crons: [] },
      ],
      endpoints_affected: ['GET /x'],
      crons_affected: [],
    },
  ],
  summary: 'one caller',
  degraded: true,
  reason: 'index_partial',
  index_status: 'partial',
  indexed_sha: 'abc123',
  unindexed_symbols: [{ file: 'c.ts', name: 'k' }],
};

describe('brief contracts', () => {
  it('keeps old payloads valid and validates the new response shapes', () => {
    expect(BlastRadius.safeParse(oldBlast).success).toBe(true);
    expect(BlastRadiusResponse.safeParse(fullResponse).success).toBe(true);
    expect(BlastRadiusResponse.safeParse({ ...fullResponse, reason: 'bogus' }).success).toBe(false);
    expect(BlastRadiusResponse.safeParse(oldBlast).success).toBe(false);

    const history = { history: [], degraded: false, reason: null };
    expect(PrHistoryResponse.safeParse(history).success).toBe(true);
    expect(PrHistoryResponse.safeParse({ ...history, reason: 'no_token' }).success).toBe(true);
    expect(PrHistoryResponse.safeParse({ ...history, reason: 'nope' }).success).toBe(false);
  });
});
