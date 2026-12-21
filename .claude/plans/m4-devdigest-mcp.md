# Development Plan: M4 DevDigest MCP server (`@devdigest/mcp`, stdio, thin HTTP client)
Status: READY
Slug: m4-devdigest-mcp

## Goal
A new standalone package `mcp/` (binary `devdigest-mcp`) runs a local stdio MCP server. Claude Code loads it at project scope through a root `.mcp.json`. It exposes five `devdigest_*` tools and one `review-pr` prompt. Every tool is a thin HTTP client of the running Fastify API. The only server change is one read route, `GET /runs/:id`. Without it, `devdigest_get_findings(run_id)` cannot be built, because no existing route maps a run id to its status, its PR or its review.

Done when every item under "Definition of Done" is checked.

## Revision 1 (2026-12-03) — supersedes the parts below that mention `GET /runs/:id` or `RunDetail`
User decision: keep server changes to the minimum. `GET /runs/:id` and the `RunDetail` contract are **reverted**; the idempotent `POST /pulls/:id/review` with `ReviewRunTarget.reused` (S10) **stays**; `scripts/dev.sh --mcp` **stays**.
- server: remove the route, `ReviewService.getRun`, `getRunForWorkspace`, `reviewForRun`, their `ReviewRepository` delegators, `RunDetail` from both `vendor/shared` copies, its `contracts.test.ts` cases and the `GET /runs/:id` it-test cases; restore the `reviews/routes.ts` header route list. Decision 17 no longer applies (there is no `getRun`).
- mcp: no `GET /runs/:id`. A run's state is read from the existing `GET /pulls/:id/runs` (`RunSummary.status`, `error`) and its review from `GET /pulls/:id/reviews` (`ReviewRecord.run_id`). The MCP assembles a local run view from these two; `RunDetail` is no longer an API schema.
- `devdigest_get_findings`: `repo` and `pr` are always required; `run_id` is an optional filter to one run on that PR. No XOR check. Texts per Appendix A (updated).
- `devdigest_run_agent_on_pr`: polls `GET /pulls/:id/runs` every 3 s for its `run_id`; when `done`, reads the review with that `run_id` from `GET /pulls/:id/reviews`. Its `next` text and the concise example carry `repo` and `pr`.
- API changes after the revision: only the `POST /pulls/:id/review` behaviour change and `reused` on `ReviewRunTarget`.
- The MCP consumes: `/agents`, `/repos`, `/repos/:id/pulls`, `/pulls/:id/review`, `/pulls/:id/runs`, `/pulls/:id/reviews`, `/repos/:id/conventions`.

## Scope
- In:
  - the `mcp/` package: tools, prompt, instructions, tests, smoke script, docs;
  - the `GET /runs/:id` route and the `RunDetail` contract in both `vendor/shared` copies;
  - idempotent `POST /pulls/:id/review`: reuse of an active run per PR + agent, with `reused` on `ReviewRunTarget` in both `vendor/shared` copies;
  - root `.mcp.json`;
  - `scripts/dev.sh --mcp`;
  - a CI workflow `mcp.yml`;
  - updates to the root `CLAUDE.md` Map, `TESTING.md` and `server/README.md`.
- Out:
  - tool evals;
  - conventions exposed as an MCP resource;
  - a real blast-radius implementation (stub only);
  - SSE-based waiting;
  - an HTTP transport;
  - publishing to npm;
  - client UI changes;
  - schema or migration changes.

## Agreed decisions (user, 2026-12-03)
1. Transport stdio; separate package `mcp/` with its own `package.json` and lockfile; Node 20+.
2. MCP TypeScript SDK v2 (`@modelcontextprotocol/server`, zod v4), exact versions; v1 `@modelcontextprotocol/sdk` 1.x is the fallback.
3. Thin HTTP client to the API (`DEVDIGEST_API_URL`, default `http://localhost:3001`); no imports of `server/`; no secrets; only the configured base URL is called.
4. Registered at project scope via root `.mcp.json`.
5. Tool names prefixed `devdigest_`; names are a stable contract.
6. Short server `instructions` (300–600 chars); no `_meta["anthropic/alwaysLoad"]`; deterministic tool order; no large static data in instructions or descriptions.
7. Flat arguments: `repo` ("owner/name"), `pr` (integer), `agent`, `run_id`, simple enums.
8. Tool semantics: list_agents (read); run_agent_on_pr hybrid (waits up to ~90 s, else returns `run_id` + next step; reuses an active run; the only write tool); get_findings by `run_id` or `repo` + `pr` (+ `agent`), unfinished runs return a status; get_conventions defaults to accepted; get_blast_radius is an honest `not_implemented` stub with a fixed input contract.
9. `response_format: concise | detailed`, default concise.
10. Compact Markdown `content` plus `structuredContent` with `outputSchema`; responses under 10k tokens.
11. Annotations: read tools `readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`; run tool `readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true`. Exact values per tool: Appendix A.
12. Descriptions 2–4 sentences: action, side effects, when to use, what it returns.
13. Errors: `isError: true`, actionable next step, no stack traces; validation errors as tool execution errors.
14. stdout only for the protocol; logs to stderr.
15. MCP prompt `review-pr` in scope; conventions-as-resource out of scope.
16. Tool evals out of scope; MCP Inspector and automated tests in scope.
17. The "review is available only when the run is `done`" rule stays inside the `getRun` use case; no new `reviews/domain.ts`.
18. The guard against starting a second paid run lives in the server: `ReviewService.runReview` reuses an active run for the same PR + agent, for every caller (UI and MCP). The MCP does no active-run check or dedupe of its own.
19. No mechanical layer check (dependency-cruiser) inside `mcp/`; layering there is enforced by review.
20. `scripts/dev.sh` gets an `--mcp` flag that installs and builds `mcp/` and keeps `dist/` fresh while the stack runs.

