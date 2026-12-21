# Development Plan: M4 Blast radius (server module, repo-intel facade fixes, Overview UI)
Status: READY
Slug: m4-blast-radius

## Goal
Show on the PR Overview what the diff can affect. The blast radius is read only from the persistent repo-intel index (no AST or graph rebuild, no LLM) and is grouped per changed symbol. Callers appear as GitHub links, and endpoints and crons are listed separately. When the index is incomplete, a badge gives the reason and offers a Resync. Prior merged PRs that touched the same files are listed too. Done when every P1/P2/P3 row of the traceability matrix is green and the verification commands pass.

## Scope
- In: shared contracts (`brief.ts`, `adapters.ts`, both copies), `getBlastRadius` facade fixes, new `modules/blast/`, the GitHub GraphQL history port, client hooks, BlastRadiusCard (tree, graph, degraded badge, Resync), PriorPrsCard, OverviewTab and page wiring, `messages/en/blast.json`.
- Out: MCP `get_blast_radius` (the stub stays), any LLM summary, schema or migrations, caching, `pr_brief` storage, E4 job kinds, re-planning the endpoint extractor (`7d8495c`), commits, `git push`.

## Context applied
- `server/specs/m4-blast-radius.md:16-30`: the contract changes are additive and the two `brief.ts` copies stay identical.
- `server/specs/m4-blast-radius.md:46-84`: changed-line rules, `changedLines` option, reasons, declaring-file and test-path drops, depth, per-symbol cap.
- `server/specs/m4-blast-radius.md:86-122`: `toDownstream`, ordering, summary, the single log line, history rules.
- `client/specs/m4-blast-radius.md:14-74`, `:94-97`: hooks, layout, card, tree, graph, PriorPrs, strings, folder shape, test list.
- `server/INSIGHTS.md:25-26`: `domain.ts` imports neither its `constants.ts` nor its `ports.ts`. Limits are parameters, domain input types live in `domain.ts`, and `ports.ts` re-exports them.
- `server/INSIGHTS.md:18`: cross-module pieces arrive as container closures. Adapters satisfy module ports structurally.
- `server/INSIGHTS.md:30`: test files carry endpoints in `file_facts`, so test-path callers must be dropped before attribution.
- `server/INSIGHTS.md:29`: the dev index is not rebuilt until a resync runs on the new code.
- `server/INSIGHTS.md:40`: `lint:arch:routes` is red on main. The gate is `lint:arch:imports` plus "no blast lines in the routes report".
- `server/INSIGHTS.md:42,45`: run `npm install` in `reviewer-core/` before typecheck, then `git checkout -- reviewer-core/package-lock.json`.
- `server/.dependency-cruiser.cjs:68-75`: a module may import another module's `types.ts` or `ports.ts` only.
- `server/test/repo-intel-facade-degraded.test.ts:18-41`: the facade is tested by patching `svc.repo`.
- `TESTING.md:86-89`, `server/CLAUDE.md` Conventions: a DB-backed route test is named `*.it.test.ts`, every route calls `getContext`, and a module is registered by hand.
- `client/INSIGHTS.md:14,25,26,32,41`: type-only shared imports, no `onError` toast in hooks, `@/lib/hooks/<domain>` imports, `fireEvent` only, `useNow` for relative time.
- `getBlastRadius` has no consumer other than the new blast module (checked: only `repo-intel/types.ts` and `test/repo-intel-facade-degraded.test.ts` reference it), so removing the ripgrep fallback changes no other feature.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server + client | `src/vendor/shared/{contracts/brief.ts,adapters.ts}` | contract kernel |
| server | `adapters/github/{octokit.ts,file-history.ts}`, `adapters/mocks.ts` | infrastructure |
| server | `modules/repo-intel/{types,constants,repository,service}.ts` | application + infrastructure |
| server | `modules/blast/{domain,ports,constants,repository,service,routes}.ts` | domain → delivery |
| server | `platform/container.ts`, `modules/index.ts` | composition root |
| client | `lib/hooks/{blast,repo-intel}.ts` | data hooks |
| client | `OverviewTab/`, `_components/{BlastRadiusCard,PriorPrsCard}/`, `page.tsx`, `messages/en/blast.json` | route UI |

