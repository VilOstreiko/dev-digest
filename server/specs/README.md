# server specs

Feature specs for `server/`, written before and kept current during implementation.
Read the relevant spec before implementing a feature.

## Conventions

- One spec per feature: `<milestone>-<feature>.md` (e.g. `m1-severity-filter.md`).
- Add a line to the index below when you add a spec.
- Update the spec when the implementation diverges from it.

## Template

```md
# <Feature>

## Goal
## Scope
## Acceptance criteria
## Out of scope
```

## Index

- [m1-run-cost-badge.md](m1-run-cost-badge.md) — run and PR review cost
- [m1-findings-severity.md](m1-findings-severity.md) — findings of each agent's latest review on the PR list
- [m2-skills.md](m2-skills.md) — skills CRUD, versions, import preview, agent links, prompt injection and control experiment
- [m2-conventions.md](m2-conventions.md) — conventions extraction with verified evidence, candidate review, skill draft
- [m3-intent-layer.md](m3-intent-layer.md) — PR intent classifier, stored intent, scope-aware review and out-of-scope filter, intent API
- [m3-smart-diff.md](m3-smart-diff.md) — role classification of PR files, findings lines per file, smart-diff API
- [m4-review-run-reuse.md](m4-review-run-reuse.md) — idempotent `POST /pulls/:id/review` reuses an active run per PR + agent (`reused`)
- [m4-endpoint-extractor.md](m4-endpoint-extractor.md) — multi-line routes, comment stripping and server-only receivers in the endpoint/cron extractor; indexer v3
- [m4-blast-radius.md](m4-blast-radius.md) — blast-radius and prior-PRs APIs over the persistent index, facade fixes (per-symbol cap, depth 2, reasons), grouping and logging
