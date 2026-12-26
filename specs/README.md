# Cross-package specs

Feature specs that touch two or more packages (`server/`, `client/`, `mcp/`,
`reviewer-core/`). Only such specs live here: a feature that touches one package has its
spec in `<package>/specs/`. Executable e2e flows stay in `e2e/specs/`.

Specs are written by the [`spec-creator`](../.claude/agents/spec-creator.md) agent and are
the input of [`implementation-planner`](../.claude/agents/implementation-planner.md). A spec
says what the feature must do and why, not how it is built.

This file also defines the spec format for every `specs/` folder of the repository.

## Conventions

- One spec per feature: `YYYY-MM-DD-<feature-slug>.md` (e.g. `2026-12-21-pr-risk-score.md`).
- Spec ID: `SPEC-YYYY-MM-DD-<feature-slug>`, matching the file name.
- Acceptance criteria are numbered `AC-1`, `AC-2`, …; elsewhere cite them as `<Spec ID>/AC-n`.
  Until the feature is merged, an `approved` spec changes only through a revision the user
  asked for: back to `draft`, `Revision:` plus one, AC numbers kept, a line under
  `## Revisions`, then approval again. After the merge its ACs are frozen: a changed
  requirement is a new spec that supersedes it. More than about 25 ACs means the spec should be split.
- Status: `draft` → `approved` → `implemented`, or `superseded by <link>` when a newer spec
  replaces it.
- English only. No implementation details: no file paths, function or component names,
  tables or libraries. Workflow and service-communication diagrams and contracts at module
  boundaries are allowed.
- No guesses: an unanswered question is written inline as
  `[NEEDS CLARIFICATION: <question>]` and listed under Open questions. A spec with any marker
  left cannot be approved, and `implementation-planner` refuses to plan from it.
- Add a line to the index below when you add a spec.
- When the required behaviour changes after the merge, write a new spec that supersedes the old one.
- Specs written before this format (`<milestone>-<feature>.md`) keep their old layout.

## Template

```md
# Spec: <feature name>
Spec ID: SPEC-YYYY-MM-DD-<feature-slug>
Status: draft | approved | implemented | superseded by <link>
Revision: 1
Packages: <server, client, …>
Supersedes: <link to the replaced spec> | none

## Problem and user
## Goals / Non-goals
## User stories
## Acceptance criteria (EARS)
## Edge cases
## Non-functional requirements
## Workflows and contracts
## Dependencies and rollout
## Inputs and provenance
## Untrusted inputs
## Open questions
## Revisions
```

Acceptance criteria use one EARS pattern each:

| Pattern | Form |
|---|---|
| Ubiquitous | `The system shall <response>.` |
| Event-driven | `WHEN <trigger>, the system shall <response>.` |
| State-driven | `WHILE <state>, the system shall <response>.` |
| Unwanted behaviour | `IF <unwanted condition>, THEN the system shall <response>.` |
| Optional feature | `WHERE <feature is enabled>, the system shall <response>.` |

The section guide is in [`spec-creator.md`](../.claude/agents/spec-creator.md#template); writing rules
and a worked example are in the [`spec-writing`](../.claude/skills/spec-writing/SKILL.md) skill.

## Index

- [2026-12-22-project-context.md](2026-12-22-project-context.md) — find and read the repository's Markdown documents and attach them to agents and skills, with their size in tokens.
- [2026-12-22-project-context-runs.md](2026-12-22-project-context-runs.md) — send the attached documents to the reviewer in every run and show them in the run trace; depends on the spec above.
- [2026-12-23-pr-brief.md](2026-12-23-pr-brief.md) — generate and store a PR Brief on the Overview tab: summary, risk areas and review focus from one model call; ships with the client's PR Brief navigation spec.