## Diagrams
Step dependency graph:
```mermaid
flowchart LR
  subgraph W1[Wave 1]
    S1[S1 shared contracts + GitHub port]
  end
  subgraph W2[Wave 2]
    S2[S2 repo-intel facade fixes]
    S3[S3 blast domain]
    S4[S4 GitHubFileHistory adapter]
    S7[S7 client hooks]
    S8[S8 blast.json]
  end
  subgraph W3[Wave 3]
    S5[S5 blast service + repository]
    S9[S9 BlastTree + BlastGraph]
    S10[S10 PriorPrsCard]
  end
  subgraph W4[Wave 4]
    S6[S6 routes + container + registry]
  end
  subgraph W5[Wave 5]
    S11[S11 BlastRadiusCard + resync]
  end
  subgraph W6[Wave 6]
    S12[S12 OverviewTab + page]
  end
  subgraph W7[Wave 7]
    S13[S13 live verification - main session]
  end
  S1 --> S3 & S4 & S7 & S9
  S2 --> S5
  S3 --> S5
  S5 --> S6
  S4 --> S6
  S7 --> S10 & S11
  S8 --> S9 & S10 & S11
  S9 --> S11
  S10 --> S12
  S11 --> S12
  S6 --> S13
  S12 --> S13
```
Request path for `GET /pulls/:id/blast-radius`:
```mermaid
sequenceDiagram
  participant R as blast/routes.ts
  participant S as BlastService
  participant P as BlastRepository
  participant F as repoIntel facade (closures)
  participant D as blast/domain.ts
  R->>S: getBlastRadius(ws, prId, events)
  S->>P: getPull (pull_requests, repos, pr_files)
  S->>D: changedLinesByFile(files)
  S->>F: getBlastRadius(repoId, paths, {changedLines})
  S->>F: getFileRank / getSymbolsInFiles
  S->>D: toDownstream → orderDownstream → summarize, unindexedSymbols
  S-->>R: BlastRadiusResponse (+ one info log)
```

## Constraints
- Never add a new code comment. Existing comments that the change makes wrong are updated at about the same length (user instruction).
- All code, strings and test names are in English. No schema or migration changes (`server/specs/m4-blast-radius.md:166`). No LLM calls. The MCP stub stays untouched. The implementer does not commit or push.
- Both `contracts/brief.ts` copies stay byte-identical. `adapters.ts` gets the same additions in both copies, which already differ elsewhere.
- The client imports `@devdigest/shared` with `import type` only (`client/INSIGHTS.md:14`).
- Baselines (`.dependency-cruiser-known-violations.json`, `.route-container-calls-baseline.json`) are never raised.
- `vendor/ui` is used as is. Tests use `fireEvent` and a hand-wrapped `NextIntlClientProvider`.

## Steps

### S1 Shared contracts and GitHubClient.listFileHistoryPrs
- Package: server (+ client vendor copy)
- Files:
  - modify `server/src/vendor/shared/contracts/brief.ts` (`:52-72`, `:93-106`):
    - `BlastCaller` gains optional `depth: z.union([z.literal(1), z.literal(2)])`, `via: z.string().nullable()`, `endpoints` and `crons` (both `z.array(z.string())`).
    - `DownstreamImpact` gains optional `file` and `kind`.
    - New `BlastReason` enum (`flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data`) and `BlastIndexStatus` enum (`full`, `partial`, `degraded`, `failed`, `none`).
    - New `BlastRadiusResponse = BlastRadius.extend({ degraded, reason: BlastReason.nullable(), index_status, indexed_sha: z.string().nullable(), unindexed_symbols: z.array(z.object({ file, name })) })`.
    - New `PrHistoryReason` enum (`no_token`, `github_error`) and `PrHistoryResponse = PrHistory.extend({ degraded, reason: PrHistoryReason.nullable() })`.
    - Export each schema together with its `z.infer` type.
  - modify `client/src/vendor/shared/contracts/brief.ts` (same lines): byte-identical copy.
  - modify `server/src/vendor/shared/adapters.ts` (`:143-168`): add `FileHistoryPr { path; number; title; mergedAt: string|null; author: string|null; body: string|null }` and the method `listFileHistoryPrs(repo: RepoRef, paths: string[], opts: { perFile: number }): Promise<FileHistoryPr[]>`.
  - modify `client/src/vendor/shared/adapters.ts` (`:122-139`): the same type and method.
  - modify `server/src/adapters/github/octokit.ts` (`:390-396`): implement the method with one `this.octokit.graphql` call.
    - Query shape: `repository(owner,name){ defaultBranchRef{ target{ ... on Commit{ f<i>: history(path:$p<i>, first:$first){ nodes{ associatedPullRequests(first:1){ nodes{ number title mergedAt body author{login} } } } } } } } }`.
    - Paths are passed only as GraphQL variables (`$p<i>: String!`), never interpolated into the query.
    - Empty `paths` returns `[]` without a call. Wrap the call in `withRetry(withTimeout(...))`.
  - modify `server/src/adapters/mocks.ts` (`:122-129`, `:242-245`): `MockGitHubOptions.history?: FileHistoryPr[]`. The mock returns the fixture rows whose `path` is in `paths`, or `[]` by default.
