import type {
  ConventionCandidate,
  ConventionPatch,
  ConventionsList,
  ConventionsSkillDraft,
  ConventionStatus,
  ExtractResult,
  RepoRef,
} from '@devdigest/shared';
import { ConflictError, NotFoundError, ValidationError } from '../../platform/errors.js';
import {
  CONFIG_FILE_CANDIDATES,
  EXTRACTION_MAX_TOKENS,
  EXTRACTION_TEMPERATURE,
  EXTRACTION_TIMEOUT_MS,
  MAX_CONFIG_FILE_CHARS,
  MAX_EVIDENCE_PER_RULE,
  MAX_RULES_PER_SCAN,
  MAX_SAMPLE_FILE_CHARS,
  MIN_SNIPPET_CHARS,
  SAMPLE_FILE_COUNT,
} from './constants.js';
import {
  buildSkillBody,
  defaultSkillName,
  isSafeRepoPath,
  locateSnippet,
  mergeDuplicates,
  normalizeRule,
  skillDescription,
} from './domain.js';
import {
  buildExtractionMessages,
  ConventionExtraction,
  EXTRACTION_SCHEMA_NAME,
  type PromptFile,
} from './llm-schema.js';
import type {
  ConventionRepo,
  ConventionSamplesPort,
  ConventionsModelResolver,
  ConventionsRepositoryPort,
  NewConvention,
  RepoFilesPort,
} from './ports.js';

export class ConventionsService {
  private running = new Set<string>();

  constructor(
    private repo: ConventionsRepositoryPort,
    private files: RepoFilesPort,
    private samples: ConventionSamplesPort,
    private resolveModel: ConventionsModelResolver,
  ) {}

