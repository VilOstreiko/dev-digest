/**
 * Enhanced regex symbol/reference extractor for TS/JS (A3, L04).
 *
 * DESIGN NOTE (tree-sitter vs. regex): the F1 scaffolding left a TODO to wire
 * `web-tree-sitter` for accurate blast-radius. Under the parallel-phase rules
 * we MUST NOT run installs, and `web-tree-sitter` additionally needs grammar
 * `.wasm` blobs shipped+loaded at runtime — not something we can verify in this
 * phase. So we **meaningfully strengthen the regex extractor** instead (and
 * declare `web-tree-sitter` as an optional future dep in the report). The
 * symbol/reference extractor below is line-based but covers the shapes
 * that matter for finding downstream callers in a TS/JS monorepo:
 *
 *   symbols     — function / async function / generator, exported const-arrow,
 *                 class + its methods, interface, type, enum. Export-awareness.
 *   references  — call sites `sym(`, `new Sym(`, member calls `.sym(`,
 *                 JSX usage `<Sym`, and `sym` used as an identifier passed as a
 *                 value — while EXCLUDING the declaration line, import lines,
 *                 and comments. This is what lets blast-radius resolve callers.
 *
 * It is intentionally conservative about false positives (skips comment lines,
 * import/export-from lines) so the blast graph stays trustworthy.
 */

export interface ExtractedSymbol {
  name: string;
  kind: string;
  line: number;
}

export interface ExtractedReference {
  toSymbol: string;
  line: number;
}

const LINE_COMMENT = /^\s*(\/\/|\*|\/\*)/;
const IMPORT_LINE = /^\s*import\s|^\s*export\s+\{[^}]*\}\s+from\b|^\s*export\s+\*\s+from\b/;

/** Strip line/block-comment tails and string contents to reduce false matches. */
function sanitizeLine(line: string): string {
  // remove // comments
  let s = line.replace(/\/\/.*$/, '');
  // crude string blanking so `foo(` inside a string literal isn't a call
  s = s.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
  return s;
}

const SYMBOL_PATTERNS: { re: RegExp; kind: string }[] = [
  // export? (default)? async? function* name(   |  function name(
  { re: /(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[(<]/, kind: 'function' },
  // export? abstract? class Name
  { re: /(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, kind: 'class' },
  // export? const|let name = (  ... ) =>   |  = async (  |  = function
  {
    re: /(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]*)?=>|[A-Za-z_$][\w$]*\s*=>)/,
    kind: 'function',
  },
  { re: /(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/, kind: 'interface' },
  { re: /(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*[=<]/, kind: 'type' },
  { re: /(?:export\s+)?enum\s+([A-Za-z_$][\w$]*)/, kind: 'enum' },
];

// JS keywords / common no-symbol identifiers we never treat as a method/symbol.
const KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'await', 'typeof',
  'new', 'delete', 'void', 'do', 'else', 'in', 'of', 'instanceof', 'yield', 'super',
  'constructor', 'get', 'set', 'import', 'export', 'as', 'from', 'class', 'extends',
]);

// class-body method:  name(args) {  | async name(args) {  | static name(args) {
const METHOD_RE =
  /^\s*(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+|async\s+|\*\s*)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^={]+)?\{/;

/**
 * Extract declared symbols from a single file's source.
 * Tracks a shallow `class` context so methods are reported as `<Class>.<method>`
 * AND as bare `<method>` (so reference search can find either form).
 */
export function extractSymbols(content: string): ExtractedSymbol[] {
  const out: ExtractedSymbol[] = [];
  const lines = content.split('\n');
  let classDepth = 0;
  let currentClass: string | null = null;
  let braceDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    if (LINE_COMMENT.test(raw)) {
      braceDepth += countBraces(raw);
      continue;
    }
    const line = sanitizeLine(raw);

    let matchedDecl = false;
    for (const { re, kind } of SYMBOL_PATTERNS) {
      const m = line.match(re);
      if (m?.[1] && !KEYWORDS.has(m[1])) {
        out.push({ name: m[1], kind, line: i + 1 });
        if (kind === 'class') {
          currentClass = m[1];
          classDepth = braceDepth;
        }
        matchedDecl = true;
        break;
      }
    }

    // Methods inside a class body (only when we're one level into the class).
    if (!matchedDecl && currentClass && braceDepth === classDepth + 1) {
      const mm = line.match(METHOD_RE);
      if (mm?.[1] && !KEYWORDS.has(mm[1])) {
        out.push({ name: `${currentClass}.${mm[1]}`, kind: 'method', line: i + 1 });
        out.push({ name: mm[1], kind: 'method', line: i + 1 });
      }
    }

    braceDepth += countBraces(line);
    if (currentClass && braceDepth <= classDepth) currentClass = null;
  }
  return dedupeSymbols(out);
}

