import type {
  AgentContext,
  AttachedDocument,
  ContextDocument,
  ContextDocumentContent,
  ContextDocumentList,
  RepoRef,
  SkillContext,
} from '@devdigest/shared';
import { ConflictError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { MAX_DOCUMENT_BYTES } from './constants.js';
import {
  attachmentStatus,
  countAgentsByPath,
  documentType,
  mergeInherited,
  rejectedPaths,
} from './domain.js';
import type {
  ContextFilesPort,
  DocumentFile,
  ProjectDocument,
  ProjectContextRepositoryPort,
  TokenCounterPort,
} from './ports.js';

const BYTES_PER_TOKEN = 4;

interface Document extends DocumentFile {
  type: string;
}

interface Discovery {
  ref: RepoRef;
  documents: Document[];
}

interface CachedCount {
  size: number;
  mtimeMs: number;
  tokens: number;
}

export class ProjectContextService {
  private readonly tokenCache = new Map<string, CachedCount>();

  constructor(
    private repo: ProjectContextRepositoryPort,
    private files: ContextFilesPort,
    private tokenizer: TokenCounterPort,
    private searchRoots: string[],
  ) {}

  async list(workspaceId: string, repoId: string): Promise<ContextDocumentList> {
    const { ref, documents } = await this.discover(workspaceId, repoId);
    const usage = countAgentsByPath(await this.repo.listAttachmentsByAgent(workspaceId, repoId));
    const listed: ContextDocument[] = [];
    for (const document of documents) {
      listed.push(await this.toContextDocument(ref, document, usage));
    }
    return { search_roots: this.searchRoots, documents: listed };
  }

  async document(
    workspaceId: string,
    repoId: string,
    path: string,
  ): Promise<ContextDocumentContent> {
    const { ref, documents } = await this.discover(workspaceId, repoId);
    const document = documents.find((d) => d.path === path);
    const content = document ? await this.files.read(ref, document.path) : null;
    if (!document || content === null) throw new NotFoundError('Document not found');
    const usage = countAgentsByPath(await this.repo.listAttachmentsByAgent(workspaceId, repoId));
    return { ...(await this.toContextDocument(ref, document, usage)), content };
  }

  async documentsForAgent(
    workspaceId: string,
    agentId: string,
    repoId: string,
  ): Promise<ProjectDocument[]> {
    return this.readDocuments(
      workspaceId,
      repoId,
      await this.agentPaths(workspaceId, agentId, repoId),
    );
  }

  async documentsForEnabledAgents(
    workspaceId: string,
    repoId: string,
  ): Promise<ProjectDocument[]> {
    return this.readDocuments(
      workspaceId,
      repoId,
      await this.enabledAgentPaths(workspaceId, repoId),
    );
  }

  async getAgentContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
  ): Promise<AgentContext> {
    await this.requireAgent(workspaceId, agentId);
    const discovery = await this.discover(workspaceId, repoId);
    const own = await this.repo.getAgentPaths(agentId, repoId);
    return this.agentContext(workspaceId, agentId, repoId, discovery, own);
  }

  async setAgentContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
    paths: string[],
  ): Promise<AgentContext> {
    await this.requireAgent(workspaceId, agentId);
    const discovery = await this.discover(workspaceId, repoId);
    this.assertAttachable(paths, await this.repo.getAgentPaths(agentId, repoId), discovery);
    await this.repo.setAgentPaths(agentId, repoId, paths);
    return this.agentContext(workspaceId, agentId, repoId, discovery, paths);
  }

  async getSkillContext(
    workspaceId: string,
    skillId: string,
    repoId: string,
  ): Promise<SkillContext> {
    await this.requireSkill(workspaceId, skillId);
    const discovery = await this.discover(workspaceId, repoId);
    const saved = await this.repo.getSkillPaths(skillId, repoId);
    return { documents: await this.attached(discovery, saved) };
  }

  async setSkillContext(
    workspaceId: string,
    skillId: string,
    repoId: string,
    paths: string[],
  ): Promise<SkillContext> {
    await this.requireSkill(workspaceId, skillId);
    const discovery = await this.discover(workspaceId, repoId);
    this.assertAttachable(paths, await this.repo.getSkillPaths(skillId, repoId), discovery);
    await this.repo.setSkillPaths(skillId, repoId, paths);
    return { documents: await this.attached(discovery, paths) };
  }

  private async agentPaths(
    workspaceId: string,
    agentId: string,
    repoId: string,
  ): Promise<string[]> {
    const own = await this.repo.getAgentPaths(agentId, repoId);
    const inherited = mergeInherited(
      await this.repo.listInheritedPaths(workspaceId, agentId, repoId),
    );
    return [...new Set([...own, ...inherited.map((i) => i.path)])];
  }

  private async enabledAgentPaths(workspaceId: string, repoId: string): Promise<string[]> {
    const paths = new Set<string>();
    for (const agentId of await this.repo.listEnabledAgentIds(workspaceId)) {
      for (const path of await this.agentPaths(workspaceId, agentId, repoId)) paths.add(path);
    }
    return [...paths];
  }

  private async readDocuments(
    workspaceId: string,
    repoId: string,
    paths: string[],
  ): Promise<ProjectDocument[]> {
    if (paths.length === 0) return [];
    let discovery: Discovery;
    try {
      discovery = await this.discover(workspaceId, repoId);
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err;
      return paths.map((path) => ({ path, reason: 'not_cloned' }));
    }
    const byPath = new Map(discovery.documents.map((d) => [d.path, d]));
    const result: ProjectDocument[] = [];
    for (const path of paths) {
      const status = attachmentStatus(byPath.get(path)?.size, MAX_DOCUMENT_BYTES);
      if (status !== 'ok') {
        result.push({ path, reason: status });
        continue;
      }
      const content = await this.files.read(discovery.ref, path);
      if (content === null || content.includes('\0')) {
        result.push({ path, reason: 'unreadable' });
        continue;
      }
      const readStatus = attachmentStatus(Buffer.byteLength(content), MAX_DOCUMENT_BYTES);
      result.push(readStatus === 'ok' ? { path, content } : { path, reason: readStatus });
    }
    return result;
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.repo.agentExists(workspaceId, agentId))) {
      throw new NotFoundError('Agent not found');
    }
  }

  private async requireSkill(workspaceId: string, skillId: string): Promise<void> {
    if (!(await this.repo.skillExists(workspaceId, skillId))) {
      throw new NotFoundError('Skill not found');
    }
  }

  private async discover(workspaceId: string, repoId: string): Promise<Discovery> {
    const repo = await this.repo.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const files = repo.clonePath ? await this.files.list(ref) : null;
    if (!files) {
      throw new ConflictError('Repository is not cloned yet', { reason: 'not_cloned' });
    }
    const documents = files
      .flatMap((file) => {
        const type = documentType(file.path, this.searchRoots);
        return type ? [{ ...file, type }] : [];
      })
      .sort((a, b) => a.path.localeCompare(b.path));
    return { ref, documents };
  }

  private assertAttachable(paths: string[], saved: string[], { documents }: Discovery): void {
    if (new Set(paths).size !== paths.length) {
      throw new ValidationError('Each document can be attached once');
    }
    const rejected = rejectedPaths(paths, saved, documents, MAX_DOCUMENT_BYTES);
    if (rejected.length > 0) {
      throw new ValidationError('Some documents cannot be attached', { paths: rejected });
    }
  }

  private async agentContext(
    workspaceId: string,
    agentId: string,
    repoId: string,
    discovery: Discovery,
    own: string[],
  ): Promise<AgentContext> {
    const documents = await this.attached(discovery, own);
    const merged = mergeInherited(
      await this.repo.listInheritedPaths(workspaceId, agentId, repoId),
    );
    const described = await this.attached(
      discovery,
      merged.map((m) => m.path),
    );
    return {
      documents,
      inherited: described.map((document, i) => ({ ...document, skills: merged[i]!.skills })),
    };
  }

  private async attached(
    { ref, documents }: Discovery,
    paths: string[],
  ): Promise<AttachedDocument[]> {
    const byPath = new Map(documents.map((d) => [d.path, d]));
    const result: AttachedDocument[] = [];
    for (const path of paths) {
      const document = byPath.get(path);
      result.push({
        path,
        type: document?.type ?? null,
        tokens: document ? await this.countTokens(ref, document) : 0,
        status: attachmentStatus(document?.size, MAX_DOCUMENT_BYTES),
      });
    }
    return result;
  }

  private async toContextDocument(
    ref: RepoRef,
    document: Document,
    usage: Map<string, number>,
  ): Promise<ContextDocument> {
    return {
      path: document.path,
      type: document.type,
      size: document.size,
      tokens: await this.countTokens(ref, document),
      used_by_agents: usage.get(document.path) ?? 0,
    };
  }

  private async countTokens(ref: RepoRef, { path, size, mtimeMs }: DocumentFile): Promise<number> {
    if (size > MAX_DOCUMENT_BYTES) return Math.ceil(size / BYTES_PER_TOKEN);
    const key = `${ref.owner}/${ref.name}/${path}`;
    const cached = this.tokenCache.get(key);
    if (cached && cached.size === size && cached.mtimeMs === mtimeMs) return cached.tokens;
    const content = await this.files.read(ref, path);
    if (content === null) return 0;
    const tokens = this.tokenizer.count(content);
    this.tokenCache.set(key, { size, mtimeMs, tokens });
    return tokens;
  }
}