## Context applied
- `CLAUDE.md:7-14` — four independent packages with no workspace. `reviewer-core` and `e2e` use npm. The Map table needs a new `mcp/` row.
- `CLAUDE.md:22-26` — there are two `@devdigest/shared` copies, so `RunDetail` goes into both.
- `server/CLAUDE.md:33,36` — every route calls `getContext`. No new module is needed: the route goes into the existing `reviews` module, so `modules/index.ts` does not change.
- `server/CLAUDE.md:42` and `server/src/modules/reviews/service.ts:131-137` — reviews run fire-and-forget. `POST /pulls/:id/review` returns run ids at once, so the MCP has to poll.
- `server/src/modules/reviews/run-executor.ts:255-291` — the review is inserted with `run_id` before `completeAgentRun` sets `status='done'`. So when the status is `done`, the review already exists.
- `server/src/modules/reviews/repository/run.repo.ts:10-37,39-69` — `activeRunsForPull` (used for the idempotency guard) and `listRunsForPull` (all statuses). Neither looks up a single run by id.
- `server/src/db/schema/runs.ts:25,33` and `server/src/db/schema/reviews.ts:19` — `agent_runs.pr_id` is nullable (set to null when the PR is deleted). `status` is nullable text: `running|done|failed|cancelled`. `reviews.run_id` links back to the run and has no foreign key.
- `server/src/modules/pulls/routes.ts:26-83` — `GET /repos/:id/pulls` syncs from GitHub when a token is set (open and recently closed PRs), upserts them, then lists the stored PRs. It also backfills up to 10 PR details per call, so it is slow. This is how the MCP resolves a PR number.
- `server/src/vendor/shared/contracts/platform.ts:141-152,171-190` — `Repo.full_name`; `PrMeta.id` (nullish) and `number`.
- `server/src/vendor/shared/contracts/knowledge.ts:207,220-245` — `ConventionStatus = pending|accepted|rejected`. "Active" therefore means `accepted`. `GET /repos/:id/conventions` returns `ConventionsList`.
- `server/src/vendor/shared/contracts/knowledge.ts:305-321` — `Agent` includes `system_prompt`, which concise output must strip. `server/src/modules/agents/repository.ts:55-57` — `GET /agents` returns disabled agents too.
- `server/src/modules/_shared/schemas.ts:11` — `IdParams` requires a UUID, so a non-UUID returns 422. The MCP checks for a UUID before an id becomes part of a path.
- `server/src/app.ts:95-97,116-163` — global rate limit of 120/min; review route limit of 10/min (`reviews/routes.ts:29`). Error envelope is `{error:{code,message,details?}}`. No stack traces are sent.
- `server/src/server.ts:29` — the API listens on `0.0.0.0`, which is IPv4 only. See Assumption A6.
- `server/src/vendor/shared/contracts/brief.ts:67-71` — the `BlastRadius` contract (`changed_symbols`, `downstream`, `summary`) is the future output of the blast-radius stub.
- `server/INSIGHTS.md:17` — `.it.test.ts` files that run reviews pass `MockSecretsProvider`. The existing `server/test/reviews.it.test.ts:125` already does.
- `server/INSIGHTS.md:37` — `lint:arch:routes` is already red on main. Diff its report against main and check `lint:arch:imports`.
- `TESTING.md:25-33,91-93` — one CI workflow per package, path-filtered. `mcp/` gets `mcp.yml` and a row in the suite map.
- `.claude/skills/pr-self-review/routing.json:44-97` — `mcp/**` matches no architecture skill. Only `zod` (by content), `typescript-expert` and `security` apply. Server steps also get `onion-architecture`, `fastify-best-practices` and `drizzle-orm-patterns`.
- `.gitignore:1-2` — `dist/` and `node_modules/` are already ignored.
- `server/src/vendor/shared/contracts/review-api.ts:45-57` — `ReviewRunTarget {run_id, agent_id, agent_name}` and `ReviewRunResponse` describe the `POST /pulls/:id/review` response.
- `server/src/modules/reviews/repository/run.repo.ts:10-37` — `activeRunsForPull` returns `{run_id, agent_id, agent_name, ran_at}` for `status='running'` rows of one PR; it is the source for the server-side reuse check.
- `server/src/modules/reviews/routes.ts:22` — `ReviewService` is built once per route registration, so an in-instance lock map is process-wide for the API.
- `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:136` and `client/src/lib/hooks/reviews.ts:125-137` — after `POST /pulls/:id/review` the UI only invalidates active runs and reviews and re-reads them from the server, so a reused `run_id` causes no duplicate subscription and needs no client change.
- `scripts/dev.sh:69-115` — `install_if_needed`, the npm install line for `reviewer-core`, the `cleanup` trap that kills `SERVER_PID`, and the background API start are the patterns for `--mcp`.

## Assumptions
- A1 (Assumption) — SDK v2 `@modelcontextprotocol/server` exports `McpServer` and `StdioServerTransport`. `new McpServer({name, version}, {instructions})` and `registerTool`/`registerPrompt` accept zod v4 schemas. Verify in S4 by reading the installed package's `README`/`.d.ts` and running a smoke test.
- A2 (Assumption) — v2 offers a linked in-memory transport pair (v1 had `InMemoryTransport.createLinkedPair()`), either in `@modelcontextprotocol/client` or in core. Verify in S4. Fallback: start the built `dist/index.js` over `StdioClientTransport` in the server test.
- A3 (Assumption) — v2 returns an `inputSchema` validation failure as a tool result with `isError:true` (SEP-1303), not as a protocol error. Verify with an S7 test. Fallback: keep the advertised schema typed, and move the regex/min/max checks into handler-level `safeParse`, which returns `isError`.
- A4 (Assumption) — the SDK validates `structuredContent` against `outputSchema` only when `isError` is not true. Verify in S7.
- A5 (Assumption) — Claude Code starts project-scope stdio servers with cwd set to the repo root, so `mcp/dist/index.js` resolves. It also expands `${DEVDIGEST_API_URL:-http://localhost:3001}` in `.mcp.json`. Verify with `claude mcp list` and `/mcp`.
- A6 (Assumption) — Node 20+ `fetch` reaches `http://localhost:3001` even though the API listens only on IPv4 `0.0.0.0` (happy-eyeballs fallback from `::1`). Verify in smoke. Fallback: document `DEVDIGEST_API_URL=http://127.0.0.1:3001`, and name it in the "unreachable" error.
- A7 (Assumption) — Claude Code's per-tool-call timeout is longer than 120 s. Verify with `wait_seconds=120` in Inspector or Claude Code. If it is not, lower the default wait.
- A8 (Inference) — agent names are not unique; no unique constraint was found. A name lookup must therefore refuse ambiguous matches.

## Dependencies
Install with `npm install --save-exact`. `mcp/.npmrc` sets `save-exact=true`. Verify every version on npm at implementation time:
- `@modelcontextprotocol/server` — the latest exact `2.x` release. Runtime.
- `zod` — the exact `4.x` that satisfies the SDK's peer range (`npm view @modelcontextprotocol/server peerDependencies`). Runtime.
- `@modelcontextprotocol/client` — the same exact version as the server package. Dev only (in-process tests, smoke).
- `typescript` — exact `5.x`, at least the SDK's minimum (repo baseline `^5.7`). Dev.
- `vitest` — exact `2.1.x`, matching the repo. Use `3.x` only if zod 4 or the SDK needs it. Dev.
- `@types/node` — exact `22.x`. Dev.
- `tsx` — exact `4.19.x`, for `dev` and `smoke`. Dev.
- MCP Inspector — not a dependency. Run it as `npx @modelcontextprotocol/inspector@<exact>`, with the version pinned in the README.
- HTTP uses the global `fetch` plus `AbortSignal.timeout`. No HTTP library.

Package manager: **npm**, with `package-lock.json`. The standalone tool packages (`reviewer-core`, `e2e`) use npm, while the pnpm packages are the web stack. The CI template `reviewer-core.yml` is npm-based. Node `engines: >=20`; CI uses 22, as in the other workflows.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server, client | `vendor/shared/contracts/review-api.ts` (`RunDetail`, `ReviewRunTarget.reused`) | contract kernel |
| server | `modules/reviews/{routes,service,repository}.ts`, `repository/{run,review}.repo.ts` | route, legacy service, repository |
| mcp (new) | `src/config.ts`, `src/logger.ts`, `src/index.ts` | entry and config |
| mcp | `src/api/{schemas,client,resolve}.ts` | HTTP adapter |
| mcp | `src/domain/{inputs,format,errors,wait}.ts` | pure logic |
| mcp | `src/tools/*`, `src/prompts/review-pr.ts`, `src/instructions.ts`, `src/server.ts` | MCP delivery |
| root | `.mcp.json`, `.github/workflows/mcp.yml`, `scripts/dev.sh`, `CLAUDE.md`, `TESTING.md` | wiring and docs |