- Skills: zod, onion-architecture, fastify-best-practices (no), security (fallback).
- Rules to honour:
  - zod `object-optional-vs-nullable`, `type-export-schemas-and-types`, `schema-use-enums`.
  - Onion rule 7: SDK errors stay inside the adapter.
  - Old `PrBrief` payloads must keep validating.
- Tests:
  - add `server/test/brief-contract.test.ts`: an old `BlastRadius` payload parses, a full `BlastRadiusResponse` parses, a bad `reason` is rejected, `PrHistoryResponse` parses.
  - add `server/test/github-file-history.test.ts`: stub `(client as any).octokit = { graphql: vi.fn() }`, assert aliases and variables (no path text inside the query string), the mapping and the empty-paths short-circuit, plus the mock path filter.
- Acceptance:
  - `cmp server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` exits 0.
  - Server typecheck and the new tests are green, and client `pnpm typecheck` is green.
- Depends on: —

### S2 repo-intel getBlastRadius fixes
- Package: server
- Files:
  - modify `server/src/modules/repo-intel/constants.ts` (`:28-30`): add `BLAST_TEST_PATH_PATTERNS`. Suffix patterns are `.test.` and `.spec.`. Segment patterns are `test`, `tests`, `__tests__` and `e2e`, matched as a whole path segment (at the start or after `/`).
  - modify `server/src/modules/repo-intel/types.ts`:
    - `:57-61`: `BlastChangedSymbol` gains `line` and `endLine`.
    - `:63-72`: `BlastCallerRow` gains `symbolFile`, `depth: 1|2` and `via: string|null`.
    - `:74-87`: `BlastResult` gains `indexStatus: IndexStatus|'none'` and `indexedSha: string|null`.
    - `:147`: the interface signature becomes `getBlastRadius(repoId, changedFiles, opts?: { changedLines?: Record<string, number[]> })`.
    - Update the comments at `:53-54` and `:77-84`.
  - modify `server/src/modules/repo-intel/repository.ts`:
    - `:125-131` and `:503-531`: `ResolvedCallerRow` and the select gain `declFile`.
    - `:229-232`: for a `partial` row, set `degradedReason` from `stats.degradedReason` when it is a string. Leave `degraded` untouched.
  - modify `server/src/modules/repo-intel/service.ts` (`:220-391`):
    - Delete the ripgrep fallback (`:228-303`) and `enclosingSymbolName`, `extractEndpoints` and `CodeSymbol` once they are unused (`:22`, `:751-760`). Keep `readClone`, which `:470` still uses.
    - Reasons:
      - Flag off: `flag_off`, `indexStatus 'none'`, no DB read.
      - No state, or no `lastIndexedSha`: `no_data`. Status `degraded`: `no_data`. Status `failed`: `index_failed`. All three return empty data.
      - `partial`: the data plus `degraded:true` and reason `state.degradedReason ?? 'index_partial'`.
      - `full`: `degraded:false` and no reason.
      - Every return sets `indexStatus` and `indexedSha`.
    - Apply the `changedLines` filter on `[line, endLine ?? line]`. A file missing from the record keeps all its symbols.
    - Drop callers whose `fromPath === symbolFile` or that match a test path, before the cap. Match rows to symbols on `(declFile, toSymbol)`.
    - Depth 2 runs only when `BFS_DEPTH >= 2`. It is one `getResolvedCallers(repoId, depth1Files, enclosingNames)` call, matched on `(declFile = depth-1 file, toSymbol = enclosing name)`. Enclosing names of the depth-2 files come from `getSymbolRows`. Skip files already listed for that symbol.
    - Cap at `MAX_CALLERS_PER_SYMBOL` per symbol: depth 1 by rank desc, then depth 2 by rank desc.
    - `factsByFile` covers every returned file. Update the comments at `:1-19`, `:211-219` and `:306-314`.
