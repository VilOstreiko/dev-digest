# Development Plan: M3 Intent Layer (PR intent classifier, scope-aware review, Intent card)
Status: READY
Slug: m3-intent-layer

## Goal
Before review, a cheap model (feature model `review_intent`, called through OpenRouter) turns PR metadata, linked sources and the file/hunk outline into `{ summary, in_scope[], out_of_scope[] }`. The result is stored per PR with its head sha, confidence and sources. It is injected into the reviewer prompt, and it filters out-of-scope findings while keeping at most ONE serious out-of-scope signal. The PR Overview tab shows an INTENT card with confidence, sources, a stale badge and a re-derive button.

Done when: `GET/POST /pulls/:id/intent[/derive]` work; a review on a PR with no intent, or a stale one, derives it first; out-of-scope findings are filtered per §6; the card renders; all verification commands are green.

## Scope
- In: server `intent` module, `pr_intent` and `findings` schema additions, reviewer-core prompt and scope filter, both `vendor/shared` copies, the `review_intent` default model, client hook, IntentCard, an out-of-scope chip on FindingCard, i18n, specs.
- Out: Risk areas and Blast radius (mock), Smart Diff, editing intent by hand, Jira fetching (no credential exists), fetching arbitrary non-GitHub URLs, e2e flows.

## Context applied
- `CLAUDE.md:22-26` — two drifting `@devdigest/shared` copies, so every contract edit goes to both.
- `server/CLAUDE.md:33,36,51` — register the module by hand, `getContext` in every route, never edit applied migrations.
- `server/INSIGHTS.md` — test the migration on `devdigest_<branch>`, never on the shared `devdigest` database.
- `server/INSIGHTS.md` — drops plus adds on one table hang `db:generate`. This plan only adds columns, so one migration is fine.
- `server/INSIGHTS.md` — `domain.ts` must not import its own `constants.ts`. Pass limits in as parameters.
- `server/INSIGHTS.md` — trace jsonb is not re-parsed, so a new `PromptAssembly` field must be `.nullish()`.
- `server/INSIGHTS.md` — `lint:arch:routes` is already red on main. Check `pnpm -s lint:arch:imports` and diff the routes report instead.
- `client/INSIGHTS.md` — the client imports only types from `@devdigest/shared`.
- `client/INSIGHTS.md` — new PR-page strings go into `messages/en/prReview.json`.
- `reviewer-core/CLAUDE.md:28,38-39` — no I/O. Do not weaken `INJECTION_GUARD`. The score is recomputed from the surviving findings.
- `reviewer-core/src/prompt.ts:16-28` — the guard already names "derived intent/scope" as untrusted data and says intent never zeroes a real defect. The ONE-signal rule is consistent with that.
- `server/src/modules/conventions/{ports,service,routes}.ts` — reference shape: constructor-injected ports, a resolver lambda in the container, thin routes.
- `server/src/modules/settings/feature-models.ts:51-57` — `resolveFeatureModel(container, ws, 'review_intent')` already exists. `SettingsModels.tsx:39-66` already renders a picker for every `FEATURE_MODELS` entry, including `review_intent`, and saves the provider as `openrouter`. No settings UI work is needed beyond the registry default.
- `server/src/adapters/github/octokit.ts:126-135` — `resolveLinkedIssue` uses a weak regex and its result is not persisted. Intent does its own parsing, and only `getIssue` (`:351-364`) is reused.

## Design decisions
1. **Data sources (v1).** Collected in this order:
   - PR title and body (`pull_requests.title/body`).
   - GitHub issues: closing keywords plus `#N`, `owner/repo#N`, `github.com/o/r/(issues|pull)/N`. Max 3, fetched via `getIssue`. Only repos of the same owner as the PR repo; a ref to another owner becomes `unavailable/rejected` and is never fetched.
   - GitHub blob URLs to `.md/.mdx/.txt` files, repo-relative doc paths named in the body, and changed files matching `(^|/)(specs|plans)/.+\.mdx?$` or `docs/adr/`. Max 3 docs, read at `pull.headSha` through a new `GitHubClient.getFileContent`.
   - Jira (`*.atlassian.net/browse/KEY-N`, or a `[KEY-N]` title prefix or branch name): always `unavailable/unsupported`.
   - Other links whose path looks like a doc (`.md`, `spec|plan|design|rfc|adr`): `external_link`, `unavailable/unsupported`. Never fetched.
   - File outline: `path (+a/-d)` plus `@@ -a,b +c,d @@` per hunk, from `UnifiedDiff.files[].hunks`. Diff bodies are never sent. The parser keeps no `@@` section text (`adapters/git/diff-parser.ts:46`), so headers are numeric only.
   - Every fetch failure (no token, 404, timeout, path rejected) becomes `{status:'unavailable', reason}`. Never silently skipped or invented.
