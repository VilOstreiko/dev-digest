import { describe, it, expect } from 'vitest';
import { MAX_DOCUMENT_BYTES } from '../src/modules/project-context/constants.js';
import {
  attachmentStatus,
  documentType,
  rejectedPaths,
} from '../src/modules/project-context/domain.js';

const roots = ['specs', 'docs', 'insights'];

describe('documentType', () => {
  it('takes the search-root folder nearest to the file', () => {
    expect(documentType('docs/specs/api.md', roots)).toBe('specs');
    expect(documentType('specs/docs/api.md', roots)).toBe('docs');
    expect(documentType('docs/guides/deep/api.md', roots)).toBe('docs');
    expect(documentType('src/docs.md', roots)).toBeNull();
  });
});

describe('attachment limit of 102,400 bytes', () => {
  const documents = [
    { path: 'specs/edge.md', size: 102_400 },
    { path: 'specs/large.md', size: 102_401 },
  ];

  it('marks a document too large only above the limit, and missing when it is gone', () => {
    expect(attachmentStatus(102_400, MAX_DOCUMENT_BYTES)).toBe('ok');
    expect(attachmentStatus(102_401, MAX_DOCUMENT_BYTES)).toBe('too_large');
    expect(attachmentStatus(undefined, MAX_DOCUMENT_BYTES)).toBe('missing');
  });

  it('rejects newly added paths that are unlisted or too large', () => {
    const next = ['specs/edge.md', 'specs/large.md', 'specs/gone.md'];

    expect(rejectedPaths(next, [], documents, MAX_DOCUMENT_BYTES)).toEqual([
      'specs/large.md',
      'specs/gone.md',
    ]);
  });

  it('accepts a missing or large path that is already saved', () => {
    const saved = ['specs/large.md', 'specs/gone.md'];
    const next = ['specs/gone.md', 'specs/large.md', 'specs/edge.md'];

    expect(rejectedPaths(next, saved, documents, MAX_DOCUMENT_BYTES)).toEqual([]);
  });
});
