/**
 * tokenizer adapter — token counter for the repo-map budget search (T3).
 *
 * The repo-map renderer (pipeline/repo-map.ts) binary-searches the largest set
 * of symbols that fits a token budget; that loop calls `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part) and any failure
 * falls back to the `ceil(chars / 4)` heuristic — the renderer must never throw.
 *
 * Scope: in-process, under modules/repo-intel and skill-block counts in reviews.
 * Swappable in tests via a mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';

export interface Tokenizer {
  count(text: string): number;
}

const MAX_RUN_CHARS = 32;
const LONG_RUN = new RegExp(
  `(\\p{L}{${MAX_RUN_CHARS + 1},}|[^\\s\\p{L}\\p{N}]{${MAX_RUN_CHARS + 1},}|\\s{${MAX_RUN_CHARS + 1},})`,
  'u',
);
const RUN_PIECE = new RegExp(`[\\s\\S]{1,${MAX_RUN_CHARS}}`, 'gu');

/** Heuristic fallback used before/instead of a real encoder. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function encodedLength(enc: Tiktoken, text: string): number {
  return enc.encode(text, [], []).length;
}

function countInBoundedPieces(enc: Tiktoken, text: string): number {
  const pieceCounts = new Map<string, number>();
  const countPiece = (piece: string): number => {
    let tokens = pieceCounts.get(piece);
    if (tokens === undefined) {
      tokens = encodedLength(enc, piece);
      pieceCounts.set(piece, tokens);
    }
    return tokens;
  };
  return text.split(LONG_RUN).reduce((total, segment, i) => {
    if (i % 2 === 0) return total + encodedLength(enc, segment);
    return (segment.match(RUN_PIECE) ?? []).reduce((sum, piece) => sum + countPiece(piece), total);
  }, 0);
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string): number {
    if (this.broken) return approxTokens(text);
    let enc: Tiktoken;
    try {
      enc = this.enc ??= getEncoding('cl100k_base');
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return approxTokens(text);
    }
    try {
      return countInBoundedPieces(enc, text);
    } catch {
      return approxTokens(text);
    }
  }
}
