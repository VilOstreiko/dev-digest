# client specs

Feature specs for `client/`, written before and kept current during implementation.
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
- [m1-findings-severity.md](m1-findings-severity.md) — severity counters, hover list and severity pills
- [m2-skills.md](m2-skills.md) — Skills Lab nav, Skills page and editor, import flow, agent Skills tab, trace skill blocks
- [m2-conventions.md](m2-conventions.md) — Conventions page, candidate cards with evidence, create-skill modal
- [m3-intent-layer.md](m3-intent-layer.md) — Intent card on the PR Overview tab, derive and re-derive, out-of-scope chip on findings
- [m3-smart-diff.md](m3-smart-diff.md) — Files changed tab grouped by role, inline findings in the diff, smart/original order
- [m4-blast-radius.md](m4-blast-radius.md) — Blast radius card on Overview (counts, tree, graph, degraded badge and resync), Prior PRs card
- [2026-12-23-pr-brief-navigation.md](2026-12-23-pr-brief-navigation.md) — open files and lines from the PR Brief, expand a risk, verdict banner of the newest review; depends on the top-level PR Brief spec
