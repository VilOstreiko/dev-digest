# Implementation Plan: PR Brief with navigation and verdict banner
Status: READY
Spec: `specs/2026-12-23-pr-brief.md` (SPEC-2026-12-23-pr-brief, revision 2) and `client/specs/2026-12-23-pr-brief-navigation.md` (SPEC-2026-12-23-pr-brief-navigation, revision 1)
Progress: S1–S12 are implemented in `9aad216`, S13–S17 in `05acca3`. S18–S19 fix the findings F12 and F21 of the review. A bullet marked "(rev 2)", "(S18)" or "(S19)" in an earlier step describes the final state; the step named in it makes the change, implemented steps are not executed again.
Slug: pr-brief
Execution mode: multi-agent

## Goal
A reviewer generates, reads and refreshes a stored PR Brief on the Overview tab, and opens its files in Files changed. Done when every AC below has its proof and `./scripts/verify.sh full reviewer-core server client` passes.

## Scope
- In: shared contracts, `pr_brief` storage, a single-call LLM mode in the three adapters, prompt and budget, `server/src/modules/brief`, brief UI, diff navigation, verdict banner; (rev 2) the commit of the stored PR files, loading the files when a generation starts, the answer schema in the token limit, refreshing the open PR page after a generation.
- Out: the non-goals of both specs, README updates, new behaviour for existing LLM callers.

## Requirements
Short IDs used in the whole plan: `B/AC-n` = `SPEC-2026-12-23-pr-brief/AC-n`, `N/AC-n` = `SPEC-2026-12-23-pr-brief-navigation/AC-n`. The source of every row is that AC.

| AC-ID | Requirement | Covered by | Proof |
|---|---|---|---|
| B/AC-1 (rev 2) | Block with "Generate brief" while there is no brief, no running generation and no failed last one | S11, S12 (already implemented) | test |
| B/AC-2 | Summary, risks and focus appear without a reload | S8, S10, S11 | test |
| B/AC-3 | Up to 6 risks, high first, title, first file, severity icon | S7, S11, S12 | test |
| B/AC-4 | Up to 6 focus items in model order, `file:line` + reason | S7, S11 | test |
| B/AC-5 | Text in place of an empty list | S11 | test |
| B/AC-6 | Intent and Blast side by side below the summary, always | S12 | test (both present), user (layout) |
| B/AC-7 | Names missing, outdated, incomplete, shortened, left-out inputs | S4, S5, S7, S11, S16 | test |
| B/AC-8 | Labels from the brief message catalogue | S10, S11 | test |
| B/AC-9 | A stored brief is shown, no generation starts | S7, S8, S10 | test |
| B/AC-10 | Generate/refresh replaces the stored brief | S7, S8, S11 | test |
| B/AC-11 | "Stale" when the SHA differs or is unknown | S6, S7, S11, S13, S16 | test |
| B/AC-12 | Skeleton while generating, after reload and in another tab | S7, S10, S11 | test |
| B/AC-13 | Second request returns the running generation | S7, S8 | test |
| B/AC-14 | Input holds listed facts only, no diff content | S4, S7 | test |
| B/AC-15 | "Risk Brief" model, new default; a chosen model with mandatory reasoning works too | S1, S8, S18 | test |
| B/AC-16 | Documents of enabled agents and skills, once each | S5 | test |
| B/AC-17 | 1,500 tokens per document, 5,000 in total | S4 | test |
| B/AC-18 (rev 2) | Input, instructions and answer schema at most 12,000 tokens | S4, S14 | test |
| B/AC-19 | Fixed cut order | S4, S14 | test |
| B/AC-20 | Continues without unavailable inputs | S5, S7 | test |
| B/AC-21 | Exactly one model call | S3, S7, S18 | test |
| B/AC-22 | Repeats only an unanswered request | S3, S18 | test |
| B/AC-23 | One log record per generation | S3, S7 | test |
| B/AC-24 | Invalid answer fails, no second question | S3, S4, S7 | test |
| B/AC-25 | Unknown references dropped and logged | S7 | test |
| B/AC-26 | Failure or 120 s → reason, Retry, previous brief kept | S2, S3, S7, S11, S16, S18 | test |
| B/AC-27 | Restart → state from before the generation | S2, S7 | test |
| B/AC-28 | Input text marked as untrusted | S4 | test |
| B/AC-29 | Markup shown as plain text | S11 | test |
| B/AC-30 | 404 for an unknown or foreign PR | S7, S8 | test |
| B/AC-31 (rev 2) | A generation loads the changed files at the head commit from GitHub first | S15, S16 | test |
| B/AC-32 (rev 2) | GitHub unavailable → continues with the stored files | S13, S16 | test |
| B/AC-33 (rev 2) | The brief is stored with the commit of the files it used | S13, S15, S16 | test |
| N/AC-1 | Focus item opens the diff with the file expanded, also a file loaded by the generation | S9, S12, S17, S19 | test |
| N/AC-2 | Scrolls to the line below the fixed headers | S9 | test (scroll target), user (visible below headers) |
| N/AC-3 | No line or line not shown → file header | S9 | test |
| N/AC-4 | Risk files open the same way, first line of a range | S11, S12 | test |
| N/AC-5 | File not in the diff → message, stay on Overview | S12, S17, S19 | test |
| N/AC-6 | The same reference scrolls again | S12 | test |
| N/AC-7 | Expanded risk shows explanation and other files | S11 | test |
| N/AC-8 | Separate, accessible expand button | S11 | test |
| N/AC-9 | Banner with the newest review | S10, S11 | test |
| N/AC-10 | Banner shows the brief's summary | S11 | test |
| N/AC-11 | Summary only when no review has a verdict | S11 | test |
| N/AC-12 | A finished review appears without a reload | S10, S11 | test |

## Recommendations
1. B/AC-23, B/AC-26: add an opt-in single-call mode to `StructuredRequest`. SDK retries are invisible, OpenRouter ignores `timeoutMs` (`reviewer-core/src/llm/openrouter.ts:51-56`), `withTimeout` does not abort (`server/src/platform/resilience.ts:13`). Callers that do not opt in keep today's behaviour — applied
2. B/AC-27: keep "generating" in memory and write only the outcome to the database. After a restart the row still holds the earlier state, so no reaper is needed — applied
3. Change `pr_brief` by adding columns and making `json` nullable, dropping nothing. That is one migration without the `db:generate` hang (`server/INSIGHTS.md:16`) — applied
4. B/AC-11, B/AC-33 (rev 2): the PR list sync moves `head_sha` without the files (`server/src/modules/pulls/routes.ts:65-73`), so `head_sha` cannot say which commit the stored files belong to. A separate column on `pull_requests` does — applied (S13)
5. A "changed fragment" is a diff hunk. N spec edge "caller line outside the changed fragments" equals "line not shown in the diff", and hunks are what the tab shows. So every known line can be scrolled to — applied
6. B/AC-16: the clone already satisfies "default branch". `fetchPullHead` only creates a ref (`server/src/adapters/git/simple-git.ts:72-75`) and the working tree moves only through `sync` (`:77-89`). Text can be older than GitHub until a resync — applied, no change
7. Banner blockers: use the rule of the `VerdictBanner` in the Agent runs tab (CRITICAL, not dismissed; `ReviewRunAccordion.tsx:58`), through one shared helper. The Timeline's `run.blockers` can already differ from it — applied
8. Make OpenRouter honour `timeoutMs` for Intent and reviews too — `openrouter.ts:69` — proposed, declined by the user (separate task); S3 must not change callers that do not set `transportRetries`
9. One writer for "GitHub detail → database", used by `GET /pulls/:id` and by a generation. Today the route deletes and inserts without a transaction (`pulls/routes.ts:233-268`); with a second caller two loads could leave duplicate files or a wrong commit — applied (S15)
10. `getPullRequest` reads the PR and its files separately (`server/src/adapters/github/octokit.ts:94-104`). Reading the PR again after the files and comparing the SHA closes that gap. Files and commits are then read in parallel, so the number of round trips stays the same — applied (S15)
11. Pass the files of the generation to Blast radius instead of letting it read the table again. Otherwise a PR opened meanwhile could give the statistics and the blast radius different files, which the spec contract forbids — applied (S16)
12. After a generation, reset the cached Smart Diff instead of only invalidating it. With the old grouping a new docs file first lands in "core" and then moves into a group that is already collapsed (`DiffTab/helpers.ts:56`, `RoleGroup.tsx:33-35`), which breaks N/AC-1 — applied (S17)
13. The PR page replaces itself with an error screen when a background refetch fails (`page.tsx:123`). S17 adds such refetches, so the error screen must appear only when there is no PR data — applied (S17)
14. Choose the reasoning setting from OpenRouter's `/models` before the call, instead of sending `enabled: false` and repeating after a 400. Models with mandatory reasoning answer 400, and a repeat after a 400 is not allowed by B/AC-22 — applied (S18)
15. Read the PR detail from the query cache inside `useRefreshAfterGeneration` instead of passing it through props. `OverviewTab.tsx` and `page.tsx` then stay as they are — applied (S19)

