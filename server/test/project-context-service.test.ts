import { describe, it, expect } from 'vitest';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import type {
  ContextFilesPort,
  ContextRepo,
  ProjectContextRepositoryPort,
} from '../src/modules/project-context/ports.js';

interface FakeFile {
  content: string;
  size: number;
  mtimeMs: number;
}

const cloned: ContextRepo = { owner: 'acme', name: 'app', clonePath: '/clones/acme/app' };

function makeService(
  opts: {
    repo?: ContextRepo;
    files?: Record<string, FakeFile> | null;
    inherited?: string[][];
    unreadable?: string[];
  } = {},
) {
  const files = opts.files === undefined ? {} : opts.files;
  const saved = new Map<string, string[]>();

  const repo: ProjectContextRepositoryPort = {
    findRepo: async () => opts.repo ?? cloned,
    agentExists: async () => true,
    skillExists: async () => true,
    getAgentPaths: async (id) => saved.get(id) ?? [],
    setAgentPaths: async (id, _repoId, paths) => void saved.set(id, paths),
    getSkillPaths: async (id) => saved.get(id) ?? [],
    setSkillPaths: async (id, _repoId, paths) => void saved.set(id, paths),
    listInheritedPaths: async () =>
      (opts.inherited ?? []).map((paths, i) => ({
        skill: { id: `skill-${i}`, name: `skill ${i}` },
        paths,
      })),
    listAttachmentsByAgent: async () => [],
  };

  const reader: ContextFilesPort = {
    list: async () =>
      files && Object.entries(files).map(([path, f]) => ({ path, size: f.size, mtimeMs: f.mtimeMs })),
    read: async (_ref, path) => {
      const file = files?.[path];
      if (!file || opts.unreadable?.includes(path)) return null;
      if (file.size > 102_400) throw new Error(`large file read: ${path}`);
      return file.content;
    },
  };

  const service = new ProjectContextService(
    repo,
    reader,
    { count: (text) => text.length },
    ['specs'],
  );
  return { service, saved };
}

const tokensOf = async (service: ProjectContextService) =>
  (await service.list('ws', 'repo')).documents.map((d) => d.tokens);

describe('ProjectContextService token counts', () => {
  it('reuses the count of an unchanged file and recounts after its mtime moves', async () => {
    const files = { 'specs/a.md': { content: 'one', size: 3, mtimeMs: 1 } };
    const { service } = makeService({ files });

    expect(await tokensOf(service)).toEqual([3]);

    files['specs/a.md'].content = 'changed text';
    expect(await tokensOf(service)).toEqual([3]);

    files['specs/a.md'].mtimeMs = 2;
    expect(await tokensOf(service)).toEqual([12]);
  });

  it('estimates a file above 100 KB from its size without reading it', async () => {
    const { service } = makeService({
      files: { 'specs/huge.md': { content: '', size: 102_401, mtimeMs: 1 } },
    });

    expect(await tokensOf(service)).toEqual([25_601]);
  });
});

const doc = (content: string, size = Buffer.byteLength(content)) => ({
  content,
  size,
  mtimeMs: 1,
});

describe('ProjectContextService documents for a review run', () => {
  it('returns own documents in saved order, then inherited in skill order, each once', async () => {
    const { service, saved } = makeService({
      files: {
        'specs/a.md': doc('A'),
        'specs/b.md': doc('B'),
        'specs/c.md': doc('C'),
        'specs/d.md': doc('D'),
      },
      inherited: [
        ['specs/b.md', 'specs/a.md'],
        ['specs/d.md', 'specs/b.md'],
      ],
    });
    saved.set('agent-1', ['specs/c.md', 'specs/a.md']);

    expect(await service.documentsForAgent('ws', 'agent-1', 'repo')).toEqual([
      { path: 'specs/c.md', content: 'C' },
      { path: 'specs/a.md', content: 'A' },
      { path: 'specs/b.md', content: 'B' },
      { path: 'specs/d.md', content: 'D' },
    ]);
  });

  it('gives a reason for a missing or unreadable document and still returns the others', async () => {
    const { service, saved } = makeService({
      files: {
        'specs/ok.md': doc('fine'),
        'specs/locked.md': doc('secret'),
        'specs/nul.md': doc('a\0b'),
      },
      unreadable: ['specs/locked.md'],
    });
    saved.set('agent-1', ['specs/gone.md', 'specs/locked.md', 'specs/nul.md', 'specs/ok.md']);

    expect(await service.documentsForAgent('ws', 'agent-1', 'repo')).toEqual([
      { path: 'specs/gone.md', reason: 'missing' },
      { path: 'specs/locked.md', reason: 'unreadable' },
      { path: 'specs/nul.md', reason: 'unreadable' },
      { path: 'specs/ok.md', content: 'fine' },
    ]);
  });

  it('leaves out a document above 102,400 bytes, as listed or as read', async () => {
    const atLimit = 'x'.repeat(102_400);
    const { service, saved } = makeService({
      files: {
        'specs/listed-big.md': doc('', 102_401),
        'specs/limit.md': doc(atLimit),
        'specs/grown.md': doc('é'.repeat(51_201), 10),
      },
    });
    saved.set('agent-1', ['specs/listed-big.md', 'specs/limit.md', 'specs/grown.md']);

    expect(await service.documentsForAgent('ws', 'agent-1', 'repo')).toEqual([
      { path: 'specs/listed-big.md', reason: 'too_large' },
      { path: 'specs/limit.md', content: atLimit },
      { path: 'specs/grown.md', reason: 'too_large' },
    ]);
  });

  it('reports every path when there is no clone, and nothing when none is attached', async () => {
    const { service, saved } = makeService({
      repo: { ...cloned, clonePath: null },
      inherited: [['specs/b.md']],
    });
    saved.set('agent-1', ['specs/a.md']);

    expect(await service.documentsForAgent('ws', 'agent-1', 'repo')).toEqual([
      { path: 'specs/a.md', reason: 'not_cloned' },
      { path: 'specs/b.md', reason: 'not_cloned' },
    ]);
    expect(await makeService().service.documentsForAgent('ws', 'agent-1', 'repo')).toEqual([]);
  });
});

describe('ProjectContextService refusals', () => {
  it.each([
    ['has no clone path', { repo: { ...cloned, clonePath: null } }],
    ['has an unreadable clone folder', { files: null }],
  ])('answers 409 not_cloned when the repository %s', async (_name, opts) => {
    const { service } = makeService(opts);

    await expect(service.list('ws', 'repo')).rejects.toMatchObject({
      statusCode: 409,
      details: { reason: 'not_cloned' },
    });
  });

  it('writes nothing when any added path cannot be attached or is repeated', async () => {
    const { service, saved } = makeService({
      files: { 'specs/a.md': { content: 'a', size: 1, mtimeMs: 1 } },
    });
    await service.setAgentContext('ws', 'agent-1', 'repo', ['specs/a.md']);

    await expect(
      service.setAgentContext('ws', 'agent-1', 'repo', ['specs/a.md', 'specs/nope.md']),
    ).rejects.toMatchObject({ statusCode: 422 });
    await expect(
      service.setAgentContext('ws', 'agent-1', 'repo', ['specs/a.md', 'specs/a.md']),
    ).rejects.toMatchObject({ statusCode: 422 });
    await expect(
      service.setSkillContext('ws', 'skill-1', 'repo', ['specs/nope.md']),
    ).rejects.toMatchObject({ statusCode: 422 });

    expect(saved.get('agent-1')).toEqual(['specs/a.md']);
    expect(saved.has('skill-1')).toBe(false);
  });
});
