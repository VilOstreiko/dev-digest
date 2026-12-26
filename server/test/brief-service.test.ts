import { describe, it, expect, vi, afterEach } from 'vitest';
import type {
  BlastRadiusResponse,
  LLMProvider,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { LlmTransportError } from '@devdigest/reviewer-core';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { ConfigError } from '../src/platform/errors.js';
import { BriefService } from '../src/modules/brief/service.js';
import type {
  BlastPort,
  BriefPull,
  BriefPullFile,
  BriefRepositoryPort,
  ChangedFiles,
  DocumentsPort,
  IntentPort,
  RefreshFilesPort,
  StoredBrief,
} from '../src/modules/brief/ports.js';

const ANSWER = {
  summary: 'Adds retries to the client',
  risks: [
    {
      kind: 'bug',
      title: 'Retry loop',
      explanation: 'May repeat a write',
      severity: 'high',
      file_refs: ['src/retry.ts:2'],
    },
  ],
  review_focus: [{ file: 'src/retry.ts', line: 2, reason: 'The retry count' }],
};

const PATCH = '@@ -1,2 +1,3 @@\n const a = 1;\n+const PATCH_ONLY_TEXT = 3;\n export {};';

const FILES: BriefPullFile[] = [{ path: 'src/retry.ts', additions: 1, deletions: 0, patch: PATCH }];

const BLAST: BlastRadiusResponse = {
  changed_symbols: [{ name: 'retry', file: 'src/retry.ts', kind: 'function' }],
  downstream: [],
  summary: 'BLAST_SUMMARY_TEXT',
  degraded: false,
  reason: null,
  index_status: 'full',
  indexed_sha: 'sha1',
  unindexed_symbols: [],
};

const INTENT = {
  summary: 'INTENT_SUMMARY_TEXT',
  in_scope: ['retry loop'],
  out_of_scope: ['logging'],
  stale: false,
};

class GatedLLM extends MockLLMProvider {
  public started: StructuredRequest<unknown>[] = [];
  public release!: () => void;
  private gate = new Promise<void>((resolve) => {
    this.release = resolve;
  });

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.started.push(req as StructuredRequest<unknown>);
    await this.gate;
    return super.completeStructured(req);
  }
}

const goodLlm = () => new MockLLMProvider('openai', { structured: ANSWER });

interface Options {
  pull?: Partial<BriefPull>;
  files?: BriefPullFile[];
  changed?: Partial<ChangedFiles>;
  stored?: StoredBrief;
  refresh?: RefreshFilesPort;
  intent?: IntentPort;
  blast?: BlastPort;
  documents?: DocumentsPort;
  llm?: LLMProvider;
  connect?: () => Promise<LLMProvider>;
  deadlineMs?: number;
}

function makeService(opts: Options = {}) {
  const pull: BriefPull = {
    id: 'pr-1',
    workspaceId: 'ws',
    repoId: 'repo',
    title: 'Add retries',
    body: 'DESCRIPTION_TEXT',
    headSha: 'sha1',
    ...opts.pull,
  };
  const rows = new Map<string, StoredBrief>();
  if (opts.stored) rows.set(pull.id, opts.stored);
  const repo: BriefRepositoryPort = {
    getPull: async () => ({ ...pull }),
    getChangedFiles: async () => {
      const files = opts.files ?? FILES;
      return {
        files,
        filesSha: pull.headSha,
        headSha: pull.headSha,
        filesCount: files.length,
        ...opts.changed,
      };
    },
    get: async (id) => rows.get(id),
    saveBrief: async (id, content, headSha, generatedAt) => {
      rows.set(id, { content, headSha, generatedAt, error: null });
    },
    saveError: async (id, error) => {
      const row = rows.get(id) ?? { content: null, headSha: null, generatedAt: null, error: null };
      rows.set(id, { ...row, error });
    },
  };
  const records: { message: string; data: Record<string, unknown> }[] = [];
  const events = {
    info: (message: string, data: Record<string, unknown>) => void records.push({ message, data }),
  };
  const llm = opts.llm ?? goodLlm();
  const service = new BriefService(
    repo,
    opts.refresh ?? (async () => undefined),
    opts.intent ?? (async () => INTENT),
    opts.blast ?? (async () => BLAST),
    opts.documents ??
      (async () => [{ path: 'specs/a.md', content: 'DOCUMENT_TEXT about retries' }]),
    () => 'core',
    async () => ({
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      connect: opts.connect ?? (async () => llm),
    }),
    (text) => Math.ceil(text.length / 4),
    opts.deadlineMs,
  );
  const start = () => service.start('ws', pull.id, events);
  const get = () => service.get('ws', pull.id);
  const settled = () =>
    vi.waitFor(async () => {
      expect(
        records.filter((r) => r.message === 'pr brief generation finished').length,
      ).toBeGreaterThan(0);
      expect((await get()).generating).toBe(false);
    });
  const finished = () => records.filter((r) => r.message === 'pr brief generation finished');
  return { service, pull, rows, records, finished, start, get, settled };
}