- Skills: onion-architecture, drizzle-orm-patterns (`repository.ts`), typescript-expert.
- Rules to honour:
  - Onion rule 4: the repository returns plain types.
  - No literal limits.
  - No `codeIndex`, `git` or `readClone` call on the blast path.
- Tests:
  - add `server/test/repo-intel-blast.test.ts`, using the patched-`repo` pattern with `codeIndex` and `git` stubs that throw. Cases:
    - every reason, including `repo_too_large`;
    - a declaring-file caller is not returned;
    - two symbols with 15 callers each give 30 callers;
    - depth-2 callers come after depth 1 and carry `via`;
    - test-path callers are dropped;
    - the `changedLines` filter applies;
    - `factsByFile` includes the depth-2 files.
  - add `server/test/repo-intel-blast-limits.test.ts`: `vi.mock` the constants with `MAX_CALLERS_PER_SYMBOL: 3` and `BFS_DEPTH: 1`, and assert a cap of 3 and no depth-2 callers.
  - `server/test/repo-intel-facade-degraded.test.ts:54` stays green.
- Acceptance: the tests are green, and `grep -n "slice(0, MAX_CALLERS_PER_SYMBOL)" server/src/modules/repo-intel/service.ts` no longer matches the whole-list slice.
- Depends on: —

### S3 Blast domain
- Package: server
- Files: create `server/src/modules/blast/domain.ts`. It is pure, and its own input types (`BlastPullFile`, `BlastSymbolInput`, `BlastCallerInput`, `FactsByFile`, `HistoryRow`) are structurally compatible with the S2 types. Functions:
  - `changedOldLines(patch)`: a `-` line gives its old line. A `+` run gives the old line just before it, or the hunk's old start when the run opens the hunk. Context lines and `\` lines give nothing.
  - `changedLinesByFile(files)`: files with a null patch are omitted.
  - `addedSource(patch)`.
  - `unindexedSymbols(extractedByFile, indexedNamesByFile)`: skips names that contain `.`.
  - `toDownstream(changedSymbols, callers, factsByFile)`.
  - `orderDownstream(items, rankByFile)`: declaring-file rank desc, then caller count desc, then name.
  - `summarize(items)`: deterministic text, using distinct `file:line` callers.
  - `mergeHistory(rows, { currentPr, maxPrs, maxNoteChars })`.
- Skills: onion-architecture, typescript-expert.
- Rules to honour: `onion-domain-pure` allows imports only from `@devdigest/shared` and `platform/errors.ts`. Limits are parameters.
- Tests: add `server/test/blast-domain.test.ts`:
  - The parser covers a pure insertion, a replacement, a deletion, a null patch and context-only lines.
  - `toDownstream` uses two symbols, depth 1 and 2, a shared caller file, separate endpoints and crons, and a symbol with no callers.
  - Ordering by rank, both summary texts, and `mergeHistory` (current PR dropped, unmerged dropped, overlap then date ordering, notes cut).
- Acceptance: the test is green.
- Depends on: S1

