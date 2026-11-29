import { SkillType } from '@devdigest/shared';
import type { SkillType as SkillTypeT } from '@devdigest/shared';
import { ValidationError } from '../../platform/errors.js';

export interface ParsedSkillDoc {
  name: string;
  description: string;
  type: SkillTypeT;
  body: string;
  warnings: string[];
}

export interface SkillContent {
  name: string;
  description: string;
  type: SkillTypeT;
  body: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const EXECUTABLE_KEYS = ['allowed-tools', 'tools', 'hooks', 'command', 'commands', 'scripts'];
const EXECUTABLE_EXT = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|exe|bin)$/i;

export function slugifySkillName(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/\.(md|markdown|zip)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'imported-skill';
}

function unquote(v: string): string {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

export function parseFrontmatter(text: string): { meta: Record<string, string>; body: string } {
  const m = FRONTMATTER.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  const lines = m[1]!.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    i += 1;
    if (!kv) continue;
    const key = kv[1]!.toLowerCase();
    let value = kv[2]!;
    if (value === '|' || value === '>' || value === '|-' || value === '>-' || value === '') {
      const block: string[] = [];
      while (i < lines.length && /^(\s+|$)/.test(lines[i]!) && !/^[A-Za-z0-9_-]+:/.test(lines[i]!)) {
        block.push(lines[i]!.trim());
        i += 1;
      }
      value = block.join(value.startsWith('|') ? '\n' : ' ').trim();
    }
    meta[key] = unquote(value);
  }
  return { meta, body: text.slice(m[0].length) };
}

export function parseSkillMarkdown(text: string, fallbackName: string): ParsedSkillDoc {
  const warnings: string[] = [];
  const { meta, body } = parseFrontmatter(text.replace(/^﻿/, ''));
  const name = slugifySkillName(meta.name ?? fallbackName);
  let description = (meta.description ?? '').trim();
  if (!description) {
    const firstPara = body
      .split(/\r?\n\r?\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith('#'));
    description = (firstPara ?? '').replace(/\s+/g, ' ').slice(0, 300);
    warnings.push('No description in frontmatter; derived one from the body. Rewrite it as a directive.');
  }
  const typeParse = SkillType.safeParse((meta.type ?? '').toLowerCase());
  const type: SkillTypeT = typeParse.success ? typeParse.data : 'custom';
  for (const key of EXECUTABLE_KEYS) {
    if (meta[key] !== undefined) warnings.push(`Frontmatter field "${key}" was dropped: skills are text only.`);
  }
  const trimmedBody = body.trim();
  if (!trimmedBody) throw new ValidationError('The skill file has no body');
  return { name, description: description.slice(0, 500), type, body: trimmedBody, warnings };
}

export function pickSkillEntry(paths: string[]): string | undefined {
  const md = paths.filter((p) => /\.(md|markdown)$/i.test(p) && !p.endsWith('/'));
  const depth = (p: string) => p.split('/').length;
  const skillMd = md
    .filter((p) => /(^|\/)SKILL\.md$/i.test(p))
    .sort((a, b) => depth(a) - depth(b));
  if (skillMd.length > 0) return skillMd[0];
  const shallow = md.filter((p) => !/(^|\/)(README|LICENSE|CHANGELOG)\.md$/i.test(p));
  return shallow.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))[0] ?? md[0];
}

export function isExecutablePath(path: string): boolean {
  return EXECUTABLE_EXT.test(path) || /(^|\/)scripts?\//i.test(path);
}

export function isSafeArchivePath(path: string): boolean {
  return !path.startsWith('/') && !path.split(/[\\/]/).includes('..') && !/^[A-Za-z]:/.test(path);
}

export function isContentChange(existing: SkillContent, patch: Partial<SkillContent>): boolean {
  return (
    (patch.name !== undefined && patch.name !== existing.name) ||
    (patch.description !== undefined && patch.description !== existing.description) ||
    (patch.type !== undefined && patch.type !== existing.type) ||
    (patch.body !== undefined && patch.body !== existing.body)
  );
}

export function acceptRate(accepted: number, dismissed: number): number | null {
  const decided = accepted + dismissed;
  return decided === 0 ? null : Math.round((accepted / decided) * 100);
}