const previous = (): StoredBrief => ({
  content: {
    summary: 'Previous summary',
    risks: [],
    review_focus: [],
    intent: null,
    blast: null,
    missing: [],
  },
  headSha: 'sha1',
  generatedAt: new Date('2026-01-01T00:00:00.000Z'),
  error: null,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BriefService generation', () => {
  it('makes one model call for two requests and replaces the stored brief', async () => {
    const llm = new GatedLLM('openai', { structured: ANSWER });
    const { start, get, settled, finished, records } = makeService({
      llm,
      stored: previous(),
    });

    const first = await start();
    const second = await start();

    expect(first.generating).toBe(true);
    expect(second.generating).toBe(true);
    const running = await get();
    expect(running).toMatchObject({ generating: true, error: null });
    expect(running.brief?.summary).toBe('Previous summary');

    await vi.waitFor(() => expect(llm.started.length).toBeGreaterThan(0));
    llm.release();
    await settled();

    expect(llm.started).toHaveLength(1);
    expect(llm.started[0]!.maxRetries).toBe(0);
    expect(llm.started[0]!.avoidReasoning).toBe(true);
    const done = await get();
    expect(done.error).toBeNull();
    expect(done.brief).toMatchObject({
      summary: ANSWER.summary,
      risks: ANSWER.risks,
      review_focus: ANSWER.review_focus,
      intent: { summary: 'INTENT_SUMMARY_TEXT' },
      blast: { summary: 'BLAST_SUMMARY_TEXT' },
      missing: [],
      head_sha: 'sha1',
      stale: false,
    });

    const input = llm.started[0]!.messages.map((m) => m.content).join('\n');
    for (const fact of [
      'Add retries',
      'DESCRIPTION_TEXT',
      'INTENT_SUMMARY_TEXT',
      'BLAST_SUMMARY_TEXT',
      'DOCUMENT_TEXT',
      'src/retry.ts',
    ]) {
      expect(input).toContain(fact);
    }
    expect(input).not.toContain('PATCH_ONLY_TEXT');

    expect(finished()).toHaveLength(1);
    expect(finished()[0]!.data).toMatchObject({
      pr_id: 'pr-1',
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.001,
      attempts: 1,
      result: 'ready',
    });
    const log = JSON.stringify(records);
    for (const secret of [
      'DESCRIPTION_TEXT',
      'INTENT_SUMMARY_TEXT',
      'DOCUMENT_TEXT',
      'PATCH_ONLY_TEXT',
    ]) {
      expect(log).not.toContain(secret);
    }
  });

  it('drops unknown references, records them and keeps the rest', async () => {
    const llm = new MockLLMProvider('openai', {
      structured: {
        ...ANSWER,
        risks: [{ ...ANSWER.risks[0], file_refs: ['src/retry.ts:2', 'src/invented.ts:1'] }],
        review_focus: [
          ...ANSWER.review_focus,
          { file: 'src/retry.ts', line: 400, reason: 'invented line' },
        ],
      },
    });
    const { start, get, settled, records } = makeService({ llm });

    await start();
    await settled();

    const { brief } = await get();
    expect(brief?.risks[0]?.file_refs).toEqual(['src/retry.ts:2']);
    expect(brief?.review_focus).toEqual(ANSWER.review_focus);
    const dropped = records.filter((r) => r.message === 'pr brief references dropped');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]!.data).toEqual({
      pr_id: 'pr-1',
      references: ['src/invented.ts:1', 'src/retry.ts:400'],
    });
  });

  it('marks a brief stale when the head moves during the generation', async () => {
    const llm = new GatedLLM('openai', { structured: ANSWER });
    const { pull, start, get, settled } = makeService({ llm });

    await start();
    await vi.waitFor(() => expect(llm.started.length).toBeGreaterThan(0));
    pull.headSha = 'sha2';
    llm.release();
    await settled();

    expect((await get()).brief).toMatchObject({ head_sha: 'sha1', stale: true });
  });
});