### S4 GitHubFileHistory adapter
- Package: server
- Files: create `server/src/adapters/github/file-history.ts`, a class `GitHubFileHistory(github: () => Promise<GitHubClient>)` with `list(repo, paths, perFile)`. It returns `{ok:true, items}`, or `{ok:false, reason:'no_token'}` on `ConfigError`, or `{ok:false, reason:'github_error'}`. Mirror `adapters/github/intent-sources.ts:8-35`.
- Skills: onion-architecture, security.
- Rules to honour: onion rule 8, so the adapter does not import `modules/*`.
- Tests: add `server/test/github-file-history-adapter.test.ts`: the ok, no-token and error branches.
- Acceptance: the test is green.
- Depends on: S1

### S5 Blast application layer
- Package: server
- Files:
  - create `server/src/modules/blast/constants.ts`: `MAX_HISTORY_FILES=10`, `HISTORY_PER_FILE=10`, `MAX_PRIOR_PRS=10`, `MAX_NOTE_CHARS=160`, `BLAST_SOURCE_EXT` (the TS/JS extensions). Inference: the spec gives no values.
  - create `server/src/modules/blast/ports.ts`:
    - Re-export the domain types.
    - `BlastRepositoryPort.getPull(workspaceId, prId)` returns `{ repoId, number, headSha, owner, name, files }` or `undefined`.
    - `BlastIndexPort { blast, fileRank, indexedSymbols }` is typed with `../repo-intel/types.js`.
    - Also `SymbolExtractor`, `FileHistoryPort` and `BlastEvents { info(message, data) }`.
  - create `server/src/modules/blast/repository.ts`: Drizzle reads over `pullRequests` joined to `repos` (workspace-scoped) and `prFiles`. Mirror `smart-diff/repository.ts:10-25`.
  - create `server/src/modules/blast/service.ts`, a `BlastService` with two methods:
    - `getBlastRadius(ws, prId, events)`:
      - Throws `NotFoundError` for a PR outside the workspace.
      - When the facade returns no data, the downstream and `unindexed_symbols` lists are empty.
      - Writes exactly one `events.info`. With data, the message is `blast radius served from index`, with `prId`, `repoId`, `source:'index'`, `indexStatus`, `indexedSha`, the symbol and caller counts, and `reason` when degraded. Without data, the same fields plus `source:'none'` and the reason.
    - `getHistory(ws, prId)`:
      - Sends at most `MAX_HISTORY_FILES` paths, picking the most changed lines first.
      - `no_token` and `github_error` give `degraded:true`, the reason and an empty list.
- Skills: onion-architecture, drizzle-orm-patterns (repository), zod (no).
- Rules to honour:
  - Onion rules 1 and 5: constructor injection, and no adapter, db or fastify import in the service or ports.
  - Domain types are re-exported from `ports.ts`.
- Tests: add `server/test/blast-service.test.ts` with fake ports: the log line and fields for the index source and the none source, no-data degraded, the 404, history ordering, `no_token`, and `github_error`. Also assert the service constructor has no LLM dependency.
- Acceptance: the test is green and `pnpm -s lint:arch:imports` is clean.
- Depends on: S2, S3

### S6 Routes, container, registration, route test
- Package: server
- Files:
  - create `server/src/modules/blast/routes.ts`: `GET /pulls/:id/blast-radius` with `response: {200: BlastRadiusResponse}`, and `GET /pulls/:id/history` with `PrHistoryResponse`. Use `IdParams` and `getContext`. Logging is passed as `{ info: (m, d) => req.log.info(d ?? {}, m) }`, the same as `intent/routes.ts:28-30`.
  - modify `server/src/platform/container.ts`:
    - Add imports after `:43` and a `_blastService` field after `:93`.
    - Add a lazy `blastService` getter after `:163` that wires `BlastRepository(this.db)`.
    - The closures are `this.repoIntel.getBlastRadius`, `.getFileRank` and `.getSymbolsInFiles`, plus `extractSymbols` from `adapters/codeindex/extract.js` and `new GitHubFileHistory(() => this.github())`.
  - modify `server/src/modules/index.ts` (`:13`, `:40`): register `blast`.
- Skills: fastify-best-practices, onion-architecture, zod.
- Rules to honour:
  - Onion rules 2 and 3: a route calls one use case and takes only `blastService` from the container.
  - Fastify response schemas.
