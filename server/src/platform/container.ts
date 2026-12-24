import type {
  AuthProvider,
  SecretsProvider,
  GitHubClient,
  GitClient,
  CodeIndex,
  Embedder,
  LLMProvider,
} from '@devdigest/shared';
import type { AppConfig } from './config.js';
import type { Db } from '../db/client.js';
import { JobRunner } from './jobs.js';
import { runBus, type RunBus } from './sse.js';
import { LocalSecretsProvider } from '../adapters/secrets/local.js';
import { LocalNoAuthProvider } from '../adapters/auth/local.js';
import { OctokitGitHubClient } from '../adapters/github/octokit.js';
import { SimpleGitClient } from '../adapters/git/simple-git.js';
import { RipgrepCodeIndex } from '../adapters/codeindex/ripgrep.js';
import { OpenAIProvider } from '../adapters/llm/openai.js';
import { AnthropicProvider } from '../adapters/llm/anthropic.js';
import { OpenAIEmbedder } from '../adapters/embedder/openai.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { estimateCost } from '../adapters/llm/pricing.js';
import { PriceBook } from './price-book.js';
import { ConfigError } from './errors.js';
import { AgentsRepository } from '../modules/agents/repository.js';
import { ReviewRepository } from '../modules/reviews/repository.js';
import type { RepoIntel } from '../modules/repo-intel/types.js';
import { RepoIntelService } from '../modules/repo-intel/service.js';
import { type DepGraph, DepCruiseGraph } from '../adapters/depgraph/index.js';
import { type Tokenizer, TiktokenTokenizer } from '../adapters/tokenizer/index.js';
import { ZipArchiveReader } from '../adapters/archive/zip.js';
import { SkillsRepository } from '../modules/skills/repository.js';
import { SkillsService } from '../modules/skills/service.js';
import { MAX_ARCHIVE_ENTRIES } from '../modules/skills/constants.js';
import { ConventionsRepository } from '../modules/conventions/repository.js';
import { ConventionsService } from '../modules/conventions/service.js';
import { resolveFeatureModel } from '../modules/settings/feature-models.js';
import type { IntentService } from '../modules/intent/service.js';
import { loadDiff } from '../modules/reviews/diff-loader.js';
import { createIntentService } from '../modules/intent/wiring.js';
import { SmartDiffRepository } from '../modules/smart-diff/repository.js';
import { SmartDiffService } from '../modules/smart-diff/service.js';
import { BlastRepository } from '../modules/blast/repository.js';
import { BlastService } from '../modules/blast/service.js';
import { GitHubFileHistory } from '../adapters/github/file-history.js';
import { extractSymbols } from '../adapters/codeindex/extract.js';
import { CloneMarkdownFiles } from '../adapters/clone-files/markdown.js';
import { ProjectContextRepository } from '../modules/project-context/repository.js';
import { ProjectContextService } from '../modules/project-context/service.js';
import { EXCLUDED_DIRS } from '../modules/repo-intel/constants.js';
import { BriefRepository } from '../modules/brief/repository.js';
import { BriefService } from '../modules/brief/service.js';
import { classifyPath } from '../modules/smart-diff/domain.js';
import { SMART_DIFF_OPTIONS } from '../modules/smart-diff/constants.js';
import { PullsRepository } from '../modules/pulls/repository.js';
import { PullsService } from '../modules/pulls/service.js';
import { DrizzleTransactionRunner } from '../db/transaction-runner.js';

/**
 * DI container. One per app instance. Holds config, db, the JobRunner,
 * the SSE bus, and lazily-constructed adapters resolved through SecretsProvider.
 *
 * Tests construct a container with `overrides` to inject mock adapters; the
 * Services depend on these interfaces, not the concrete classes.
 */
export interface ContainerOverrides {
  secrets?: SecretsProvider;
  auth?: AuthProvider;
  github?: GitHubClient;
  git?: GitClient;
  codeIndex?: CodeIndex;
  embedder?: Embedder;
  /** Pre-built providers by id (skip key lookup). */
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>>;
  /** repo-intel facade (T1.1+) — tests inject mock RepoIntel implementations. */
  repoIntel?: RepoIntel;
  /** repo-intel T3 adapters — only the indexer pipeline reads these. */
  depgraph?: DepGraph;
  tokenizer?: Tokenizer;
}

export class Container {
  readonly config: AppConfig;
  readonly db: Db;
  readonly secrets: SecretsProvider;
  readonly auth: AuthProvider;
  readonly jobs: JobRunner;
  readonly runBus: RunBus;

  private _git?: GitClient;
  private _github?: GitHubClient;
  private _codeIndex?: CodeIndex;
  private _embedder?: Embedder;
  private llmCache = new Map<string, LLMProvider>();

