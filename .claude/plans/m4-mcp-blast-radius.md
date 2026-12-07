# Development Plan: MCP devdigest_get_blast_radius, working implementation
Status: READY
Slug: m4-mcp-blast-radius

## Goal
Replace the stub `devdigest_get_blast_radius` with a read tool. It calls `GET /pulls/:id/blast-radius` and `GET /pulls/:id/history` and returns the same map as the PR page's Blast radius block. Done when the blast-radius acceptance criteria in `mcp/specs/m4-devdigest-mcp.md` (section "Blast radius tool") pass, and `npm run typecheck`, `npm test` and `npm run build` pass in `mcp/`.

## Agreed decisions (user, 2026-12-07)
1. Full implementation in the style of the other tools: own domain formatter, `response_format` concise/detailed, `limit` on symbols, `fitBudget`.
2. Prior PRs are part of the same tool (two parallel API calls); the tool count stays five.
3. Read-only: a degraded index is a normal result with reason text and a "Re-sync index" hint; the tool never calls `POST /repos/:id/resync`.
4. Concise lists every caller site of each shown symbol, as the card does; `limit` defaults to 20 symbols.
5. Background-job labels match the UI exactly: `job:<kind>` → `<kind> (on demand)`; cron expression → `<expr> (<frequency>)` with the client's frequency words; the `job:` prefix is never shown.
6. The spec lives in the existing `mcp/specs/m4-devdigest-mcp.md` (section "Blast radius tool"), not in a new file.
7. Lenient parsing: `reason` and `index_status` are parsed as strings, an unknown `reason` maps to a generic text and an unknown `index_status` is shown as is, instead of a contract error.

## Scope
- In: `mcp/src` (API client, local schemas, new domain module, tool, server wiring, instructions); `mcp/test`; `mcp/README.md`, `mcp/CLAUDE.md`, `mcp/scripts/smoke.ts`.
- Out: server, client and `vendor/shared` changes; triggering a re-sync; the graph view; a separate prior-PRs tool; spec edits (done with this plan).

## Context applied
- `mcp/CLAUDE.md`: no `@devdigest/shared` imports; local zod in `src/api/schemas.ts`; tool titles, descriptions and error texts are a contract; flat inputs; tool name and `TOOL_ORDER` position unchanged; logs only via `deps.log`.
- `mcp/INSIGHTS.md`: handlers annotated `Promise<CallToolResult>`; the SDK skips `outputSchema` validation on `isError`.
- `server/src/modules/blast/routes.ts:11-29`: both routes take the PR UUID; 404 for an unknown PR, otherwise 200 with `degraded`/`reason`.
- `server/src/vendor/shared/contracts/brief.ts:45-142`: `BlastRadiusResponse`, `PrHistoryResponse` (server and client copies identical).
- `server/src/modules/repo-intel/constants.ts` / `server/src/modules/blast/constants.ts`: ≤20 callers per symbol, ≤10 prior PRs, 160-char notes; symbol count unbounded.
- `client/.../BlastRadiusCard/helpers.ts`: `blastStats`, `describeCron` + `scheduleOf`, `canResync`; `useCronLabel.ts`: label `"{name} ({frequency})"`; `client/messages/en/blast.json`: reason, empty, unindexed, cron frequency and prior-PR texts.
- `client/.../BlastRadiusCard/BlastRadiusCard.tsx`: degraded with no downstream hides the body; unindexed note last.
- `mcp/src/api/schemas.ts` (`RunSummary.status`) and `mcp/src/domain/format.ts`: precedent for lenient strings mapped in the domain.
- `mcp/src/api/resolve.ts:64-77`: `withPr` re-runs `fn` after a 404 on a stale cached id, so both calls run inside `fn`.
- `mcp/src/domain/errors.ts:47-50`: a 404 with repo and pr in context already maps to "PR #n not found in …".
- `.claude/skills/pr-self-review/routing.json`: `mcp/**` routes to `zod`; `typescript-expert`, `security` as fallbacks.

## Steps

### S1 API client and local response schemas
- Files:
  - `mcp/src/api/schemas.ts`: add `BlastCaller`, `DownstreamImpact`, `BlastRadiusDto` mirroring `brief.ts`; `reason: z.string().nullable()`, `index_status: z.string()`; add `PrHistoryItem`, `PrHistoryDto` (`reason: z.string().nullable()`); export `z.infer` types.
  - `mcp/src/api/client.ts`: `getBlastRadius(prId)` and `getPrHistory(prId)`, both `GET ['pulls', uuidSegment(prId, 'PR id'), 'blast-radius' | 'history']`.