- Tests: add `server/test/blast.it.test.ts`, following `smart-diff.it.test.ts:9-37`.
  - Seed the repo, PR, `pr_files` with patches, `repo_index_state`, `symbols` with `endLine`, `references` with `declFile`, `file_rank` and `file_facts`, including a test-file caller that has endpoints.
  - Overrides: `MockGitHubClient({history})`, `codeIndex`/`git`/`llm.*` objects that throw, and `secrets: new MockSecretsProvider()`.
  - Cases:
    - the full case parses with `BlastRadiusResponse`, has at least 2 callers and at least 1 endpoint, and crons only in `crons_affected`;
    - a symbol with no callers and its summary text;
    - `partial` returns data with `index_partial`, `failed` returns `index_failed`, and a repo never indexed returns `no_data`;
    - `REPO_INTEL_ENABLED=false` returns `flag_off`;
    - an unknown PR returns 404;
    - history ordering without the current PR;
    - a history request without the GitHub override returns `no_token` with status 200.
- Acceptance: `pnpm exec vitest run .it.test` is green (it skips without Docker), and `pnpm -s lint:arch:routes 2>&1 | grep blast` prints nothing.
- Depends on: S2, S4, S5

### S7 Client hooks
- Package: client
- Files:
  - create `client/src/lib/hooks/blast.ts`: `blastKeys.{radius,history}`, `useBlastRadius(prId)` and `usePrHistory(prId)` on `api.get`, with `enabled: !!prId`. Shared types use `import type`.
  - modify `client/src/lib/hooks/repo-intel.ts` (`:44`): the resync response type becomes `{ status; jobId?; degraded?; reason? }`.
- Skills: frontend-ui-architecture, react-best-practices.
- Rules to honour: the query key holds every input, and there is no `onError` toast.
- Tests: add `client/src/lib/hooks/blast.test.tsx`: the keys, and that no request is made without a `prId`.
- Acceptance: client `pnpm typecheck` and `pnpm test` are green.
- Depends on: S1

### S8 Messages
- Package: client
- Files: modify `client/messages/en/blast.json` (`:1-18`). Rewrite it with ICU plurals for every count. Keys:
  - `title`, `error`, `retry`, `badge`, `toggleSymbol`;
  - `stat.{symbols,callers,endpoints,crons}`, `view.{tree,graph}`;
  - `callerCount`, `noCallers`, `noDownstream`, `noSymbols`, `via`;
  - `reason.{flag_off,index_failed,index_partial,repo_too_large,no_data}`;
  - `resync.{action,pending,timeout,unavailable}`, `unindexed`;
  - `graph.{empty,ariaLabel,legend.{changed,callers,endpoints,crons}}`;
  - `history.{title,empty,noToken,error}`.
- Skills: none (JSON).
- Acceptance: the file parses as JSON, and every key that S9-S11 use exists.
- Depends on: —

### S9 BlastTree and BlastGraph
- Package: client
- Files: create `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastRadiusCard/_components/{BlastTree,BlastGraph}/`, each with `Name.tsx`, `index.ts`, `constants.ts`, `helpers.ts`, `styles.ts` and `Name.test.tsx`.
  - Tree:
    - Rows start expanded. The chevron is a `button` with `aria-expanded` and `aria-label`.
    - A caller is shown as `↳ file:line`, through `MonoLink` with `href=githubBlobUrl(repoFullName, indexed_sha, file, line)`, or as plain text when either value is null.
    - Depth-2 callers are indented and show "via".
    - Endpoint chips (`Globe`) and cron chips (`Clock`) are separate groups.
  - Graph:
    - An SVG with `role="img"`. Layout comes from a pure `layoutGraph` in `helpers.ts`.
    - Caller nodes are `<a href>` links, and crons use their own node style.
    - It has a legend and the empty text.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library.
- Rules to honour:
  - No index keys.
  - Use `count > 0 &&`, not a bare count.
  - Use CSS-variable longhands (`client/INSIGHTS.md:33,43`).
- Tests: caller href and `rel`, depth-2 "via", collapse and expand, crons separate from endpoints, graph nodes, the graph empty text.
- Acceptance: `pnpm test` is green.
- Depends on: S1, S8

