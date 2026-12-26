import OpenAI from 'openai';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { toJsonSchema, parseWithRepair } from './structured.js';
import { LlmTransportError, sendWithRetries } from './transport.js';

/**
 * The single OpenAI-compatible structured provider, owned by the engine because
 * BOTH consumers need it: the CI runner (the GitHub Action runs reviewer-core
 * directly) and the studio server's openrouter path. Centralizing it here means
 * session grouping, the no-choices guard, request timeouts, and the
 * parse-with-repair loop live in ONE place instead of being duplicated.
 *
 * OpenRouter is OpenAI-compatible, so we drive it with the OpenAI SDK pointed at
 * its baseURL. Only completeStructured is needed by reviewPullRequest; the rest
 * are stubs. Cost attribution is INJECTED (`estimateCost`) so the engine stays
 * free of a pricing table — the server passes its own, the runner passes none.
 */

const NOT_SUPPORTED = 'OpenRouterProvider only implements completeStructured';
const MODELS_TIMEOUT_MS = 5_000;
const MODELS_CACHE_MS = 6 * 60 * 60 * 1000;

interface OpenRouterModel {
  id: string;
  name?: string;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
  reasoning?: { mandatory?: boolean; supported_efforts?: string[] | null } | null;
}

type ReasoningSetting = { enabled: false } | { effort: 'low' };

function reasoningToAvoid(model: OpenRouterModel | undefined): ReasoningSetting | undefined {
  const reasoning = model?.reasoning;
  if (!reasoning) return undefined;
  if (reasoning.mandatory !== true) return { enabled: false };
  return reasoning.supported_efforts?.includes('low') ? { effort: 'low' } : undefined;
}

export interface OpenRouterProviderOptions {
  /** OpenAI-compatible base URL (default: OpenRouter). */
  baseURL?: string;
  /** Provider id for traces/gating (default 'openrouter'). */
  id?: 'openai' | 'openrouter';
  /** Per-request timeout (ms) — the SDK retries on timeout/5xx/429 with backoff. */
  timeoutMs?: number;
  maxRetries?: number;
  modelsTimeoutMs?: number;
  /** Injected cost estimator; returns USD or null when the model is unknown. */
  estimateCost?: (model: string, tokensIn: number, tokensOut: number) => number | null;
}

export class OpenRouterProvider implements LLMProvider {
  readonly id: 'openai' | 'openrouter';
  private client: OpenAI;
  private singleCallClient: OpenAI;
  private baseURL: string;
  private apiKey: string;
  private estimateCost?: OpenRouterProviderOptions['estimateCost'];
  private modelsTimeoutMs: number;
  private cachedModels?: { models: OpenRouterModel[]; loadedAt: number };

  constructor(apiKey: string, opts: OpenRouterProviderOptions = {}) {
    this.id = opts.id ?? 'openrouter';
    this.apiKey = apiKey;
    this.baseURL = opts.baseURL ?? 'https://openrouter.ai/api/v1';
    this.estimateCost = opts.estimateCost;
    this.modelsTimeoutMs = opts.modelsTimeoutMs ?? MODELS_TIMEOUT_MS;
    const clientOptions = {
      apiKey,
      baseURL: this.baseURL,
      timeout: opts.timeoutMs ?? 90_000,
      maxRetries: opts.maxRetries ?? 2,
    };
    this.client = new OpenAI(clientOptions);
    this.singleCallClient = new OpenAI({ ...clientOptions, fetch: globalThis.fetch });
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    const maxRetries = req.maxRetries ?? 2;
    const messages = [...req.messages];
    let tokensIn = 0;
    let tokensOut = 0;
    let costFromApi: number | null = null;
    let lastRaw = '';
    let sent = 0;
    const reasoning =
      req.avoidReasoning && this.id === 'openrouter'
        ? await this.reasoningFor(req.model, req.signal)
        : undefined;

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const body: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
        model: req.model,
        messages,
        temperature: req.temperature ?? 0,
        ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
        response_format: {
          type: 'json_schema',
          json_schema: { name: req.schemaName, schema: jsonSchema.schema, strict: true },
        },
        // OpenRouter session grouping — extra body field (spread is exempt from
        // excess-property checks). Only sent when talking to OpenRouter.
        ...(this.id === 'openrouter' && req.sessionId ? { session_id: req.sessionId } : {}),
        // OpenRouter usage accounting — ask it to return the REAL generation
        // cost (USD) in `usage.cost`, instead of estimating from a price book.
        ...(this.id === 'openrouter' ? { usage: { include: true } } : {}),
        ...(reasoning ? { reasoning } : {}),
      };
      const res =
        req.transportRetries === undefined
          ? await this.client.chat.completions.create(body)
          : await sendWithRetries(() => this.sendOnce(body, req), {
              retries: req.transportRetries,
              signal: req.signal,
              onAttempt: () => req.onAttempt?.(++sent),
              isConnectionError: (err) => err instanceof OpenAI.APIConnectionError,
            });