- Skills: zod; security (fallback) for `client.ts`.
- Tests (`mcp/test/api-client.test.ts`): URLs; an unknown `reason` parses; missing `downstream` → `contract`; non-UUID id → `validation` with no fetch.
- Depends on: —

### S2 Domain module `mcp/src/domain/blast.ts`
- Pure functions, no I/O:
  - `blastStats(changed, downstream)`: copy of the client semantics (unique `file:name` symbols, unique `file:line` callers, endpoints and jobs from callers and from `*_affected`).
  - `jobLabel(cron)`: port of `describeCron` + `scheduleOf` + `useCronLabel`: `job:x` → `x (on demand)`; 5-field cron → `<expr> (<frequency>)` with `every minute`, `every N minutes`, `hourly`, `every N hours`, `daily`, `weekly`, `monthly` (singular forms for N = 1 as in `blast.json`); unrecognised → raw.
  - `REASON_TEXT` (wording from `blast.json`) and `reasonText(reason)` with fallback `Blast radius is degraded (<reason>).`; `canResync(reason)` (false only for `flag_off`); `HISTORY_TEXT` (`no_token`, `github_error`, `unavailable`).
  - `BlastRadiusOut` and `formatBlastRadius({ repo, pr, blast, history | { failed: true }, limit, format })` using `fitBudget`, `dropEmpty`, `Formatted` from `./format.js`.
- Structured shape (`BlastRadiusOut`): `repo`, `pr`, `degraded`, `reason?`, `reason_text?`, `index_status?` + `indexed_sha?` (detailed), `stats{symbols, callers, endpoints, background_jobs}`, `symbols[{symbol, file?, kind?, caller_count, callers[{location, via?, name?, depth?, endpoints?, background_jobs?}], endpoints[], background_jobs[]}]` (concise caller = `location` + `via`), `total_symbols`, `unindexed_symbols?`, `prior_prs[{number, title, author, merged_at, notes?, files_overlap?}]` (`files_overlap` detailed), `prior_prs_status` (`ok | no_token | github_error | unavailable`, raw string if unknown), `truncated?`, `hint?`. All job strings already labelled via `jobLabel`.
- Text (concise, no emoji):
  - `acme/api#123 blast radius: 3 symbols · 7 callers · 2 endpoints · 1 background job`
  - degraded: `Degraded: <reason_text>` + hint line; with no downstream the symbol list is skipped.
  - per symbol `1. <symbol> (<kind>) <file> — N callers`, callers `   - file:line[ via X]`, then `   endpoints: …`, `   background jobs: …`.
  - empty states from `blast.json` (`No changed symbols in indexed files.`, `N changed symbols, no downstream callers found.`).
  - `New in this PR, not indexed yet: a, b`.
  - `Prior PRs touching these files (n):` then `- #98 <title> — <author>, merged <YYYY-MM-DD>[ — notes]`, or the history status text / `No prior PRs touched these files.`
  - truncation: `Showing K of M symbols. Raise limit (max 100) to see more.`
  - detailed caller line: `   - <name> file:line (depth 2 via X) — endpoints: …; jobs: …`; header adds `index <status> @ <sha7>`.
- Degraded hint (when `canResync`): `Press "Re-sync index" in the Blast radius block on the PR page in DevDigest, then call this tool again; retrying before that returns the same result.` For `flag_off`: reason text only.
- Tests (`mcp/test/blast.test.ts`): stats parity (duplicate caller sites counted once); `jobLabel` table (`job:reindex`, `* * * * *`, `*/5 * * * *`, `*/1 * * * *`, `0 * * * *`, `0 */6 * * *`, `0 3 * * *`, `0 3 * * 1`, `0 3 1 * *`, an unrecognised expression) matching the client's `helpers.test.ts` expectations; each known reason, an unknown reason, `flag_off` without the resync hint; degraded with no downstream; unindexed line; prior PRs ok / `no_token` / unavailable; concise vs detailed fields; `limit` and an oversized fixture → `truncated` + hint, size ≤ `BUDGET_CHARS`.
- Skills: none matched (typescript-expert fallback).
- Depends on: S1