### S10 PriorPrsCard
- Package: client
- Files: create `.../OverviewTab/_components/PriorPrsCard/` with the six files. Behaviour:
  - Collapsed by default, with a header button that has `aria-expanded` and shows the count.
  - Each row: `githubPrUrl` link, an `Avatar` with initials, and `author · relative date` (`useNow`).
  - `notes` appear when not empty.
  - An empty state, plus `noToken` and `error` hints.
- Skills: as S9.
- Tests: collapsed shows the count, expanded shows the rows and links, and the `no_token` hint.
- Acceptance: `pnpm test` is green.
- Depends on: S7, S8

### S11 BlastRadiusCard with degraded badge and Resync
- Package: client
- Files: create `.../OverviewTab/_components/BlastRadiusCard/` with the six files plus `useBlastResync.ts`.
  - Card header: a Tree | Graph segmented control made of two `Button`s with `aria-pressed`. Inference: the kit `Toggle` is a switch.
  - Stats row: the `blastStats` helper counts distinct values, and each stat has an icon.
  - Loading uses a skeleton, and error shows a retry.
  - The badge shows the `reason` text: above the data for `index_partial`/`repo_too_large`, and instead of the body otherwise.
  - Resync appears for every reason except `flag_off`.
  - Notes: the `unindexed` note, and the `noDownstream` and `noSymbols` texts.
  - `useBlastResync(repoId, prId)`:
    - Takes the baseline `updatedAt` at click time.
    - A `degraded` 202 sets the phase to `unavailable`.
    - Otherwise it polls `useRepoIntelStatus(repoId, true)` until `updatedAt` moves past the baseline, then invalidates `blastKeys.radius`.
    - `RESYNC_TIMEOUT_MS = 120_000` sets the phase to `timeout`. The timer is cleaned up.
- Skills: as S9.
- Rules to honour: no `fetch` in components; the `useEffect` only syncs the poll and the timer.
- Tests:
  - the counts and every degraded reason;
  - `index_partial` shows the badge and the data together;
  - no Resync for `flag_off`;
  - resync accepted then refetched, `no_handler`, and timeout (`vi.useFakeTimers`);
  - the Tree/Graph toggle.
- Acceptance: `pnpm test` is green.
- Depends on: S7, S8, S9

