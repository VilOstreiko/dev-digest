# Endpoint and cron extractor accuracy (server)

## Goal

Make `file_facts.endpoints` and `file_facts.crons` trustworthy enough for M4 Blast Radius
to build on: find multi-line Fastify route registrations, ignore examples inside comments,
and stop counting client HTTP calls as server endpoints.

## Scope

- **E1, multi-line registrations.** `extractEndpoints` (`adapters/codeindex/extract.ts`)
  matches across the whole comment-stripped file with a global regex instead of line by
  line. Whitespace and newlines are allowed between `<receiver>.<verb>`, an optional
  `<…>` generic (which may span lines), `(` and the path literal. The path literal itself
  must not span a newline. The `route({ method, url })` form also works across lines, but
  the match stays inside one object literal: no `{`, `}` or `;` between `method:` and
  `url:`.
- **E2, comments.** Before matching, `extractEndpoints` and `extractCrons` remove `//`
  line comments and `/* */` block comments (JSDoc included) with a single-pass scanner.
  The scanner tracks `'…'`, `"…"`, template literals (with `${…}` nesting) and regex
  literals, so string contents (paths, URLs such as `'http://x'`) and regexes with quote
  characters survive. Comment text becomes spaces and every newline is kept, so
  `extractCrons` stays line-based on the stripped text.
- **E3, client calls.** The receiver list is `app|router|fastify|server`; `api` is
  dropped, so `api.get<Agent>("/agents")` in `client/src/lib/hooks/*.ts` is not an
  endpoint.
- **Indexer version.** `INDEXER_VERSION` goes from 2 to 3 (`modules/repo-intel/constants.ts`).
  `runIncremental` (`pipeline/incremental.ts:78`) falls back to `runFullIndex` when
  `repo_index_state.indexer_version !== INDEXER_VERSION`. `runIncremental` runs only from
  the `repo-intel-refresh` job (enqueued by `POST /repos/:id/refresh`,
  `repos/service.ts:129`, together with a re-clone whose handler also enqueues a full
  `repo-intel-index` job) and the `repo-intel-resync` job (`POST /repos/:id/resync`,
  `repo-intel/routes.ts:44`). Nothing rebuilds at startup or on read: the persistent
  blast read (`repo-intel/service.ts:320`) checks only `status`, so v2 facts are served
  until one of those jobs runs. Operational step per indexed repo: `POST /repos/:id/resync`
  (enough when the clone exists) or `POST /repos/:id/refresh`, against an API process
  running the new code.
- `extractSymbols`, `extractReferences`, `sanitizeLine` and `LINE_COMMENT` are unchanged.
  Callers (`pipeline/full.ts`, `pipeline/incremental.ts`, the ripgrep blast fallback in
  `repo-intel/service.ts`) keep the same signatures.

## Acceptance criteria

- `extractEndpoints` on `src/modules/agents/routes.ts` contains `PUT /agents/:id`,
  `GET /agents/:id/versions/:version` and `DELETE /agents/:id/skills/:skillId`; on
  `src/modules/pulls/routes.ts` it contains `GET /pulls/:id/comments` and
  `POST /pulls/:id/comments`; on `src/modules/settings/routes.ts` it contains
  `POST /settings/test-connection`.
- `app.get<{\n  Params: { id: string }\n}>(\n  '/x/:id', h)` yields `GET /x/:id`;
  `route({\n  method: 'POST',\n  url: '/y',\n  handler: h,\n})` yields `POST /y`; an object
  with `method: 'POST'` and no `url`, followed by an unrelated `url:` in a later object,
  yields nothing.
- `extractEndpoints` and `extractCrons` on the source of
  `src/adapters/codeindex/extract.ts` both return `[]`.
- Endpoint and cron examples inside `//`, `/* */` and `/** */` comments are ignored.
  `app.get('http://x//y', h)` yields `GET http://x//y`, and
  `const u = 'http://h'; app.get('/after', h)` on one line yields `GET /after`.
- A regex literal containing quote characters followed by a real route still yields the
  route.
- `api.get('/agents')` and `api.post<Agent>("/agents", input)` yield nothing.
- The existing single-line cases in `test/extract.test.ts` pass unchanged.
- `INDEXER_VERSION === 3`; an index stamped with version 2 is fully rebuilt on the next
  refresh or resync job (covered by the "indexer-version mismatch" case in
  `test/indexer-pipeline.test.ts`).
- Typecheck and unit tests pass; `lint:arch:imports` reports nothing new.

## Out of scope

- **E4:** job kinds registered through constants (`jobs.register(CLONE_JOB_KIND, …)`,
  `repos/service.ts:46`; `repo-intel/service.ts:173-179`) are still not resolved to
  `job:clone` etc. Tech-debt follow-up.
- Accepted E3 trade-off: an Express or Fastify router variable literally named `api` is no
  longer detected.
- The extractors stay regex heuristics: no AST, no receiver type resolution, no constant
  or template evaluation (`POST /findings/:id/${action}` from `reviews/routes.ts:144` is
  stored as is). Nested generics with `>` inside `<…>` may still be missed, and string
  contents (e.g. test fixtures in template literals) are still scanned.
- `extractSymbols` / `extractReferences`, Blast Radius code, `@devdigest/shared`
  contracts, schema and migrations, client code, re-indexing any repo.
