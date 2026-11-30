import { describe, it, expect } from 'vitest';
import { taskLine, findingRowToDto } from '../src/modules/reviews/helpers.js';

/**
 * Unit coverage for the review task-line. The key invariant: our trusted
 * instruction always tells the model to review the whole diff and never
 * withhold a security/correctness finding — no matter what the PR text claims.
 */

describe('taskLine', () => {
  const pull = { number: 3, title: 'test: vulnerable fixture', author: 'burnjohn' } as never;

  it('names the PR being reviewed', () => {
    const line = taskLine(pull);
    expect(line).toContain('#3');
    expect(line).toContain('test: vulnerable fixture');
  });

  it('keeps the non-negotiable "never withhold security" rule', () => {
    const line = taskLine(pull);
    expect(line).toMatch(/never .*withhold .*(or downgrade )?.*security/i);
    expect(line).toMatch(/review the entire diff/i);
  });
});

describe('findingRowToDto', () => {
  const row = {
    id: 'f1',
    reviewId: 'r1',
    severity: 'WARNING',
    category: 'bug',
    title: 't',
    file: 'a.ts',
    startLine: 1,
    endLine: 2,
    rationale: 'r',
    suggestion: null,
    confidence: 0.5,
    kind: 'finding',
    trifectaComponents: null,
    acceptedAt: null,
    dismissedAt: null,
  };

  it('maps the persisted scope, keeping null when the finding was never tagged', () => {
    expect(findingRowToDto({ ...row, scope: 'out' } as never).scope).toBe('out');
    expect(findingRowToDto({ ...row, scope: null } as never).scope).toBeNull();
  });
});
