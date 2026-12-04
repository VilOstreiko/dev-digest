# server insights

Log of non-obvious findings about `server/`: things the code does not make obvious
and that cost time to discover. Written by the `engineering-insights` skill.

- Format: ``- YYYY-MM-DD — <finding> — <why / what to do> (`path` · `symbol`)``, under the matching section.
- Append-only: never edit or delete a line; correct a wrong entry with a new dated entry.
- Consolidation (promote to [`CLAUDE.md`](CLAUDE.md) Gotchas, merge, drop stale) is a separate human-reviewed commit.

## What Works

- 2026-11-28 — The `devdigest` database in the `devdigest-postgres` container is shared by every worktree, so running a branch's new migration there changes the schema for all of them (0012 added columns and a unique index). Test a migration on its own database in the same container instead: create `devdigest_<branch>`, run `CREATE EXTENSION vector`, then `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_<branch> pnpm db:migrate && pnpm db:seed`, and start the API with the same `DATABASE_URL`. (`server/src/db/migrate.ts` · `DATABASE_URL`)

## What Doesn't Work

- 2026-11-28 — `pnpm db:generate` hangs forever (no output, even with `< /dev/null`) when one table both drops and adds columns in the same schema diff: drizzle-kit opens an interactive "created or renamed?" prompt that needs a TTY. Split the change instead: first commit the schema with only the drops and generate, then add the new columns/tables and generate again (two migrations, both fully generated — that is how 0013 + 0014 were made). (`src/db/migrations/0013_drop_legacy_convention_columns.sql` · `drizzle.config.ts`)
- 2026-11-30 — An `.it.test.ts` that runs a review and overrides only `llm: { openai }` is not hermetic: `LocalSecretsProvider` reads the developer's real `~/.devdigest/secrets.json`, and the `review_intent` feature model resolves to `openrouter`, so every review makes a live OpenRouter call (slow, flaky under parallel Testcontainers, sends test data out). In app builders that run reviews, pass `secrets: new MockSecretsProvider()` or inject `llm: { openrouter: mock }`. (`test/skills.it.test.ts` · `makeApp`, `src/platform/container.ts` · `llm`)
- 2026-11-30 — A `modules/<m>/wiring.ts` that imports another module's internals (`settings/feature-models`, `reviews/diff-loader`) fails `lint:arch:imports` with `onion-no-cross-module-internals`, and an adapter may not import a module's port type (hard rule 8). Keep cross-module pieces as closures the container injects, and let adapters satisfy module ports structurally with their own result types. (`src/modules/intent/wiring.ts` · `createIntentService`, `src/adapters/github/intent-sources.ts` · `GitHubIntentSources`)

- 2026-11-27 — Symlinking `server/node_modules` (or `reviewer-core/node_modules`) into another worktree breaks `pnpm lint:arch`: dependency-cruiser resolves through the symlink to absolute paths outside the repo (`../../../../Users/.../node_modules/drizzle-orm/index.d.ts`), so none of the 23 baselined violations match and every one reports as new. Install for real with `pnpm install --frozen-lockfile --offline` (store hardlinks, seconds) instead. Also, the `node_modules/` gitignore pattern does not match a symlink, so it shows up as untracked. (`server/.dependency-cruiser-known-violations.json` · `lint:arch:imports`)
- 2026-12-04 — A comment stripper that tracks only `'`, `"` and backticks breaks on regex literals that contain quotes (`extract.ts` has several, e.g. the string-blanking regex in `sanitizeLine`): it opens a fake string and swallows real code or keeps comments. Treat `/` as a regex start after punctuation or a keyword, and reset the previous keyword at whitespace, or `y\nreturn /a'b/` is read as division. The self-scan test (`extractEndpoints`/`extractCrons` on `extract.ts` → `[]`) catches regressions. (`src/adapters/codeindex/extract.ts` · `stripComments`)

## Codebase Patterns

- 2026-11-28 — `lint:arch` rule `onion-domain-pure` forbids `modules/<m>/domain.ts` from importing its own `constants.ts` (only own domain files, `platform/errors.ts`, `@devdigest/shared`, zod are allowed). Pass limits into domain functions as parameters from the service instead. Typecheck and tests stay green, so only `pnpm -s lint:arch:imports` catches it. (`src/modules/conventions/domain.ts` · `locateSnippet`)
- 2026-12-01 — For the same reason `domain.ts` cannot import `ports.ts`, so the domain's input types (e.g. `PullFile`, `ReviewFinding`) are defined in `domain.ts` and `ports.ts` re-exports them for the repository port. A plan that puts them in `ports.ts` will fail `onion-domain-pure`. (`src/modules/smart-diff/domain.ts` · `PullFile`, `src/modules/smart-diff/ports.ts`)