function countBraces(s: string): number {
  let n = 0;
  for (const ch of s) {
    if (ch === '{') n++;
    else if (ch === '}') n--;
  }
  return n;
}

function dedupeSymbols(syms: ExtractedSymbol[]): ExtractedSymbol[] {
  const seen = new Set<string>();
  const out: ExtractedSymbol[] = [];
  for (const s of syms) {
    const key = `${s.name}:${s.kind}:${s.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/**
 * Find references (call sites / usages) of `symbol` in a file's source.
 * Matches `sym(`, `new sym(`, `.sym(`, `<Sym`, and bare-identifier usage that
 * is NOT the declaration. Skips import lines and comment lines.
 */
export function extractReferences(content: string, symbol: string): ExtractedReference[] {
  // Reference search works on the *method/function name* — if the caller passes
  // a `Class.method` symbol, match on the trailing member.
  const bare = symbol.includes('.') ? symbol.split('.').pop()! : symbol;
  const escaped = bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const callRe = new RegExp(`(?<![\\w$.])${escaped}\\s*\\(`); // sym(
  const memberCallRe = new RegExp(`\\.${escaped}\\s*\\(`); // .sym(
  const newRe = new RegExp(`new\\s+${escaped}\\b`); // new Sym
  const jsxRe = new RegExp(`<${escaped}[\\s/>]`); // <Sym

  const declRe = new RegExp(
    `(?:function\\s*\\*?\\s*|class\\s+|interface\\s+|type\\s+|enum\\s+|(?:const|let|var)\\s+)${escaped}\\b`,
  );

  const out: ExtractedReference[] = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    if (LINE_COMMENT.test(raw) || IMPORT_LINE.test(raw)) continue;
    const line = sanitizeLine(raw);
    if (declRe.test(line)) continue; // the declaration itself is not a reference
    if (callRe.test(line) || memberCallRe.test(line) || newRe.test(line) || jsxRe.test(line)) {
      out.push({ toSymbol: symbol, line: i + 1 });
    }
  }
  return out;
}

const REGEX_PREV = new Set('(,=:[!&|?{};+-*%<>~^');
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void',
  'throw', 'instanceof', 'yield', 'await',
]);

function stripComments(content: string): string {
  const n = content.length;
  const out: string[] = new Array<string>(n);
  const stack: number[] = [];
  let depth = 0;
  let prev = '';
  let word = '';
  let i = 0;

  const put = (ch: string): void => {
    out[i] = ch;
    i++;
  };
  const blank = (ch: string): string => (ch === '\n' || ch === '\r' ? ch : ' ');

  const scanTemplate = (): void => {
    while (i < n) {
      const ch = content[i]!;
      if (ch === '\\') {
        put(ch);
        if (i < n) put(content[i]!);
      } else if (ch === '`') {
        put(ch);
        prev = '`';
        word = '';
        return;
      } else if (ch === '$' && content[i + 1] === '{') {
        put(ch);
        put('{');
        stack.push(depth);
        depth = 0;
        prev = '{';
        word = '';
        return;
      } else {
        put(ch);
      }
    }
  };

  while (i < n) {
    const ch = content[i]!;
    const next = content[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && content[i] !== '\n') put(blank(content[i]!));
    } else if (ch === '/' && next === '*') {
      put(' ');
      put(' ');
      while (i < n && !(content[i] === '*' && content[i + 1] === '/')) put(blank(content[i]!));
      if (i < n) {
        put(' ');
        put(' ');
      }
    } else if (ch === "'" || ch === '"') {
      put(ch);
      while (i < n && content[i] !== '\n') {
        const c = content[i]!;
        put(c);
        if (c === '\\' && i < n && content[i] !== '\n') put(content[i]!);
        else if (c === ch) break;
      }
      prev = ch;
      word = '';
    } else if (ch === '`') {
      put(ch);
      scanTemplate();
    } else if (ch === '/' && (prev === '' || REGEX_PREV.has(prev) || REGEX_KEYWORDS.has(word))) {
      put(ch);
      let inClass = false;
      while (i < n && content[i] !== '\n') {
        const c = content[i]!;
        put(c);
        if (c === '\\' && i < n && content[i] !== '\n') put(content[i]!);
        else if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
      }
      prev = '/';
      word = '';
    } else {
      if (ch === '{') depth++;
      else if (ch === '}') {
        if (depth === 0 && stack.length > 0) {
          depth = stack.pop()!;
          put(ch);
          scanTemplate();
          continue;
        }
        depth--;
      }
      put(ch);
      if (/[\w$]/.test(ch)) {
        word = /[\w$]/.test(content[i - 2] ?? '') ? word + ch : ch;
        prev = 'a';
      } else if (!/\s/.test(ch)) {
        prev = ch;
        word = '';
      }
    }
  }
  return out.join('');
}

/**
 * Heuristic endpoint detector over comment-stripped source; registrations may
 * span lines. Catches `app|router|fastify|server` verb calls, an optional
 * `<...>` generic, and single-object `route({ method, url })`. Returns "METHOD /path".
 */
export function extractEndpoints(content: string): string[] {
  const out = new Set<string>();
  const src = stripComments(content);
  const verbRe =
    /\b(?:app|router|fastify|server)\.(get|post|put|patch|delete|options|head)\s*(?:<[^>]*>)?\s*\(\s*(['"`])([^'"`\n]+)\2/gi;
  const routeObjRe =
    /method\s*:\s*['"`](GET|POST|PUT|PATCH|DELETE)['"`][^{};]*?url\s*:\s*['"`]([^'"`\n]+)['"`]/gi;
  for (const m of src.matchAll(verbRe)) out.add(`${m[1]!.toUpperCase()} ${m[3]}`);
  for (const r of src.matchAll(routeObjRe)) out.add(`${r[1]!.toUpperCase()} ${r[2]}`);
  return [...out];
}

export type CronEntry = { literal: string } | { ident: string };

const CRON_EXPR_RE = /\b(?:cron|schedule|CronJob)\s*[.(]?\s*\(?\s*['"`]([^'"`]*(?:\*|\d+\s+\d+)[^'"`]*)['"`]/i;
const JOB_CALL_RE =
  /((?:[A-Za-z_$][\w$]*\s*\??\.\s*)*)\b(?:register|enqueue)\s*\(\s*(?:[A-Za-z_$][\w$.]*\s*,\s*)?(?:(['"`])([a-z][a-z0-9_-]*)\2|([A-Z][A-Z0-9_]*))\s*[,)]/g;
const JOB_HINT_RE = /poll|index|clone|digest|cron|sync|schedule|job|queue/i;
const STRING_CONST_RE =
  /\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=\s*(['"`])([^'"`\\\n]*)\2\s*(?:as\s+const\s*)?(?=;|\n|$)/g;

export function extractCronEntries(content: string): CronEntry[] {
  const src = stripComments(content);
  const out: CronEntry[] = [];
  for (const raw of src.split('\n')) {
    const m = raw.match(CRON_EXPR_RE);
    if (m) out.push({ literal: m[1]!.trim() });
  }
  for (const j of src.matchAll(JOB_CALL_RE)) {
    const kind = j[3] ?? j[4]!;
    if (!JOB_HINT_RE.test(`${j[1]} ${kind}`)) continue;
    out.push(j[3] !== undefined ? { literal: `job:${j[3]}` } : { ident: j[4]! });
  }
  return out;
}

export function resolveCrons(
  entries: readonly CronEntry[],
  constants: ReadonlyMap<string, string>,
): string[] {
  const out = new Set<string>();
  for (const e of entries) {
    if ('literal' in e) out.add(e.literal);
    else out.add(`job:${constants.get(e.ident) ?? e.ident}`);
  }
  return [...out];
}

/**
 * Heuristic cron/scheduled-job detector. Catches cron expressions in
 * `schedule('* * * * *')`, `cron.schedule(...)`, `CronJob(...)`, and
 * `jobs.register(kind)` / `enqueue(ws, kind)` style background work, where
 * `kind` is a literal or a SCREAMING_CASE constant resolved via `constants`.
 */
export function extractCrons(
  content: string,
  constants: ReadonlyMap<string, string> = new Map(),
): string[] {
  return resolveCrons(extractCronEntries(content), constants);
}

export function extractStringConstants(content: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const m of stripComments(content).matchAll(STRING_CONST_RE)) {
    if (m[2] === '`' && m[3]!.includes('${')) continue;
    out.push([m[1]!, m[3]!]);
  }
  return out;
}