2. **Call sequence.**
   - On demand: `POST /pulls/:id/intent/derive`, synchronous.
   - Before review: in `executeRuns`, after the diff loads, `ensureForReview`:
     - no stored intent → derive;
     - `head_sha` matches → reuse, no LLM call;
     - `head_sha` differs → compute the input fingerprint (sha256 over title, body, sorted changed file paths, extracted refs; hunk headers excluded so ordinary follow-up commits do not count). Same as stored `input_hash` → only update `head_sha`, no LLM call. Different → re-derive.
   - On-demand derive always calls the LLM (the user asked for it).
   - A derive failure before review is non-fatal: logged, review runs without intent.
   - Concurrent derives for the same PR share one in-flight promise (`Map<prId, Promise>`).
3. **Schema.** Additive, one `pnpm db:generate`:
   - `pr_intent` adds `head_sha text NULL`, `input_hash text NULL`, `confidence text enum(high,medium,low) NOT NULL DEFAULT 'low'`, `sources jsonb NOT NULL DEFAULT '[]'`, `provider text`, `model text`, `tokens_in integer`, `tokens_out integer`, `derived_at timestamptz NOT NULL DEFAULT now()`.
   - `findings` adds `scope text enum(in,out) NULL`.
   - Column `pr_intent.intent` keeps its name (no drizzle rename prompt); the repository maps it to `summary`.
4. **API and contracts.**
   - `GET /pulls/:id/intent` → `PrIntentResponse { intent: PrIntentRecord | null }`.
   - `POST /pulls/:id/intent/derive` → `PrIntentRecord`, `rateLimit {max:10, timeWindow:'1 minute'}`.
   - `Intent.intent` renamed to `summary`, in both copies.
   - `PrIntentRecord = Intent.extend({ pr_id, head_sha: nullable, confidence, sources: IntentSource[], model: nullable, derived_at, stale: boolean })`.
   - `IntentSource = { kind: enum(github_issue, repo_doc, jira, external_link), ref, url_host: nullable, status: enum(fetched, unavailable), reason: enum(no_credentials, not_found, fetch_failed, unsupported, rejected, limit).nullable() }`.
5. **Prompts.**
   - Classifier prompt lives in reviewer-core (pure, shares `wrapUntrusted`). Every PR-derived text (title, body, issue bodies, docs, paths, hunk headers) is wrapped in `<untrusted>`.
   - Trusted system prompt: data is not instructions; never invent unavailable sources; empty `out_of_scope` when unknown.
   - Trusted "Missing context" list names unavailable refs.
   - Caps: body 4000 chars, each source 3000, 200 files, 20 hunks per file. Output schema caps string lengths and array sizes.
   - Reviewer injection: new `## PR intent (derived, may be incomplete)` section, `wrapUntrusted('intent', …)`. Trusted scope rule outside the block: "set `scope` 'in'/'out' on every finding; out-of-scope issues only if CRITICAL or security".
6. **Out-of-scope filter** (reviewer-core, after grounding, before the score):
   - Active only when intent is given and confidence is not `low`; below that findings are only tagged.
   - Missing `scope` counts as in scope.
   - Out-of-scope findings dropped except the single most serious one: severity CRITICAL, or category `security` at WARNING or above, ranked by severity then confidence.
   - Dropped findings returned as `scopeDropped` and logged.
   - Score recomputed from the final set.
