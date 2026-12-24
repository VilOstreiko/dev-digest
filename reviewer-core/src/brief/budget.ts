import type { BlastRadius, BriefInput, ChatMessage } from '@devdigest/shared';
import { toJsonSchema } from '../llm/structured.js';
import {
  BriefAnswer,
  BRIEF_SCHEMA_NAME,
  buildBriefMessages,
  type BriefPromptDocument,
  type BriefPromptFile,
  type BriefPromptInput,
} from './brief-prompt.js';

export const BRIEF_SCHEMA_TEXT = JSON.stringify(toJsonSchema(BriefAnswer, BRIEF_SCHEMA_NAME));

export type CountTokens = (text: string) => number;

export interface DocumentTokenLimits {
  perDocument: number;
  total: number;
}

export interface SelectedDocuments {
  documents: BriefPromptDocument[];
  changes: BriefInput[];
}

export interface FittedBriefInput {
  input: BriefPromptInput;
  messages: ChatMessage[];
  tokens: number;
  changes: BriefInput[];
}

export function truncateToTokens(text: string, max: number, count: CountTokens): string {
  if (max <= 0) return '';
  let fits = 0;
  let probe = Math.min(text.length, max);
  while (count(text.slice(0, probe)) <= max) {
    if (probe === text.length) return text;
    fits = probe;
    probe = Math.min(text.length, probe * 2);
  }
  let tooLong = probe;
  while (tooLong - fits > 1) {
    const middle = Math.floor((fits + tooLong) / 2);
    if (count(text.slice(0, middle)) <= max) fits = middle;
    else tooLong = middle;
  }
  const last = text.charCodeAt(fits - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? fits - 1 : fits);
}

export function selectDocuments(
  docs: BriefPromptDocument[],
  { perDocument, total }: DocumentTokenLimits,
  count: CountTokens,
): SelectedDocuments {
  const documents: BriefPromptDocument[] = [];
  const changes: BriefInput[] = [];
  let used = 0;
  let full = false;
  for (const doc of docs) {
    const allowed = Math.min(perDocument, total - used);
    const text: string = full ? '' : truncateToTokens(doc.text, allowed, count);
    if (full || (text === '' && doc.text !== '')) {
      full = true;
      changes.push({ kind: 'document', path: doc.path, reason: 'left_out' });
      continue;
    }
    used += count(text);
    full = used >= total || (allowed < perDocument && text.length < doc.text.length);
    documents.push({ path: doc.path, text });
    if (text.length < doc.text.length) {
      changes.push({ kind: 'document', path: doc.path, reason: 'shortened' });
    }
  }
  return { documents, changes };
}

function countMessages(messages: ChatMessage[], count: CountTokens): number {
  return messages.reduce((sum, m) => sum + count(m.content), 0);
}

function dropCallers(blast: BlastRadius, amount: number): BlastRadius {
  let left = amount;
  const downstream = [...blast.downstream];
  for (let i = downstream.length - 1; i >= 0 && left > 0; i--) {
    const impact = downstream[i]!;
    const removed = Math.min(left, impact.callers.length);
    left -= removed;
    downstream[i] = { ...impact, callers: impact.callers.slice(0, impact.callers.length - removed) };
  }
  return { ...blast, downstream };
}

function dropImpacts(blast: BlastRadius, amount: number): BlastRadius {
  const fromDownstream = Math.min(amount, blast.downstream.length);
  return {
    ...blast,
    downstream: blast.downstream.slice(0, blast.downstream.length - fromDownstream),
    changed_symbols: blast.changed_symbols.slice(
      0,
      Math.max(0, blast.changed_symbols.length - (amount - fromDownstream)),
    ),
  };
}

function withoutFiles(files: BriefPromptFile[], order: BriefPromptFile[], amount: number) {
  const dropped = new Set(order.slice(0, amount));
  return files.filter((f) => !dropped.has(f));
}

export function fitBriefInput(
  input: BriefPromptInput,
  maxTokens: number,
  count: CountTokens,
): FittedBriefInput {
  const changes: BriefInput[] = [];
  const schemaTokens = count(BRIEF_SCHEMA_TEXT);
  const measure = (next: ChatMessage[]) => schemaTokens + countMessages(next, count);
  let current = input;
  let messages = buildBriefMessages(current);
  let tokens = measure(messages);

  const fits = () => tokens <= maxTokens;
  const apply = (next: BriefPromptInput) => {
    current = next;
    messages = buildBriefMessages(current);
    tokens = measure(messages);
  };
  const report = (change: BriefInput) => {
    const known = changes.some(
      (c) => c.kind === change.kind && c.path === change.path && c.reason === change.reason,
    );
    if (!known) changes.push(change);
  };
  const cut = (available: number, at: (amount: number) => BriefPromptInput): number => {
    if (fits() || available === 0) return 0;
    let low = 1;
    let high = available;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (measure(buildBriefMessages(at(middle))) <= maxTokens) high = middle;
      else low = middle + 1;
    }
    apply(at(low));
    return low;
  };

  const { documents } = current;
  const droppedDocuments = cut(documents.length, (amount) => ({
    ...current,
    documents: documents.slice(0, documents.length - amount),
  }));
  for (const doc of documents.slice(documents.length - droppedDocuments)) {
    report({ kind: 'document', path: doc.path, reason: 'left_out' });
  }

  const blast = current.blast;
  if (blast) {
    const callers = blast.downstream.reduce((sum, d) => sum + d.callers.length, 0);
    const dropped = cut(callers, (amount) => ({ ...current, blast: dropCallers(blast, amount) }));
    if (dropped > 0) report({ kind: 'blast', path: null, reason: 'shortened' });
  }

  const cutFiles = (order: BriefPromptFile[]) => {
    const { files } = current;
    const dropped = cut(order.length, (amount) => ({
      ...current,
      files: withoutFiles(files, order, amount),
    }));
    if (dropped > 0) report({ kind: 'files', path: null, reason: 'shortened' });
  };

  cutFiles(current.files.filter((f) => f.role === 'boilerplate' || f.role === 'docs').reverse());

  const description = current.description;
  if (!fits() && description?.trim()) {
    apply({ ...current, description: null });
    let kept = '';
    let room = maxTokens - tokens;
    while (room > 0) {
      const text = truncateToTokens(description, room, count);
      if (!text.trim()) break;
      const next = { ...current, description: text };
      const over = measure(buildBriefMessages(next)) - maxTokens;
      if (over <= 0) {
        kept = text;
        apply(next);
        break;
      }
      room -= over;
    }
    report({ kind: 'description', path: null, reason: kept ? 'shortened' : 'left_out' });
  }

  cutFiles(
    current.files
      .filter((f) => f.role !== 'boilerplate' && f.role !== 'docs')
      .reverse()
      .sort((a, b) => a.additions + a.deletions - (b.additions + b.deletions)),
  );

  const rest = current.blast;
  if (rest) {
    const impacts = rest.downstream.length + rest.changed_symbols.length;
    const dropped = cut(impacts, (amount) => ({ ...current, blast: dropImpacts(rest, amount) }));
    if (dropped > 0) report({ kind: 'blast', path: null, reason: 'shortened' });
  }

  return { input: current, messages, tokens, changes };
}