const unreachable: RefreshFilesPort = async () => {
  throw new Error('GITHUB_RESPONSE_TEXT');
};

const emptyAnswerLlm = () =>
  new MockLLMProvider('openai', {
    structured: { summary: 'Still a brief', risks: [], review_focus: [] },
  });

const filesEntry = (reason: 'missing' | 'outdated' | 'incomplete') => ({
  kind: 'files',
  path: null,
  reason,
});

describe('BriefService changed files', () => {
  it('loads the files first and builds the brief from the loaded ones and their commit', async () => {
    const fresh: BriefPullFile = {
      path: 'src/backoff.ts',
      additions: 2,
      deletions: 0,
      patch: '@@ -0,0 +1,2 @@\n+export const delay = 1;\n+export const max = 2;',
    };
    const changed: Partial<ChangedFiles> = { files: FILES, filesSha: 'sha1' };
    const given: BriefPullFile[][] = [];
    const llm = new GatedLLM('openai', { structured: ANSWER });
    const harness = makeService({
      llm,
      changed,
      refresh: async () => {
        harness.pull.headSha = 'sha2';
        Object.assign(changed, { files: [fresh], filesSha: 'sha2' });
      },
      blast: async (_ws, _pr, _events, files) => {
        given.push(files);
        return BLAST;
      },
    });

    await harness.start();
    await vi.waitFor(() => expect(llm.started.length).toBeGreaterThan(0));
    llm.release();
    await harness.settled();

    expect(given).toEqual([[fresh]]);
    expect(llm.started[0]!.messages.map((m) => m.content).join('\n')).toContain('src/backoff.ts');
    const { brief } = await harness.get();
    expect(brief).toMatchObject({ head_sha: 'sha2', stale: false, missing: [] });
  });

  it.each<[string, Partial<ChangedFiles>, string | null, boolean, object[]]>([
    ['of the head commit', {}, 'sha1', false, []],
    ['of an older commit', { filesSha: 'sha0' }, 'sha0', true, [filesEntry('outdated')]],
    ['of an unknown commit', { filesSha: null }, null, true, [filesEntry('outdated')]],
    ['absent', { files: [], filesCount: 0 }, null, true, [filesEntry('missing')]],
  ])(
    'continues when the load fails and the stored files are %s',
    async (_name, changed, headSha, stale, missing) => {
      const { start, get, settled, records } = makeService({
        changed,
        refresh: unreachable,
        llm: emptyAnswerLlm(),
      });

      await start();
      await settled();

      const { brief, error } = await get();
      expect(error).toBeNull();
      expect(brief).toMatchObject({ summary: 'Still a brief', head_sha: headSha, stale, missing });
      const notLoaded = records.filter((r) => r.message === 'pr brief files not loaded');
      expect(notLoaded.map((r) => r.data)).toEqual([{ pr_id: 'pr-1', error_name: 'Error' }]);
      expect(JSON.stringify(records)).not.toContain('GITHUB_RESPONSE_TEXT');
      expect(JSON.stringify(records)).not.toContain('DESCRIPTION_TEXT');
    },
  );

  it('names the changed files as incomplete when only 100 of 250 are loaded', async () => {
    const files = Array.from({ length: 100 }, (_, i) => ({
      path: `src/file-${i}.ts`,
      additions: 1,
      deletions: 0,
      patch: null,
    }));
    const { start, get, settled } = makeService({
      files,
      changed: { filesCount: 250 },
      llm: emptyAnswerLlm(),
    });

    await start();
    await settled();

    expect((await get()).brief).toMatchObject({
      head_sha: 'sha1',
      stale: false,
      missing: [filesEntry('incomplete')],
    });
  });

  it('gives up on a load after 20 s and calls the model with the stored files', async () => {
    vi.useFakeTimers();
    const llm = new GatedLLM('openai', { structured: ANSWER });
    const { start, get } = makeService({ llm, refresh: () => new Promise<never>(() => {}) });

    await start();
    await vi.advanceTimersByTimeAsync(19_999);
    expect(llm.started).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(llm.started).toHaveLength(1);
    expect(llm.started[0]!.messages.map((m) => m.content).join('\n')).toContain('src/retry.ts');
    llm.release();
    await vi.advanceTimersByTimeAsync(0);

    const result = await get();
    expect(result).toMatchObject({ generating: false, error: null });
    expect(result.brief).toMatchObject({ summary: ANSWER.summary, head_sha: 'sha1' });
  });

  it('does not report a missing GitHub token as a missing model key', async () => {
    const { start, get, settled, finished } = makeService({
      refresh: async () => {
        throw new ConfigError('GITHUB_TOKEN is not configured');
      },
    });

    await start();
    await settled();

    const { brief, error } = await get();
    expect(error).toBeNull();
    expect(brief?.summary).toBe(ANSWER.summary);
    expect(finished()[0]!.data).toMatchObject({ result: 'ready' });
  });
});

