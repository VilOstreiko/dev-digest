import { describe, it, expect } from 'vitest';
import { agentSlug } from '../src/modules/agents/helpers.js';

describe('agentSlug', () => {
  it('lowercases and joins words with dashes', () => {
    expect(agentSlug('General Reviewer')).toBe('general-reviewer');
  });

  it('drops characters that are not url-safe', () => {
    expect(agentSlug('Security: Secrets (v2)!')).toBe('security-secrets-v2');
  });

  it('trims surrounding whitespace', () => {
    expect(agentSlug('  Performance Reviewer  ')).toBe('performance-reviewer');
  });

  it('transliterates accented characters', () => {
    expect(agentSlug('Café Reviewer')).toBe('cafe-reviewer');
  });

  it('returns an empty string when nothing url-safe is left', () => {
    expect(agentSlug('!!!')).toBe('');
  });
});