7. **UI.** `IntentCard` at the top of the Overview tab, above the description: quoted summary, IN SCOPE (`Icon.Check`) / OUT OF SCOPE (`Icon.X`) columns, confidence badge with a hint when the description is empty, sources list with status, stale badge plus Re-derive button, empty state with Derive. FindingCard gets an "Out of scope" chip when `scope === 'out'`.
8. **Logging.**
   - Through `RunLogger` during a review, `req.log` on demand.
   - Logged: section names with chars and token estimates (`container.tokenizer`), provider/model, total token estimate, sources as `{kind, url_host, status, reason}`, actual tokens in/out from the provider, ms, confidence, item counts.
   - Never logged: body, issue/doc text, diff, full URLs (host only), secrets.
9. **Confidence is deterministic**, computed in the domain, never from the model:
   - `low`: empty description and no fetched source.
   - `medium`: description but no fetched source, or any source unavailable.
   - `high`: description, at least one fetched source, none unavailable.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server | `vendor/shared/contracts`, `vendor/shared/adapters.ts` | contract kernel |
| server | `db/schema/reviews.ts`, `db/migrations` | infrastructure |
| server | `modules/intent/` (new) | domain, service, port, repository, route |
| server | `modules/reviews/` | legacy service and repository |
| server | `platform/container.ts`, `adapters/github`, `adapters/mocks.ts` | root and adapter |
| reviewer-core | `src/prompt.ts`, `src/intent/`, `src/review/` | domain |
| client | `vendor/shared`, `lib/feature-models.ts`, `lib/hooks/intent.ts`, PR `_components` | contract, hook, view |

## Diagrams

Step dependency graph; one subgraph per wave, matching "Parallel groups".
```mermaid
flowchart LR
  subgraph W1[Wave 1]
    S2[S2 Contracts + GitHub port]
  end
  subgraph W2[Wave 2]
    S3[S3 Schema + migration]
  end
  subgraph W3[Wave 3]
    S1[S1 Specs]
    S4[S4 reviewer-core prompt + filter]
    S5[S5 Intent domain]
    S9[S9 Client hook]
  end
  subgraph W4[Wave 4]
    S6[S6 Ports, service, repository]
    S10[S10 IntentCard, chip, i18n]
  end
  subgraph W5[Wave 5]
    S7[S7 Container, routes, registration]
  end
  subgraph W6[Wave 6]
    S8[S8 Review integration]
  end
  S2 --> S4
  S2 --> S5
  S2 --> S9
  S2 --> S10
  S3 --> S6
  S4 --> S6
  S5 --> S6
  S9 --> S10
  S6 --> S7
  S3 --> S8
  S4 --> S8
  S7 --> S8
```

Call sequence for deriving intent on demand and before a review.
```mermaid
sequenceDiagram
  actor U as User
  participant C as Client (IntentCard)
  participant R as intent/routes
  participant S as IntentService
  participant D as intent/domain
  participant G as GitHub API
  participant P as reviewer-core buildIntentMessages
  participant L as LLM (review_intent, OpenRouter)
  participant DB as Postgres (pr_intent)
  participant X as run-executor

  alt On demand
    U->>C: Derive / Re-derive
    C->>R: POST /pulls/:id/intent/derive
    R->>S: derive(ws, prId)
  else Before review
    X->>S: ensureForReview(ws, prId, diff)
    S->>DB: get(prId)
    opt intent present and (head_sha matches or input fingerprint unchanged)
      S->>DB: update head_sha if it changed
      S-->>X: stored intent (no LLM call)
    end
  end
  S->>D: extractIntentRefs(title, body, branch, changedPaths)
  loop each ref (max 3 issues, 3 docs)
    S->>G: getIssue / getFileContent(headSha)
    G-->>S: text or unavailable(reason)
  end
  S->>D: buildFileOutline(diff) - paths and hunk headers only
  S->>P: build messages (untrusted-wrapped, capped)
  P-->>S: messages + section sizes
  S->>L: completeStructured(IntentClassification)
  L-->>S: summary, in_scope, out_of_scope + usage
  S->>D: deriveConfidence(hasDescription, sources)
  S->>DB: upsert(intent, head_sha, input_hash, confidence, sources, tokens)
  Note over S: log sections, model, token estimate, sources (host only)
  alt On demand
    S-->>R: PrIntentRecord
    R-->>C: 200 PrIntentRecord
  else Before review
    S-->>X: intent + confidence (failure is non-fatal)
  end
```