      // OpenRouter can return HTTP 200 with no `choices` (an upstream provider
      // error / moderation / free-tier limit in the body) — surface it.
      const choice = res.choices?.[0];
      if (!choice) {
        const errMsg = (res as unknown as { error?: { message?: string } }).error?.message;
        throw new Error(`OpenRouter returned no choices for ${req.schemaName}${errMsg ? `: ${errMsg}` : ''}`);
      }
      lastRaw = choice.message?.content ?? '';
      tokensIn += res.usage?.prompt_tokens ?? 0;
      tokensOut += res.usage?.completion_tokens ?? 0;
      // `usage.cost` is an OpenRouter extension (USD), absent from the OpenAI SDK type.
      const apiCost = (res.usage as { cost?: number } | null | undefined)?.cost;
      if (typeof apiCost === 'number') costFromApi = (costFromApi ?? 0) + apiCost;
      const answerIn = res.usage?.prompt_tokens ?? 0;
      const answerOut = res.usage?.completion_tokens ?? 0;
      req.onUsage?.({
        tokensIn: answerIn,
        tokensOut: answerOut,
        costUsd:
          typeof apiCost === 'number'
            ? apiCost
            : (this.estimateCost?.(req.model, answerIn, answerOut) ?? null),
      });

      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          costUsd: costFromApi ?? this.estimateCost?.(req.model, tokensIn, tokensOut) ?? null,
          raw: lastRaw,
          attempts: attempt,
        };
      }
      messages.push({ role: 'assistant', content: lastRaw });
      messages.push({ role: 'user', content: parsed.repromptMessage });
    }
    throw new Error(`OpenRouter structured output failed schema validation for ${req.schemaName}`);
  }

  private async sendOnce<T>(
    body: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming,
    req: StructuredRequest<T>,
  ): Promise<OpenAI.Chat.ChatCompletion> {
    let res: OpenAI.Chat.ChatCompletion;
    try {
      res = await this.singleCallClient.chat.completions.create(body, {
        maxRetries: 0,
        ...(req.timeoutMs ? { timeout: req.timeoutMs } : {}),
        signal: req.signal,
      });
    } catch (err) {
      if (err instanceof OpenAI.APIConnectionTimeoutError) {
        throw new LlmTransportError('network', err.message, { cause: err });
      }
      throw err;
    }
    const choice = res.choices?.[0];
    const failure = (
      (choice ?? res) as unknown as { error?: { message?: string; code?: number | string } }
    ).error;
    if (choice && !failure) return res;
    const code = Number(failure?.code);
    const outcome = choice ? 'a failed choice' : 'no choices';
    const message = `OpenRouter returned ${outcome} for ${req.schemaName}${failure?.message ? `: ${failure.message}` : ''}`;
    if (code === 429) throw new LlmTransportError('rate_limited', message, { status: code });
    if (code >= 500) throw new LlmTransportError('server_error', message, { status: code });
    throw new LlmTransportError('rejected', message);
  }

  /**
   * List models with pricing from the OpenRouter `/models` endpoint (the OpenAI
   * SDK's models.list strips the `pricing` field, so we fetch raw). Prices are
   * converted from per-token to USD per 1M tokens; cheapest output first.
   */
  async listModels(): Promise<ModelInfo[]> {
    const data = await this.fetchModels();
    const models: ModelInfo[] = (data ?? []).map((m) => {
      const prompt = Number(m.pricing?.prompt);
      const completion = Number(m.pricing?.completion);
      // OpenRouter uses -1 as a sentinel for variable-priced router pseudo-models
      // (openrouter/auto etc.) — treat negatives as "unknown" so they don't show
      // as $-1000000 and don't sort to the top of the cheapest list.
      const pricing =
        Number.isFinite(prompt) && Number.isFinite(completion) && prompt >= 0 && completion >= 0
          ? { promptPerM: prompt * 1_000_000, completionPerM: completion * 1_000_000 }
          : null;
      return {
        id: m.id,
        provider: 'openrouter' as const,
        label: m.name ?? null,
        pricing,
        contextLength: m.context_length ?? null,
      };
    });
    return models.sort(
      (a, b) => (a.pricing?.completionPerM ?? Infinity) - (b.pricing?.completionPerM ?? Infinity),
    );
  }

  private async fetchModels(signal?: AbortSignal): Promise<OpenRouterModel[] | undefined> {
    const res = await fetch(`${this.baseURL}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
      signal,
    });
    if (!res.ok) throw new Error(`OpenRouter /models returned ${res.status}`);
    const json = (await res.json()) as { data?: OpenRouterModel[] };
    return json.data;
  }

  private async reasoningFor(
    model: string,
    signal: AbortSignal | undefined,
  ): Promise<ReasoningSetting | undefined> {
    try {
      let cached = this.cachedModels;
      if (!cached || Date.now() - cached.loadedAt >= MODELS_CACHE_MS) {
        const timeout = AbortSignal.timeout(this.modelsTimeoutMs);
        const models = await this.fetchModels(
          signal ? AbortSignal.any([signal, timeout]) : timeout,
        );
        if (!Array.isArray(models)) return undefined;
        cached = { models, loadedAt: Date.now() };
        this.cachedModels = cached;
      }
      return reasoningToAvoid(cached.models.find((entry) => entry.id === model));
    } catch {
      return undefined;
    }
  }

  async complete(_req: CompletionRequest): Promise<CompletionResult> {
    throw new Error(NOT_SUPPORTED);
  }
  async embed(_texts: string[]): Promise<number[][]> {
    throw new Error(NOT_SUPPORTED);
  }
}