### S3 Tool, wiring, instructions
- Files:
  - `mcp/src/tools/get-blast-radius.ts`: inputs `repo`, `pr`, `limit: limitField(20)`, `response_format`; `outputSchema` matching `BlastRadiusOut` (no `status`); title `Get PR blast radius`; description: what it returns (changed symbols → callers, endpoints, background jobs, prior PRs; same as the PR page block), read-only and free, what `degraded` means and not to retry before a re-sync, use `devdigest_get_findings` for review results; `registerGetBlastRadius(server, deps: ToolDeps)`; handler as in `get-findings.ts`: `resolveRepo` → `withPr(repo.id, pr, prId => Promise.all([api.getBlastRadius(prId), api.getPrHistory(prId).catch(onlyApiError → log.warn + { failed: true })]))` → `ok(formatBlastRadius(...))`, `toToolError(err, { apiUrl, log, repo, pr })` in the catch.
  - `mcp/src/tools/shared.ts`: add `'getBlastRadius' | 'getPrHistory'` to `Api`.
  - `mcp/src/server.ts`: `registerGetBlastRadius(server, deps)`.
  - `mcp/src/domain/format.ts:489-504`: delete the stub `BlastRadiusOut` / `formatBlastRadius`.
  - `mcp/src/instructions.ts`: replace "(not implemented yet)" with a short description of what blast radius returns; stays 300-600 chars.
  - `mcp/test/helpers.ts`: `FakeData.blast` / `history`; `makeApi` stubs with a non-degraded default fixture.
  - `mcp/test/server.test.ts`: new title; replace the stub test with a smoke check (`degraded: false`, `stats`).
  - `mcp/test/format.test.ts`: remove the stub import and test.
  - new `mcp/test/get-blast-radius.test.ts`: happy path (both APIs called with the PR id, `structured` matches); history rejects with `ApiError('server')` → not an error, `prior_prs_status: 'unavailable'`; blast `not_found` → `isError` "PR #123 not found in acme/api"; unreachable → API-not-reachable text; unknown repo → `isError`; degraded `index_partial` → non-error with Re-sync hint; `limit: 1` → `truncated`.
- Skills: zod; typescript-expert fallback.
- Rules: `Promise<CallToolResult>` annotation; `structuredContent` must satisfy `outputSchema`; `.optional()` only for fields `dropEmpty` may omit; `READ_ANNOTATIONS` unchanged.
- Depends on: S1, S2

### S4 Docs and smoke
- `mcp/README.md`: tools table row (inputs `repo`, `pr`, `limit` 1-100 default 20, `response_format`; returns symbol map, stats, background jobs, prior PRs, degraded reason + Re-sync hint); Inspector checklist (same symbols/callers as the PR page; degraded repo returns a reason, not an error); smoke description.
- `mcp/scripts/smoke.ts`: call `devdigest_get_blast_radius` concise and detailed.
- `mcp/CLAUDE.md` Gotchas: `get_blast_radius` makes two API calls; history failure is soft; the tool never re-syncs; job labels mirror the client's `describeCron`, keep both in sync.
- Depends on: S3 (texts must match exactly)

## Parallel groups
- Wave 1: S1. Wave 2: S2. Wave 3: S3. Wave 4: S4.

## Contract & cross-package changes
- The MCP becomes a consumer of `GET /pulls/:id/blast-radius` and `GET /pulls/:id/history`. No contract change. The cron-label logic is now duplicated in `client/` and `mcp/`; the `jobLabel` test table mirrors the client's tests so drift shows up.

## Verification commands
1. `mcp`: `npm run typecheck`
2. `mcp`: `npm test`
3. `mcp`: `npm run build`
4. `mcp`: `npm run smoke -- --repo <owner/name> --pr <N>` (API running, repo indexed; responses under 10k estimated tokens)
5. Manual: `/mcp` restart in Claude Code, ask for the blast radius of the same PR, compare with its Overview tab.

## Risks
- Over-budget output (20 callers × many symbols): `fitBudget` over symbols, oversized-fixture test.
- Server adds an enum value: lenient strings, generic reason text.
- Stale cached PR id: both calls run inside `withPr`.
- History hides a real outage: the blast call fails first with `isError`; a history-only failure is logged to stderr.
- Cron-label drift between client and MCP: mirrored test table, Gotcha in `mcp/CLAUDE.md`.
