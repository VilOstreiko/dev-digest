import { describe, expect, it } from 'vitest';
import {
  BRIEF_SCHEMA_TEXT,
  buildBriefMessages,
  fitBriefInput,
  selectDocuments,
  truncateToTokens,
  type BriefPromptFile,
  type BriefPromptInput,
  type FittedBriefInput,
} from '../src/index.js';

const chars = (text: string) => text.length;
const limits = { perDocument: 1500, total: 5000 };
const doc = (path: string, size: number) => ({ path, text: 'x'.repeat(size) });

const file = (
  path: string,
  role: BriefPromptFile['role'],
  additions: number,
): BriefPromptFile => ({ path, role, additions, deletions: 0, ranges: [{ start: 1, end: 9 }] });

describe('selectDocuments', () => {
  it('keeps at most the first 1,500 tokens of one document', () => {
    const text = `${'a'.repeat(1500)}${'b'.repeat(500)}`;

    const selected = selectDocuments([{ path: 'long.md', text }], limits, chars);

    expect(selected.documents).toEqual([{ path: 'long.md', text: 'a'.repeat(1500) }]);
    expect(selected.changes).toEqual([{ kind: 'document', path: 'long.md', reason: 'shortened' }]);
    expect(truncateToTokens('short', 1500, chars)).toBe('short');
  });

  it('stops at 5,000 tokens in total and names what was shortened or left out', () => {
    const docs = ['1.md', '2.md', '3.md', '4.md', '5.md'].map((p) => doc(p, 1500));

    const selected = selectDocuments(docs, limits, chars);

    expect(selected.documents.map((d) => [d.path, d.text.length])).toEqual([
      ['1.md', 1500],
      ['2.md', 1500],
      ['3.md', 1500],
      ['4.md', 500],
    ]);
    expect(selected.changes).toEqual([
      { kind: 'document', path: '4.md', reason: 'shortened' },
      { kind: 'document', path: '5.md', reason: 'left_out' },
    ]);
  });
});

