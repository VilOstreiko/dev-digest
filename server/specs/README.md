# server specs

Feature specs for `server/`, written before and kept current during implementation.
Read the relevant spec before implementing a feature.

## Conventions

- Only specs for features that touch this package alone. A feature that touches two or
  more packages has one spec in the top-level [`specs/`](../../specs/README.md).
- One spec per feature: `YYYY-MM-DD-<feature-slug>.md`, Spec ID
  `SPEC-YYYY-MM-DD-<feature-slug>`. Specs are written by the
  [`spec-creator`](../../.claude/agents/spec-creator.md) agent.
- Add a line to the index below when you add a spec.
- When the required behaviour changes after the merge, write a new spec that supersedes the old one.
- Older specs keep their `<milestone>-<feature>.md` name and layout.

## Template

The format (template, EARS acceptance criteria, statuses) is defined in
[`specs/README.md`](../../specs/README.md#template).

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