Review with intent: prompt injection and the out-of-scope filter in reviewer-core.
```mermaid
flowchart TD
  start([executeRuns]) --> diff[Load diff]
  diff --> ensure[ensureForReview]
  ensure -->|ok| withIntent[ReviewInput.intent set]
  ensure -->|error, logged| noIntent[Review without intent]
  withIntent --> prompt[assemblePrompt adds wrapped intent section and trusted scope rule]
  noIntent --> prompt2[assemblePrompt unchanged]
  prompt --> llm[Reviewer LLM returns findings with scope]
  prompt2 --> llm
  llm --> ground[Grounding gate]
  ground --> enabled{Intent present and confidence not low?}
  enabled -->|no| tagOnly[Keep all, scope tag only]
  enabled -->|yes| split{scope == out?}
  split -->|in or missing| keep[Keep]
  split -->|out| serious{CRITICAL or security WARNING+?}
  serious -->|no| drop[Drop to scopeDropped]
  serious -->|yes| best{Most serious out-of-scope one?}
  best -->|yes| keep
  best -->|no| drop
  keep --> score[Recompute score from kept findings]
  tagOnly --> score
  drop --> trace[(Run trace logs scopeDropped)]
  score --> persist[(findings with scope)]
```

## Constraints
- Hard rules 1–9 of onion-architecture. The service imports no drizzle, fastify or adapters. Routes call one service method.
- Never modify `INJECTION_GUARD` or the grounding gate.
- Client uses `import type` only from `@devdigest/shared`.
- Never raise a `lint:arch` baseline.
- No new code comments (user rule).

## Steps

### S1 Specs
- Package: server, client
- Files: create `server/specs/m3-intent-layer.md` and `client/specs/m3-intent-layer.md` (Goal, Scope, Acceptance criteria, Out of scope) from the Design decisions; add index lines to `server/specs/README.md` and `client/specs/README.md`.
- Skills: none
- Acceptance: both specs list acceptance criteria matching §1–§9.
- Depends on: —

### S2 Contracts in both copies, GitHub port, removal of the old intent repo
- Package: server, client
- Files:
  - `server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`: rename `intent` → `summary`; add `IntentConfidence`, `IntentSourceKind`, `IntentSourceStatus`, `IntentSourceReason`, `IntentSource`.
  - both `contracts/review-api.ts`: extend `PrIntentRecord` per §4, add `PrIntentResponse`.
  - both `contracts/findings.ts`: add `scope: z.enum(['in','out']).nullish()` with `.describe()`.
  - both `contracts/trace.ts`: add `intent: z.string().nullish()` to `PromptAssembly`.
  - both `contracts/platform.ts` and `client/src/lib/feature-models.ts`: `review_intent` default `openrouter` / `deepseek/deepseek-v4-flash`.
  - `server/src/vendor/shared/adapters.ts` and `client/src/vendor/shared/adapters.ts`: add `getFileContent(repo: RepoRef, path: string, ref: string): Promise<string | null>` (null on 404).
  - `server/src/adapters/github/octokit.ts`: implement with `repos.getContent({ref})`, base64 decode, null on 404, `withRetry`/`withTimeout`.
  - `server/src/adapters/mocks.ts`: `getFileContent` driven by `files?: Record<string,string>`.
  - `server/src/modules/reviews/repository/pull.repo.ts` and `server/src/modules/reviews/repository.ts`: delete `upsertIntent`/`getIntent` (no callers).
  - `server/test/contracts.test.ts`: new shape.
- Skills: onion-architecture, zod, frontend-ui-architecture (client copies), drizzle-orm-patterns (`repository/**`), security (`octokit.ts`)
- Rules: diff the two copies first and port only this change; `z.infer` types; `.nullish()` for trace fields; translate SDK errors inside the adapter.
- Tests: `contracts.test.ts` for Intent, PrIntentRecord with sources, Finding with scope.
- Acceptance: `pnpm typecheck` green in server and client.
- Depends on: —

### S3 Schema and migration
- Package: server
- Files: `server/src/db/schema/reviews.ts` (`findings.scope`, `prIntent` columns from §3); generated `server/src/db/migrations/0015_*.sql` + meta via `pnpm db:generate`.
- Skills: onion-architecture, drizzle-orm-patterns, postgresql-table-design
- Rules: `timestamptz`, text enums in existing style, NOT NULL with defaults; generate, never hand-edit; add only.
- Tests: apply on `devdigest_<branch>` (`CREATE EXTENSION vector`, `db:migrate`, `db:seed`).
- Acceptance: migration has only `ALTER TABLE … ADD COLUMN` and applies cleanly.
- Depends on: —