## Context applied
- `server/src/modules/intent/service.ts:66-119` — neighbour for ports, in-flight map and 404.
- `server/INSIGHTS.md:17` — brief tests must inject `llm.openrouter` or `MockSecretsProvider`.
- `server/INSIGHTS.md:25-26` — `domain.ts` imports neither `constants.ts` nor `ports.ts`; limits are parameters, input types live in `domain.ts`.
- `server/INSIGHTS.md:18` — other modules reach the brief only as closures from the container.
- `client/INSIGHTS.md:14,26,36` — types only from `@devdigest/shared`; mutation errors already toast; tests use `fireEvent`.
- `reviewer-core/src/intent/classify-prompt.ts:53-143` — pattern for a non-review prompt.
- `server/src/modules/brief/service.ts:142,192-207` — saves `pull.headSha` and reads stored files; changed by S16.
- `server/src/platform/resilience.ts:13,46` — `withTimeout` does not cancel; `withRetry` and the `octokit` package's own retry and throttling plugins can wait long, so the generation needs its own bound.
- `client/src/lib/hooks/smart-diff.ts:20-32` — pattern for a refresh when something running has ended.
- `BriefInputReason` and `client/messages/en/brief.json:34-43` already express `missing`, `outdated` and `incomplete` for `files`; two entries for one kind have different list keys (`BriefSummary.tsx:128`). No new label is needed.
- `client/.../BriefSummary.tsx:49-83` and its tests already match B/AC-1 rev 2.
- Live runs of 2026-12-24, about 5,100 input tokens, `~deepseek/deepseek-v4-flash-latest`: as sent today, two of three runs spent the whole output limit (4,000 and 12,000) and failed; `reasoning: {effort: "low"}` 4 of 5 valid; `reasoning: {enabled: false}` 5 of 5 valid with about 1,300 output tokens in 5–7 s.
- Live runs of 2026-12-24, `openai/gpt-oss-20b` and `mistralai/mistral-5-nano`: `enabled: false` → 400 "Reasoning is mandatory…", `effort: "low"` → 200.
- `reviewer-core/src/llm/openrouter.ts:174-187` already fetches `/models` but drops `reasoning`; `server/src/platform/container.ts` keeps one provider per key, so a cache inside the provider survives between generations.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server, client | `src/vendor/shared` | contracts |
| reviewer-core | `src/llm`, `src/brief` | adapter, pure domain |
| server | `src/modules/brief` | domain, service, ports, repository, route |
| server | `src/modules/project-context`, `src/modules/pulls`, `src/adapters` | service/repository, route, adapter |
| client | `lib/hooks`, `components/diff-viewer`, PR route `_components` | hooks, shared UI, route UI |
| server | `src/modules/pulls`, `src/modules/blast`, `src/platform`, `src/db` | service, ports, repository, route; transaction runner; schema and seed |

## Diagrams
Step dependencies:
```mermaid
flowchart LR
  subgraph W1["Wave 1 · B1 (done)"]
    S1[S1 contracts]
    S2[S2 storage]
  end
  subgraph W2A["Wave 2 · B2 (done)"]
    S3[S3 single-call LLM]
    S4[S4 prompt and budget]
  end
  subgraph W2B["Wave 2 · B3 (done)"]
    S9[S9 diff target]
    S10[S10 hooks and messages]
    S11[S11 brief components]
    S12[S12 page wiring]
  end
  subgraph W3["Wave 3 · B4 (done)"]
    S5[S5 documents]
    S6[S6 head SHA]
    S7[S7 brief module]
    S8[S8 routes and container]
  end
subgraph W4["Wave 4 · B5 (done)"]
    S13[S13 commit of the files]
    S14[S14 schema in the budget]
  end
subgraph W5["Wave 5 · B6 (done)"]
    S15[S15 one PR writer]
    S16[S16 generation loads files]
  end
subgraph W6["Wave 6 · B7 (done)"]
    S17[S17 page refresh]
  end
subgraph W7["Wave 7 · B8"]
  S18[S18 avoid reasoning]
  S19[S19 first visit of Overview]
end
  S1 --> S3
  S1 --> S4
  S1 --> S10
  S1 --> S7
  S2 --> S7
  S3 --> S7
  S4 --> S7
  S5 --> S8
  S7 --> S8
  S10 --> S11
  S9 --> S11
  S9 --> S12
  S11 --> S12
  S4 --> S14
  S8 --> S13
  S13 --> S15
  S13 --> S16
  S15 --> S16
  S12 --> S17
  S16 --> S17
S16 --> S18
S17 --> S19
```

One generation:
```mermaid
sequenceDiagram
  participant R as brief/routes.ts
  participant S as BriefService
  participant U as PullsService
  participant D as Database
  participant P as Ports (intent, blast, documents)
  participant L as LLM adapter
  R->>S: start(workspaceId, prId)
  S-->>R: generating true
  S->>U: refreshDetail, at most 20 s
  alt GitHub available
    U->>D: one transaction: PR row, files, commits
  else unavailable or too slow
    S->>S: log it, go on with the stored files
  end
  S->>D: read files and their commit in one statement
  S->>P: collect facts, blast from these files, each guarded
  S->>S: fit messages and answer schema to 12,000 tokens
S->>L: completeStructured (single-call mode, avoid reasoning, signal)
  alt valid answer
    S->>D: save brief, commit of the files, error null
  else failure or deadline
    S->>D: save error only
  end
  S->>S: write one log record, clear running
```

## Constraints
- No new code comments; everything in English (user rule).
- `contracts/brief.ts` and `contracts/platform.ts` stay identical in both vendored copies.
- `lint:arch` baselines are never raised; applied migrations are never edited.
- No log record contains the PR description, intent, document text or a secret.
- (rev 2) No agent migrates or writes to the shared `devdigest` database. Every `db:*` command that connects gets `DATABASE_URL=…/devdigest_pr_brief`.
- (rev 2) `pull_requests.files_sha` is written only together with the files, in the same transaction. The list sync, the statistics backfill and `polling/routes.ts` never set it.

## Steps

### S1 Shared contracts and model default
- Package: server, client
- Covers: B/AC-15 (and the contracts used by B/AC-2, B/AC-7, B/AC-23, B/AC-26)
- Files:
  - modify `server/src/vendor/shared/contracts/brief.ts` (`:179-186`) and `client/src/vendor/shared/contracts/brief.ts` (`:179-186`), with the same text:
    - `ReviewFocusItem {file, line, reason}`.
    - `BriefInput {kind, path: string|null, reason}`; kinds `intent, blast, description, files, document`; reasons `missing, unreadable, too_large, not_cloned, outdated, incomplete, shortened, left_out`.
    - `PrBriefError {code, key: string|null}`; codes `missing_api_key, rate_limited, provider_error, timeout, invalid_answer, internal_error`.
    - `PrBrief`: `summary` (non-empty), `risks` (array of `Risk` with 1–3 `file_refs`, max 6), `review_focus` (max 6), `intent` and `blast` nullable, `missing: BriefInput[]`, `head_sha` nullable (rev 2, S13), `stale`, `generated_at`, `history` optional.
    - `PrBriefResponse {generating, error: PrBriefError|null, brief: PrBrief|null}`.
  - modify `server/src/vendor/shared/adapters.ts` (`:55-70`) and `client/src/vendor/shared/adapters.ts` (`:55-64`) — `StructuredUsage {tokensIn, tokensOut, costUsd}`; optional `signal`, `transportRetries`, `onAttempt(n)`, `onUsage(usage)` on `StructuredRequest`.
  - modify `server/src/vendor/shared/contracts/platform.ts` (`:59-65`), `client/src/vendor/shared/contracts/platform.ts` (`:59-65`), `client/src/lib/feature-models.ts` (`:28-34`) — `risk_brief` default `openrouter` / `deepseek/deepseek-v4-flash`.
