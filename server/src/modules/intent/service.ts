import { createHash } from 'node:crypto';
import type { IntentSource, PrIntentRecord, RepoRef, UnifiedDiff } from '@devdigest/shared';
import { buildIntentMessages, IntentClassification, INTENT_SCHEMA_NAME } from '@devdigest/reviewer-core';
import type { IntentPromptSource } from '@devdigest/reviewer-core';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import {
  INTENT_MAX_TOKENS,
  INTENT_REF_LIMITS,
  INTENT_TEMPERATURE,
  INTENT_TIMEOUT_MS,
  MAX_SOURCE_CHARS,
} from './constants.js';
import {
  buildIntentFingerprint,
  deriveConfidence,
  extractIntentRefs,
  isIntentStale,
  isSafeDocPath,
  toSourceLog,
  type IntentRefs,
} from './domain.js';
import type {
  IntentEvents,
  IntentModelResolver,
  IntentPull,
  IntentRepositoryPort,
  IntentSourcesPort,
  PrDiffPort,
  SourceFetchResult,
  StoredIntent,
  TokenCounter,
} from './ports.js';

const GITHUB_HOST = 'github.com';
const NOOP_EVENTS: IntentEvents = { info: () => undefined };

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

function toRecord(stored: StoredIntent, headSha: string): PrIntentRecord {
  return {
    pr_id: stored.prId,
    summary: stored.summary,
    in_scope: stored.inScope,
    out_of_scope: stored.outOfScope,
    head_sha: stored.headSha,
    confidence: stored.confidence,
    sources: stored.sources,
    model: stored.model,
    derived_at: stored.derivedAt.toISOString(),
    stale: isIntentStale(stored.headSha, headSha),
  };
}

function changedPaths(diff: UnifiedDiff): string[] {
  return diff.files.map((f) => f.path);
}

async function guarded(fetch: () => Promise<SourceFetchResult>): Promise<SourceFetchResult> {
  try {
    return await fetch();
  } catch (err) {
    return { ok: false, reason: err instanceof ConfigError ? 'no_credentials' : 'fetch_failed' };
  }
}

export class IntentService {
  private inflight = new Map<string, Promise<PrIntentRecord>>();

  constructor(
    private repo: IntentRepositoryPort,
    private sources: IntentSourcesPort,
    private loadDiff: PrDiffPort,
    private resolveModel: IntentModelResolver,
    private countTokens: TokenCounter,
  ) {}

  async get(workspaceId: string, prId: string): Promise<PrIntentRecord | null> {
    const pull = await this.requirePull(workspaceId, prId);
    const stored = await this.repo.get(prId);
    return stored ? toRecord(stored, pull.headSha) : null;
  }

  async derive(workspaceId: string, prId: string, events: IntentEvents = NOOP_EVENTS): Promise<PrIntentRecord> {
    const pull = await this.requirePull(workspaceId, prId);
    return this.shared(prId, async () => this.run(pull, await this.loadDiff(workspaceId, pull), events));
  }

  async ensureForReview(
    workspaceId: string,
    prId: string,
    diff: UnifiedDiff,
    events: IntentEvents = NOOP_EVENTS,
  ): Promise<PrIntentRecord> {
    const pull = await this.requirePull(workspaceId, prId);
    const stored = await this.repo.get(prId);
    if (!stored) return this.shared(prId, () => this.run(pull, diff, events));
    if (!isIntentStale(stored.headSha, pull.headSha)) {
      events.info('intent reused', { reason: 'same_head_sha' });
      return toRecord(stored, pull.headSha);
    }
    const inputHash = this.fingerprint(pull, diff, this.refsFor(pull, diff));
    if (stored.inputHash !== null && stored.inputHash === inputHash) {
      const bumped: StoredIntent = { ...stored, headSha: pull.headSha };
      await this.repo.save(bumped);
      events.info('intent reused', { reason: 'same_fingerprint' });
      return toRecord(bumped, pull.headSha);
    }
    return this.shared(prId, () => this.run(pull, diff, events));
  }

  private shared(prId: string, start: () => Promise<PrIntentRecord>): Promise<PrIntentRecord> {
    const running = this.inflight.get(prId);
    if (running) return running;
    const promise = start().finally(() => {
      this.inflight.delete(prId);
    });
    this.inflight.set(prId, promise);
    return promise;
  }

  private async requirePull(workspaceId: string, prId: string): Promise<IntentPull> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private refsFor(pull: IntentPull, diff: UnifiedDiff): IntentRefs {
    return extractIntentRefs(pull.body, pull.title, pull.branch, pull.repo, changedPaths(diff), INTENT_REF_LIMITS);
  }