  async list(workspaceId: string, repoId: string): Promise<ConventionsList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const [candidates, lastScan] = await Promise.all([
      this.repo.list(workspaceId, repoId),
      this.repo.lastScan(workspaceId, repoId),
    ]);
    return { repo_full_name: repo.fullName, candidates, last_scan: lastScan };
  }

  async extract(workspaceId: string, repoId: string): Promise<ExtractResult> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!repo.cloned) {
      throw new ValidationError('The repository is not cloned yet. Sync it and try again.');
    }
    if (this.running.has(repoId)) {
      throw new ConflictError('An extraction is already running for this repository');
    }
    this.running.add(repoId);
    try {
      return await this.runExtraction(workspaceId, repo);
    } finally {
      this.running.delete(repoId);
    }
  }

  private async runExtraction(workspaceId: string, repo: ConventionRepo): Promise<ExtractResult> {
    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const samplePaths = await this.samples(repo.id, SAMPLE_FILE_COUNT);
    if (samplePaths.length === 0) {
      throw new ValidationError(
        'No sample files found. Index the repository (repo-intel) before extracting conventions.',
      );
    }

    const cache = new Map<string, string | null>();
    const read = async (path: string): Promise<string | null> => {
      if (!cache.has(path)) cache.set(path, await this.files.readFile(ref, path));
      return cache.get(path) ?? null;
    };

    const configs: PromptFile[] = [];
    for (const path of CONFIG_FILE_CANDIDATES) {
      const content = await read(path);
      if (content) configs.push({ path, content: content.slice(0, MAX_CONFIG_FILE_CHARS) });
    }
    const samples: PromptFile[] = [];
    for (const path of samplePaths) {
      const content = await read(path);
      if (content) samples.push({ path, content: content.slice(0, MAX_SAMPLE_FILE_CHARS) });
    }
    if (samples.length === 0) {
      throw new ValidationError('The sampled files could not be read from the clone.');
    }

    const existingRules = await this.repo.existingRules(workspaceId, repo.id);
    const existing = new Set(existingRules.flatMap((r) => [r.ruleKey, normalizeRule(r.rule)]));
    const { provider, model, llm } = await this.resolveModel(workspaceId);
    const result = await llm.completeStructured({
      model,
      schema: ConventionExtraction,
      schemaName: EXTRACTION_SCHEMA_NAME,
      messages: buildExtractionMessages(repo.fullName, configs, samples, existingRules.map((r) => r.rule)),
      temperature: EXTRACTION_TEMPERATURE,
      maxTokens: EXTRACTION_MAX_TOKENS,
      timeoutMs: EXTRACTION_TIMEOUT_MS,
    });

    const { merged, mergedCount } = mergeDuplicates(result.data.conventions);
    let dropped = 0;
    let skipped = 0;
    const accepted: NewConvention[] = [];
    for (const candidate of merged) {
      if (existing.has(candidate.ruleKey)) {
        skipped += 1;
        continue;
      }
      const evidence = [];
      for (const e of candidate.evidence) {
        if (!isSafeRepoPath(e.path)) continue;
        const content = await read(e.path);
        if (!content) continue;
        const range = locateSnippet(content, e.snippet, MIN_SNIPPET_CHARS);
        if (!range) continue;
        evidence.push({
          path: e.path,
          startLine: range.start,
          endLine: range.end,
          snippet: content.split(/\r?\n/).slice(range.start - 1, range.end).join('\n'),
        });
      }
      if (evidence.length === 0) {
        dropped += 1;
        continue;
      }
      accepted.push({
        rule: candidate.rule,
        ruleKey: candidate.ruleKey,
        confidence: candidate.confidence,
        evidence: evidence.slice(0, MAX_EVIDENCE_PER_RULE),
      });
    }
    const toSave = accepted.slice(0, MAX_RULES_PER_SCAN);

    const commitSha = await this.files.currentHead(ref);
    await this.repo.saveScan(workspaceId, repo.id, toSave, {
      commitSha,
      sampleFiles: samples.length,
      provider,
      model: result.model || model,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      costUsd: result.costUsd,
      added: toSave.length,
      merged: mergedCount,
      dropped,
      skipped,
    });

    return {
      added: toSave.length,
      merged_duplicates: mergedCount,
      dropped_unverified: dropped,
      skipped_existing: skipped,
      sample_files: samples.length,
    };
  }

  async update(
    workspaceId: string,
    id: string,
    patch: ConventionPatch,
  ): Promise<ConventionCandidate> {
    const current = await this.repo.getById(workspaceId, id);
    if (!current) throw new NotFoundError('Convention not found');
    const changes: { rule?: string; status?: ConventionStatus } = {};
    if (patch.status !== undefined) changes.status = patch.status;
    if (patch.rule !== undefined && patch.rule !== current.rule) {
      const ruleKey = normalizeRule(patch.rule);
      if (!ruleKey) throw new ValidationError('The rule must contain letters or digits');
      const rules = await this.repo.existingRules(workspaceId, current.repo_id);
      if (rules.some((r) => r.id !== id && (r.ruleKey === ruleKey || normalizeRule(r.rule) === ruleKey))) {
        throw new ConflictError('Another convention of this repository already has this rule');
      }
      changes.rule = patch.rule;
    }
    const updated = await this.repo.update(workspaceId, id, changes);
    if (!updated) throw new NotFoundError('Convention not found');
    return updated;
  }

  async setStatus(
    workspaceId: string,
    repoId: string,
    ids: string[],
    status: ConventionStatus,
  ): Promise<{ updated: number }> {
    await this.requireRepo(workspaceId, repoId);
    return { updated: await this.repo.setStatus(workspaceId, repoId, ids, status) };
  }

  async deleteEvidence(workspaceId: string, conventionId: string, evidenceId: string): Promise<ConventionCandidate> {
    const current = await this.repo.getById(workspaceId, conventionId);
    if (!current) throw new NotFoundError('Convention not found');
    if (!current.evidence.some((e) => e.id === evidenceId)) throw new NotFoundError('Evidence not found');
    if (current.evidence.length <= 1) {
      throw new ValidationError('A convention must keep at least one piece of evidence');
    }
    await this.repo.deleteEvidence(workspaceId, conventionId, evidenceId);
    const updated = await this.repo.getById(workspaceId, conventionId);
    if (!updated) throw new NotFoundError('Convention not found');
    return updated;
  }

  async skillDraft(workspaceId: string, repoId: string): Promise<ConventionsSkillDraft> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const candidates = await this.repo.list(workspaceId, repoId);
    const accepted = candidates.filter((c) => c.status === 'accepted');
    const name = defaultSkillName(repo.name);
    const existing = await this.repo.findSkillByName(workspaceId, name);
    return {
      name,
      description: skillDescription(repo.name, accepted.length),
      type: 'convention',
      body: buildSkillBody(name, repo.name, accepted),
      accepted_count: accepted.length,
      existing_skill_id: existing?.id ?? null,
      existing_skill_version: existing?.version ?? null,
    };
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<ConventionRepo> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }
}