- Skills: zod, onion-architecture, frontend-ui-architecture
- Rules to honour: enums for fixed values; `nullable` over `optional` for "not available"; export schema and inferred type. Leave `Risk` and `Risks` unchanged (`server/test/contracts.test.ts` asserts them).
- Tests (for test-writer):
  - update `server/test/settings-models.it.test.ts` (`:54-57`) → unset `risk_brief` resolves to the new default; a chosen model is kept (B/AC-15).
  - add cases to `server/test/brief-contract.test.ts` → null `intent`/`blast` accepted, empty `summary` rejected.
- Acceptance: typecheck passes in server and client; both `brief.ts` copies are identical.
- Depends on: —

### S2 Storage
- Package: server
- Covers: B/AC-26, B/AC-27
- Files:
  - modify `server/src/db/schema/reviews.ts` (`:67-72`) — `prBrief`: `json` nullable; add `headSha` text, `generatedAt` timestamptz, `error` jsonb, all nullable.
  - create the generated `0017_*.sql` and `meta/` through `pnpm db:generate`.
- Skills: drizzle-orm-patterns, postgresql-table-design, onion-architecture
- Rules to honour: TIMESTAMPTZ; the primary key already is the foreign key, so no index is needed.
- Tests: none — S7 and S8 integration tests cover the table.
- Acceptance: the SQL has only `DROP NOT NULL` and `ADD COLUMN`; a second `pnpm db:generate` reports no changes.
- Depends on: —

### S3 Single-call mode in the LLM adapters
- Package: reviewer-core, server
- Covers: B/AC-21, B/AC-22, B/AC-23, B/AC-24, B/AC-26
- Files:
  - create `reviewer-core/src/llm/transport.ts`:
    - `LlmTransportError` with `kind: rate_limited | server_error | network | rejected`.
    - `sendWithRetries(send, {retries, signal, onAttempt, isConnectionError})`: calls `onAttempt` before each request; repeats only on 429, ≥500 or a connection error; waits about 1 s, then 4 s, stopping on abort; never repeats a timeout or an abort.
  - modify `reviewer-core/src/llm/openrouter.ts` (`:68-114`), `server/src/adapters/llm/openai.ts` (`:96-130`), `server/src/adapters/llm/anthropic.ts` (`:99-145`) — when `transportRetries` is set, use the helper, pass `{maxRetries: 0, timeout: timeoutMs, signal}` to the SDK and skip `withRetry`/`withTimeout`. Call `onUsage` after every answer, before parsing. In OpenRouter, a 200 without `choices` whose body error code is 429 or ≥500 counts as unanswered.
  (S18) `avoidReasoning` is honoured by the OpenRouter adapter only.
  - modify `reviewer-core/src/index.ts` (`:72-74`) — export the new symbols.
  - modify `server/src/adapters/mocks.ts` (`:90-106`) — call `onAttempt(1)` and `onUsage` before the schema check.
- Skills: onion-architecture
- Rules to honour: SDK errors are translated inside the adapter (rule 7); without `transportRetries` the code path is unchanged.
- Tests (for test-writer):
  - add `reviewer-core/test/openrouter-single-call.test.ts` (local HTTP server through `baseURL`, `transportRetries: 2`, `maxRetries: 0`):
    - 429 then valid → two requests, `onAttempt` 1 and 2, result returned (B/AC-22)
    - 400 → one request (B/AC-22)
    - invalid JSON → one request, `onUsage` called, throws (B/AC-24)
    - abort while hanging → rejects, no new request (B/AC-26)
  - add `server/test/llm-single-call.test.ts` — the 503-then-valid and invalid cases for OpenAI and Anthropic, with `OPENAI_BASE_URL`/`ANTHROPIC_BASE_URL` set to a local server (B/AC-21).
- Acceptance: reviewer-core tests and typecheck, and server typecheck, pass.
- Depends on: S1

### S4 Prompt, answer schema and token budget
- Package: reviewer-core
- Covers: B/AC-7, B/AC-14, B/AC-17, B/AC-18, B/AC-19, B/AC-24, B/AC-28
- Files:
  - create `reviewer-core/src/brief/brief-prompt.ts` — `BRIEF_SCHEMA_NAME`; `BriefAnswer` (trimmed non-empty summary, risks, review_focus, no maximum lengths, because extra items are cut and must not fail); `buildBriefMessages(input)`.
    - Input: title, description, intent, blast, files `{path, role, additions, deletions, ranges}`, documents `{path, text}`.
    - Fixed system text: the untrusted rule; refer only to listed files and lines; reasons come from the given facts and never claim code defects; order risks by severity and focus by reading order.
  - create `reviewer-core/src/brief/budget.ts`:
    - `truncateToTokens(text, max, count)`: grow a prefix by doubling, then binary search.
    - `selectDocuments(docs, {perDocument, total}, count)`: takes documents in order, the last fitting one shortened, the rest left out.
    - `fitBriefInput(input, maxTokens, count)`: cuts documents from the end, callers from the end, boilerplate/docs files, description, then other files with the fewest changed lines. It returns the cut input, the messages, the token total and `BriefInput[]` entries. The total and the limit include the answer schema (rev 2, S14).
    - Assumption: if everything on that list is gone and it still does not fit, blast symbols, endpoints and jobs are cut last, so B/AC-18 always holds.
  - modify `reviewer-core/src/index.ts` (`:52-61`) — exports.
- Skills: onion-architecture, zod
- Rules to honour: pure code, `count` is injected; `wrapUntrusted` labels are constants, and paths and names go inside the block; `INJECTION_GUARD` stays untouched.
- Tests (for test-writer):
  - add `reviewer-core/test/brief-prompt.test.ts` → every input text, including paths, is inside an untrusted block and a closing tag in it is escaped (B/AC-28); only the listed facts appear (B/AC-14).
  - add `reviewer-core/test/brief-budget.test.ts` → a 2,000-token document gives 1,500; four of 1,500 give three whole, one of 500, the fifth left out (B/AC-17); each cut stage starts only after the previous one is used up and is reported (B/AC-19, B/AC-7); 3,000 files and 500 symbols stay ≤ 12,000 (B/AC-18).
- Acceptance: `npm test` and typecheck pass in reviewer-core.
- Depends on: S1

### S5 Ordered documents of enabled agents
- Package: server
- Covers: B/AC-7, B/AC-16, B/AC-20
- Files:
  - modify `server/src/modules/project-context/ports.ts` (`:10-24`) and `repository.ts` (`:22-28`) — `listEnabledAgentIds(workspaceId)`, ordered by name, then id.
  - modify `server/src/modules/project-context/service.ts` (`:76-85`) — `documentsForEnabledAgents(workspaceId, repoId)` returns, in order and without duplicates, `{path, content}` or `{path, reason: missing | unreadable | too_large | not_cloned}`. Per agent: `getAgentPaths`, then `listInheritedPaths`. No attachments → empty list.
- Skills: onion-architecture, drizzle-orm-patterns
- Rules to honour: reuse `discover`, `attachmentStatus` and `MAX_DOCUMENT_BYTES`; the not-cloned `ConflictError` becomes a reason here.
- Tests (for test-writer):
  - update `server/test/project-context-service.test.ts` (the fake repository at `:30` needs the new method) → order; one entry for a shared document; each reason (B/AC-16, B/AC-20).
  - add a case to `server/test/project-context.it.test.ts` → a disabled agent, skill or link adds nothing (B/AC-16).