  private fingerprint(pull: IntentPull, diff: UnifiedDiff, refs: IntentRefs): string {
    return sha256(buildIntentFingerprint(pull.title, pull.body, changedPaths(diff), refs));
  }

  private async run(pull: IntentPull, diff: UnifiedDiff, events: IntentEvents): Promise<PrIntentRecord> {
    const started = Date.now();
    const refs = this.refsFor(pull, diff);
    const inputHash = this.fingerprint(pull, diff, refs);

    const fetched = await this.fetchSources(pull, refs);
    const sources: IntentSource[] = [...fetched.sources, ...refs.unavailable];
    const promptSources: IntentPromptSource[] = [...fetched.prompt, ...refs.unavailable.map(unavailablePrompt)];

    const { provider, model, llm } = await this.resolveModel(pull.workspaceId);
    const { messages, sections } = buildIntentMessages({
      title: pull.title,
      body: pull.body,
      branch: pull.branch,
      files: diff.files,
      sources: promptSources,
    }, this.countTokens);
    const tokensEstimate = messages.reduce((sum, m) => sum + this.countTokens(m.content), 0);

    const result = await llm.completeStructured({
      model,
      schema: IntentClassification,
      schemaName: INTENT_SCHEMA_NAME,
      messages,
      temperature: INTENT_TEMPERATURE,
      maxTokens: INTENT_MAX_TOKENS,
      timeoutMs: INTENT_TIMEOUT_MS,
    });

    const confidence = deriveConfidence(Boolean(pull.body?.trim()), sources);
    const stored: StoredIntent = {
      prId: pull.id,
      summary: result.data.summary,
      inScope: result.data.in_scope,
      outOfScope: result.data.out_of_scope,
      headSha: pull.headSha,
      inputHash,
      confidence,
      sources,
      provider,
      model: result.model || model,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      derivedAt: new Date(),
    };
    await this.repo.save(stored);

    events.info('intent derived', {
      provider,
      model: stored.model,
      sections,
      tokens_estimate: tokensEstimate,
      tokens_in: result.tokensIn,
      tokens_out: result.tokensOut,
      ms: Date.now() - started,
      confidence,
      files: diff.files.length,
      in_scope: stored.inScope.length,
      out_of_scope: stored.outOfScope.length,
      sources: sources.map(toSourceLog),
    });
    return toRecord(stored, pull.headSha);
  }

  private async fetchSources(
    pull: IntentPull,
    refs: IntentRefs,
  ): Promise<{ sources: IntentSource[]; prompt: IntentPromptSource[] }> {
    const repoOf = (owner: string, name: string): RepoRef => ({ owner, name });
    const jobs: Promise<{ source: IntentSource; prompt: IntentPromptSource }>[] = [
      ...refs.issues.map(async (issue) =>
        settle(
          'github_issue',
          issue.ref,
          await guarded(() => this.sources.getIssue(repoOf(issue.owner, issue.name), issue.number)),
        ),
      ),
      ...refs.docs.map(async (doc) => {
        if (!isSafeDocPath(doc.path)) {
          return settle('repo_doc', doc.ref, { ok: false, reason: 'not_found' }, 'rejected');
        }
        return settle('repo_doc', doc.ref, await guarded(() => this.sources.getFile(pull.repo, doc.path, pull.headSha)));
      }),
    ];
    const done = await Promise.all(jobs);
    return { sources: done.map((d) => d.source), prompt: done.map((d) => d.prompt) };
  }
}

function unavailablePrompt(s: IntentSource): IntentPromptSource {
  return { kind: s.kind, ref: s.ref, status: 'unavailable', reason: s.reason ?? 'fetch_failed' };
}

function settle(
  kind: 'github_issue' | 'repo_doc',
  ref: string,
  result: SourceFetchResult,
  forcedReason?: 'rejected',
): { source: IntentSource; prompt: IntentPromptSource } {
  if (result.ok) {
    return {
      source: { kind, ref, url_host: GITHUB_HOST, status: 'fetched', reason: null },
      prompt: { kind, ref, status: 'fetched', text: result.text.slice(0, MAX_SOURCE_CHARS) },
    };
  }
  const reason = forcedReason ?? result.reason;
  const source: IntentSource = { kind, ref, url_host: GITHUB_HOST, status: 'unavailable', reason };
  return { source, prompt: unavailablePrompt(source) };
}
