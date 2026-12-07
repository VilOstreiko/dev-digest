# Development Plan: Multi-line, comment-aware endpoint and cron extractor
Status: READY
Slug: m4-endpoint-extractor

## Goal
Make `extractEndpoints` and `extractCrons` trustworthy for M4 Blast Radius: find multi-line Fastify registrations, ignore examples inside comments, stop counting client `api.*` calls as endpoints, and bump `INDEXER_VERSION` to 3. Done when every acceptance criterion in `server/specs/m4-endpoint-extractor.md:42-65` holds, each new test fails against the old code, and the three server checks are green.

## Scope
- In: `server/src/adapters/codeindex/extract.ts` (only `extractEndpoints`, `extractCrons`, one new private comment-stripping helper, the `extractEndpoints` JSDoc at lines 177-181 and header line 10), `server/src/modules/repo-intel/constants.ts` (`INDEXER_VERSION` and its doc comment), `server/test/extract.test.ts` (new tests only).
- Out: `extractSymbols`, `extractReferences`, `sanitizeLine`, `LINE_COMMENT`, callers (`pipeline/full.ts:186`, `pipeline/incremental.ts:193`, `repo-intel/service.ts:293`), E4 job-kind constants, shared contracts, schema, client, re-indexing, DB access, commits.

## Context applied
- `server/specs/m4-endpoint-extractor.md:11-17` — E1: global regex over the stripped content; the path literal must not contain a newline; the route object match stays inside one object literal (no `{ } ;`).
- `server/specs/m4-endpoint-extractor.md:18-23` — E2: a single-pass scanner tracks quotes, templates with `${}` and regex literals; comment text becomes spaces and every newline is kept; crons stay line-based.
- `server/specs/m4-endpoint-extractor.md:24-26` — E3: the receivers are `app|router|fastify|server`.
- `server/specs/m4-endpoint-extractor.md:38-40` — the other extractors and caller signatures stay unchanged.
- `server/specs/m4-endpoint-extractor.md:53-54` — self-scan of `extract.ts` returns `[]` for both functions.
- `server/test/indexer-pipeline.test.ts:310` — the mismatch case uses `INDEXER_VERSION - 1`, so after the bump it covers "stamped with version 2". No edit is needed.
- `server/tsconfig.json:28` — typecheck covers only `src/**`. Test files are checked only by vitest.
- `server/vitest.config.ts:14` — `test/**/*.test.ts` is collected.
- `server/INSIGHTS.md:37` — `lint:arch:routes` is already red on main. Use `pnpm -s lint:arch:imports` as the gate and never raise a baseline.
- `server/CLAUDE.md` "Commands" — the unit run is `pnpm exec vitest run --exclude '**/*.it.test.ts'`.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server | `src/adapters/codeindex/extract.ts` | Infrastructure (adapter, pure functions) |
| server | `src/modules/repo-intel/constants.ts` | Application (module constants) |
| server | `test/extract.test.ts` | Unit test |

## Diagrams
Step dependency graph:
```mermaid
flowchart LR
  subgraph W1[Wave 1]
    S1[S1 tests in test/extract.test.ts]
    S3[S3 INDEXER_VERSION 3 in constants.ts]
  end
  subgraph W2[Wave 2]
    S2[S2 scanner + extractors in extract.ts]
  end
  S1 --> S2
```
Comment-stripping scanner modes inside the private helper in `extract.ts`:
```mermaid
stateDiagram-v2
  [*] --> Code
  Code --> LineComment : "//"
  LineComment --> Code : newline kept
  Code --> BlockComment : "/*"
  BlockComment --> Code : "*/"
  Code --> SQuote : "'"
  Code --> DQuote : '"'
  SQuote --> Code : closing quote or newline
  DQuote --> Code : closing quote or newline
  Code --> Template : backtick
  Template --> TemplateExpr : "${" push
  TemplateExpr --> Template : matching "}" pop
  Template --> Code : backtick
  Code --> Regex : "/" in regex position
  Regex --> RegexClass : "["
  RegexClass --> Regex : "]"
  Regex --> Code : closing "/" or newline
```

## Constraints
- Never add a new code comment of any kind (no JSDoc, no inline comment, no TODO). Update only the existing comments named in the Steps, at about the same length (user instruction).
- Leave `extractSymbols`, `extractReferences`, `sanitizeLine`, `LINE_COMMENT`, `IMPORT_LINE` and the exported signatures byte-for-byte unchanged (`specs/m4-endpoint-extractor.md:38`).
- `extract.ts` gains no imports. It stays a pure adapter and must not import `src/modules/*` (onion hard rule 8).
- Do not commit, re-index or touch any database (task instruction).

## Steps