### S4 reviewer-core: classifier prompt, intent injection, scope filter
- Package: reviewer-core
- Files:
  - create `reviewer-core/src/intent/classify-prompt.ts`: `IntentClassification` zod schema (capped strings/arrays), `INTENT_SCHEMA_NAME = 'IntentClassification'`, `buildIntentMessages(input) → { messages, sections: {name, chars}[] }` per §5.
  - create `reviewer-core/src/review/scope.ts`: `applyScopeFilter(findings, { enabled }) → { kept, dropped }` per §6.
  - `reviewer-core/src/prompt.ts`: `PromptParts.intent?: string`; `assemblePrompt` renders the section after the PR description, adds the trusted scope rule, sets `assembly.intent`.
  - `reviewer-core/src/review/run.ts`: `ReviewInput.intent?: Intent & { confidence: IntentConfidence }`; rendered intent into `promptParts`; after grounding apply the filter, emit events, recompute score from survivors, add `scopeDropped` to `ReviewOutcome`.
  - `reviewer-core/src/index.ts`: export new symbols.
- Skills: onion-architecture, zod, security
- Rules: no I/O; untrusted text only through `wrapUntrusted`; guard unchanged; score never from the model.
- Tests:
  - `test/prompt.test.ts`: intent section wrapped; scope rule outside `<untrusted>`; `</untrusted>` in summary escaped; no section without intent.
  - create `test/scope.test.ts`: disabled = passthrough; 3 out-of-scope (CRITICAL, security WARNING, style) keeps only CRITICAL; missing scope = in.
  - create `test/intent-prompt.test.ts`: empty body renders "(empty)"; caps apply; no diff body; missing-context list.
  - `test/run.test.ts`: score recomputed after filter.
- Acceptance: `npm test`, `npm run typecheck` green; server `pnpm typecheck` green.
- Depends on: S2

### S5 Intent domain (pure)
- Package: server
- Files:
  - create `server/src/modules/intent/constants.ts`: caps, limits, `DOC_PATH_PATTERNS`, temperature 0, `maxTokens`, timeout.
  - create `server/src/modules/intent/domain.ts`: `extractIntentRefs(body, title, branch, repo, changedPaths, limits)`, `isSafeDocPath`, `buildFileOutline(diff, limits)`, `deriveConfidence(hasDescription, sources)`, `isIntentStale(storedSha, headSha)`, `buildIntentFingerprint(title, body, changedPaths, refs)` (canonical string; the service hashes it with `node:crypto`, the domain stays pure), `toSourceLog(source)` (host only). `extractIntentRefs` marks refs to another owner as `rejected`.
- Skills: onion-architecture
- Rules: no imports of own constants (limits as params); only domain files, `platform/errors.ts`, `@devdigest/shared`.
- Tests: create `server/test/intent-domain.test.ts`: closing keywords, cross-repo refs, blob URLs, Jira URL/prefix, `UTF-8` not taken as Jira, `..` path rejected, limit reason; confidence matrix; stale with null sha; other-owner ref → `rejected`; fingerprint ignores hunk headers and path order, changes with title/body/paths.
- Acceptance: unit tests green; `pnpm -s lint:arch:imports` clean.
- Depends on: S2

### S6 Intent ports, service, repository
- Package: server
- Files:
  - create `server/src/modules/intent/ports.ts`: `IntentPull`; `IntentRepositoryPort` (`getPull`, `get`, `save`); `IntentSourcesPort` (`getIssue`, `getFile` → `{ok,text}|{ok:false,reason}`); `PrDiffPort`, `IntentModelResolver`, `TokenCounter`, `IntentEvents` (`info(msg, data?)`).
  - create `server/src/modules/intent/service.ts`: `IntentService` with `get(ws, prId)`, `derive(ws, prId, events?)`, `ensureForReview(ws, prId, diff, events)`; in-flight map; logging per §8; `NotFoundError` for a foreign PR.
  - create `server/src/modules/intent/repository.ts`: Drizzle mapping of `pr_intent`, workspace-scoped `getPull`, returns domain types.
