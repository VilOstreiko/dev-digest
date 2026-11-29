import { z } from 'zod';
import type { ChatMessage } from '@devdigest/shared';
import { MAX_EVIDENCE_PER_RULE, MAX_RULES_PER_SCAN, MAX_SNIPPET_CHARS } from './constants.js';

export const EXTRACTION_SCHEMA_NAME = 'ConventionExtraction';

export const ConventionExtraction = z.object({
  conventions: z
    .array(
      z.object({
        rule: z.string().min(1).max(500),
        confidence: z.number().min(0).max(1),
        evidence: z
          .array(
            z.object({
              path: z.string().min(1),
              snippet: z.string().min(1).max(MAX_SNIPPET_CHARS),
            }),
          )
          .min(1)
          .max(MAX_EVIDENCE_PER_RULE * 2),
      }),
    )
    .max(MAX_RULES_PER_SCAN * 2),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;

export interface PromptFile {
  path: string;
  content: string;
}

const SYSTEM_PROMPT = [
  'You extract the house coding conventions of a repository from the files you are given.',
  'A convention is a concrete, checkable rule the code consistently follows (naming, error handling, module structure, imports, async style, typing, testing).',
  'Skip generic best practices that are not visible in these files.',
  'Rules:',
  `- Return at most ${MAX_RULES_PER_SCAN} conventions, each written as one imperative sentence.`,
  '- Each convention appears ONCE. If several files show the same rule, return one entry and put every proof in its `evidence` array.',
  `- Give 1 to ${MAX_EVIDENCE_PER_RULE} evidence items. Each has a \`path\` exactly as given below and a \`snippet\` copied verbatim from that file (1-8 consecutive lines). Never invent or paraphrase code.`,
  '- `confidence` (0..1) reflects how consistently the files follow the rule.',
  '- Do not repeat a rule from the "Already known" list, even reworded.',
].join('\n');

export function buildExtractionMessages(
  repoName: string,
  configs: PromptFile[],
  samples: PromptFile[],
  knownRules: string[],
): ChatMessage[] {
  const section = (title: string, files: PromptFile[]) =>
    files.length === 0
      ? `## ${title}\n(none)`
      : `## ${title}\n` +
        files.map((f) => `### ${f.path}\n\`\`\`\n${f.content}\n\`\`\``).join('\n\n');
  const known =
    knownRules.length === 0 ? '(none)' : knownRules.map((r) => `- ${r}`).join('\n');
  const user = [
    `Repository: ${repoName}`,
    section('Config files', configs),
    section('Sample source files', samples),
    `## Already known\n${known}`,
  ].join('\n\n');
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}