describe('BriefService with unavailable inputs', () => {
  const failing = async () => {
    throw new Error('unavailable');
  };

  it.each<[string, Options, object[]]>([
    [
      'no derived intent and an unindexed repository',
      {
        intent: async () => null,
        blast: async () => ({
          ...BLAST,
          degraded: true,
          reason: 'no_data',
          index_status: 'none',
        }),
      },
      [
        { kind: 'intent', path: null, reason: 'missing' },
        { kind: 'blast', path: null, reason: 'missing' },
      ],
    ],
    [
      'intent, blast and documents that throw',
      { intent: failing, blast: failing, documents: failing },
      [
        { kind: 'intent', path: null, reason: 'missing' },
        { kind: 'blast', path: null, reason: 'missing' },
        { kind: 'document', path: null, reason: 'missing' },
      ],
    ],
    [
      'an outdated intent and a partial index',
      {
        intent: async () => ({ ...INTENT, stale: true }),
        blast: async () => ({
          ...BLAST,
          degraded: true,
          reason: 'index_partial',
          index_status: 'partial',
        }),
      },
      [
        { kind: 'intent', path: null, reason: 'outdated' },
        { kind: 'blast', path: null, reason: 'incomplete' },
      ],
    ],
    [
      'an empty description and no files',
      {
        pull: { body: '  ' },
        files: [],
        refresh: async () => {
          throw new Error('unavailable');
        },
      },
      [
        { kind: 'description', path: null, reason: 'missing' },
        { kind: 'files', path: null, reason: 'missing' },
      ],
    ],
    [
      'documents that cannot be read or are too long',
      {
        documents: async () => [
          { path: 'specs/gone.md', reason: 'missing' },
          { path: 'specs/broken.md', reason: 'unreadable' },
          { path: 'specs/big.md', reason: 'too_large' },
          { path: 'specs/remote.md', reason: 'not_cloned' },
          { path: 'specs/long.md', content: 'word '.repeat(3000) },
        ],
      },
      [
        { kind: 'document', path: 'specs/gone.md', reason: 'missing' },
        { kind: 'document', path: 'specs/broken.md', reason: 'unreadable' },
        { kind: 'document', path: 'specs/big.md', reason: 'too_large' },
        { kind: 'document', path: 'specs/remote.md', reason: 'not_cloned' },
        { kind: 'document', path: 'specs/long.md', reason: 'shortened' },
      ],
    ],
  ])('continues and names what was affected: %s', async (_name, options, missing) => {
    const { start, get, settled } = makeService({
      ...options,
      llm: new MockLLMProvider('openai', {
        structured: { summary: 'Still a brief', risks: [], review_focus: [] },
      }),
    });

    await start();
    await settled();

    const { brief, error } = await get();
    expect(error).toBeNull();
    expect(brief?.summary).toBe('Still a brief');
    expect(brief?.missing).toEqual(missing);
  });
});

