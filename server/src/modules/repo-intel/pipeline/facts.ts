import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { langForFile } from '../../../adapters/astgrep/index.js';
import {
  extractCronEntries,
  extractEndpoints,
  extractStringConstants,
  resolveCrons,
  type CronEntry,
} from '../../../adapters/codeindex/extract.js';
import type { IndexerFileFactsRow } from '../repository.js';

export interface PendingFileFacts {
  filePath: string;
  endpoints: string[];
  cronEntries: CronEntry[];
}

export class FactsCollector {
  private readonly pending: PendingFileFacts[] = [];
  private readonly constants = new Map<string, Set<string>>();

  add(filePath: string, source: string): void {
    for (const [name, value] of extractStringConstants(source)) {
      const values = this.constants.get(name) ?? new Set<string>();
      values.add(value);
      this.constants.set(name, values);
    }
    const endpoints = extractEndpoints(source);
    const cronEntries = extractCronEntries(source);
    if (endpoints.length > 0 || cronEntries.length > 0) {
      this.pending.push({ filePath, endpoints, cronEntries });
    }
  }

  rows(): IndexerFileFactsRow[] {
    const resolved = new Map<string, string>();
    for (const [name, values] of this.constants) {
      if (values.size === 1) resolved.set(name, [...values][0]!);
    }
    return this.pending
      .map((p) => ({
        filePath: p.filePath,
        endpoints: p.endpoints,
        crons: resolveCrons(p.cronEntries, resolved),
      }))
      .sort((a, b) => (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0));
  }
}

export async function collectFileFacts(
  clonePath: string,
  files: readonly string[],
): Promise<IndexerFileFactsRow[]> {
  const collector = new FactsCollector();
  for (const relPath of files) {
    if (!langForFile(relPath)) continue;
    let source: string;
    try {
      source = await readFile(join(clonePath, relPath), 'utf8');
    } catch {
      continue;
    }
    collector.add(relPath, source);
  }
  return collector.rows();
}