- 2026-11-21 — Fields added to `RunStats` must be `.nullish()`: `getRunTrace` returns the stored `run_traces.trace` jsonb without parsing, so traces written before the field existed come back without it. Per-run cost was removed once on purpose (`d45ab0d`, migration 0009) and restored in 0010; `git show d45ab0d` maps every place the cost goes through. (`server/src/modules/reviews/repository/run.repo.ts` · `getRunTrace`)
- 2026-12-04 — Bumping `INDEXER_VERSION` rebuilds nothing on its own: only `runIncremental` compares it (and falls back to `runFullIndex`), and that runs only from the `repo-intel-refresh` / `repo-intel-resync` jobs. There is no check at boot or on read (`tryPersistentBlast` checks only `status`), so old `file_facts` are served until someone calls `POST /repos/:id/resync` or `/refresh` per repo on an API running the new code. (`src/modules/repo-intel/pipeline/incremental.ts` · `runIncremental`, `src/modules/repo-intel/constants.ts` · `INDEXER_VERSION`)
- 2026-12-04 — Even with the v3 extractor, test files get endpoints in `file_facts`: `routeObjRe` matches `app.inject({ method: 'POST', url: '/skills' })`, so `test/skills.it.test.ts` alone yields 16 and 11 test files yield some. Real route files are exact (58 of 58 registrations in `modules/*/routes.ts`, none from client hooks). Any consumer that attributes endpoints by caller file (Blast radius) must drop test-path callers first, or tests show up as "endpoints affected". (`src/adapters/codeindex/extract.ts` · `extractEndpoints`)
- 2026-12-04 — In `getBlastRadius`, `factsByFile !== undefined` is the only "the index served this" signal: `degraded` is also true for a `partial` index that returns data. Every index-served return must therefore carry `factsByFile` (even `{}`). The early return for "no changed symbol hit" once omitted it, and `BlastService` then treated a `full` index as no data: it logged `source:'none'` and dropped `unindexed_symbols` for a PR that only adds a new file. (`src/modules/repo-intel/service.ts` · `persistentBlast`, `src/modules/blast/service.ts` · `getBlastRadius`)

## Tool & Library Notes

- 2026-11-27 — `lint:arch` cruises `../reviewer-core/src` from `server/`, so core paths appear as `../reviewer-core/src/...` and its `openai` import is unresolved (reviewer-core's own `node_modules` is usually not installed) and shows up as bare `openai`, not `node_modules/openai/` — rules targeting core must match both forms, as `onion-core-no-sdk` does. Also `tsPreCompilationDeps: true` is required or `import type` leaks (e.g. `AgentRow`) go unseen.
  Evidence: `server/.dependency-cruiser.cjs` · `onion-core-no-sdk`
- 2026-11-30 — `GitHubClient.getIssue` throws an Octokit error with `status: 404` for a missing issue instead of returning null (unlike `getFileContent`, which returns null). Map `err.status === 404` to "not found" at the adapter; `withRetry` does not retry 4xx, so the status survives. (`src/adapters/github/octokit.ts` · `getIssue`, `src/adapters/github/intent-sources.ts`)

## Recurring Errors & Fixes

- 2026-11-28 — `pnpm lint:arch` fails on a clean `main` (cf61bb1) with `onion-routes-no-container-ports: src/modules/pulls/routes.ts calls container.db 18x (baseline 16)`, so a red `lint:arch:routes` is not evidence that your diff broke it. Check your own modules with `pnpm -s lint:arch:imports` plus a diff of the routes report, and never raise the baseline to make it pass. (`server/.route-container-calls-baseline.json` · `src/modules/pulls/routes.ts`)

- 2026-11-21 — `pnpm typecheck` in a fresh worktree fails with `Cannot find module 'openai'` / `'zod'` from `../reviewer-core/src/llm/*`, plus follow-on `unknown → T` errors in `src/adapters/llm/{openai,anthropic}.ts`. Cause: the server compiles reviewer-core as source, and reviewer-core has its own `node_modules` that the worktree does not have. Vitest still passes. Fix: run `npm install` in `reviewer-core/` before typechecking. (`server/tsconfig.json` · path aliases)

- 2026-12-01 — `column "scope" does not exist` (500 on `/pulls/:id/reviews` and the PR page) means the shared `devdigest` DB is behind the branch's committed migrations (there 0015 was missing; check `select count(*) from drizzle.__drizzle_migrations`). `pnpm db:migrate` alone exits with `DATABASE_URL is required`: `migrate.ts` reads the env directly and ignores the `config.ts` default, so run `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest pnpm db:migrate`. Apply this only for additive migrations already on the base branch; the `vector` "already exists" output is a NOTICE. (`src/db/migrate.ts` · `DATABASE_URL`)
- 2026-12-04 — Update to "`pnpm typecheck` in a fresh worktree fails": `npm install` in `reviewer-core/` also rewrites `reviewer-core/package-lock.json` (1 added line). Run `git checkout -- reviewer-core/package-lock.json` afterwards so it does not end up in a server commit. (`reviewer-core/package-lock.json`)

## Session Notes

## Open Questions