  // Shared repositories for cross-cutting entities (agents, reviews/pulls,
  // runs). Constructed here, in the composition root, so consuming modules use
  // `container.agentsRepo` instead of reaching into another module's folder.
  private _agentsRepo?: AgentsRepository;
  private _reviewRepo?: ReviewRepository;
  private _repoIntel?: RepoIntel;
  private _depgraph?: DepGraph;
  private _tokenizer?: Tokenizer;
  private _skillsService?: SkillsService;
  private _conventionsService?: ConventionsService;
  private _intentService?: IntentService;
  private _smartDiffService?: SmartDiffService;
  private _blastService?: BlastService;
  private _projectContextService?: ProjectContextService;
  private _briefService?: BriefService;
  private _pullsService?: PullsService;
  private _priceBook?: PriceBook;

  constructor(config: AppConfig, db: Db, private overrides: ContainerOverrides = {}) {
    this.config = config;
    this.db = db;
    this.secrets = overrides.secrets ?? new LocalSecretsProvider(config.secretsPath);
    this.auth = overrides.auth ?? new LocalNoAuthProvider(db);
    this.runBus = runBus;
    this.jobs = new JobRunner(db);
  }

  get git(): GitClient {
    if (this.overrides.git) return this.overrides.git;
    this._git ??= new SimpleGitClient(this.config.cloneDir);
    return this._git;
  }

  get agentsRepo(): AgentsRepository {
    return (this._agentsRepo ??= new AgentsRepository(this.db));
  }

  get reviewRepo(): ReviewRepository {
    return (this._reviewRepo ??= new ReviewRepository(this.db));
  }

  get skillsService(): SkillsService {
    return (this._skillsService ??= new SkillsService(
      new SkillsRepository(this.db),
      new ZipArchiveReader(MAX_ARCHIVE_ENTRIES),
    ));
  }

  get conventionsService(): ConventionsService {
    return (this._conventionsService ??= new ConventionsService(
      new ConventionsRepository(this.db),
      {
        readFile: async (repo, path) => {
          try {
            return await this.git.readFile(repo, path);
          } catch {
            return null;
          }
        },
        currentHead: (repo) => this.git.currentHead(repo),
      },
      (repoId, n) => this.repoIntel.getConventionSamples(repoId, n),
      async (workspaceId) => {
        const choice = await resolveFeatureModel(this, workspaceId, 'conventions');
        return { provider: choice.provider, model: choice.model, llm: await this.llm(choice.provider) };
      },
    ));
  }

  get intentService(): IntentService {
    return (this._intentService ??= createIntentService({
      db: this.db,
      github: () => this.github(),
      pulls: this.reviewRepo,
      loadDiff: (workspaceId, pull, repo) => loadDiff(this, this.reviewRepo, workspaceId, pull, repo),
      resolveModel: async (workspaceId) => {
        const choice = await resolveFeatureModel(this, workspaceId, 'review_intent');
        return { provider: choice.provider, model: choice.model, llm: await this.llm(choice.provider) };
      },
      countTokens: (text) => this.tokenizer.count(text),
    }));
  }

  get pullsService(): PullsService {
    return (this._pullsService ??= new PullsService(
      new PullsRepository(this.db),
      new DrizzleTransactionRunner(this.db, (exec) => new PullsRepository(exec)),
      async (repo, number) => (await this.github()).getPullRequest(repo, number),
    ));
  }

  get smartDiffService(): SmartDiffService {
    return (this._smartDiffService ??= new SmartDiffService(new SmartDiffRepository(this.db)));
  }

  get blastService(): BlastService {
    return (this._blastService ??= new BlastService(
      new BlastRepository(this.db),
      {
        blast: (repoId, files, opts) => this.repoIntel.getBlastRadius(repoId, files, opts),
        fileRank: (repoId, paths) => this.repoIntel.getFileRank(repoId, paths),
        indexedSymbols: (repoId, paths) => this.repoIntel.getSymbolsInFiles(repoId, paths),
      },
      new GitHubFileHistory(() => this.github()),
      extractSymbols,
    ));
  }

  get projectContextService(): ProjectContextService {
    return (this._projectContextService ??= new ProjectContextService(
      new ProjectContextRepository(this.db),
      new CloneMarkdownFiles((repo) => this.git.clonePathFor(repo), EXCLUDED_DIRS),
      { count: (text) => this.tokenizer.count(text) },
      this.config.contextRoots,
    ));
  }

  get briefService(): BriefService {
    return (this._briefService ??= new BriefService(
      new BriefRepository(this.db),
      (workspaceId, prId) => this.pullsService.refreshDetail(workspaceId, prId),
      (workspaceId, prId) => this.intentService.get(workspaceId, prId),
      (workspaceId, prId, events, files) =>
        this.blastService.getBlastRadius(workspaceId, prId, events, files),
      (workspaceId, repoId) =>
        this.projectContextService.documentsForEnabledAgents(workspaceId, repoId),
      (path) => classifyPath(path, SMART_DIFF_OPTIONS.rules, SMART_DIFF_OPTIONS.fallbackRole),
      async (workspaceId) => {
        const choice = await resolveFeatureModel(this, workspaceId, 'risk_brief');
        return {
          provider: choice.provider,
          model: choice.model,
          connect: () => this.llm(choice.provider),
        };
      },
      (text) => this.tokenizer.count(text),
    ));
  }

