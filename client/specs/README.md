# client specs

Feature specs for `client/`, written before and kept current during implementation.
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
- [m1-findings-severity.md](m1-findings-severity.md) — severity counters, hover list and severity pills
- [m2-skills.md](m2-skills.md) — Skills Lab nav, Skills page and editor, import flow, agent Skills tab, trace skill blocks
- [m2-conventions.md](m2-conventions.md) — Conventions page, candidate cards with evidence, create-skill modal
- [m3-intent-layer.md](m3-intent-layer.md) — Intent card on the PR Overview tab, derive and re-derive, out-of-scope chip on findings
- [m3-smart-diff.md](m3-smart-diff.md) — Files changed tab grouped by role, inline findings in the diff, smart/original order
- [m4-blast-radius.md](m4-blast-radius.md) — Blast radius card on Overview (counts, tree, graph, degraded badge and resync), Prior PRs card