describe('fitBriefInput', () => {
  const callers = (symbol: string) => ({
    symbol,
    callers: [1, 2, 3].map((line) => ({ name: `${symbol}User${line}`, file: 'src/use.ts', line })),
    endpoints_affected: [],
    crons_affected: [],
  });

  const documents = [doc('d1.md', 300), doc('d2.md', 300), doc('d3.md', 300)];
  const description = 'why '.repeat(200);
  const input: BriefPromptInput = {
    title: 'Add retry',
    description,
    intent: { summary: 'retry calls', in_scope: ['retry'], out_of_scope: [] },
    blast: {
      summary: 'two symbols',
      changed_symbols: [{ name: 'alpha', kind: 'function', file: 'src/big.ts' }],
      downstream: [callers('alpha'), callers('beta')],
    },
    files: [
      file('src/mid.ts', 'core', 50),
      file('docs/readme.md', 'docs', 900),
      file('src/big.ts', 'core', 500),
      file('pnpm-lock.yaml', 'boilerplate', 800),
      file('src/small.ts', 'wiring', 2),
    ],
    documents,
  };

  const measure = (fitted: FittedBriefInput) =>
    fitted.messages.reduce((sum, m) => sum + m.content.length, chars(BRIEF_SCHEMA_TEXT));

  const full = fitBriefInput(input, Number.MAX_SAFE_INTEGER, chars);

  it('cuts nothing when the input already fits', () => {
    expect(full.input).toEqual(input);
    expect(full.changes).toEqual([]);
    expect(full.messages).toEqual(buildBriefMessages(input));
    expect(fitBriefInput(input, full.tokens, chars).changes).toEqual([]);
  });

  it('cuts the last document first when the messages fit the limit but the schema does not', () => {
    const limit = full.tokens - 1;
    const messagesAlone = full.messages.reduce((sum, m) => sum + chars(m.content), 0);
    expect(messagesAlone).toBeLessThanOrEqual(limit);

    const fitted = fitBriefInput(input, limit, chars);

    expect(fitted.input).toEqual({ ...input, documents: documents.slice(0, 2) });
    expect(fitted.changes).toEqual([{ kind: 'document', path: 'd3.md', reason: 'left_out' }]);
    expect(measure(fitted)).toBeLessThanOrEqual(limit);
  });

  it('starts each cut only after the previous one is used up, and reports it', () => {
    const floor = fitBriefInput(input, 0, chars);
    const bySize = ['src/small.ts', 'src/mid.ts', 'src/big.ts'];
    const limit = [3, 6, 2, description.length, 3];
    const deepestSeen = new Set<number>();
    let brokenBudgets = 0;

    for (let budget = full.tokens - 1; budget >= floor.tokens; budget -= 10) {
      const fitted = fitBriefInput(input, budget, chars);
      const left = fitted.input;
      const paths = left.files.map((f) => f.path);
      const core = bySize.filter((p) => paths.includes(p));
      const cut = [
        3 - left.documents.length,
        6 - left.blast!.downstream.reduce((sum, d) => sum + d.callers.length, 0),
        2 - (paths.length - core.length),
        description.length - (left.description?.length ?? 0),
        3 - core.length,
      ];
      if (fitted.tokens > budget || fitted.tokens !== measure(fitted)) brokenBudgets++;

      const deepest = cut.reduce((last, n, i) => (n > 0 ? i : last), -1);
      deepestSeen.add(deepest);
      expect(cut.slice(0, deepest)).toEqual(limit.slice(0, deepest));
      expect(left.documents).toEqual(documents.slice(0, left.documents.length));
      expect(core).toEqual(bySize.slice(cut[4]!));
      expect(left.intent).toEqual(input.intent);

      const expected = [
        ...documents.slice(left.documents.length).map((d) => `document ${d.path} left_out`),
        ...(cut[1]! > 0 ? ['blast null shortened'] : []),
        ...(cut[2]! > 0 || cut[4]! > 0 ? ['files null shortened'] : []),
        ...(cut[3]! > 0
          ? [`description null ${left.description ? 'shortened' : 'left_out'}`]
          : []),
      ];
      expect(fitted.changes.map((c) => `${c.kind} ${c.path} ${c.reason}`).sort()).toEqual(
        expected.sort(),
      );
    }

    expect(brokenBudgets).toBe(0);
    expect([...deepestSeen].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('keeps a very large pull request within 12,000 tokens, instructions included', () => {
    const approx = (text: string) => Math.ceil(text.length / 4);
    const symbols = Array.from({ length: 500 }, (_, i) => `symbol${i}`);
    const huge: BriefPromptInput = {
      ...input,
      description: 'why '.repeat(20_000),
      blast: {
        summary: 'many symbols',
        changed_symbols: symbols.map((name) => ({ name, kind: 'function', file: 'src/a.ts' })),
        downstream: symbols.map((name) => ({
          ...callers(name),
          endpoints_affected: [`GET /${name}`],
          crons_affected: [`${name}-job`],
        })),
      },
      files: Array.from({ length: 3000 }, (_, i) => file(`src/dir/file${i}.ts`, 'core', i)),
      documents: selectDocuments(
        ['1.md', '2.md', '3.md', '4.md'].map((p) => doc(p, 8000)),
        limits,
        approx,
      ).documents,
    };

    const fitted = fitBriefInput(huge, 12_000, approx);

    const total = fitted.messages.reduce(
      (sum, m) => sum + approx(m.content),
      approx(BRIEF_SCHEMA_TEXT),
    );
    expect(total).toBeLessThanOrEqual(12_000);
    expect(fitted.tokens).toBe(total);
    expect(fitted.changes.map((c) => c.kind)).toEqual(
      expect.arrayContaining(['document', 'blast', 'description', 'files']),
    );
  });
});