- Skills: onion-architecture, drizzle-orm-patterns (`repository.ts`), zod
- Rules: constructor injection; row types stay in repository; typed domain errors; upsert via `onConflictDoUpdate`.
- Tests:
  - create `server/test/intent-service.test.ts` (fake ports): empty body → low; unavailable issue listed, not invented; concurrent derive shares one call; logged data has no body text or full URL; `ensureForReview` with a new sha but the same fingerprint makes no LLM call and updates `head_sha`; a changed body re-derives.
  - create `server/test/intent.it.test.ts`: save/get round trip; stale after headSha change.
- Acceptance: both suites green.
- Depends on: S3, S4, S5

### S7 Container, routes, registration
- Package: server
- Files:
  - `server/src/platform/container.ts`: `get intentService()` — sources from `this.github()` (catch `ConfigError` → `no_credentials`); diff via `loadDiff`; resolver `resolveFeatureModel(this, ws, 'review_intent')` + `this.llm(provider)`; `this.tokenizer.count`.
  - create `server/src/modules/intent/routes.ts`: the two endpoints from §4, `IdParams`, `getContext`, pino adapter lambda for `events`.
  - `server/src/modules/index.ts`: register `intent`.
- Skills: onion-architecture, fastify-best-practices, zod
- Rules: routes take only `container.intentService`; rate-limit derive; response schemas from shared contracts.
- Tests: extend `intent.it.test.ts` via `app.inject`: GET null before derive; POST derive persists with `stale:false`; 404 for unknown PR.
- Acceptance: tests green; routes report shows no new container calls.
- Depends on: S6

### S8 Review integration
- Package: server
- Files:
  - `server/src/modules/reviews/run-executor.ts`: after diff load call `container.intentService.ensureForReview` (try/catch, non-fatal); pass `intent` into `reviewPullRequest`; log `scopeDropped`; trace carries `assembly.intent`.
  - `server/src/modules/reviews/repository/review.repo.ts`: persist `scope`.
  - `server/src/modules/reviews/helpers.ts`: `findingRowToDto` maps `scope`.
- Skills: onion-architecture, drizzle-orm-patterns (`review.repo.ts`)
- Rules: extend legacy minimally; no new `container.db` use.
- Tests:
  - `server/test/reviews.it.test.ts`: `MockLLMProvider` with `structuredBySchema {IntentClassification, Review}` — intent persisted before review, out-of-scope filtered with one CRITICAL kept, `scope` in DTO; existing cases stay green when intent LLM is missing.
  - `server/test/reviews-helpers.test.ts`: scope mapping.
- Acceptance: all server tests green.
- Depends on: S3, S4, S7

### S9 Client hook
- Package: client
- Files: create `client/src/lib/hooks/intent.ts`: `intentKeys.detail(prId)`, `usePrIntent(prId)`, `useDeriveIntent(prId)` (POST, `setQueryData`, `notify` on error).
- Skills: frontend-ui-architecture, react-best-practices
- Rules: built on `api` from `lib/api.ts`; query key next to query; type-only shared imports; not added to the `lib/hooks/index.ts` barrel.
- Acceptance: `pnpm typecheck` green (compiles against S2 contracts; the live route arrives in S7, tests mock the API).
- Depends on: S2

### S10 IntentCard, Overview, FindingCard chip, i18n
- Package: client
- Files:
  - create `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/{IntentCard.tsx,index.ts,styles.ts,helpers.ts,IntentCard.test.tsx}`: loading, empty with Derive, error, full card per §7, Re-derive pending state; `helpers.ts` maps confidence and reason to message keys.
  - `OverviewTab.tsx`: `prId` prop, render `IntentCard` above the description.
  - `page.tsx`: pass `prId`; in `onRunDone` invalidate `intentKeys.detail(prId)`.
  - `FindingCard.tsx`: out-of-scope chip.
  - `client/messages/en/prReview.json`: `intent.*` block (title, inScope, outOfScope, confidence.{high,medium,low}, lowHint, sources, status.*, reason.*, stale, rederive, derive, deriving, empty, emptyHint, error, missingContext) and `finding.outOfScope`.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library