- Acceptance: existing project-context tests stay green.
- Depends on: —

### S6 Head SHA with the stored patches
- Package: server
- Covers: B/AC-11
- Files:
  - modify `server/src/modules/pulls/routes.ts` (`:257-267`) — add `headSha: detail.head_sha` to the existing update. (rev 2) S15 moves this whole write into `PullsService`; the route keeps the behaviour.
- Skills: onion-architecture, fastify-best-practices
- Rules to honour: no new `container.db` call in this legacy route.
- Tests (for test-writer): add `server/test/pulls-head-sha.it.test.ts` → GET `/pulls/:id` with a newer GitHub SHA stores it (B/AC-11).
- Acceptance: the `lint:arch:routes` call count does not grow.
- Depends on: —

### S7 Brief module
- Package: server
- Covers: B/AC-3, B/AC-4, B/AC-7, B/AC-9 … B/AC-14, B/AC-20, B/AC-21, B/AC-23 … B/AC-27, B/AC-30
- Files:
- create `server/src/modules/brief/constants.ts` — 12,000 / 5,000 / 1,500 tokens; 6 risks, 6 focus items, 3 files; `transportRetries` 2; output limit 12,000, which leaves room for models that cannot switch reasoning off; deadline 115 s, which leaves time to save and for the next poll; key name per provider.
  - create `server/src/modules/brief/domain.ts`:
    - `changedRanges(patch)` from the `@@` headers, skipping hunks with no new lines.
    - `parseFileRef(ref)`, `knownRefs(files, blast)`.
    - `sanitizeAnswer(answer, known, limits)`: drops unknown references; both ends of a range must be known (Assumption); keeps the first 6 / 6 / 3; sorts risks by severity, stable; returns the dropped references.
  - create `server/src/modules/brief/ports.ts` — repository, `IntentPort`, `BlastPort`, `DocumentsPort`, `RoleClassifier`, `BriefEvents`, and a model resolver returning `{provider, model, connect()}`, so a missing key is logged with its provider and model.
  - create `server/src/modules/brief/repository.ts` — `getPull` scoped to the workspace, `getChangedFiles` (rev 2, S16: files, their commit, the head SHA and the file count in one statement), `get` (json and error read with `safeParse`), `saveBrief` (clears the error; the SHA may be null), `saveError` (leaves the brief untouched).
  - create `server/src/modules/brief/service.ts` — `get(workspaceId, prId)` and `start(workspaceId, prId, events)`; the deadline is a constructor argument.
- Behaviour:
  - `start`: 404 check, then a synchronous check-and-set on a `Map` by PR id; the run continues in the background and never rejects.
  - `get`: reads the running flag before the database row; `error` is null while generating; `stale` is true when the brief's SHA is null or differs from the PR's (rev 2).
  - The deadline covers collecting facts and the call; on expiry abort the signal and save `timeout`. Save the outcome before clearing the running flag.
  - Blast: `index_partial` → used and `incomplete`; other degraded reasons or an exception → null and `missing`. A stale intent → used and `outdated`. An empty description → `missing`. Changed files: `missing`, `outdated` and `incomplete` as defined in S16 (rev 2).
  - Failure codes: `ConfigError` → `missing_api_key` with the key name; `LlmTransportError` 429 → `rate_limited`, otherwise `provider_error`; an error after `onUsage` → `invalid_answer`; anything else → `internal_error`.
  - One finish record with PR id, provider, model, tokens, cost, attempts, result and duration; a separate record for dropped references, each cut to 200 characters.
- Skills: onion-architecture, drizzle-orm-patterns, zod
- Rules to honour: the service imports no db, adapter or container; row types stay in the repository; only stored intent is read, never `derive` or `ensureForReview`.
- Tests (for test-writer):
  - add `server/test/brief-domain.test.ts` → hunk ranges, deletion-only and null patches; reference forms; dropping, limits and severity order (B/AC-3, B/AC-4, B/AC-25).
  - add `server/test/brief-service.test.ts` with fakes → two `start` calls make one LLM call (B/AC-13, B/AC-21); every missing-input case continues (B/AC-7, B/AC-20); invalid answer, missing key and a short deadline each save the error and keep the brief (B/AC-24, B/AC-26); exactly one finish record on success and on failure, without input text (B/AC-23); an SHA change during the run gives `stale` (B/AC-11); no patch text in the messages (B/AC-14).
- Acceptance: `pnpm -s lint:arch:imports` and typecheck pass.
- Depends on: S1, S2, S3, S4

### S8 Routes and wiring
- Package: server
- Covers: B/AC-2, B/AC-9, B/AC-10, B/AC-13, B/AC-15, B/AC-30
- Files:
  - create `server/src/modules/brief/routes.ts` — GET (200) and POST (202) `/pulls/:id/brief` with `IdParams` and `PrBriefResponse`; POST limited to 10 per minute as in `intent/routes.ts:24`; events bound to `req.log`.
  - modify `server/src/modules/index.ts` (`:15`, `:44`) — register `brief`.
  - modify `server/src/platform/container.ts` (`:171-195`) — `briefService` getter with closures over `pullsService.refreshDetail` (rev 2, S15 and S16), `intentService.get`, `blastService.getBlastRadius`, `projectContextService.documentsForEnabledAgents`, `classifyPath` with `SMART_DIFF_OPTIONS`, `resolveFeatureModel(…, 'risk_brief')` and `tokenizer.count`.
- Skills: onion-architecture, fastify-best-practices
- Rules to honour: `getContext` in each handler; one use case per handler; schemas on the route.
- Tests (for test-writer): add `server/test/brief.it.test.ts` with an injected `llm.openrouter` mock:
  - POST returns 202 generating; GET then returns the brief and later GETs make no call (B/AC-2, B/AC-9)
  - a second POST replaces the brief (B/AC-10); a POST during a run makes no second call (B/AC-13)
  - unknown PR and foreign PR → 404 on both routes (B/AC-30)
  - a second app on the same database, while the first app's call hangs, returns the earlier brief with `generating: false` (B/AC-27)
  - the call uses `deepseek/deepseek-v4-flash` (B/AC-15)
- Acceptance: the integration test passes; the route is reachable.
- Depends on: S5, S7

### S9 Target support in Files changed
- Package: client
- Covers: N/AC-1, N/AC-2, N/AC-3
- Files (`DV` = `client/src/components/diff-viewer`, `DT` = `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab`):
  - modify `DV/index.ts` (`:3-5`) and create `DV/target.ts` — type `DiffTarget {path, line: number|null}`.
  - modify `DV/DiffViewer/DiffViewer.tsx` (`:32-34`) — optional `target`; the matching file gets `defaultOpen` true and the target.
  - modify `DV/FileCard/FileCard.tsx` (`:53-55`, `:87`, `:120-130`) — on mount with a target, scroll the first added or context line with that new line number into view, otherwise the card root (instant, `block: "start"`).
  - modify `DV/CodeLine/CodeLine.tsx` (`:49-53`) — accept a `ref` for the row.
  - modify `DV/styles.ts` (`:8-13`) — `scrollMarginTop` = `var(--pr-header-h, 0px)` plus a constant for the sticky group header (about 56 px), for card and row.
  - modify `DT/_components/RoleGroup/RoleGroup.tsx` (`:26`, `:49-56`) — starts open when it holds the target.
  - modify `DT/DiffTab.tsx` (`:27-36`, `:100-114`) — optional `target`, passed in both orders.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: open state comes from initial props, no syncing effect; the only effect is the scroll.
- Design: `02-files-changed.png`
- Tests (for test-writer): update `DiffTab.test.tsx` with a stubbed `scrollIntoView` → a target in docs and one over 200 lines in original order are expanded (N/AC-1); the scrolled element holds the line (N/AC-2); a line outside the hunks and a null patch scroll the card (N/AC-3); after loading smart diff the scroll still happens (N/AC-2).
- Acceptance: existing DiffTab and FileCard tests stay green.
- Depends on: —

