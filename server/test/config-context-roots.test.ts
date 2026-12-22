import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

const rootsFor = (value?: string) =>
  loadConfig(value === undefined ? {} : { DEVDIGEST_CONTEXT_ROOTS: value }).contextRoots;

describe('DEVDIGEST_CONTEXT_ROOTS', () => {
  it('defaults to specs, docs and insights when unset or empty', () => {
    expect(rootsFor()).toEqual(['specs', 'docs', 'insights']);
    expect(rootsFor('')).toEqual(['specs', 'docs', 'insights']);
  });

  it('replaces the defaults with the configured folder names', () => {
    expect(rootsFor('adr, notes')).toEqual(['adr', 'notes']);
  });

  it('fails on a name that contains a slash', () => {
    expect(() => rootsFor('docs/specs')).toThrow(/slash/);
  });
});
