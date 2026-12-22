# Docs

Cross-package documentation for DevDigest. Package-level documentation lives in `server/docs/`, `client/docs/`, `reviewer-core/docs/` and `e2e/docs/`.

## Conventions

- One topic per file, kebab-case file names.
- Add an index line for every new page in the section list below, in the same change.
- Feature pages are named `features/<milestone>-<feature>.md`.
- Decision records are named `decisions/NNNN-<title>.md`, with sequential numbers and the sections Title, Status, Context, Decision, Consequences.
- Document what the code does and cite paths. Link to specs in `specs/` or `<package>/specs/` instead of copying them.
- Section folders are created when the first document for them is written.

## Sections

| Section | Holds |
|---|---|
| `architecture/` | Modules, layers and data flows that span packages |
| `features/` | Implemented features that touch more than one package |
| `how-to/` | Runbooks and procedures |
| `decisions/` | Decisions with alternatives |
| `retro/` | Lessons from multi-agent runs, written only by the manual `/workflow-retro` skill. Not written by the doc-writer agent |
| [`agent-prompts/`](agent-prompts/README.md) | Reviewer agent prompts, synced with the database. Not written by the doc-writer agent |

## Where does it go

| Material | Section |
|---|---|
| Cross-package implemented feature plan | `docs/features/` |
| Single-package feature | `<package>/docs/` |
| New module, layer or data flow | `docs/architecture/` or `<package>/docs/` |
| Runbook or procedure | `docs/how-to/` |
| Decision with alternatives | `docs/decisions/` |
| Spec | Link only |
| Reviewer prompt | Not for the doc-writer agent |

## Index

- [features/m5-project-context.md](features/m5-project-context.md) — Project Context: which Markdown files are documents, attaching them to agents and skills, counts, refresh and known limitations.
- [retro/ledger.md](retro/ledger.md) — proposals, per-agent observations and a record of every reviewed run.