  get codeIndex(): CodeIndex {
    if (this.overrides.codeIndex) return this.overrides.codeIndex;
    this._codeIndex ??= new RipgrepCodeIndex(this.git);
    return this._codeIndex;
  }

  /**
   * The repo-intel facade (T1.1). All higher-level features (reviews,
   * blast/onboarding migrations, phantom-gate) code against this interface.
   * Tests inject a mock via `ContainerOverrides.repoIntel`.
   */
  get repoIntel(): RepoIntel {
    if (this.overrides.repoIntel) return this.overrides.repoIntel;
    this._repoIntel ??= new RepoIntelService(this);
    return this._repoIntel;
  }

  /** Import-graph builder (dependency-cruiser). T3 indexer pipeline only. */
  get depgraph(): DepGraph {
    if (this.overrides.depgraph) return this.overrides.depgraph;
    this._depgraph ??= new DepCruiseGraph();
    return this._depgraph;
  }

  /** Token counter (js-tiktoken) for the repo-map budget search. */
  get tokenizer(): Tokenizer {
    if (this.overrides.tokenizer) return this.overrides.tokenizer;
    this._tokenizer ??= new TiktokenTokenizer();
    return this._tokenizer;
  }

  /**
   * Live OpenRouter pricing for cost attribution. The lister builds a bare
   * OpenRouter provider just for `/models` (no estimator needed) and degrades to
   * `[]` when no key is configured; the static `estimateCost` table is the
   * fallback for OpenAI/Anthropic and a cold/cold-failed cache.
   */
  get priceBook(): PriceBook {
    this._priceBook ??= new PriceBook(async () => {
      try {
        const key = await this.secrets.get('OPENROUTER_API_KEY');
        if (!key) return [];
        return await new OpenRouterProvider(key).listModels();
      } catch {
        return [];
      }
    }, estimateCost);
    return this._priceBook;
  }

  async github(): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    if (this._github) return this._github;
    const token = await this.secrets.get('GITHUB_TOKEN');
    if (!token) throw new ConfigError('GITHUB_TOKEN is not configured');
    this._github = new OctokitGitHubClient(token);
    return this._github;
  }

  /** Resolve an LLM provider by id; constructs from the secret key, cached. */
  async llm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    const cached = this.llmCache.get(id);
    if (cached) return cached;
    const provider = await this.buildLlm(id);
    this.llmCache.set(id, provider);
    return provider;
  }

  private async buildLlm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    if (id === 'openai') {
      const key = await this.secrets.get('OPENAI_API_KEY');
      if (!key) throw new ConfigError('OPENAI_API_KEY is not configured');
      return new OpenAIProvider(key);
    }
    if (id === 'openrouter') {
      // Single OpenRouter provider lives in reviewer-core (shared with the CI
      // runner); inject the PriceBook so cost attribution uses LIVE OpenRouter
      // prices (with the static table as a fallback) rather than a hardcoded one.
      const key = await this.secrets.get('OPENROUTER_API_KEY');
      if (!key) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return new OpenRouterProvider(key, {
        estimateCost: (model, tokensIn, tokensOut) =>
          this.priceBook.estimate(model, tokensIn, tokensOut),
      });
    }
    const key = await this.secrets.get('ANTHROPIC_API_KEY');
    if (!key) throw new ConfigError('ANTHROPIC_API_KEY is not configured');
    return new AnthropicProvider(key);
  }

  async embedder(): Promise<Embedder> {
    // Injected embedders (tests) always win. Otherwise embeddings are gated by
    // config: when disabled we throw BEFORE constructing the OpenAI client, so
    // the app makes ZERO OpenAI requests. All callers wrap this in try/catch and
    // degrade gracefully (memory/RAG simply returns no hits).
    if (this.overrides.embedder) return this.overrides.embedder;
    if (!this.config.embeddingsEnabled) {
      throw new ConfigError('Embeddings are disabled (set EMBEDDINGS_ENABLED=true to enable memory/RAG)');
    }
    if (this._embedder) return this._embedder;
    const openai = await this.llm('openai');
    this._embedder = new OpenAIEmbedder(openai);
    return this._embedder;
  }

  /**
   * Drop cached provider clients so the next resolve picks up changed secrets.
   * Call after persisting a new API key/PAT via SecretsProvider.set.
   */
  invalidateSecretCaches(): void {
    this.llmCache.clear();
    this._github = undefined;
    this._embedder = undefined;
  }
}
