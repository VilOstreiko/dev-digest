import type {
  AttachedDocument,
  ContextDocument,
  ContextDocumentStatus,
  InheritedDocument,
} from "@devdigest/shared";

export const MAX_DOCUMENT_BYTES = 102_400;
export const WARNING_TOKENS = 20_000;

export interface ContextRow {
  path: string;
  type: string | null;
  tokens: number;
  status: ContextDocumentStatus;
  attached: boolean;
  inheritedFrom?: string[];
}

function ownRow(path: string, saved?: AttachedDocument, document?: ContextDocument): ContextRow {
  if (saved) {
    const { type, tokens, status } = saved;
    return { path, type, tokens, status, attached: true };
  }
  if (!document) return { path, type: null, tokens: 0, status: "missing", attached: true };
  return { ...documentRow(document), attached: true };
}

function documentRow({ path, type, tokens, size }: ContextDocument): ContextRow {
  const status = size > MAX_DOCUMENT_BYTES ? "too_large" : "ok";
  return { path, type, tokens, status, attached: false };
}

function inheritedRow({ path, type, tokens, status, skills }: InheritedDocument): ContextRow {
  return { path, type, tokens, status, attached: false, inheritedFrom: skills.map((k) => k.name) };
}

export function buildRows(
  documents: readonly ContextDocument[],
  saved: readonly AttachedDocument[],
  paths: readonly string[],
  inherited: readonly InheritedDocument[] = [],
): ContextRow[] {
  const documentByPath = new Map(documents.map((d) => [d.path, d]));
  const savedByPath = new Map(saved.map((d) => [d.path, d]));
  const own = paths.map((p) => ownRow(p, savedByPath.get(p), documentByPath.get(p)));

  const others = new Map(documents.map((d) => [d.path, documentRow(d)]));
  for (const d of inherited) others.set(d.path, inheritedRow(d));
  for (const p of paths) others.delete(p);

  return [...own, ...[...others.values()].sort((a, b) => a.path.localeCompare(b.path))];
}

export function filterRows(rows: readonly ContextRow[], query: string): ContextRow[] {
  const needle = query.toLowerCase();
  return rows.filter((r) => r.path.toLowerCase().includes(needle));
}

export function togglePath(paths: readonly string[], path: string): string[] {
  return paths.includes(path) ? paths.filter((p) => p !== path) : [...paths, path];
}

export function totalTokens(rows: readonly ContextRow[]): number {
  return rows
    .filter((r) => (r.attached || r.inheritedFrom) && r.status === "ok")
    .reduce((sum, r) => sum + r.tokens, 0);
}

export function isOverWarning(tokens: number): boolean {
  return tokens > WARNING_TOKENS;
}
