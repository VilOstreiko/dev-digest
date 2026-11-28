import { describe, it, expect } from 'vitest';
import { paginate } from '../src/modules/agents/helpers.js';

describe('paginate', () => {
  it('returns the first page and the next offset', () => {
    const page = paginate([1, 2, 3, 4, 5], { limit: 2, offset: 0 });
    expect(page).toEqual({ items: [1, 2], total: 5, next_offset: 2 });
  });
});
