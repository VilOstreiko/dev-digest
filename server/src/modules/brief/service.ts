import type {
  BlastRadius,
  BriefInput,
  Intent,
  PrBriefError,
  PrBriefResponse,
} from '@devdigest/shared';
import {
  BRIEF_SCHEMA_NAME,
  BriefAnswer,
  fitBriefInput,
  LlmTransportError,
  selectDocuments,
  type BriefPromptDocument,
} from '@devdigest/reviewer-core';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import {
  BRIEF_ANSWER_LIMITS,
  BRIEF_DEADLINE_MS,
  BRIEF_DOCUMENT_TOKENS,
  BRIEF_FILES_LOAD_MS,
  BRIEF_KEY_NAMES,
  BRIEF_LOGGED_REFERENCE_CHARS,
  BRIEF_MAX_INPUT_TOKENS,
  BRIEF_MAX_OUTPUT_TOKENS,
  BRIEF_TRANSPORT_RETRIES,
} from './constants.js';
import {
  BriefDeadlineError,
  changedRanges,
  describeChangedFiles,
  InvalidAnswerError,
  knownRefs,
  mergeInputChanges,
  sanitizeAnswer,
  toBriefResponse,
} from './domain.js';
import type {
  BlastPort,
  BriefContent,
  BriefEvents,
  BriefModel,
  BriefModelResolver,
  BriefPull,
  BriefPullFile,
  BriefRepositoryPort,
  DocumentsPort,
  IntentPort,
  RefreshFilesPort,
  RoleClassifier,
  TokenCounter,
} from './ports.js';

interface Usage {
  provider: BriefModel['provider'] | null;
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  attempts: number;
  answered: boolean;
}

interface Generation {
  content: BriefContent;
  headSha: string | null;
  dropped: string[];
}

interface Fact<T> {
  value: T;
  missing: BriefInput[];
}

export class BriefService {
  private running = new Map<string, Promise<void>>();

  constructor(
    private repo: BriefRepositoryPort,
    private refreshFiles: RefreshFilesPort,
    private loadIntent: IntentPort,
    private loadBlast: BlastPort,
    private loadDocuments: DocumentsPort,
    private classify: RoleClassifier,
    private resolveModel: BriefModelResolver,
    private countTokens: TokenCounter,
    private deadlineMs: number = BRIEF_DEADLINE_MS,
    private filesLoadMs: number = BRIEF_FILES_LOAD_MS,
  ) {}

  async get(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const generating = this.running.has(prId);
    return toBriefResponse(generating, await this.repo.get(prId), pull.headSha);
  }