### S10 Hooks, messages, banner support
- Package: client
- Covers: B/AC-2, B/AC-8, B/AC-9, B/AC-12, N/AC-9, N/AC-12
- Files (`PR` = `client/src/app/repos/[repoId]/pulls/[number]/_components`):
  - create `client/src/lib/hooks/brief.ts` — `briefKeys`; `usePrBrief(prId)`: `staleTime: 0`, polls every 3 s while generating and every 15 s otherwise, which covers a generation or commit from another tab; `useGenerateBrief(prId)`: cancels the running query in `onMutate`, writes the 202 body to the cache in `onSuccess`.
  - modify `client/src/lib/hooks/reviews.ts` (`:41-49`, `:52-58`) — optional `pollMs` for `usePrRuns` and `usePrReviews`; without it nothing changes.
  - modify `client/src/lib/hooks/smart-diff.ts` (`:25-28`) — also invalidate `["pr-runs", prId]`.
  - create `PR/VerdictBanner/helpers.ts` — `reviewCounts(findings)`; modify `PR/VerdictBanner/index.ts` to export it and `PR/ReviewRunAccordion/ReviewRunAccordion.tsx` (`:57-58`) to use it.
  - modify `PR/VerdictBanner/VerdictBanner.tsx` (`:55-56`) — optional `action` node before the score.
  - modify `client/messages/en/brief.json` (`:1-19`) — labels, empty texts, input kinds and reasons, failure texts (`{key}` for the missing key), button names, severity names, "File not in this PR's diff".
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: no extra error toast; `import type` from shared.
- Tests (for test-writer):
  - add `client/src/lib/hooks/brief.test.tsx` → polls until `generating` is false, then the brief is in the cache (B/AC-2, B/AC-12); mounting sends only GET (B/AC-9).
  - update `client/src/lib/hooks/smart-diff.test.tsx` (`:31`) → `["pr-runs", "pr-1"]` is also invalidated (N/AC-12).
- Acceptance: the existing VerdictBanner tests pass unchanged.
- Depends on: S1

### S11 Brief components
- Package: client
- Covers: B/AC-1 … B/AC-5, B/AC-7, B/AC-8, B/AC-10 … B/AC-12, B/AC-26, B/AC-29, N/AC-4, N/AC-7 … N/AC-12
- Files (under `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/`; each new folder has `index.ts` and `styles.ts`):
  - create `BriefSummary/BriefSummary.tsx`, `helpers.ts` — section label with the "Stale" badge; empty card with "Generate brief"; skeleton while generating; failure reason with "Retry" above the previous brief; `VerdictBanner` with the brief's summary and a refresh `IconBtn`, or a plain summary card with the same button; list of `missing` inputs, documents by path. Newest review = the latest `created_at` with a verdict; its run is matched by `run_id`. Uses `usePrReviews` and `usePrRuns` with a 15 s poll. A load error gets an inline retry.
  - create `RiskAreas/RiskAreas.tsx`, `helpers.ts` — a section label and content without its own card (no border, background or outer padding), because it is shown inside the Intent card. Props: the risks, whether a generation is running, `onOpenFile`. While generating: a skeleton. With no risks: the "nothing flagged" text. Per risk: `role="img"` icon named by severity, title, first file as a button, separate chevron button with `aria-expanded` and the risk title in its name; expanded: explanation and other files. `parseFileRef` takes the first line of a range.
  - create `ReviewFocus/ReviewFocus.tsx` — its own card: ordered list, `file:line` as a button, reason as text, count pill; skeleton while generating.
  - modify `IntentCard/IntentCard.tsx` (`:20`, and the state branches `:32-39`, `:41-53`, `:57-79`, `:83-181`) — optional prop `footer?: React.ReactNode`. Move the repeated `<section style={s.card}>` into one module-level shell component in the same file. It renders the state's content, then, only when `footer` is set, a wrapper with the divider and the footer. All four branches use the shell. Texts, order and controls of the Intent block stay as they are.
  - modify `IntentCard/styles.ts` (`:75-81`, the `sources` divider is the pattern) — `footer` style is taken by the card's last line (`:103-110`), so add `footerSlot`: top border in longhands, space above and below the line.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour:
  - The shell is a component defined at module level, not a `renderX()` function and not declared inside `IntentCard`. This keeps an expanded risk open when the intent moves between states.
  - `IntentCard` knows nothing about risks; it only shows the slot.
  - Model text is a plain React text node, never the kit's `Markdown`; borders in longhands; neighbours `IntentCard` and `PriorPrsCard`.
- Design: `01-overview-brief.png` (Intent, divider and Risk areas in one card); `README.md` "States the images do not show"
- Tests (for test-writer), next to each component:
  - `BriefSummary.test.tsx` → every state above (B/AC-1, B/AC-11, B/AC-12, B/AC-26); a missing key is named; each missing input is listed (B/AC-7); banner values, counts and the brief's own summary (N/AC-9, N/AC-10); no verdict → no score (N/AC-11); new reviews data updates the banner (N/AC-12).
  - `RiskAreas.test.tsx` → severity name, first file, expand and collapse, a range opens with its first line, empty text (B/AC-3, B/AC-5, N/AC-4, N/AC-7, N/AC-8); skeleton while generating (B/AC-12); HTML and Markdown stay text (B/AC-29).
  - `ReviewFocus.test.tsx` → order, `file:line`, empty text, skeleton (B/AC-4, B/AC-5, B/AC-12).
  - update `IntentCard/IntentCard.test.tsx` (`renderCard` at `:45-51` takes an optional footer) → a given footer is shown in the loading, error, empty and ready states (B/AC-3); local state of the footer survives a change from loading to ready (N/AC-7); existing cases stay unchanged and without a footer.
- Acceptance: component tests pass; the existing `IntentCard` tests pass without edits to their assertions; no hard-coded labels.
- Depends on: S9, S10

