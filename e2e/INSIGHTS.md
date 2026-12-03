# e2e insights

Log of non-obvious findings about `e2e/`: things the code does not make obvious
and that cost time to discover. Written by the `engineering-insights` skill.

- Format: ``- YYYY-MM-DD — <finding> — <why / what to do> (`path` · `symbol`)``, under the matching section.
- Append-only: never edit or delete a line; correct a wrong entry with a new dated entry.
- Consolidation (promote to [`CLAUDE.md`](CLAUDE.md) Gotchas, merge, drop stale) is a separate human-reviewed commit.

## What Works

## What Doesn't Work
- 2026-12-01 — `./scripts/e2e.sh` breaks a dev stack that is already running from the same worktree: it starts `next dev -p 3100` in the same `client/`, which overwrites `client/.next` with bundles that inline `NEXT_PUBLIC_API_BASE=http://localhost:3101`. After teardown, the :3000 page shows "Cannot reach the DevDigest engine at http://localhost:3101". Touching `src/lib/api.ts` does not repair it, because the :3000 server recompiles and keeps writing 3101. Restart the :3000 `next dev` with `client/.next` removed, or run the hermetic suite only when no dev web server runs from this worktree. (`scripts/e2e.sh` · `next dev -p "$WEB_PORT"`)
- 2026-12-01 — Flows `04-pr-findings` and `05-pr-diff` click the "Add rate limiting to public API endpoints" row right after `wait --url /pulls`, with no `wait --text` for the row (flow `02` has one). On a hermetic run they fail intermittently at "open the PR row" (6/7 then 5/7 flows passed), so flow 05 never reaches its later assertions such as "Core logic". A red 04/05 at that step is this race, not the feature; add the `wait --text` step as in 02. (`specs/05-pr-diff.flow.json` · "open the PR row")

## Codebase Patterns

## Tool & Library Notes
- 2026-12-01 — agent-browser 0.45 has no `--session` flag (`Unknown command: --session`); to run ad-hoc commands in a browser separate from `run.ts`, set `AGENT_BROWSER_SESSION=<name>`. npm 12 skips its postinstall (allow-scripts), but `agent-browser --version` still works because the launcher links the native binary on first run, so `--allow-scripts` is not needed. (`run.ts` · `AGENT_BROWSER_BIN`)

## Recurring Errors & Fixes

## Session Notes

## Open Questions