  async start(workspaceId: string, prId: string, events: BriefEvents): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const stored = await this.repo.get(prId);
    if (!this.running.has(prId)) {
      this.running.set(
        prId,
        this.run(pull, events).finally(() => this.running.delete(prId)),
      );
    }
    return toBriefResponse(true, stored, pull.headSha);
  }

  private async requirePull(workspaceId: string, prId: string): Promise<BriefPull> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private async run(pull: BriefPull, events: BriefEvents): Promise<void> {
    const started = Date.now();
    const usage: Usage = {
      provider: null,
      model: null,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: null,
      attempts: 0,
      answered: false,
    };
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const reason = new BriefDeadlineError();
        controller.abort(reason);
        reject(reason);
      }, this.deadlineMs);
    });

    let result: PrBriefError['code'] | 'ready' = 'ready';
    let errorName: string | null = null;
    try {
      const { content, headSha, dropped } = await Promise.race([
        this.generate(pull, controller.signal, usage, events),
        expired,
      ]);
      if (dropped.length > 0) {
        events.info('pr brief references dropped', {
          pr_id: pull.id,
          references: dropped.map((ref) => ref.slice(0, BRIEF_LOGGED_REFERENCE_CHARS)),
        });
      }
      await this.repo.saveBrief(pull.id, content, headSha, new Date());
    } catch (err) {
      const error = this.toError(err, controller.signal, usage);
      result = error.code;
      errorName = err instanceof Error ? err.name : null;
      try {
        await this.repo.saveError(pull.id, error);
      } catch (saveErr) {
        errorName = saveErr instanceof Error ? saveErr.name : null;
      }
    } finally {
      clearTimeout(timer);
    }

    events.info('pr brief generation finished', {
      pr_id: pull.id,
      provider: usage.provider,
      model: usage.model,
      tokens_in: usage.tokensIn,
      tokens_out: usage.tokensOut,
      cost_usd: usage.costUsd,
      attempts: usage.attempts,
      result,
      ms: Date.now() - started,
      ...(errorName ? { error_name: errorName } : {}),
    });
  }

  private toError(err: unknown, signal: AbortSignal, usage: Usage): PrBriefError {
    if (signal.aborted) return { code: 'timeout', key: null };
    if (err instanceof ConfigError && usage.provider) {
      return { code: 'missing_api_key', key: BRIEF_KEY_NAMES[usage.provider] };
    }
    if (err instanceof LlmTransportError) {
      return { code: err.kind === 'rate_limited' ? 'rate_limited' : 'provider_error', key: null };
    }
    if (err instanceof InvalidAnswerError) return { code: 'invalid_answer', key: null };
    return { code: 'internal_error', key: null };
  }

  private async generate(
    pull: BriefPull,
    signal: AbortSignal,
    usage: Usage,
    events: BriefEvents,
  ): Promise<Generation> {
    const { provider, model, connect } = await this.resolveModel(pull.workspaceId);
    usage.provider = provider;
    usage.model = model;

    const loaded = await this.loadFiles(pull, events);
    const current = (await this.repo.getPull(pull.workspaceId, pull.id)) ?? pull;
    const changed = await this.repo.getChangedFiles(pull.id);
    const [intent, blast, documents] = await Promise.all([
      this.intentFact(current),
      this.blastFact(current, changed.files, events),
      this.documentFacts(current),
    ]);
    const files = changed.files.map((f) => ({
      path: f.path,
      role: this.classify(f.path),
      additions: f.additions,
      deletions: f.deletions,
      ranges: changedRanges(f.patch),
    }));
    const inputs: BriefInput[] = [...intent.missing, ...blast.missing, ...documents.missing];
    if (!current.body?.trim()) inputs.push({ kind: 'description', path: null, reason: 'missing' });
    const source = describeChangedFiles(changed, loaded);
    inputs.push(...source.missing);

    const selected = selectDocuments(documents.value, BRIEF_DOCUMENT_TOKENS, this.countTokens);
    const fitted = fitBriefInput(
      {
        title: current.title,
        description: current.body,
        intent: intent.value,
        blast: blast.value,
        files,
        documents: selected.documents,
      },
      BRIEF_MAX_INPUT_TOKENS,
      this.countTokens,
    );

    const llm = await connect();
    signal.throwIfAborted();
    let answer: BriefAnswer;
    try {
      const completion = await llm.completeStructured({
        model,
        schema: BriefAnswer,
        schemaName: BRIEF_SCHEMA_NAME,
        messages: fitted.messages,
        maxTokens: BRIEF_MAX_OUTPUT_TOKENS,
        maxRetries: 0,
        transportRetries: BRIEF_TRANSPORT_RETRIES,
        avoidReasoning: true,
        timeoutMs: this.deadlineMs,
        signal,
        onAttempt: (n) => {
          usage.attempts = n;
        },
        onUsage: (answered) => {
          usage.answered = true;
          usage.tokensIn += answered.tokensIn;
          usage.tokensOut += answered.tokensOut;
          if (answered.costUsd !== null) usage.costUsd = (usage.costUsd ?? 0) + answered.costUsd;
        },
      });
      answer = completion.data;
    } catch (err) {
      if (usage.answered && !(err instanceof LlmTransportError)) throw new InvalidAnswerError(err);
      throw err;
    }

    const sanitized = sanitizeAnswer(
      answer,
      knownRefs(files, fitted.input.blast),
      BRIEF_ANSWER_LIMITS,
    );
    return {
      content: {
        summary: sanitized.summary,
        risks: sanitized.risks,
        review_focus: sanitized.reviewFocus,
        intent: fitted.input.intent,
        blast: fitted.input.blast,
        missing: [...inputs, ...mergeInputChanges(selected.changes, fitted.changes)],
      },
      headSha: source.headSha,
      dropped: sanitized.dropped,
    };
  }

  private async loadFiles(pull: BriefPull, events: BriefEvents): Promise<boolean> {
    try {
      await withTimeout(this.refreshFiles(pull.workspaceId, pull.id), this.filesLoadMs);
      return true;
    } catch (err) {
      events.info('pr brief files not loaded', {
        pr_id: pull.id,
        error_name: err instanceof Error ? err.name : null,
      });
      return false;
    }
  }

  private async intentFact(pull: BriefPull): Promise<Fact<Intent | null>> {
    const absent: Fact<null> = {
      value: null,
      missing: [{ kind: 'intent', path: null, reason: 'missing' }],
    };
    try {
      const record = await this.loadIntent(pull.workspaceId, pull.id);
      if (!record) return absent;
      const { summary, in_scope, out_of_scope, stale } = record;
      return {
        value: { summary, in_scope, out_of_scope },
        missing: stale ? [{ kind: 'intent', path: null, reason: 'outdated' }] : [],
      };
    } catch {
      return absent;
    }
  }

  private async blastFact(
    pull: BriefPull,
    files: BriefPullFile[],
    events: BriefEvents,
  ): Promise<Fact<BlastRadius | null>> {
    const absent: Fact<null> = {
      value: null,
      missing: [{ kind: 'blast', path: null, reason: 'missing' }],
    };
    try {
      const response = await this.loadBlast(pull.workspaceId, pull.id, events, files);
      const partial = response.reason === 'index_partial';
      if (response.degraded && !partial) return absent;
      const { changed_symbols, downstream, summary } = response;
      return {
        value: { changed_symbols, downstream, summary },
        missing: partial ? [{ kind: 'blast', path: null, reason: 'incomplete' }] : [],
      };
    } catch {
      return absent;
    }
  }

  private async documentFacts(pull: BriefPull): Promise<Fact<BriefPromptDocument[]>> {
    const value: BriefPromptDocument[] = [];
    const missing: BriefInput[] = [];
    try {
      for (const document of await this.loadDocuments(pull.workspaceId, pull.repoId)) {
        if ('content' in document) value.push({ path: document.path, text: document.content });
        else missing.push({ kind: 'document', path: document.path, reason: document.reason });
      }
    } catch {
      missing.push({ kind: 'document', path: null, reason: 'missing' });
    }
    return { value, missing };
  }
}