### S12 Overview layout and navigation
- Package: client
- Covers: B/AC-1, B/AC-3, B/AC-6, N/AC-1, N/AC-4, N/AC-5, N/AC-6
- Files (`PR` as in S10):
  - modify `PR/OverviewTab/OverviewTab.tsx` (`:9-31`) — new props `files` and `onOpenFile(target)`; reads `usePrBrief(prId)`.
    - Order: BriefSummary; the existing two-column grid with `IntentCard` on the left and `BlastRadiusCard` on the right; ReviewFocus; Description.
    - When there is a brief or a generation is running: `IntentCard` gets `<RiskAreas … />` as `footer`, and ReviewFocus is shown. Otherwise, also after a failure without a previous brief, `footer` is not passed and ReviewFocus is not rendered.
    - A path not in `files` → `notify.info(...)` and no navigation. (rev 2, S17) While the page is refreshing its file list, the decision waits for the new list.
  - modify `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (`:65-71`, `:134`, `:140`, `:172-179`) — `diffTarget` state; `onOpenFile` sets a new target object and switches the tab with `router.replace(url, { scroll: false })`; choosing a tab in the header clears the target; pass it to `DiffTab`.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: change URL parameters in one `setParam` call; the `order` parameter is kept; pass `undefined`, not an empty element, when there is nothing to show in the footer, because the divider follows the prop.
- Design: `01-overview-brief.png`
- Tests (for test-writer):
  - add `OverviewTab.test.tsx`:
    - Intent and Blast radius present with and without a brief (B/AC-6)
    - with a brief, Risk areas are in the same card as Intent, also when the intent is loading, failed or not derived (B/AC-3)
    - without a brief and without a running generation, no Risk areas and no Review focus; the same after a failure without a previous brief (B/AC-1)
    - a known file calls `onOpenFile`, an unknown one shows the message and does not (N/AC-4, N/AC-5)
  - add `page.test.tsx` next to `page.tsx`, with `next/navigation`, hooks and the shell mocked → a click opens Files changed with the target; returning and clicking again scrolls again (N/AC-1, N/AC-6).
- Acceptance: client typecheck and tests pass; without a brief the Intent card renders as today.
- Depends on: S9, S11

### S13 Commit of the stored files
- Package: server, client
- Covers: B/AC-11, B/AC-32, B/AC-33
- Files:
  - modify `server/src/vendor/shared/contracts/brief.ts` (`:237`) and `client/src/vendor/shared/contracts/brief.ts` (`:237`), same text — `head_sha: z.string().nullable()`.
  - modify `server/src/db/schema/pulls.ts` (`:20`) — add `filesSha: text('files_sha')`, nullable, no default, after `headSha`.
  - create the generated `server/src/db/migrations/0018_*.sql` and `meta/` through `pnpm db:generate`.
  - modify `server/src/db/seed.ts` (`:100-139`) — a module constant for `a1b2c3d4e5f6`, used for `headSha`, `filesSha` and the demo commit. When PR #482 already exists, set `filesSha` to it only if `filesSha` is null and `headSha` equals the constant; never touch any other PR.
  - modify `server/src/modules/brief/domain.ts` (`:196-204`) — `toBriefResponse` no longer hides a brief whose SHA is null; `stale` is true for null.
- Skills: zod, onion-architecture, frontend-ui-architecture, drizzle-orm-patterns, postgresql-table-design
- Rules to honour: `nullable` over `optional` for "not known"; the column stays nullable because the commit of older rows is unknown and must not be guessed; applied migrations are never edited; `domain.ts` imports only its own domain, `platform/errors.ts` and `@devdigest/shared`.
- Tests (for test-writer):
  - update `server/test/brief-contract.test.ts` → `head_sha: null` is accepted (B/AC-33).
  - update `server/test/brief-domain.test.ts` → a stored brief with a null SHA is returned with `head_sha: null, stale: true`; equal SHAs give `stale: false` (B/AC-11).
  - add a case to `server/test/integration.it.test.ts` (next to `:69`) → after `seed`, set `files_sha` of PR 482 to null, seed again → it is `a1b2c3d4e5f6`; with another `head_sha` it stays null (B/AC-32).
- Acceptance: the SQL is one `ALTER TABLE "pull_requests" ADD COLUMN "files_sha" text`; a second `pnpm db:generate` reports no changes; both `brief.ts` copies are identical; typecheck passes in server and client.
- Depends on: S8

### S14 Answer schema in the token limit
- Package: reviewer-core
- Covers: B/AC-18, B/AC-19
- Files:
  - modify `reviewer-core/src/brief/budget.ts` (`:74-76`, `:107-140`, `:178`, `:203`) — `BRIEF_SCHEMA_TEXT`: a module constant, `JSON.stringify(toJsonSchema(BriefAnswer, BRIEF_SCHEMA_NAME))`, with `toJsonSchema` from `../llm/structured.js`, the function the adapters use. Count it once per `fitBriefInput` call and add it to every total compared with `maxTokens` and to the returned `tokens`.
  - modify `reviewer-core/src/index.ts` (`:62-78`) — export `BRIEF_SCHEMA_TEXT`.
- Skills: onion-architecture, zod
- Rules to honour: the signature of `fitBriefInput`, the cut order and `BRIEF_MAX_INPUT_TOKENS` do not change; `count` stays injected; the schema is built once, not per call.
- Tests (for test-writer): update `reviewer-core/test/brief-budget.test.ts` — `measure` (`:80`) and the total of the large PR (`:162`) add `count(BRIEF_SCHEMA_TEXT)`. Cases: messages and schema together stay ≤ 12,000 (B/AC-18); a limit that fits the messages but not the schema cuts the last document first (B/AC-18, B/AC-19). The cut-order case stays green.
- Acceptance: `npm test` and typecheck pass in reviewer-core; typecheck passes in server.
- Depends on: S4

### S15 One writer for the detail of a PR
- Package: server
- Covers: B/AC-31, B/AC-33
- Files:
  - modify `server/src/adapters/github/octokit.ts` (`:90-144`) — in `getPullRequest`: read the PR, then files and commits in parallel, then the PR again. When the head SHA differs, repeat files and commits for the newer PR, three rounds at most, then throw. Return the data of the last PR read.
  - modify `server/src/db/client.ts` (`:5`) — export `Tx` and `DbExecutor`.
  - create `server/src/platform/ports.ts` — `TransactionRunner<R>` only.
  - create `server/src/db/transaction-runner.ts` — `DrizzleTransactionRunner<R>`, in the shape of `.claude/skills/onion-architecture/references/transactions.md`.
  - create `server/src/modules/pulls/ports.ts` — `PullTarget {id, number, repo: RepoRef}`; `PullsRepositoryPort` with `findTarget(workspaceId, prId)` and `replaceDetail(prId, detail)`; `PullDetailSource = (repo, number) => Promise<PrDetail>`.
  - create `server/src/modules/pulls/repository.ts` — `PullsRepository(exec: DbExecutor)`. `replaceDetail` updates the PR row FIRST (body, `headSha` and `filesSha` = `detail.head_sha`, additions, deletions, `filesCount`), then deletes and inserts files, then commits, with the column mapping of `pulls/routes.ts:233-268`.
  - create `server/src/modules/pulls/service.ts` — `PullsService(repo, tx, loadDetail)` with `refreshDetail(workspaceId, prId): Promise<PrDetail>`: find the target (`NotFoundError` if none), load from GitHub, then `tx.run` with `replaceDetail`.
  - modify `server/src/modules/pulls/routes.ts` (`:229-270`) — the `try` body calls `container.pullsService.refreshDetail(workspaceId, pr.id)` and returns `{ ...detail, id: pr.id }`. The `catch` branch stays.
  - modify `server/src/platform/container.ts` (`:176-178`, imports) — `pullsService` getter; the source is a closure over `this.github()`.
  - modify `.claude/skills/onion-architecture/SKILL.md` (`:5`, `:12`, `:72-74`), `references/transactions.md` (`:8-10`), `references/drizzle-persistence.md` (`:7`), `README.md` (`:3`, `:55`) — `Tx`, `DbExecutor`, `TransactionRunner` and `DrizzleTransactionRunner` now exist; version 2.0.5.
- Skills: onion-architecture, fastify-best-practices, drizzle-orm-patterns
- Rules to honour: the use case opens the transaction, the repository only takes an executor (hard rule 6); no GitHub call inside `run`; updating the PR row first takes its lock, so two parallel loads run one after the other and leave no duplicate files; no new `container.db` or `container.github()` call in the route.
- Tests (for test-writer):
  - add `server/test/github-pull-request.test.ts` (stub `octokit.rest.pulls` as in `github-file-history.test.ts:7-11`; body without an issue number) → the head moves once between the reads: the result has the new SHA and the files of the second read; the head moves every time: rejects (B/AC-33).
  - update `server/test/pulls-head-sha.it.test.ts` → `files_sha` equals `sha-new` (B/AC-33); two parallel GETs leave each path once (B/AC-33); after a list sync with a newer SHA, `files_sha` keeps its value (B/AC-33).
- Acceptance: `GET /pulls/:id` answers as before with and without GitHub; `container.db` calls in the route drop from 18 to 13 and `container.github()` from 4 to 3; `lint:arch:imports` passes; baselines are not regenerated.
- Depends on: S13

### S16 Generation from freshly loaded files
- Package: server
- Covers: B/AC-7, B/AC-11, B/AC-26, B/AC-31, B/AC-32, B/AC-33
- Files:
  - modify `server/src/modules/blast/service.ts` (`:50-59`, `:75`) — optional fourth argument `files?: BlastPullFileRow[]` of `getBlastRadius`, used instead of `pull.files`. Without it nothing changes.
  - modify `server/src/modules/brief/constants.ts` (`:8`) — `BRIEF_FILES_LOAD_MS = 20_000`.
  - modify `server/src/modules/brief/domain.ts` (`:18-39`) — type `ChangedFiles {files, filesSha, headSha, filesCount}` and pure `describeChangedFiles(changed, loaded) → {headSha: string | null, missing: BriefInput[]}`:
    - no files and not loaded → null and `missing`, nothing else;
    - otherwise the SHA is `filesSha`; `outdated` when it is null or differs from `headSha`; `incomplete` when `filesCount` is larger than the number of files. Both can apply.
    - Assumption: a PR that GitHub returns with 0 changed files keeps its commit and is not named as missing.
  - modify `server/src/modules/brief/ports.ts` (`:9-11`, `:22-28`, `:39-43`) — `getChangedFiles(prId): Promise<ChangedFiles>` replaces `getFiles`; `saveBrief` takes `headSha: string | null`; `BlastPort` gets the files; new `RefreshFilesPort = (workspaceId, prId) => Promise<unknown>`.
  - modify `server/src/modules/brief/repository.ts` (`:40-51`, `:66-77`) — `getChangedFiles`: one `pull_requests` LEFT JOIN `pr_files` statement ordered by path, so files and commit always match.
  - modify `server/src/modules/brief/service.ts` (`:73-82`, `:129-142`, `:182-207`, `:289-295`) — constructor: `refreshFiles` after `repo`, `filesLoadMs` after `deadlineMs`. In `generate`, after the model is resolved:
    1. `withTimeout(refreshFiles(…), filesLoadMs)` from `platform/resilience.ts`. Any rejection is caught here and logged as `pr brief files not loaded` with `pr_id` and `error_name` only.
    2. Read the pull again (fall back to the first one) and `getChangedFiles`.
    3. Then collect intent, blast (with these files) and documents in parallel.
    4. Add the entries of `describeChangedFiles`; return its SHA with the content, and `run` saves that SHA instead of `pull.headSha`.
  - modify `server/src/platform/container.ts` (`:202-220`) — pass `pullsService.refreshDetail` and hand the files to `blastService.getBlastRadius`.
- Skills: onion-architecture, drizzle-orm-patterns, fastify-best-practices
- Rules to honour: `domain.ts` imports neither `constants.ts` nor `ports.ts`; the brief reaches pulls and blast only through closures; a missing `GITHUB_TOKEN` is a `ConfigError` and must be caught here, or it would be reported as a missing model key; intent is read after the load, so its `outdated` mark uses the new head SHA.
- Tests (for test-writer):
  - update `server/test/brief-domain.test.ts` → each rule of `describeChangedFiles`, including `outdated` together with `incomplete` (B/AC-7).
  - update `server/test/brief-service.test.ts` (fake repository `:98-109`, constructor `:115`) → the load runs before the model call and blast receives the loaded files (B/AC-31); the load fails and the stored files are of the head commit: brief not stale, files not named (B/AC-32); of an older or unknown commit: stale, that SHA or null, `outdated` (B/AC-33, B/AC-11, B/AC-7); none stored: null, stale, `missing` (B/AC-32); 100 of 250 files: `incomplete` (B/AC-7); a load that never ends: after 20 s the model is called with the stored files (B/AC-32, B/AC-26); a `ConfigError` from the load does not become `missing_api_key` (B/AC-32); no input text in the new log record (B/AC-23).
  - update `server/test/brief.it.test.ts` (`:84-102` gets `filesSha: 'sha-1'`) → with a `MockGitHubClient` whose detail has a newer SHA and another file, the brief has that SHA, `stale: false`, and the stored files and head SHA are replaced (B/AC-31, B/AC-33).
  - add a case to `server/test/blast-service.test.ts` → given files are used instead of the stored ones (B/AC-31).
- Acceptance: `lint:arch:imports`, typecheck and the brief and blast tests pass; one generation makes one model call.
- Depends on: S13, S15

### S17 Open PR page follows a generation
- Package: client
- Covers: N/AC-1, N/AC-5, B/AC-2
- Files:
  - modify `client/src/lib/hooks/core.ts` (`:112-118`) — `pullKeys.detail(prId)`, same key value `["pull", prId]`, used by `usePullDetail`.
- modify `client/src/lib/hooks/brief.ts` (`:10-23`) — `useRefreshAfterGeneration(prId, state: PrBriefResponse | undefined)`, built like `useRefreshAfterRuns`: a ref keeps the previous state. When `generating` goes from true to false, also after a failure, or a brief with another `generated_at` arrives, invalidate the PR detail, blast radius, prior PRs and intent, and RESET the Smart Diff query. The first state a mounted page receives refreshes only when its brief is newer than the loaded PR detail and has another commit (S19).
  - modify `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx` (`:17-43`) — call the hook with the brief query's data. New optional prop `filesRefreshing` (default false). `openFile`: a known file opens at once and clears a waiting target; an unknown one shows the message, or, while `filesRefreshing`, is kept in state and decided by an effect when the refresh ends. The newest click wins.
  - modify `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (`:40`, `:123`, `:151-158`) — take `isFetching` from `usePullDetail` and pass it as `filesRefreshing`; show the error screen only when there is no `pr`.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: query keys come from their hook modules; the waiting target is component state, not an awaited promise, so leaving the page drops it instead of navigating later; no extra error toast; `import type` from shared.