describe('BriefService failures', () => {
  it.each<[string, () => Options, { code: string; key: string | null }]>([
    [
      'an answer outside the contract',
      () => ({ llm: new MockLLMProvider('openai', { structured: { summary: '' } }) }),
      { code: 'invalid_answer', key: null },
    ],
    [
      'a missing API key',
      () => ({
        connect: async () => {
          throw new ConfigError('OPENROUTER_API_KEY is not configured');
        },
      }),
      { code: 'missing_api_key', key: 'OPENROUTER_API_KEY' },
    ],
    [
      'a rate limit',
      () => ({ llm: failingLlm(new LlmTransportError('rate_limited', 'slow down')) }),
      { code: 'rate_limited', key: null },
    ],
    [
      'a provider error',
      () => ({ llm: failingLlm(new LlmTransportError('server_error', 'boom')) }),
      { code: 'provider_error', key: null },
    ],
  ])('records %s and keeps the previous brief', async (_name, options, expected) => {
    const { start, get, settled, finished, records } = makeService({
      ...options(),
      stored: previous(),
    });

    await start();
    await settled();

    const result = await get();
    expect(result.error).toEqual(expected);
    expect(result.brief?.summary).toBe('Previous summary');
    expect(finished()).toHaveLength(1);
    expect(finished()[0]!.data).toMatchObject({
      pr_id: 'pr-1',
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      result: expected.code,
    });
    expect(JSON.stringify(records)).not.toContain('DESCRIPTION_TEXT');
    expect(JSON.stringify(records)).not.toContain('DOCUMENT_TEXT');
  });

  it('keeps the text a provider error quotes from the response out of the log and the response', async () => {
    const quoted = new LlmTransportError(
      'network',
      'Unexpected token in JSON: "QUOTED_RESPONSE_BODY" is not valid JSON',
      { cause: new SyntaxError('"QUOTED_RESPONSE_BODY" is not valid JSON') },
    );
    const { start, get, settled, finished, records } = makeService({ llm: failingLlm(quoted) });

    await start();
    await settled();

    expect(finished()[0]!.data).toMatchObject({ result: 'provider_error' });
    expect(JSON.stringify(records)).not.toContain('QUOTED_RESPONSE_BODY');
    expect(JSON.stringify(await get())).not.toContain('QUOTED_RESPONSE_BODY');
  });

  it('asks a model with an invalid answer only once and clears the reason on the next generation', async () => {
    let answer: unknown = { nonsense: true };
    const calls: unknown[] = [];
    const llm = new MockLLMProvider('openai');
    llm.completeStructured = async <T>(req: StructuredRequest<T>) => {
      calls.push(req);
      return new MockLLMProvider('openai', { structured: answer }).completeStructured(req);
    };
    const { start, get, settled, finished } = makeService({ llm });

    await start();
    await settled();
    expect((await get()).error).toEqual({ code: 'invalid_answer', key: null });
    expect(calls).toHaveLength(1);

    answer = ANSWER;
    expect((await start()).generating).toBe(true);
    await vi.waitFor(() => expect(finished()).toHaveLength(2));
    await vi.waitFor(async () => expect((await get()).generating).toBe(false));

    const retried = await get();
    expect(retried.error).toBeNull();
    expect(retried.brief?.summary).toBe(ANSWER.summary);
  });

  it.each<[string, (hang: () => Promise<never>) => Options]>([
    ['the model call', (hang) => ({ llm: Object.assign(goodLlm(), { completeStructured: hang }) })],
    ['collecting the facts', (hang) => ({ blast: hang })],
    [
      'loading the files and then the model call',
      (hang) => ({
        refresh: hang,
        llm: Object.assign(goodLlm(), { completeStructured: hang }),
      }),
    ],
  ])('ends within 120 s when %s hangs', async (_name, options) => {
    vi.useFakeTimers();
    const hang = () => new Promise<never>(() => {});
    const { start, get, finished } = makeService({ ...options(hang), stored: previous() });

    await start();
    await vi.advanceTimersByTimeAsync(120_000);

    const result = await get();
    expect(result.generating).toBe(false);
    expect(result.error).toEqual({ code: 'timeout', key: null });
    expect(result.brief?.summary).toBe('Previous summary');
    expect(finished()).toHaveLength(1);
    expect(finished()[0]!.data).toMatchObject({ result: 'timeout' });
  });
});

function failingLlm(error: Error): LLMProvider {
  const llm = new MockLLMProvider('openai');
  llm.completeStructured = async () => {
    throw error;
  };
  return llm;
}
