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

function makeService(opts: { repo?: ContextRepo; files?: Record<string, FakeFile> | null } = {}) {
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
    listInheritedPaths: async () => [],
    listAttachmentsByAgent: async () => [],
  };

  const reader: ContextFilesPort = {
    list: async () =>
      files && Object.entries(files).map(([path, f]) => ({ path, size: f.size, mtimeMs: f.mtimeMs })),
    read: async (_ref, path) => {
      const file = files?.[path];
      if (!file) return null;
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