- Tests (for test-writer):
- update `client/src/lib/hooks/brief.test.tsx` → the end of a generation, a failed one, and a brief made in another tab invalidate `["pull", "pr1"]`; an unchanged poll and a first load with nothing newer do not (N/AC-1).
  - update `OverviewTab.test.tsx` → an unknown file clicked while `filesRefreshing` shows no message; when the new list has it, `onOpenFile` is called once; when it does not, the message appears (N/AC-1, N/AC-5).
  - update `page.test.tsx` → the page shows one file; a generation ends and `GET /pulls/pr1` now returns a second file with the docs role; its focus item opens Files changed with that file expanded, without a reload, also when Files changed was opened before (N/AC-1). A failing background refetch keeps the page (N/AC-1).
- Acceptance: client typecheck and tests pass; existing cases keep their assertions.
- Depends on: S12, S16

### S18 Brief without reasoning where the model allows it
- Package: reviewer-core, server, client (contract copy)
- Covers: B/AC-15, B/AC-21, B/AC-22, B/AC-26
- Files:
- modify `server/src/vendor/shared/adapters.ts` (`:70-73`) and `client/src/vendor/shared/adapters.ts` (`:64-67`) — optional `avoidReasoning?: boolean` on `StructuredRequest`. Best effort: an adapter that cannot do it ignores it.
- modify `reviewer-core/src/llm/openrouter.ts` (`:28-38`, `:48-61`, `:63-89`, `:174-187`):
  - Move the `/models` request of `listModels` into one private method that takes an optional signal. The result of `listModels` does not change.
  - When `req.avoidReasoning` is set and `id` is `openrouter`, find the entry whose `id` equals `req.model`, once, before the attempt loop:
    - `reasoning` present and `mandatory` not true → send `reasoning: {enabled: false}`;
    - `mandatory` true and `supported_efforts` contains `low` → send `reasoning: {effort: "low"}`;
    - anything else (mandatory without `low`, no `reasoning` entry, model not listed, list not loaded) → send no `reasoning` field.
  - The list is kept in the provider for 6 hours; a failed load is not kept.
  - The load stops with `req.signal` or after `modelsTimeoutMs`, a new constructor option with the default 5,000. A failed load never fails the generation. An aborted `req.signal` still ends the call through `sendWithRetries`.