## Diagrams

Step dependency graph; one subgraph per wave, matching "Parallel groups".
```mermaid
flowchart LR
  subgraph W1[Wave 1]
    S2[S2 RunDetail contract both copies]
  end
  subgraph W2[Wave 2]
    S1[S1 Specs]
    S3[S3 GET /runs/:id]
    S4[S4 mcp scaffold + SDK check]
  end
  subgraph W3[Wave 3]
    S5[S5 API client + resolver]
    S10[S10 Idempotent run start in server]
  end
  subgraph W4[Wave 4]
    S6[S6 Pure domain]
  end
  subgraph W5[Wave 5]
    S7[S7 Tools, prompt, server]
  end
  subgraph W6[Wave 6]
    S8[S8 .mcp.json, CI, smoke]
    S9[S9 Docs]
  end
  S2 --> S3
  S2 --> S5
  S3 --> S10
  S4 --> S5
  S5 --> S6
  S5 --> S7
  S6 --> S7
  S10 --> S7
  S3 --> S8
  S7 --> S8
  S3 --> S9
  S7 --> S9
```

Hybrid `devdigest_run_agent_on_pr` flow against the existing and new API routes.
```mermaid
sequenceDiagram
  participant CC as Claude Code
  participant T as tools/run-agent-on-pr
  participant R as api/resolve
  participant A as Fastify API
  CC->>T: repo, pr, agent, wait_seconds?
  T->>R: resolveRepo / resolvePr / resolveAgent
  R->>A: GET /repos, GET /repos/:id/pulls, GET /agents
  T->>A: POST /pulls/:prId/review {agentId}
  Note over A: ReviewService.runReview reuses an active run for the same PR + agent
  A-->>T: runs[0] {run_id, reused}
  loop every 3 s until done or wait elapsed
    T->>A: GET /runs/:runId
  end
  alt status done
    T-->>CC: verdict, summary, score, findings[]
  else still running
    T-->>CC: status running, run_id, next: devdigest_get_findings(run_id)
  else failed or cancelled
    T-->>CC: status failed, reason, next step
  end
```

Package boundary: the MCP talks only to the configured base URL.
```mermaid
flowchart LR
  idx[src/index.ts stdio] --> srv[src/server.ts]
  srv --> tools[src/tools/*]
  srv --> prm[src/prompts/review-pr.ts]
  tools --> dom[src/domain/*]
  tools --> res[src/api/resolve.ts]
  res --> cli[src/api/client.ts]
  tools --> cli
  cli -->|HTTP, origin-checked| api[(DevDigest API :3001)]
  api --> rr[reviews/routes.ts GET /runs/:id]
```

## Constraints
- No import from `server/`, `client/` or `reviewer-core/`. `tsconfig.build.json` sets `rootDir: src` and defines no path aliases (decision 3).
- stdout carries only the protocol. All logging goes to stderr through `src/logger.ts`. `console.log` is banned (decision 14).
- Every `fetch` URL is built from the configured base plus segments that passed validation (UUID or integer) and `encodeURIComponent`. The code asserts `url.origin === base.origin`. Source: `security` skill, input validation.
- Responses are parsed with `safeParse` and never trusted. Types come from `z.infer`. Fixed sets use `z.enum`. Source: `zod` skill rules `parse-use-safeparse`, `parse-never-trust-json`, `type-use-z-infer`, `schema-use-enums`.
- No stack traces in tool results; stacks go only to stderr. Source: `security` skill, A10.
- Server: onion hard rules 2, 4 and 8 apply. The route calls one service method, and row types stay in the repository. Never raise a `lint:arch` baseline.
- No new code comments (user rule).

## Steps

### S1 Specs
- Package: mcp, server
- Files:
  - create `mcp/specs/README.md`, copying the shape of `server/specs/README.md:1-23`;
  - create `mcp/specs/m4-devdigest-mcp.md` (Goal, Scope, Acceptance criteria, Out of scope), built from decisions 1–16 and this plan;
  - create `server/specs/m4-run-detail.md`;
  - modify `server/specs/README.md` (`:25-30`, the index) — add a line.
- Skills: none
- Acceptance: the specs list the tool names, `GET /runs/:id` and the DoD criteria.
- Depends on: —

### S2 `RunDetail` contract in both copies
- Package: server, client
- Files:
  - modify `server/src/vendor/shared/contracts/review-api.ts` (after `:52-57`) — add `RunDetail = z.object({ run_id, pr_id: nullable, agent_id: nullable, agent_name: nullable, status: z.string().nullable(), error: nullable, ran_at: nullable, duration_ms: int.nullable(), review: ReviewRecord.nullable() })`. `status` is a string, as in `RunSummary` (`trace.ts:113`). Export the type.
  - in the same file, add `reused: z.boolean()` to `ReviewRunTarget` (`:45-50`) and update its doc comment (`:40-44`) to say that an already running run for the same agent is returned instead of a new one.
  - modify `client/src/vendor/shared/contracts/review-api.ts` (`:45-57`) — the identical additions. Diff the two files first.
  - modify `server/test/contracts.test.ts` (`:2-20`) — import `RunDetail` and add parse cases.
- Skills: zod, onion-architecture (server copy), frontend-ui-architecture (client copy)
- Rules to honour: change only this; `z.infer` types; the client keeps type-only imports.
- Tests: `contracts.test.ts` parses a done run with a review, a running run with `review: null`, and a `ReviewRunResponse` whose target has `reused: true`.
- Acceptance: `pnpm typecheck` passes in server and in client.
- Depends on: —

### S3 Server route `GET /runs/:id`
- Package: server
- Files:
  - modify `server/src/modules/reviews/repository/run.repo.ts` (pattern `:39-69`) — add `getRunForWorkspace(db, workspaceId, runId)`: `agent_runs` left-joined with `agents`, scoped by workspace, mapped to the run fields of `RunDetail`.
  - modify `server/src/modules/reviews/repository/review.repo.ts` (pattern `:58-75`) — add `reviewForRun(db, workspaceId, runId)`: the newest `kind='review'` row for that `run_id` and workspace, with its findings.
  - modify `server/src/modules/reviews/repository.ts` (`:80-83`) — add two delegating methods.
  - modify `server/src/modules/reviews/service.ts` (`:69-72`) — add `getRun(ws, runId): Promise<RunDetail>`. It throws `NotFoundError('Run not found')`. It loads the review only when the status is `done` and maps it with `reviewToDto`.
  - modify `server/src/modules/reviews/routes.ts` (`:100-105`; also update the route list in the header comment at `:10-17`) — `app.get('/runs/:id', { schema: { params: IdParams, response: { 200: RunDetail } } })`, which calls `getContext` and then `service.getRun`.
- Skills: onion-architecture, fastify-best-practices (`routes.ts`), drizzle-orm-patterns (`repository*`), zod
- Rules to honour: the route parses, calls one use case and maps the result. Drizzle rows never leave the repository. No new `container.*` call in the route. Extend legacy code minimally.
- Tests: extend `server/test/reviews.it.test.ts` (`:167-222`, after the review case):
  - `GET /runs/:runId` returns `status 'done'`, the `review.verdict`, and findings equal to those from `/pulls/:id/reviews`;
  - a run row inserted with `status 'running'` returns `review: null`;
  - an unknown UUID returns 404 `not_found`;
  - `not-a-uuid` returns 422.

  Keep `MockSecretsProvider`.
