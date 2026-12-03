# Smart Diff (server)

## Goal

Give the Files changed tab a deterministic, role-based grouping of a PR's files and the
lines that carry findings, without any model call.

## Scope

- **Route.** `GET /pulls/:id/smart-diff` → `SmartDiffResponse`, validated by the route
  response schema; tenancy via `getContext`; 404 for a PR outside the workspace.
- **Module.** `modules/smart-diff/` — `routes.ts` → `service.ts` → `repository.ts`, pure
  `domain.ts`, `ports.ts`, `constants.ts`; the service is built in the container and the
  module is registered in `modules/index.ts`.
- **Roles.** `SmartDiffRole` = core, tests, wiring, docs, boilerplate, in both
  `@devdigest/shared` copies. Groups are returned in that order, all five, empty allowed.
- **Classification** (first match wins, path patterns in `constants.ts` only):
  - boilerplate: `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/`,
    `build/` (any depth), `__snapshots__/`, `*.snap`, `*.generated.*`, `*.min.js`;
  - tests: `*.test.*`, `*.spec.*` (incl. `*.it.test.ts`), `test/`, `tests/`,
    `__tests__/` (any depth), `e2e/` (repo root);
  - wiring: `index.ts/js` barrels, `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`,
    `docker-compose*.yml`, `.github/`, `.claude/` (repo root);
  - docs: `*.md`, `docs/` (repo root), `README*`, `CHANGELOG*`, `LICENSE`;
  - core: everything else.
- **Files** come from `pr_files` (additions, deletions); `pseudocode_summary` is null.
- **Findings.** Only the latest review per agent with kind `review` counts; dismissed
  findings are excluded. `finding_lines` = distinct `start_line`s, ascending.
- **Split suggestion.** `total_lines` = sum of additions and deletions; `too_big` above a
  constant threshold; `proposed_splits` is always empty.
- `latestReviewIdsByPrAgent` lives in `modules/_shared/latest-reviews.ts`, shared with the
  PR list.

## Acceptance criteria

- (AC2, server part) A lock file, including a nested one, is classified as boilerplate.
- (AC7) Patterns and role order live in one constants file; a unit test checks a
  "path → role" table that includes `__tests__/__snapshots__/x.snap` → boilerplate,
  `.claude/skills/security/SKILL.md` → wiring and `e2e/README.md` → tests.
- (AC8) The response passes `SmartDiff` validation; the role enum is extended in both
  copies of `brief.ts`, which stay identical.
- (AC9) Viewing Smart Diff makes no model call; the route returns the five groups for a PR
  that was never reviewed.
- `finding_lines` ignores older reviews of the same agent, `summary` reviews and dismissed
  findings.
- Unit and integration tests pass; `lint:arch:imports` reports nothing new; no new
  container calls in routes.

## Out of scope

- Pseudocode summaries and proposed splits.
- Any LLM call or stored classification; schema changes.
- Changes to `GET /pulls/:id` or `modules/pulls/routes.ts` beyond the helper move.