### S12 OverviewTab and page wiring
- Package: client
- Files:
  - modify `.../OverviewTab/OverviewTab.tsx` (`:8-25`): props `{prBody, prId, repoId, repoFullName}`. A grid holds IntentCard and BlastRadiusCard, PriorPrsCard spans the full width, and the description stays last.
  - modify `.../OverviewTab/styles.ts` (`:3-14`): add `grid` with `gridTemplateColumns: "repeat(auto-fit, minmax(480px, 1fr))"`.
  - modify `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (`:140`): pass `repoId` and `repoFullName`.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices.
- Tests: existing tests stay green.
- Acceptance: client `pnpm typecheck` and `pnpm test` are green.
- Depends on: S10, S11

### S13 Live verification (owned by the main session or the user, not the implementer)
- Steps:
  1. Run the API and web from this branch, and resync `VilOstreiko/dev-digest` (`POST /repos/:id/resync`; it is still v2 at 5943deb).
  2. Open `poc/blast-radius-demo-callers`. Expect at least 2 callers at real `file:line` positions, at least 1 endpoint, and a link that opens the right GitHub line.
  3. Open `poc/blast-radius-demo-no-callers`. Expect the `renderTemplate` row with the no-callers text.
  4. Check the API log for `blast radius served from index`, with no index job or clone read at request time.
- Depends on: S6, S12

## Parallel groups
- Wave 1: S1 alone, because it touches both `vendor/shared` copies.
- Wave 2: S2, S3, S4, S7, S8. Their file lists are disjoint. S5 needs S2 and S3.
- Wave 3: S5, S9, S10. S6 cannot join because it needs S5 and must have a wave of its own.
- Wave 4: S6 alone (`container.ts`, `modules/index.ts`).
- Wave 5: S11. It is kept out of wave 4 because S6 owns that wave.
- Wave 6: S12, which imports S11.
- Wave 7: S13, which needs everything.

## Traceability matrix
| Criterion | Steps | Verification |
|---|---|---|
| P1 block on Overview, 4 counts | S11, S12, S3 | BlastRadiusCard.test, S13 |
| P1 callers `file:line` then endpoints | S9, S2 | BlastTree.test, blast.it.test |
| P1 at least 2 real callers and 1 endpoint on demo PR | S2, S5, S6 | blast.it.test, S13 |
| P1 link opens GitHub line | S9 | href assertion, S13 |
| P1 no-callers text | S3, S11 | blast-domain.test, BlastRadiusCard.test, S13 |
| P1 incomplete-index badge with reason | S2, S11 | repo-intel-blast.test, BlastRadiusCard.test |
| P2 read from index, no rebuild, logged | S2, S5, S6 | throwing codeIndex/git stubs, blast-service.test, S13 log |
| P2 `BlastRadiusResponse` validation | S1, S6 | route schema, it test `.parse`, `cmp` |
| P2 flat → grouped unit test | S3 | blast-domain.test |
| P2 no LLM | S5, S6 | throwing `llm` overrides |
| P2 declaring file excluded | S2 | repo-intel-blast.test |
| P2 limits from constants | S2 | repo-intel-blast-limits.test |
| P2 `degraded` and `reason` reach UI | S2, S5, S11 | it test, BlastRadiusCard.test |
| P3 collapse/expand | S9 | BlastTree.test |
| P3 Graph and toggle | S9, S11 | BlastGraph.test, BlastRadiusCard.test |
| P3 Prior PRs via GitHub | S1, S4, S5, S6, S10 | github-file-history tests, it test, PriorPrsCard.test |
| P3 crons separate | S3, S9 | domain and tree/graph tests |
| P3 sorted by rank | S3, S5 | `orderDownstream` test |
| P3 Resync button | S11 | resync flow tests |
| P3 strings from blast.json | S8-S11 | review: no literal English in new `.tsx` |

## Contract & cross-package changes
- `brief.ts` and `adapters.ts` change in both copies (S1).
- New routes `/pulls/:id/blast-radius` and `/pulls/:id/history` (S6) back the `useBlastRadius` and `usePrHistory` hooks (S7). The existing `POST /repos/:id/resync` is reused.

## Verification commands
1. `server`: `pnpm -s typecheck`
2. `server`: `pnpm exec vitest run --exclude '**/*.it.test.ts'`
3. `server`: `pnpm exec vitest run blast.it.test`
4. `server`: `pnpm -s lint:arch:imports`, then `pnpm -s lint:arch:routes 2>&1 | grep -c blast` (expect 0)
5. root: `cmp server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts`
6. `client`: `pnpm typecheck`, then `pnpm test`

## Risks
- `getResolvedCallers` inner-joins `file_rank`, so callers in unranked files disappear. Accepted, because precision is preferred; the it test seeds `file_rank`.
- `enclosingFromRows` picks the nearest preceding symbol, so a caller can get the wrong label. S13 checks the real labels.
- The S2 `tryGetIndexState` change adds `degradedReason` to partial rows in `/index-state`. This is additive, and the client type already allows it.
- A fresh worktree fails typecheck until `reviewer-core` dependencies are installed (`server/INSIGHTS.md:42,45`).
- GraphQL cost grows with the number of paths. It is capped by `MAX_HISTORY_FILES`.

## Open questions
1. Values for `MAX_HISTORY_FILES`, `HISTORY_PER_FILE`, `MAX_PRIOR_PRS` and `MAX_NOTE_CHARS` (non-blocking). Default applied unless changed: 10, 10, 10, 160.

## Not found
- The specs give no numeric history limits.
- The UI kit has no segmented control: `Toggle` is a switch and `Tabs` is the page tabs.
- No pipeline writes `degradedReason: 'repo_too_large'` for a `partial` row today (`pipeline/full.ts:102` stores only `no_files`), so that reason is covered only by unit tests.
- There is no existing `OctokitGitHubClient` unit test; S1 sets the pattern.
