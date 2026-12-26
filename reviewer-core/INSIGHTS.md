# reviewer-core insights

Log of non-obvious findings about `reviewer-core/`: things the code does not make obvious
and that cost time to discover. Written by the `engineering-insights` skill.

- Format: ``- YYYY-MM-DD — <finding> — <why / what to do> (`path` · `symbol`)``, under the matching section.
- Append-only: never edit or delete a line; correct a wrong entry with a new dated entry.
- Consolidation (promote to [`CLAUDE.md`](CLAUDE.md) Gotchas, merge, drop stale) is a separate human-reviewed commit.

## What Works

## What Doesn't Work

## Codebase Patterns

- 2026-11-21 — Map-reduce is already live: `run.ts` picks single-pass or map-reduce from the agent's `strategy`, and the server passes it — README's "later milestones" note about `reduce()` is misleading.
  Evidence: `reviewer-core/src/review/run.ts` · `selectMode`
- 2026-12-25 — The diff goes into the prompt as a plain unified diff without line numbers, so the model counts lines from the `@@` headers and often misses: with `deepseek/deepseek-v4-flash`, 3 of 3 live runs found the planted violation, but only 1 of 3 cited its exact line. Grounding did not catch it, because the wrong lines were still inside the hunk. Do not treat `start_line` as exact; numbering the diff lines is an untested idea. (`reviewer-core/src/prompt.ts` · `assemblePrompt`, `reviewer-core/src/grounding.ts`)

## Tool & Library Notes

- 2026-12-25 — `npm run typecheck` does not check `reviewer-core/test/`: `tsconfig.json` includes only `src/**/*.ts`. After a type change such as `PromptParts.specs` from `string[]` to `ContextDoc[]`, tests that pass the old shape still typecheck, so search `test/` by hand. (`reviewer-core/tsconfig.json` · `include`)

## Recurring Errors & Fixes

- 2026-12-03 — `npm install` in `reviewer-core/` (run so `server` can typecheck) rewrites the tracked `package-lock.json` with an added `"license": "MIT"` line, leaving a dirty diff in a branch that never touched reviewer-core. Use `npm ci` instead (what `scripts/dev.sh` does), or revert the lockfile before committing. (`reviewer-core/package-lock.json` · `npm install`)

## Session Notes

## Open Questions