- modify `server/src/modules/brief/service.ts` (`:238-247`) — pass `avoidReasoning: true`.
- No change in `server/src/adapters/llm/openai.ts` and `anthropic.ts`; both ignore the option. OpenAI has no common "off" value for its reasoning models, so they keep their default within the 12,000 output tokens. The Anthropic adapter never asks for extended thinking. (Inference: from the request bodies in both adapters, not from a live run.)
- Skills: onion-architecture, zod, frontend-ui-architecture
- Rules to honour: without `avoidReasoning` there is no `/models` request and the body stays the same, so Intent and reviews do not change; `onAttempt` and `onUsage` count model requests only; a 400 is never repeated; every retry sends the same body.
- Tests (for test-writer): update `reviewer-core/test/openrouter-single-call.test.ts` (the local server answers `GET /models` apart from the `POST` replies):
- optional reasoning → one POST with `reasoning: {enabled: false}` (B/AC-15, B/AC-21)
- mandatory with `low` → `{effort: "low"}`; mandatory without `low`, no `reasoning` entry, model not listed → no `reasoning` field; all return the answer (B/AC-15)
- `/models` answers 500, or hangs with `modelsTimeoutMs: 50` → one POST without `reasoning`, answer returned (B/AC-26)
- 429 then valid → two identical bodies; a 400 → one POST and kind `rejected` (B/AC-22)
- two calls → one `GET /models`; a call without `avoidReasoning` → no GET and no `reasoning` field (B/AC-21)
- update `server/test/brief-service.test.ts` (`:162-230`) → the one request has `avoidReasoning: true` (B/AC-21).
- Acceptance: reviewer-core tests and typecheck pass; typecheck passes in server and client; the bodies of Intent and reviews are unchanged.
- Depends on: S16

### S19 First visit of Overview after a generation
- Package: client
- Covers: N/AC-1, N/AC-5
- Files:
- modify `client/src/lib/hooks/brief.ts` (`:30-51`) — in `useRefreshAfterGeneration`, when there is no earlier state for this PR, read the cached PR detail with `qc.getQueryState<PrDetail>(pullKeys.detail(prId))`. Run the same refresh as after a generation when all of these hold: the state is not generating and has a brief; `brief.head_sha` is not null and differs from the detail's `head_sha`; `brief.generated_at` is later than the detail's `dataUpdatedAt`. Otherwise do nothing. The signature and the rules for later states stay.
- Skills: frontend-ui-architecture, react-best-practices
- Rules to honour: read the cache inside the effect, without new state, props or dependencies; `import type` from shared. A null SHA means the generation had no loaded files, so there is nothing newer to fetch.
- Tests (for test-writer):
- update `client/src/lib/hooks/brief.test.tsx` → first state with another commit and a later `generated_at`: the PR is loaded again once; the brief leaves the cache and the hook mounts again: no further load; no load for the same commit, for a null commit, and for a stale brief generated before the detail was loaded (N/AC-1).
- update `client/src/app/repos/[repoId]/pulls/[number]/page.test.tsx` → the page opens on `tab=diff`; a generation ends meanwhile (new `head_sha`, later `generated_at`, second file with the docs role); the first visit of Overview and a click on its focus item open that file expanded, without a reload and without "File not in this PR's diff" (N/AC-1, N/AC-5).
- Acceptance: client typecheck and tests pass; `OverviewTab.tsx` and `page.tsx` are unchanged.
- Depends on: S17

## Parallel groups
- Waves 1–3: B1 (S1, S2), B2 (S3, S4), B3 (S9, S10, S11, S12), B4 (S5, S6, S7, S8) — done in `9aad216`.
- Waves 4–6: B5 (S13, S14), B6 (S15, S16), B7 (S17) — done in `05acca3`.
- Wave 7: B8 (S18, S19) — edits both `vendor/shared` copies, so it runs alone. S19 is a small client step, added to save a run. The accepted `Fixes:` follow after this wave, because they touch the same files.

## Contract & cross-package changes
- `PrBrief` changes shape: `risks` becomes a flat array; no package uses it today. `error` is an object so the client can take its text from the catalogue (B/AC-8).
- `GET`/`POST /pulls/:id/brief` ↔ `client/src/lib/hooks/brief.ts`.
- reviewer-core gains exports used by the server. The brief spec lists only server and client, but the OpenRouter adapter and the prompt helpers live there. Review behaviour does not change.
- (rev 2) `PrBrief.head_sha` becomes nullable in both copies. `server` and `client` use it, `mcp` does not. No route is added or changed in shape.
- (rev 2) reviewer-core exports `BRIEF_SCHEMA_TEXT`; the signature of `fitBriefInput` does not change.
- (S18) `StructuredRequest.avoidReasoning` is optional and is added to both copies of `adapters.ts`. No API route and no stored data change.

## Verification commands
1. `./scripts/verify.sh full reviewer-core server client`
2. root: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts`
3. server, only on the separate database `devdigest_pr_brief` in the `devdigest-postgres` container (create it and run `CREATE EXTENSION vector` if it does not exist): `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_pr_brief pnpm db:migrate`, then the same prefix with `pnpm db:seed`, twice; `files_sha` of PR 482 is `a1b2c3d4e5f6`.
4. server: `pnpm lint:arch:routes` — `pulls/routes.ts` is no longer above its baseline.
5. root, before S18: `curl -s https://openrouter.ai/api/v1/models | jq '.data[] | select(.id=="deepseek/deepseek-v4-flash" or .id=="~deepseek/deepseek-v4-flash-latest") | {id, reasoning}'` — the default model must be listed under its exact id with `mandatory: false`; otherwise S18 sends no `reasoning` field for it and F12 stays open.
6. After S18, one real generation with the default model: the log record shows `result: ready`, `attempts: 1` and about 1,300 output tokens.

## Risks
- Comments that load after the scroll add height above the line — browsers with scroll anchoring correct this; Safari may drift. Check N/AC-2 there.
- S6 also updates the SHA used by intent staleness and PR status — it is the value the list sync already writes.
- A model that cannot switch reasoning off may still use all 12,000 output tokens → `invalid_answer` with "Retry". The log shows it as `tokens_out` near 12,000; the user can choose another model.
- (S18) When `/models` cannot be loaded, the default model reasons in that generation, as before. The next generation loads the list again.
- (S19) `generated_at` comes from the API and `dataUpdatedAt` from the browser. DevDigest runs both on one machine; with different clocks a refresh could be missed or repeated.
- The running flag assumes one API instance, as `agent_runs` reaping already does.
- (rev 2) A load that passes the 20 s bound is not cancelled and can still replace the stored files later. The brief keeps the commit of the files it used, so it is marked "Stale" correctly.
- (rev 2) A brief generated before S16 may carry a commit its files did not belong to and look current. Refreshing it once corrects it.
- (rev 2) The demo PR has 4 stored files and a count of 9 (`seed.ts:119,126-131`), so its brief names the changed files as incomplete. This is expected.
- (rev 2) Each generation makes GitHub requests for the PR, and the page repeats them once when it ends. This follows a user action, so the quota is not a concern.

## Open questions
1. Execution mode — answered: multi-agent.
2. Intent and Risk areas — answered: one shared card, as in `01-overview-brief.png`. Risk areas are the footer of the Intent card in every intent state. Without a brief and a running generation there is no divider and no Risk areas.
3. A malformed (non-UUID) PR id returns 422 through the shared `IdParams`, like every other route — accepted.
4. Recommendation 8 (OpenRouter `timeoutMs` for Intent and reviews) — declined, separate task.

5. Decisions of 2026-12-24 for revision 2 — answered: load files first, nullable `head_sha`, one migration, seed update, replacing stored files, page refresh, schema inside 12,000 tokens, unchanged cut order, retry code stays in reviewer-core.
6. Time limit for loading the files — answered 2026-12-24: 20 s of the 115 s.
7. Transaction through the `TransactionRunner` port instead of `db.transaction` in the repository — answered 2026-12-24: the port, as hard rule 6 asks.
8. Reasoning of the brief model — answered by the live runs of 2026-12-24: off where the model allows it, chosen from `/models`; `low` for a mandatory model that supports it.

None blocks a step.

## Not found
- No test harness exists for `PR/page.tsx` or `OverviewTab`; S12 creates both.
- Not verified at runtime: SDK abort and retry behaviour, and which element scrolls on the PR page.
- (rev 2) No existing test covers `OctokitGitHubClient.getPullRequest`; S15 adds one.
- (rev 2) Not verified at runtime: the 187 tokens of the answer schema, and how fast GitHub's file list follows a push.
- (S18) Not verified: that the default id `deepseek/deepseek-v4-flash` is listed in `/models` under exactly this id. The live runs used `~deepseek/deepseek-v4-flash-latest`. See verification command 5.