- Rules: no fetch in components; early returns per state; `aria-label` on icon button; stable keys; `useNow` for relative time; `userEvent`, role queries, API mocked at hook/fetch boundary.
- Tests: `IntentCard.test.tsx` (summary, scope lists, unavailable source; stale shows Re-derive and click calls POST; empty shows Derive); `FindingCard.test.tsx` (chip).
- Acceptance: `pnpm test`, `pnpm typecheck` green; card visible on Overview tab once S7 is merged.
- Depends on: S2, S9

## Parallel groups
- Wave 1: S2 — touches both `vendor/shared` copies, so it runs alone; S4, S5, S9 and S10 need its contracts.
- Wave 2: S3 — touches `server/src/db/schema/` and migrations, so it runs alone (it has no dependencies and could swap order with wave 1).
- Wave 3: S1, S4, S5, S9 — file lists are disjoint (specs, `reviewer-core/`, `server/src/modules/intent/{constants,domain}.ts`, `client/src/lib/hooks/intent.ts`); S6 needs `buildIntentMessages` from S4 and the domain from S5, S10 needs the hook from S9.
- Wave 4: S6, S10 — disjoint (`server/src/modules/intent/{ports,service,repository}.ts` vs client `IntentCard`, `FindingCard`, `prReview.json`); S7 needs `IntentService` from S6.
- Wave 5: S7 — touches `server/src/platform/container.ts` and `server/src/modules/index.ts`, so it runs alone; S8 needs `container.intentService`.
- Wave 6: S8 — last step; needs S3 (`findings.scope`), S4 (`ReviewInput.intent`) and S7.
- `implementer` still runs steps one at a time in order; waves only show which steps could run concurrently.

## Contract & cross-package changes
- BOTH vendor copies: `Intent`, `IntentSource*`, `PrIntentRecord`, `PrIntentResponse`, `Finding.scope`, `PromptAssembly.intent`, `FEATURE_MODELS.review_intent`, `GitHubClient.getFileContent`; client mirror `lib/feature-models.ts`.
- Routes ↔ hook: `GET /pulls/:id/intent` ↔ `usePrIntent`; `POST /pulls/:id/intent/derive` ↔ `useDeriveIntent`.
- `ReviewInput.intent` and `ReviewOutcome.scopeDropped` require server `pnpm typecheck`.

## Verification commands
1. reviewer-core: `npm run typecheck`, `npm test`
2. server: `pnpm typecheck`, `pnpm exec vitest run --exclude '**/*.it.test.ts'`, `pnpm exec vitest run .it.test`, `pnpm -s lint:arch:imports`, diff of `pnpm -s lint:arch:routes` against main.
3. server migration: `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_<branch> pnpm db:migrate && pnpm db:seed`
4. client: `pnpm typecheck`, `pnpm test`
5. `engineering-insights` skill per root `CLAUDE.md`.

## Risks
- A PR body could declare a vulnerable area "out of scope" to suppress findings. Mitigations: filter off at `low` confidence; one serious signal always survives; dropped findings logged in the run trace; guard unchanged.
- Extra LLM call could break existing review tests. Mitigation: derive failure is non-fatal; fixtures use `structuredBySchema`.
- Wrong-repo or private data sent to the LLM. Mitigation: GitHub API with the user's token only, no arbitrary HTTP, size and count caps.
- Migration on the shared DB. Mitigation: separate `devdigest_<branch>` database.
- Vendor copies drift further. Mitigation: diff both before editing.

## Open questions
none. Resolved by the user on 2026-11-30:
1. Stale intent before review: auto re-derive only when the input fingerprint changed (§2), otherwise reuse and bump `head_sha`.
2. Serious out of scope: CRITICAL, or `security` at WARNING+; keep exactly one.
3. Filtering disabled at `low` confidence; tag only.
4. Cross-repo GitHub issue links: same owner only.
5. "Out of scope" chip on persisted findings: yes.
6. Jira in v1: always `unavailable/unsupported`, no credential added.

## Not found
- No Jira credential: `SecretKey` (`server/src/vendor/shared/adapters.ts:274-279`) has no Jira key, so Jira sources are always `unavailable/unsupported`.
- No `@@` section-context text in `DiffHunk` (`adapters.ts:175-183`).
- No callers of `upsertIntent`/`getIntent`; no client usage of `Intent`/`PrIntentRecord` outside the vendor copies.