### S1 Add failing extractor tests
- Package: server
- Files:
  - modify `server/test/extract.test.ts` (anchor: `server/test/extract.test.ts:80`, the `describe('extractEndpoints / extractCrons')` block) — add tests after line 101 and leave the existing tests unchanged. Add `readFileSync` from `node:fs` and `fileURLToPath` from `node:url`, plus a helper `readSrc(rel)` that returns `readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')`.
- Skills: typescript-expert (fallback), security (fallback). No primary skill matches `server/test/**`.
- Rules to honour: tests are pure, with no DB or network (`references/testing.md` scope of `onion-architecture`). Build fixtures that contain backticks with `['…'].join('\n')` instead of template literals.
- Tests (each one must fail on the current code):
  1. Multi-line verb: `app.get(\n  '/m', h)` gives `GET /m`.
  2. Multi-line generic: `app.get<{\n  Params: { id: string }\n}>(\n  '/x/:id', h)` gives `GET /x/:id`.
  3. Multi-line route object: `route({\n  method: 'POST',\n  url: '/y',\n  handler: h,\n})` gives `POST /y`.
  4. Bounded route object, single-line `route({ method: 'POST', handler: h }); route({ url: '/z', handler: h });` plus a multi-line variant: result is `[]`. The single-line form is what makes the old `[\s\S]*?` fail.
  5. Comments: `// app.get('/line', h)`, `/* app.post('/block', h) */`, and a `/**\n * app.put('/jsdoc', h)\n * cron.schedule('0 3 * * *', x)\n * jobs.register('poll_x', h)\n */` give `[]` from both extractors. `/* c */ app.get(\n'/real', h)` gives `GET /real`.
  6. `//` inside strings: `app.get('http://x//y', h)` gives `GET http://x//y`. `const u = 'http://h'; app.get(\n  '/after', h)` gives `GET /after`. A template literal ``const t = `${f({ a: '}' })}//t`;`` followed by `app.post(\n'/tpl', h)` gives `POST /tpl`.
  7. Regex literal with quotes: `const re = /["'` + "`" + `]/g;`, then a line `/* app.get('/hidden', h) */`, then `app.post(\n  '/real', h)` gives `POST /real` and not `GET /hidden`.
  8. E3: `api.get('/agents')` and `api.post<Agent>("/agents", input)` give `[]`.
  9. Self-scan: `extractEndpoints(readSrc('../src/adapters/codeindex/extract.ts'))` and `extractCrons(...)` both equal `[]`.
  10. Real files: `../src/modules/agents/routes.ts` contains `PUT /agents/:id`, `GET /agents/:id/versions/:version`, `DELETE /agents/:id/skills/:skillId`. `pulls/routes.ts` contains `GET /pulls/:id/comments` and `POST /pulls/:id/comments`. `settings/routes.ts` contains `POST /settings/test-connection`. All of these are multi-line registrations (`agents/routes.ts:113,138,167`, `pulls/routes.ts:320,342`, `settings/routes.ts:68`).
- Acceptance: `pnpm exec vitest run test/extract.test.ts` on the unchanged `extract.ts` shows every new test red and the 7 existing tests green.
- Depends on: —