- Acceptance: the it suite passes; `lint:arch:imports` is clean; the routes report matches main.
- Depends on: S2

### S4 mcp scaffold and SDK verification
- Package: mcp
- Files:
  - create `mcp/package.json`: `name @devdigest/mcp`, `private`, `type: module`, `bin {"devdigest-mcp": "dist/index.js"}`, `engines node >=20`. Scripts: `build` (`tsc -p tsconfig.build.json`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `dev` (`tsx src/index.ts`), `smoke`, `inspector`.
  - create `mcp/package-lock.json` and `mcp/.npmrc`;
  - create `mcp/tsconfig.json` (strict, `noUncheckedIndexedAccess`, NodeNext, ES2022; includes `src`, `test`, `scripts`) and `mcp/tsconfig.build.json` (`rootDir src`, `outDir dist`);
  - create `mcp/vitest.config.ts`;
  - create `mcp/src/config.ts` — `loadConfig(env)`:
    - `DEVDIGEST_API_URL` (default `http://localhost:3001`, http/https only, trailing slash stripped);
    - `DEVDIGEST_MCP_WAIT_SECONDS` (default 90, clamped to 0–120);
    - `DEVDIGEST_MCP_HTTP_TIMEOUT_MS` (default 15000).
  - create `mcp/src/logger.ts` — writes JSON lines to `process.stderr` only.
  - create `mcp/test/sdk-smoke.test.ts` — confirms A1 and A2: builds an `McpServer`, connects a client over the linked transport, `listTools` is empty.
- Skills: zod (`config.ts`), security (`package.json`)
- Rules to honour: exact versions; no secrets read; invalid config values fall back to the default with a stderr warning.
- Tests: `test/config.test.ts` covers default URL, a non-http URL rejected, clamping, and trailing-slash stripping.
- Acceptance: `npm ci && npm run typecheck && npm test` pass. If v2 fails A1 or A2, switch to v1 `@modelcontextprotocol/sdk` (exact `1.x`), record the reason in `mcp/INSIGHTS.md`, and continue.
- Depends on: —

### S5 HTTP client, response schemas, resolver
- Package: mcp
- Files:
  - create `mcp/src/api/schemas.ts` — zod v4 schemas covering only the fields the MCP reads, with unknown keys stripped: `AgentDto`, `RepoDto`, `PullDto`, `ReviewRunResponse` (target includes `reused`), `RunSummary`, `ReviewRecord` and `FindingRecord`, `RunDetail` (mirrors S2), `ConventionsList`.
  - create `mcp/src/api/client.ts` — `DevDigestApi(config, fetchImpl)` with the methods `listAgents`, `listRepos`, `listPulls(repoId)`, `startReview(prId, agentId)` (returns the target with `reused`), `listRuns(prId)`, `listReviews(prId)`, `getRun(runId)` and `listConventions(repoId)`.
    - `ApiError.kind` is one of `unreachable | not_found | rate_limited | validation | server | contract`, plus `status` and `code`.
    - Network or abort errors map to `unreachable`. A 429 maps to `rate_limited`.
    - Id segments must pass a UUID check, otherwise the call throws `validation` before any fetch.
  - create `mcp/src/api/resolve.ts` — `Resolver`:
    - `resolveRepo('owner/name')` matches `full_name` case-insensitively;
    - `resolvePr(repoId, number)` returns `PullDto.id`;
    - `resolveAgent(idOrName)` accepts an id, or a name only when exactly one agent matches;
    - the cache for `(repo, number) → prId` lives as long as the process and is cleared on a 404, followed by one retry;
    - repos are cached for 60 s.
- Skills: zod, security
- Rules to honour: `safeParse`; build each URL and assert its origin; send no headers beyond `content-type`; error messages carry no response body beyond `error.message` (capped at 200 chars).
- Tests:
  - `test/api-client.test.ts` (stub `fetch`): URL and origin, non-UUID rejected without a fetch, ECONNREFUSED or timeout gives `unreachable`, 404/429/422/500 mapping, a malformed body gives `contract`;
  - `test/resolve.test.ts`: case-insensitive repo, missing repo or PR, ambiguous agent name, cache invalidation.
- Acceptance: `npm test` and `npm run typecheck` pass.
- Depends on: S2, S4

### S6 Pure domain
- Package: mcp
- Files:
  - create `mcp/src/domain/inputs.ts`:
    - `RepoSlug` regex `^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$` with `..` rejected;
    - PR is an int from 1 to 10^7;
    - `severity` enum `CRITICAL|WARNING|SUGGESTION`, meaning that level and above;
    - `limit` from 1 to 100, default 20;
    - `response_format` enum, default `concise`;
    - `get_findings` mode check: `run_id` XOR (`repo` + `pr`).
  - create `mcp/src/domain/format.ts`:
    - one formatter per tool, each returning `{ text: Markdown, structured }`;
    - `dropEmpty` removes null, undefined, `[]` and `''`;
    - concise output keeps agent name, `file:line[-end]`, severity, title, verdict, score and a summary capped at 300 chars, plus only the ids needed for the next call;
    - detailed output adds category, rationale and suggestion (each capped at 600 chars), confidence, scope, finding/review/run ids;
    - findings are sorted by severity, then confidence;
    - the truncation hint reads "showing 20 of 57; narrow with severity=CRITICAL or raise limit (max 100)";
    - `fitBudget` drops trailing findings until `text.length + JSON(structured).length ≤ 36000` chars (about 9k tokens) and adds a hint.
  - create `mcp/src/domain/errors.ts` — `toToolError(err, ctx) → { isError: true, content }` with the messages from decision 13:
    - unreachable: "DevDigest API not reachable at <url>; start it with ./scripts/dev.sh";
    - repo: "not added to DevDigest; add it in the DevDigest UI";
    - PR: "not found; check the number";
    - agent: "call devdigest_list_agents";
    - run: "call devdigest_get_findings with repo and pr";
    - rate limit: wait, or read existing results;
    - contract: "API/MCP version mismatch";
    - anything unexpected: a generic message, with the stack sent to stderr.
  - create `mcp/src/domain/wait.ts` — `waitForRun(getRun, { timeoutMs, intervalMs = 3000, sleep, now })` stops at the first non-`running` status or at the timeout.
- Skills: zod (`inputs.ts`), typescript-expert (discriminated result types in `format.ts`)
- Rules to honour: no I/O; enums for fixed sets; custom error messages on the schemas (`error-custom-messages`).
- Tests:
  - `test/inputs.test.ts`: slugs valid and invalid, `../x`, PR bounds, mode XOR;
  - `test/format.test.ts`: concise vs detailed, null-dropping, sorting, truncation hint, budget on 100 findings with 2k-char rationales;
  - `test/errors.test.ts`: every error kind, no stack in text;
  - `test/wait.test.ts` (`vi.useFakeTimers`): done before the timeout, timeout returns running, `wait 0` makes no poll.
- Acceptance: unit tests pass.
- Depends on: S5

### S7 Tools, prompt, instructions, server assembly
- Package: mcp
- Files:
  - Names, titles, descriptions, `.describe()` texts, input and output schemas, annotations, hints and error texts come **verbatim from Appendix A**; the server `instructions` text is in Appendix A too. Where a bullet below and Appendix A differ, Appendix A wins.
  - create `mcp/src/tools/shared.ts` — flat field builders and `ok(text, structured)`.
  - create one file per tool. Inputs are flat. Each tool has an `outputSchema`, annotations per decision 11, and a 2–4 sentence description per decision 12:
    - `mcp/src/tools/list-agents.ts` — `response_format?`.
    - `mcp/src/tools/run-agent-on-pr.ts` — `repo, pr, agent, response_format?, wait_seconds?` (0–120).
      - Flow: resolve, call `startReview` (the server reuses an active run per decision 18), pass `reused` through to the result, then `waitForRun` on `getRun`. No active-run check or in-process dedupe in the MCP.
      - Returns `done` with the review, `running` with `run_id` and `next`, or `failed`/`cancelled` with the reason as a normal (non-error) result.
      - The description says the tool costs LLM calls.
    - `mcp/src/tools/get-findings.ts` — `run_id?, repo?, pr?, agent?, severity?, limit?, response_format?`.
      - `run_id` mode reads `getRun`.
      - `repo` + `pr` mode reads `listReviews`, keeps the newest review per agent, and reads `listRuns` to report runs still in progress or failed after it.
      - "No reviews yet" points to `devdigest_run_agent_on_pr`.
    - `mcp/src/tools/get-conventions.ts` — `repo, status? (accepted|pending|rejected|all, default accepted), limit? (default 30), response_format?`. When nothing is accepted, the hint gives the pending count. When there are no conventions at all, the hint says to run extraction in the UI.
    - `mcp/src/tools/get-blast-radius.ts` — `repo, pr`. It validates both, makes no API call, and returns `{status:'not_implemented', repo, pr, message}`. The `outputSchema` adds optional `summary` and `changed_symbols[]` for the future `BlastRadius` shape.
  - create `mcp/src/prompts/review-pr.ts` — prompt `review-pr`, args `repo`, `pr` (string, digits only) and optional `agent`. Its messages walk through `devdigest_list_agents`, then `run`, then `get_findings` if the run is still going, then a summary.
  - create `mcp/src/instructions.ts` — `SERVER_INSTRUCTIONS` of 300–600 chars: purpose (PR review agents, findings, repo conventions), when to search for these tools, the typical flow, `owner/name`, and that the local API must be running.
  - create `mcp/src/server.ts` — `createServer({ api, resolver, config, clock })`. Tools are registered in the order of a `TOOL_ORDER` constant (list_agents, run_agent_on_pr, get_findings, get_conventions, get_blast_radius), then the prompt. No `_meta["anthropic/alwaysLoad"]`.
  - create `mcp/src/index.ts` — starts with `#!/usr/bin/env node`. It loads the config, creates the server, connects `StdioServerTransport`, logs a startup line to stderr, and exits 1 on a fatal error.
- Skills: zod, security, typescript-expert (generic tool registration typing)
- Rules to honour: tool names are a stable contract; inputs are flat (no nested objects); validation errors come back as `isError` results; the `repo`/`pr` format example appears once, in the field `.describe()`.
- Tests (mock `DevDigestApi`):
  - `test/run-agent-on-pr.test.ts`: `reused: true` from the API is reported, done within the wait, timeout, `wait 0`, failed run, unknown agent, 429;
  - `test/get-findings.test.ts`: running/failed/done by `run_id`; `repo` + `pr` merges the newest review per agent; `agent` and `severity` filters; truncation; XOR error;
  - `test/get-conventions.test.ts`: default accepted, pending hint;
  - `test/server.test.ts` (in-process, A2):
    - `listTools` order and names, plus annotations;
    - no input property of `type: object`;
    - `SERVER_INSTRUCTIONS.length ≤ 600` and `≥ 300`;
    - `listPrompts` contains `review-pr`;
    - an invalid `repo` gives `isError: true` (A3);
    - blast radius gives `not_implemented` with `isError` falsy;
    - `process.stdout.write` is never called during tool calls.
- Acceptance: `npm test`, `npm run typecheck` and `npm run build` pass. Inspector lists 5 tools and 1 prompt.
- Depends on: S5, S6, S10

### S10 Idempotent run start in `ReviewService.runReview`
- Package: server
- Files:
  - modify `server/src/modules/reviews/service.ts` (`runReview`, `:103-140`):
    - before creating runs, read `this.repo.activeRunsForPull(workspaceId, prId)`;
    - for each target whose `agent.id` matches an active run's `agent_id`, return that `run_id` with `reused: true` and do not add it to `jobs`;
    - every other target is created as today and returned with `reused: false`;
    - serialize the check-and-create per `prId:agentId` with a private in-instance lock map (`Map<string, Promise<void>>`), so two concurrent requests cannot both create a run;
    - `executeRuns` receives only the new jobs; when every target is reused it is not called.
  - `server/src/modules/reviews/routes.ts` (`:27-45`) — no code change; the handler already returns `{ pr_id, runs, reviews }`. Update the comment above it only if it describes run creation.
- Skills: onion-architecture, fastify-best-practices, zod
- Rules to honour: the reuse decision stays in the use case (decision 17 spirit); no new `container.*` use, no row types, no new repository construction (legacy rule 5 must not grow); typed errors only.
- Tests: extend `server/test/reviews.it.test.ts`:
  - insert an `agent_runs` row with `status 'running'` for PR + agent, then `POST /pulls/:id/review {agentId}` returns that `run_id` with `reused: true` and no new `agent_runs` row;
  - once no run is active, the next POST creates a new run with `reused: false`;
  - `all: true` with one agent active and one idle returns one reused and one new run;
  - two concurrent POSTs for the same PR + agent (`Promise.all`, with a mock LLM held on a deferred promise so the first run stays `running`) return the same `run_id` and create exactly one row.

  Keep `MockSecretsProvider`.
- Acceptance: the it suite passes; `lint:arch:imports` clean; routes report matches main; UI "Run review" still starts runs (client needs no change, see Context applied).
- Depends on: S3 (same files, sequential)

### S8 Claude Code registration, CI, smoke script, dev.sh
- Package: mcp, root
- Files:
  - create `.mcp.json` — `mcpServers.devdigest`: `type stdio`, `command node`, `args ["mcp/dist/index.js"]`, `env { DEVDIGEST_API_URL: "${DEVDIGEST_API_URL:-http://localhost:3001}" }`.
  - create `.github/workflows/mcp.yml` — a copy of `reviewer-core.yml:1-49`. Paths: `mcp/**`, `.github/workflows/mcp.yml`. Runs `npm ci`, `npm run typecheck`, `npm test`, `npm run build`.
  - create `mcp/scripts/smoke.ts` (`npm run smoke -- --repo o/n --pr N [--run --agent ID]`). It starts `dist/index.js` over `StdioClientTransport`, lists the tools, calls list_agents, get_conventions and get_findings (plus run with `--run`), and prints each response's chars and estimated tokens (`chars/4`).
  - add a `build:watch` script to `mcp/package.json` (`tsc -p tsconfig.build.json --watch --preserveWatchOutput`).
  - modify `scripts/dev.sh`:
    - new flag `--mcp` (`RUN_MCP=0` default) in the argument parser and in the help header (`:2-12`);
    - with `--mcp` and not `--db-only`: `[ -d mcp/node_modules ] || (cd mcp && npm ci)`, then one `(cd mcp && npm run build)` before the API starts, so `.mcp.json` works as soon as the script prints the API line;
    - start `(cd mcp && npm run build:watch) &` in the background, keep `MCP_PID`, and extend `cleanup` to kill it next to `SERVER_PID`;
    - log one line: `mcp/dist built; Claude Code picks it up via .mcp.json (restart the MCP server with /mcp after changes)`.
- Skills: security (`.yml`, `.ts`, `.sh`)
- Rules to honour: the workflow has `permissions: contents: read`; smoke runs `--run` only when the flag is passed; `dev.sh` behaviour without `--mcp` is unchanged; the watcher writes to its own stdout (never the MCP server's).
- Tests: CI workflow passes. Run smoke against `./scripts/dev.sh --mcp`, using a large seeded PR. Manually: `./scripts/dev.sh --mcp` builds `mcp/dist`, an edit under `mcp/src` rebuilds it, Ctrl-C leaves no `tsc --watch` process (`pgrep -f "tsc -p tsconfig.build.json --watch"` is empty); `./scripts/dev.sh` without the flag does not touch `mcp/`.
- Acceptance: `/mcp` in Claude Code shows `devdigest` connected. Smoke prints every response under 10k estimated tokens.
- Depends on: S3, S7, S10

### S9 Docs
- Package: mcp, root, server
- Files:
  - create `mcp/README.md` — setup (`cd mcp && npm ci && npm run build`, rebuild after edits), `.mcp.json`, env vars, tools table (name, read/write, inputs, returns), prompt, Inspector checklist (below), smoke usage, the 127.0.0.1 fallback.
  - create `mcp/CLAUDE.md` — mirrors `reviewer-core/CLAUDE.md:1-47`: Stack, Commands, Map, Conventions (no server imports, stderr only, stable names), Gotchas (A3–A6), Do not touch (tool names).
  - create `mcp/INSIGHTS.md` — the header and sections of `reviewer-core/INSIGHTS.md:1-25`.
  - modify `CLAUDE.md` (`:9-14`) — add the row `mcp/ | stdio MCP server (devdigest-mcp), thin client of the API | — | npm`.
  - modify `TESTING.md` (`:27-33`, plus "Running locally" at `:61-75`) — add the `mcp` suite.
  - modify `server/README.md` (`:72`) — add `/runs/:id` and note that `POST /pulls/:id/review` reuses an active run per agent (`reused`).
  - modify the root `CLAUDE.md` Commands line for `./scripts/dev.sh` (`:18`) — add `--mcp` to the flag list. README quick start mentions `--mcp` if it lists the flags.
  - The `doc-writer` agent may own a `docs/` page about MCP usage; list it as a follow-up.
- Skills: none
- Acceptance: the README tools table matches `TOOL_ORDER`; the Map row is present.
- Depends on: S3, S7

## Parallel groups
- Wave 1: S2. It touches both `vendor/shared` copies, so it runs alone. S3 and S5 need `RunDetail`.
- Wave 2: S1, S3, S4. Their files are disjoint (specs; `server/src/modules/reviews/*` and `reviews.it.test.ts`; the `mcp/` scaffold). S5 needs the S4 scaffold.
- Wave 3: S5, S10. Their files are disjoint (`mcp/src/api/*` vs `server/src/modules/reviews/service.ts` and `reviews.it.test.ts`). S10 follows S3 because both edit the reviews module and its it-test. S6 formatters use the `schemas.ts` types from S5.
- Wave 4: S6. S7 needs the domain.
- Wave 5: S7. It relies on the server returning `reused` (S10). S8 and S9 need the final tool set.
- Wave 6: S8, S9. Their files are disjoint (`.mcp.json`, `mcp.yml`, `scripts/smoke.ts`, `scripts/dev.sh`, `mcp/package.json` vs the `*.md` files).

## API changes
- **server HTTP:** one addition, `GET /runs/:id`.
  - 200 returns `RunDetail`.
  - 404 returns `{error:{code:'not_found'}}`.
  - 422 for a non-UUID id.
  - Workspace-scoped through `getContext`. Global rate limit only. No schema change.
  - Justification: the existing routes either need a PR id (`/pulls/:id/runs`, `/pulls/:id/reviews`) or return a trace that carries no status, no PR id and no review (`/runs/:id/trace`). Scanning every repo and PR would cost O(repos × PRs) calls, each with a GitHub sync.
- **server HTTP, behaviour change:** `POST /pulls/:id/review` no longer starts a second run for an agent that already has a `running` run on that PR. It returns the existing `run_id` with `reused: true` (new runs carry `reused: false`). Request body, status codes and rate limit are unchanged. The UI is unaffected: it re-reads active runs after the call.
- **`@devdigest/shared`:** in `contracts/review-api.ts` of **both** `server/src/vendor/shared` and `client/src/vendor/shared`, add `RunDetail` (and its type) and the field `reused: z.boolean()` on `ReviewRunTarget`. No other contract changes. The client does not use either yet.
- **Existing routes:** no signature changes; only the `POST /pulls/:id/review` behaviour above.
- **mcp:** no import of `@devdigest/shared`. It mirrors the needed fields as zod v4 schemas in `mcp/src/api/schemas.ts`, because the server's zod is v3 and decision 3 forbids imports.

## Contract & cross-package changes
- `RunDetail` in both vendor copies is consumed over HTTP by `mcp/src/api/schemas.ts` `RunDetail`. A drift test is impossible without imports, so S3's it-test and the S8 smoke cover it.
- `ReviewRunTarget.reused` in both vendor copies is consumed by `mcp/src/api/schemas.ts` `ReviewRunResponse`.
- The MCP consumes: `/agents`, `/repos`, `/repos/:id/pulls`, `/pulls/:id/review`, `/pulls/:id/runs`, `/pulls/:id/reviews`, `/runs/:id`, `/repos/:id/conventions`.

## Testing
- mcp unit and in-process: listed per step (S4–S7). Everything is hermetic with stubbed `fetch` and a mocked API.
- server: S2 contracts test; S3 and S10 `reviews.it.test.ts` cases.
- dev.sh: the manual `--mcp` checks in S8.
- Smoke: `npm run smoke` against `./scripts/dev.sh --mcp`. With `--run`, it needs `OPENROUTER_API_KEY` (`CLAUDE.md:30-31`).
- Inspector checklist (README): 5 tools in order with titles and annotations; `instructions` shown; `review-pr` prompt; list_agents returns ids; run with `wait_seconds=0` returns `run_id`; get_findings(run_id) moves from running to done; get_conventions defaults to accepted; blast radius returns not_implemented; with the API stopped, every tool returns the "not reachable … ./scripts/dev.sh" error; an invalid `repo` returns an `isError` result; the stderr pane shows logs and stdout shows no stray output.
- CI: the new `mcp.yml` (TESTING.md describes per-package CI).

## Verification commands
1. server: `pnpm typecheck`, `pnpm exec vitest run --exclude '**/*.it.test.ts'`, `pnpm exec vitest run .it.test`, `pnpm -s lint:arch:imports`, plus a diff of `pnpm -s lint:arch:routes` against main.
2. client: `pnpm typecheck`, `pnpm test`.
3. mcp: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `npm run smoke -- --repo <o/n> --pr <N>`.
4. Run the `engineering-insights` skill for `server/` and `mcp/` (root `CLAUDE.md`).

## Definition of Done
- [ ] `mcp/` has `package.json` (`@devdigest/mcp`, bin `devdigest-mcp`, exact versions), `package-lock.json`, and builds to `dist/`.
- [ ] `listTools` returns exactly `devdigest_list_agents`, `devdigest_run_agent_on_pr`, `devdigest_get_findings`, `devdigest_get_conventions`, `devdigest_get_blast_radius`, in that order, with annotations per decision 11 and no nested object inputs.
- [ ] Server `instructions` are 300–600 chars; no `alwaysLoad` meta.
- [ ] `review-pr` prompt is listed and renders the four-step scenario.
- [ ] `POST /pulls/:id/review` reuses a running run per PR + agent (`reused: true`), including under two concurrent requests, and its it-tests pass.
- [ ] The run tool reports `reused` from the API and returns a review within the wait, or `run_id` plus a next step.
- [ ] `get_findings` works by `repo` + `pr`, optionally narrowed by `run_id`; filters and the truncation hint work; unfinished runs return a status, not an error.
- [ ] `get_conventions` defaults to `accepted`.
- [ ] Blast radius returns `not_implemented` as a non-error result.
- [ ] Every error case in decision 13 returns `isError` text with a next step and no stack.
- [ ] Nothing is written to stdout except the protocol (test passes).
- [ ] (Revision 1) No `GET /runs/:id` and no `RunDetail` remain in server, client or mcp; `ReviewRunTarget` is identical in both vendor copies.
- [ ] `./scripts/dev.sh --mcp` builds `mcp/dist`, rebuilds on edits and leaves no watcher after Ctrl-C; without `--mcp` the script is unchanged.
- [ ] `.mcp.json` connects in Claude Code (`/mcp`), and the Inspector checklist passes.
- [ ] Smoke on the largest seeded PR shows every response under 10k estimated tokens.
- [ ] All verification commands pass; `mcp.yml` passes in CI.
- [ ] Docs: `mcp/README.md`, `mcp/CLAUDE.md`, `mcp/INSIGHTS.md`, the root Map row, `TESTING.md`, `server/README.md`.

## Risks
- SDK v2 is new or unstable (A1–A4). Mitigation: the S4 verification gate, with a documented fallback to v1 `@modelcontextprotocol/sdk` 1.x.
- `GET /repos/:id/pulls` is slow (GitHub sync plus up to 10 backfills). Mitigation: the PR id cache in `resolve.ts`, and a 15 s HTTP timeout that maps to an actionable error.
- A paid run starts twice. Mitigation: S10 serializes check-and-create per PR + agent inside the single API process. A race remains only if two API processes share the DB (not a supported local setup; a partial unique index would need a migration, out of scope).
- Behaviour change of `POST /pulls/:id/review` surprises a caller that expects a fresh run every time. Mitigation: `reused` flag in the response, README note; the UI only re-reads active runs.
- `--mcp` watcher outlives the script. Mitigation: `cleanup` trap kills `MCP_PID`; S8 manual check.
- Responses exceed the budget, since `content` and `structuredContent` both count. Mitigation: `fitBudget` at 36k chars, the smoke measurement, and the `limit` cap.
- `dist/` goes stale after source edits. Mitigation: the README says to rebuild, and `npm run dev` runs from source for Inspector.
- The `localhost` → `::1` connection is refused (A6). Mitigation: the error message and README name `127.0.0.1`.
- `reviews.run_id` has no index. A local, small table makes this acceptable; no migration in scope.

## Open questions
Resolved 2026-12-03: the user accepted all four suggested defaults below.
1. Should `agent` also accept an exact, unique agent name, not only an id? Suggested default: yes, and an ambiguous name returns an error pointing to `devdigest_list_agents`.
2. Should `severity` mean "this level and above", not an exact match? Suggested default: yes, and the description says so.
3. Should a failed or cancelled run from the run tool be a normal result (`status: failed`, reason, next step) rather than `isError`? Suggested default: a normal result, consistent with `get_findings`.
4. Should `.mcp.json` run the built `dist/index.js` rather than `tsx` from source? Suggested default: `dist`, for fast startup and no dev dependency at runtime.

## Not found
- No existing route returns one run's status, its PR id or its review by run id. Searched `server/src/modules/**/routes.ts`; this is why S3 exists.
- No project skill covers MCP server code. `routing.json` has no `mcp/**` paths, so only `zod`, `security` and `typescript-expert` apply.
- No index on `reviews.run_id` in `server/src/db/schema/reviews.ts:9-26`.
- SDK v2 API details, in-memory transport, SEP-1303 behaviour and exact npm versions could not be checked offline. They are recorded as Assumptions A1–A4 and under Dependencies.

## Appendix A — Tool contracts (approved 2026-12-03, use verbatim)

### Server instructions (`mcp/src/instructions.ts`)
```
DevDigest: local AI code review for GitHub pull requests. Use these tools to list the configured reviewer agents, run an agent on a pull request and read its verdict and findings, read a repository's coding conventions, or check a PR's blast radius (not implemented yet). Typical flow: devdigest_list_agents → devdigest_run_agent_on_pr → devdigest_get_findings if the run is still going. Repositories are named owner/name, PRs by number. Requires the local DevDigest API (./scripts/dev.sh).
```

### Shared input fields (flat, identical in every tool)
```ts
repo:            z.string().regex(REPO_SLUG).describe('Repository as owner/name, e.g. "acme/api".')
pr:              z.number().int().min(1).max(10_000_000).describe('Pull request number, e.g. 123.')
response_format: z.enum(['concise','detailed']).default('concise')
                  .describe('concise (default): key fields only. detailed: adds rationale, suggestions and ids.')
```

### Shared errors (`isError: true`, no stack trace)
| Case | Text |
|---|---|
| API unreachable | `DevDigest API not reachable at <url>. Start it with ./scripts/dev.sh, or set DEVDIGEST_API_URL (try http://127.0.0.1:3001).` |
| Invalid `repo` | `repo must be owner/name, e.g. "acme/api".` |
| Repo not in DevDigest | `Repository <owner/name> is not added to DevDigest. Add it in the DevDigest UI (Repos), then retry.` |
| PR not found | `PR #<n> not found in <owner/name>. Check the number; DevDigest lists open and recently closed PRs.` |
| Contract mismatch | `Unexpected response from the DevDigest API (<METHOD> <path>). The API and devdigest-mcp may be out of sync: rebuild mcp/ and restart the API.` |
| Unexpected | `Unexpected error in devdigest-mcp; details are in its stderr log.` |

### Shared `Finding` shape
- concise: `{ severity, title, location }`, `location` = `"file:start-end"` (or `"file:line"` when start = end).
- detailed: concise + `{ id, category, rationale, suggestion?, confidence, scope? }`; `rationale` and `suggestion` capped at 600 chars.
- Sorted by severity (CRITICAL, WARNING, SUGGESTION), then confidence descending.

### 1. `devdigest_list_agents`
- Title: `List reviewer agents`
- Description:
  ```
  List the AI code-review agents configured in DevDigest, with the id to pass as `agent` to devdigest_run_agent_on_pr. Read-only and free: it calls no LLM. Disabled agents are included and marked. Returns each agent's id, name, short description and whether it is enabled.
  ```
- Input: `{ response_format }`
- Output:
  ```ts
  { agents: Array<{ id: string; name: string; enabled: boolean;
                    description?: string;      // concise: capped at 120 chars
                    provider?: string; model?: string; strategy?: string; skill_count?: number }>;  // detailed only
    total: number }
  ```
  Never returned: `system_prompt`, `output_schema`, `version`.
- Annotations: `readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`
- Errors: shared "API unreachable". Empty list is not an error; text: `No agents configured. Create one on the Agents page in the DevDigest UI.`

### 2. `devdigest_run_agent_on_pr`
- Title: `Run a reviewer agent on a pull request`
- Description:
  ```
  Run one DevDigest reviewer agent on a GitHub pull request and return its finished review: verdict, score, summary and findings. It costs LLM calls and waits up to wait_seconds (default 90); if the review is still running it returns run_id, so call devdigest_get_findings later instead of running again. If this agent is already reviewing the PR, that run is reused, not duplicated. Get a valid agent id from devdigest_list_agents.
  ```
- Input:
  ```ts
  { repo, pr,
    agent: z.string().min(1).describe('Agent id from devdigest_list_agents (an exact, unique agent name also works).'),
    wait_seconds: z.number().int().min(0).max(120).default(90)
      .describe('How long to wait for the review to finish. 0 returns run_id immediately.'),
    response_format }
  ```
  No `severity`/`limit` here: up to 20 findings; filtering goes through `devdigest_get_findings`.
- Output:
  ```ts
  { status: 'done' | 'running' | 'failed' | 'cancelled';
    run_id: string; reused: boolean;
    repo: string; pr: number; agent_name: string;
    verdict?: 'request_changes' | 'approve' | 'comment'; score?: number;
    summary?: string;                 // concise: capped at 300 chars
    findings?: Finding[];             // up to 20
    total_findings?: number;
    counts?: { CRITICAL: number; WARNING: number; SUGGESTION: number };
    truncated?: boolean;
    error?: string;                   // failed only
    next?: string }                   // running / failed / cancelled
  ```
- Concise text example:
  ```
  acme/api#123 — security-reviewer: request_changes (score 42) · run 7f3c…
  Token is logged in plain text; admin route lacks a role check.
  1. CRITICAL src/auth/login.ts:42-48 — Access token written to logs
  2. WARNING src/routes/admin.ts:10 — Route lacks role check
  Showing 2 of 2. Filter or expand with devdigest_get_findings(repo="acme/api", pr=123, run_id="7f3c…", response_format="detailed").
  ```
- Annotations: `readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true`
- Errors (plus shared):
  - `Agent "<x>" not found. Call devdigest_list_agents and pass an id from it.`
  - `Agent name "<x>" matches <n> agents. Pass the id from devdigest_list_agents.`
  - `DevDigest allows 10 review starts per minute. Wait a minute, or read existing results with devdigest_get_findings(repo, pr).`
- Failed/cancelled run is a normal result: `status: 'failed'`, `error: "<reason>"`, `next: "Check the run in the DevDigest UI or retry; existing reviews: devdigest_get_findings(repo, pr)."`
- Running result `next`: `Review still running. Call devdigest_get_findings(repo="<owner/name>", pr=<n>, run_id="<id>") in about a minute; do not start it again.`

### 3. `devdigest_get_findings`
- Title: `Get review findings`
- Description:
  ```
  Get the verdict and findings of DevDigest reviews that already ran on a pull request: pass repo + pr for the latest review of each agent, and add run_id from devdigest_run_agent_on_pr to get that one run. Read-only and free; a run that is still going is reported as running instead of results. Filter with severity (that level and above), agent and limit; findings come sorted by severity.
  ```
- Input (`repo` and `pr` always required; `run_id` narrows to one run on that PR):
  ```ts
  { repo, pr,
    run_id?: z.string().uuid().describe('Optional: run_id returned by devdigest_run_agent_on_pr, to get only that run.'),
    agent?: z.string().describe('Only this agent (id or exact name).'),
    severity?: z.enum(['CRITICAL','WARNING','SUGGESTION']).describe('Minimum severity; WARNING means WARNING and CRITICAL.'),
    limit?: z.number().int().min(1).max(100).default(20),
    response_format }
  ```
- Output:
  ```ts
  { repo: string; pr: number;
    reviews: Array<{ run_id: string; agent_name: string;
                     verdict: string; score: number; summary: string;
                     findings: Finding[]; total_findings: number;
                     counts: { CRITICAL: number; WARNING: number; SUGGESTION: number } }>;
    unfinished_runs: Array<{ run_id: string; agent_name: string;
                             status: 'running' | 'failed' | 'cancelled'; error?: string }>;
    truncated?: boolean;
    hint?: string }
  ```
- Annotations: `readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`
- Errors (plus shared):
  - `Run <id> not found on <owner/name>#<n>. Call devdigest_get_findings without run_id to see the latest reviews.`
- Hints (not errors):
  - `No reviews yet for <owner/name>#<n>. Run one with devdigest_run_agent_on_pr.`
  - `Showing <k> of <total>. Narrow with severity="CRITICAL" or agent, or raise limit (max 100).`

### 4. `devdigest_get_conventions`
- Title: `Get repository conventions`
- Description:
  ```
  Get the coding conventions DevDigest extracted from a repository — the same rules its reviewer agents check code against — so code you write or review follows them. Read-only and free. Returns accepted rules by default; use status to see pending or rejected candidates. In detailed mode each rule includes file:line evidence.
  ```
- Input:
  ```ts
  { repo,
    status: z.enum(['accepted','pending','rejected','all']).default('accepted'),
    limit: z.number().int().min(1).max(100).default(30),
    response_format }
  ```
- Output:
  ```ts
  { repo: string; status_filter: string;
    conventions: Array<{ rule: string; confidence: number;
                         status?: string;                                          // only when status_filter = all
                         id?: string;                                              // detailed
                         evidence?: Array<{ location: string; snippet?: string }> }>; // detailed, max 3, snippet ≤ 200 chars
    total: number;
    counts: { accepted: number; pending: number; rejected: number };
    last_scan_at?: string; truncated?: boolean; hint?: string }
  ```
- Annotations: `readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`
- Errors: shared only. Hints (not errors):
  - `No conventions extracted yet for <owner/name>. Run extraction on the repo's Conventions page in DevDigest.`
  - `0 accepted, <n> pending. Call again with status="pending", or review them in the DevDigest UI.`

### 5. `devdigest_get_blast_radius`
- Title: `Get PR blast radius (not implemented)`
- Description:
  ```
  Planned: map which symbols a pull request changes and which code, endpoints and cron jobs depend on them. Not implemented yet — it always returns status not_implemented and calls nothing, so do not retry it; use devdigest_get_findings for review results instead.
  ```
- Input: `{ repo, pr }` (the future contract)
- Output:
  ```ts
  { status: 'not_implemented'; repo: string; pr: number;
    message: string;              // "Blast radius is not implemented yet."
    summary?: string; changed_symbols?: string[] }   // reserved for the future BlastRadius shape
  ```
- Annotations: `readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`
- Errors: input validation of `repo`/`pr` only; `not_implemented` is a normal (non-error) result.
