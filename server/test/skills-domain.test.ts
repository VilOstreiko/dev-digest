import { describe, it, expect } from 'vitest';
import {
  acceptRate,
  isContentChange,
  isSafeArchivePath,
  parseSkillMarkdown,
  pickSkillEntry,
  slugifySkillName,
} from '../src/modules/skills/domain.js';
import { ZipArchiveReader } from '../src/adapters/archive/zip.js';
import { buildZip } from './helpers/zip.js';

describe('skills domain', () => {
  it('parses frontmatter, drops executable fields and keeps the body', () => {
    const doc = parseSkillMarkdown(
      '---\nname: Flaky Test Gate\ndescription: "Flag flaky tests."\ntype: custom\nallowed-tools: Bash\n---\n# Body\n\nText',
      'file.md',
    );
    expect(doc).toMatchObject({ name: 'flaky-test-gate', description: 'Flag flaky tests.', type: 'custom' });
    expect(doc.body).toBe('# Body\n\nText');
    expect(doc.warnings.some((w) => w.includes('allowed-tools'))).toBe(true);
  });

  it('falls back to the filename, custom type and a derived description', () => {
    const doc = parseSkillMarkdown('# Title\n\nCheck every branch.\n', 'My Rules.md');
    expect(doc.name).toBe('my-rules');
    expect(doc.type).toBe('custom');
    expect(doc.description).toBe('Check every branch.');
    expect(doc.warnings).toHaveLength(1);
  });

  it('supports block-scalar descriptions', () => {
    const doc = parseSkillMarkdown('---\nname: x\ndescription: >\n  Flag a\n  and b\n---\nBody', 'f.md');
    expect(doc.description).toBe('Flag a and b');
  });

  it('rejects an empty body', () => {
    expect(() => parseSkillMarkdown('---\nname: x\n---\n', 'f.md')).toThrow(/no body/);
  });

  it('prefers the shallowest SKILL.md, then a non-README markdown', () => {
    expect(pickSkillEntry(['a/b/SKILL.md', 'a/SKILL.md', 'README.md'])).toBe('a/SKILL.md');
    expect(pickSkillEntry(['README.md', 'rules.md', 'x.sh'])).toBe('rules.md');
    expect(pickSkillEntry(['x.sh'])).toBeUndefined();
  });

  it('flags unsafe archive paths', () => {
    expect(isSafeArchivePath('a/SKILL.md')).toBe(true);
    expect(isSafeArchivePath('../etc/passwd')).toBe(false);
    expect(isSafeArchivePath('/abs.md')).toBe(false);
  });

  it('detects content changes and computes the accept rate', () => {
    const base = { name: 'a', description: 'd', type: 'custom' as const, body: 'b' };
    expect(isContentChange(base, { body: 'b' })).toBe(false);
    expect(isContentChange(base, { body: 'c' })).toBe(true);
    expect(acceptRate(0, 0)).toBeNull();
    expect(acceptRate(3, 1)).toBe(75);
    expect(slugifySkillName('')).toBe('imported-skill');
  });
});

describe('ZipArchiveReader', () => {
  const zip = buildZip({ 'pkg/SKILL.md': '# Hi', 'pkg/scripts/run.sh': 'echo hi' });
  const reader = new ZipArchiveReader(10);

  it('lists entries and reads a deflated entry', () => {
    expect(reader.list(zip).map((e) => e.path)).toEqual(['pkg/SKILL.md', 'pkg/scripts/run.sh']);
    expect(reader.readText(zip, 'pkg/SKILL.md', 1000)).toBe('# Hi');
  });

  it('rejects non-zip input, oversized entries and too many entries', () => {
    expect(() => reader.list(Buffer.from('not a zip at all, definitely not'))).toThrow(/Not a zip/);
    expect(() => reader.readText(zip, 'pkg/SKILL.md', 2)).toThrow(/too large/);
    expect(() => new ZipArchiveReader(1).list(zip)).toThrow(/too many/);
  });
});
