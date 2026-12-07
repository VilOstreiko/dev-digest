# Blast radius (server)

## Goal

Tell a reviewer what a PR's diff can affect: the symbols it changes, who calls them (as
`file:line`), and which HTTP endpoints and cron jobs sit behind those callers. Read it
from the persistent repo-intel index, with no AST or import-graph rebuild and no model
call, and say so plainly when the index is incomplete. Also list the merged PRs that
touched the same files before.

Builds on [m4-endpoint-extractor.md](m4-endpoint-extractor.md): endpoint and cron facts
come from the indexer v3 `file_facts`.

## Scope

### Contract (`@devdigest/shared`, both copies of `contracts/brief.ts` stay identical)

All changes are additive; `PrBrief` keeps validating.

- `BlastCaller` gains optional `depth` (`1 | 2`), `via` (name of the depth-1 caller a
  depth-2 caller reaches the symbol through, `null` at depth 1), `endpoints` and `crons`
  (the caller file's facts).
- `DownstreamImpact` gains optional `file` (declaring file of the symbol) and `kind`.
- New `BlastReason` enum: `flag_off`, `index_failed`, `index_partial`, `repo_too_large`,
  `no_data` (the values of repo-intel `DegradedReason`).
- New `BlastRadiusResponse = BlastRadius.extend({ degraded: boolean, reason:
  BlastReason.nullable(), index_status: enum(full, partial, degraded, failed, none),
  indexed_sha: string | null, unindexed_symbols: array({ file, name }) })`.
- New `PrHistoryResponse = PrHistory.extend({ degraded: boolean, reason:
  enum(no_token, github_error).nullable() })`.

### Module and routes

- New module `modules/blast/`: `routes.ts` → `service.ts` → `repository.ts`, pure
  `domain.ts`, `ports.ts`, `constants.ts`; the service is built lazily in
  `platform/container.ts` (cross-module pieces such as `repoIntel.getBlastRadius` and the
  symbol extractor arrive as closures); registered by hand in `modules/index.ts`.
- `GET /pulls/:id/blast-radius` → `BlastRadiusResponse`; `GET /pulls/:id/history` →
  `PrHistoryResponse`. `:id` is the PR UUID. Both validate the response with the route
  zod schema, resolve tenancy with `getContext` and return 404 for a PR outside the
  workspace. Neither route calls the container directly beyond `getContext` and the blast
  service.
- The repository reads the PR (`pull_requests`: repo, number, head sha), its files
  (`pr_files`: path, patch) and the repo's `full_name`.

### Changed symbols (pure, `domain.ts`)

- For each file, the changed old-side lines come from its `patch`: a `-` line marks its
  old line number; a run of `+` lines marks the old line just before it (the hunk's old
  start when the run opens the hunk). Context lines do not count.
- A symbol is changed when its indexed range `[line, end_line]` contains one of those
  lines. A file whose `patch` is null (binary, too large) counts all of its indexed
  symbols as changed.
- Names declared on `+` lines (found with the existing symbol extractor, injected as a
  closure) that the index does not have for that file are returned as
  `unindexed_symbols`. They get no callers.

### repo-intel facade fixes (`getBlastRadius`)

`getBlastRadius(repoId, changedFiles, opts?)` gains an optional `changedLines:
Record<path, number[]>`; when present, only symbols whose range contains one of the
file's lines are used (a file missing from the record keeps all its symbols). Rows of
`changedSymbols` carry `line` and `endLine`.

- **Persistent path only.** The ripgrep fallback is not used for blast. With the flag
  off, no index state or an unusable index the facade returns no data plus the reason.
- **Reasons.** Flag off → `flag_off`. No state or no `last_indexed_sha`, or status
  `degraded` (no clone) → `no_data`. Status `failed` → `index_failed`, no data. Status
  `partial` → the data **and** `degraded: true` with `stats.degradedReason` when the
  pipeline stored one (`repo_too_large`), otherwise `index_partial`. Status `full` →
  `degraded: false`, `reason: null`.
- **Declaring file.** Callers whose file is the symbol's declaring file are dropped
  explicitly, not only through `file_edges`.
- **Test files.** Callers in test paths (`*.test.*`, `*.spec.*`, `test/`, `tests/`,
  `__tests__/`, `e2e/`; patterns in `repo-intel/constants.ts`) are dropped before the cap.
- **Depth.** Depth-1 callers are the resolved references to the changed symbol. Depth-2
  callers are the resolved references to each depth-1 caller's enclosing symbol, declared
  in that caller's file, attributed to the original changed symbol with `via`. The walk
  stops at `BFS_DEPTH`. A file already listed for that symbol is not repeated.
- **Cap.** At most `MAX_CALLERS_PER_SYMBOL` callers **per changed symbol** (today the
  slice caps the whole list): all depth-1 callers by file rank desc first, then depth-2 by
  rank desc.
- **Facts.** `factsByFile` covers every returned caller file, depth 2 included.
- Both limits are read from `repo-intel/constants.ts`; no literal `20` or `2` elsewhere.

### Grouping (pure, `domain.ts`)

- `toDownstream(changedSymbols, callers, factsByFile)` maps the flat callers list to one
  `DownstreamImpact` per changed symbol: callers as `{ name, file, line, depth, via,
  endpoints, crons }`, depth 1 before depth 2; `endpoints_affected` and `crons_affected`
  are the sorted, de-duplicated union over its callers' facts. Endpoints and crons stay
  separate lists. A symbol with no callers is kept with empty lists.
- Symbols are ordered by the declaring file's rank desc, then caller count desc, then
  name.
- `summary` is built deterministically, e.g. `2 changed symbols · 14 callers · 3
  endpoints · 1 cron`, or `1 changed symbol, no downstream callers found.`; no model
  call.
- Counts shown by the client are derived from the response: distinct changed symbols,
  callers, endpoints and crons over all symbols.

### Logging

- Each blast request logs one `info` line through the request logger with `prId`,
  `repoId`, `source: 'index'`, `indexStatus`, `indexedSha`, symbol and caller counts,
  and the message `blast radius served from index`. A degraded answer logs the reason
  with `source: 'none'`. Nothing in the path reads the clone, parses files beyond the
  patch's `+` lines, or rebuilds the graph.

### Prior PRs

- `GitHubClient` (`adapters.ts`, both shared copies) gains
  `listFileHistoryPrs(repo, paths, opts)`; `OctokitGitHubClient` implements it with one
  aliased GraphQL query: for each path `history(path:, first: N)` on the default branch
  with `associatedPullRequests(first: 1) { number title mergedAt author { login } body }`.
  `adapters/mocks.ts` gets a fixture-backed implementation.
- The service asks for at most `MAX_HISTORY_FILES` changed paths (most changed lines
  first), drops the current PR and unmerged PRs, merges by PR number, sets `files_overlap`
  to the changed paths that PR touched, and returns at most `MAX_PRIOR_PRS`, ordered by
  overlap size desc, then `merged_at` desc. `notes` is the first non-empty line of the PR
  body, cut to `MAX_NOTE_CHARS`; empty when there is none.
- No token → empty list, `degraded: true`, `reason: 'no_token'`. A GitHub error →
  empty list, `reason: 'github_error'`; the route still returns 200.

## Acceptance criteria

- (P1) On a PR that changes a shared helper (`poc/blast-radius-demo-callers`), the
  response has, for that symbol, at least 2 callers that are real call sites at the stated
  `file:line`, and at least 1 HTTP endpoint.
- (P1) On a PR whose changed symbol has no callers (`poc/blast-radius-demo-no-callers`),
  the symbol is listed with empty callers and `summary` says no downstream callers were
  found.
- (P1/P2) On a repo with a `partial` index the response carries data, `degraded: true`
  and `reason: 'index_partial'`; with `failed` it carries `index_failed` and no data;
  with the flag off, `flag_off`; for a repo never indexed, `no_data`.
- (P2) The response passes `BlastRadiusResponse` validation in the route schema, and the
  two `brief.ts` copies stay identical (`cmp`).
- (P2) A unit test covers `toDownstream`: a flat callers list over two symbols with depth
  1 and 2, a shared caller file, test-file rows removed upstream, endpoints and crons in
  separate lists, and a symbol without callers.
- (P2) A unit test of the facade shows that a caller in the declaring file is not
  returned, that the cap is per symbol (two symbols with 15 callers each → 30 callers),
  that depth-2 callers appear only after depth-1 and carry `via`, and that both limits
  come from `constants.ts`.
- (P2) A unit test of the old-side line parser covers a pure insertion, a replacement, a
  deletion and a file with a null patch; context lines change nothing.
- (P2) The log shows `blast radius served from index`; no ripgrep, clone read or index
  job runs during the request (asserted with a mocked `CodeIndex`/`GitClient` that fails
  if called).
- (P2) No LLM adapter is called on either route.
- (P3) `GET /pulls/:id/history` returns merged PRs that touched the changed files, without
  the current PR, ordered as specified; without a token it returns `no_token` and 200.
- (P3) Symbols are ordered by declaring-file rank; crons come in `crons_affected`, never
  in `endpoints_affected`.
- Typecheck and unit tests pass; `lint:arch:imports` reports nothing new; no new container
  calls in routes beyond the baseline.

## Out of scope

- MCP `get_blast_radius` wiring (the stub stays).
- An optional LLM summary of the blast radius.
- Endpoints and crons of the declaring file itself (only callers' facts are attributed).
- Depth beyond `BFS_DEPTH`; caching blast or history responses; storing them in
  `pr_brief`.
- Resolving job kinds registered through constants (E4); a live cron on `dev-digest`
  (crons are covered by fixture tests).
- Schema changes and migrations.