### S2 Comment stripper and new extractors
- Package: server
- Files:
  - modify `server/src/adapters/codeindex/extract.ts` (anchors: `extract.ts:182-195` `extractEndpoints`, `extract.ts:202-214` `extractCrons`, `extract.ts:177-181` JSDoc, `extract.ts:10` header):
    - Add a private `function stripComments(content: string): string` between `extractReferences` and the `extractEndpoints` JSDoc, with no comment on it. It is a single index loop that writes an output of the same length:
      - Comment characters become spaces; `\n` and `\r` are copied unchanged.
      - String, template and regex characters are copied unchanged.
      - In `'`/`"` strings, `\` skips the next char; an unescaped newline ends the string (recovery).
      - Templates track `${` with a stack of brace depths. Code inside `${}` follows the full Code rules, including nested strings, templates and comments. The `}` that brings the depth back to its pushed value returns to the template.
      - A `/` starts a regex when the previous significant output char (whitespace and blanked comments skipped) is absent or is one of `( , = : [ ! & | ? { } ; + - * % < > ~ ^`, or when the previous identifier is in a local `Set` of `return typeof case do else in of new delete void throw instanceof yield await`. In a regex, `\` skips the next char, and `[` enters a class that ends at an unescaped `]` (a `/` inside the class does not close the regex). The regex ends at the closing `/` or at a newline (recovery). A closing `/` or a string or template close is not an operator, so a following `/` is division.
    - `extractEndpoints`: `const src = stripComments(content)`. Iterate `src.matchAll(verbRe)` with `verbRe = /\b(?:app|router|fastify|server)\.(get|post|put|patch|delete|options|head)\s*(?:<[^>]*>)?\s*\(\s*(['"`])([^'"`\n]+)\2/gi` and add `${m[1].toUpperCase()} ${m[3]}`. Iterate `src.matchAll(routeObjRe)` with `routeObjRe = /method\s*:\s*['"`](GET|POST|PUT|PATCH|DELETE)['"`][^{};]*?url\s*:\s*['"`]([^'"`\n]+)['"`]/gi`. Keep the `Set` and the return type.
    - `extractCrons`: `stripComments(content).split('\n')`. Leave the logic otherwise unchanged; the `/poll|…/i.test` check runs on the stripped line.
    - JSDoc lines 178-180 become 3 lines with the same meaning: a detector over comment-stripped source that spans lines, receivers `app|router|fastify|server`, optional `<…>` generic, single-object `route({ method, url })`, returns `"METHOD /path"`.
    - Header line 10 becomes "symbol/reference extractor below is line-based but covers…", so the claim no longer covers endpoints. Keep the line length about the same.
    - Inference: the new code must not contain the identifiers `app.`, `router.`, `server.`, `fastify.`, `method:`, or `cron`/`schedule` followed by a quote, or the self-scan picks them up.
- Skills: onion-architecture, typescript-expert, security.
- Rules to honour:
  - Onion hard rule 8: an adapter never imports `src/modules/*`.
  - The adapter stays pure, with no new I/O.
  - Strict mode with `noUncheckedIndexedAccess` (`tsconfig.json:8`), so index reads need `!` or a guard as at `extract.ts:190`.
  - security: no catastrophic backtracking. `[^{};]*?` and `[^>]*` are single negated classes.
- Tests: every S1 case passes, and the existing `extract.test.ts:80-101` cases pass unchanged.
- Acceptance: `pnpm exec vitest run test/extract.test.ts` is all green, the self-scan returns `[]`, and `pnpm typecheck` is clean.
- Depends on: S1

### S3 Bump INDEXER_VERSION
- Package: server
- Files:
  - modify `server/src/modules/repo-intel/constants.ts` (anchor: `constants.ts:36-39`) — `INDEXER_VERSION = 3`. Rewrite the `v2 (T3): …` paragraph in two lines, for example `v3 (M4): endpoint/cron extractor is multi-line and comment-aware, so every v2 index must be rebuilt to refresh file_facts endpoints and crons.`
- Skills: onion-architecture, typescript-expert, security.
- Rules to honour: no new comment, edit only the existing one; no import changes.
- Tests: no new test. `test/indexer-pipeline.test.ts:310` (mismatch to full rebuild) and `test/repo-intel-resync.test.ts:63` must stay green.
- Acceptance: `grep -n "INDEXER_VERSION = 3" server/src/modules/repo-intel/constants.ts` matches, and the unit suite is green.
- Depends on: —

## Parallel groups
- Wave 1: S1, S3 — the file lists do not overlap. S2 cannot join this wave because its acceptance is S1's tests turning green (and S1 must first be proven red on the old code).
- Wave 2: S2 — last wave.

## Contract & cross-package changes
- None. Exported signatures of `extractEndpoints` and `extractCrons` are unchanged. The operational step (`POST /repos/:id/resync` per repo, from `specs/m4-endpoint-extractor.md:34-37`) is out of scope for the implementer.

## Verification commands
1. `server`: `pnpm typecheck`
2. `server`: `pnpm exec vitest run --exclude '**/*.it.test.ts'`
3. `server`: `pnpm -s lint:arch:imports` (must be clean; `pnpm lint:arch` routes is red on main, `server/INSIGHTS.md:37`)

## Risks
- Regex-position misdetection, for example after a TS non-null `x! / y` or a JSX `</tag>` / `{…} />` in `.tsx`, opens a bogus regex or string. Mitigation: regex and `'`/`"` modes end at a newline, so damage stays on one line; the spec accepts heuristics (`specs/m4-endpoint-extractor.md:74-77`).
- Self-scan breaks because a regex literal in `extract.ts` with quote characters or `[`…`]` (lines 35, 41, 43, 49, 54, 71, 152, 205-206, 211) is mis-scanned, so the JSDoc examples survive. Mitigation: test 9 catches it; check class handling against line 152 `/[.*+?^${}()|[\]\\]/g`.
- `stripComments` changes the length or drops `\n`, so cron line logic drifts. Mitigation: copy newlines verbatim and replace only comment characters, one for one.
- A lone backtick in JSX text swallows text up to the next backtick. Accepted heuristic limit; documented as out of scope by the "no AST" clause.

## Open questions
none

## Not found
- No existing test reads a source file through `import.meta.url` (searched `server/test` for `readFileSync|node:fs`). The S1 helper sets the pattern; `src/platform/prompts.ts:20` uses the same `fileURLToPath(import.meta.url)` idiom.
