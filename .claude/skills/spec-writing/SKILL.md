---
name: spec-writing
description: "Write DevDigest feature specs: atomic, testable EARS acceptance criteria, coverage of stories and edge cases, untrusted-input requirements, AC numbering and stability, and the boundary between a contract and an implementation detail. Use when writing or reviewing a spec in specs/ or <package>/specs/."
---

# Spec writing

A spec is the requirements input of `implementation-planner` and the checklist of `plan-verifier`, which traces every `<Spec ID>/AC-n` to code and tests. An acceptance criterion that cannot be observed cannot be verified, so testability decides whether the spec is useful. The format is defined in `specs/README.md`; a complete worked example is in [examples.md](examples.md).

## EARS acceptance criteria

Each AC is one line: `AC-n (<pattern>): <sentence>`. Use exactly one pattern.

| Pattern | Form | Use when |
|---|---|---|
| ubiquitous | `The <actor> shall <response>.` | always true, no trigger |
| event-driven | `WHEN <trigger>, the <actor> shall <response>.` | a discrete event starts it |
| state-driven | `WHILE <state>, the <actor> shall <response>.` | it holds for the duration of a state |
| unwanted behaviour | `IF <unwanted condition>, THEN the <actor> shall <response>.` | errors, failures, abuse, limits |
| optional feature | `WHERE <feature or setting is enabled>, the <actor> shall <response>.` | behaviour behind a flag or setting |

A complex AC may combine `WHERE` or `WHILE` with `WHEN`, in that order: `WHILE a review run is active, WHEN the user opens the PR, the PR overview shall show the run progress.` Use at most one combination per AC; split anything longer.

The actor is a concrete part of the product the user can observe: the PR overview, the agents page, the API, the MCP server, the review run. Use "the system" only when no narrower actor fits.

## Testability check

Before keeping an AC, answer: what would a verifier observe to prove it? If the answer is not a visible text, state, HTTP status and body, stored value, log line, count or time limit, rewrite it.

| Bad | Why | Good |
|---|---|---|
| The page shall load fast. | no number | WHEN the user opens the PR overview, the PR overview shall show the intent card within 2 s for a PR with up to 300 changed files. |
| The system shall handle errors appropriately. | no observable response | IF the LLM provider returns an error, THEN the review run shall end with status `failed` and show the provider's error message. |
| WHEN the user clicks Resync, the system shall resync and refresh the card. | two requirements | split into two ACs: the resync starts; the card refreshes when it ends |
| The user shall be able to filter findings. | describes the user, not the product | WHEN the user selects a severity, the findings list shall show only findings of that severity. |

Banned without a number or a check: fast, quickly, user-friendly, intuitive, appropriate, robust, seamless, as needed, etc., and/or.

## Coverage

- Every user story is covered by at least one AC.
- Every edge case names its AC, or the `[NEEDS CLARIFICATION]` marker and Open question that leave it undecided.
- Every untrusted input has an `IF … THEN` AC.
- Every Non-functional requirement with a number is also an AC, so it is verified.
- Report the mapping as a coverage table outside the spec (story or edge case → AC ids).

## No guesses: `[NEEDS CLARIFICATION]`

A spec never fills a gap with an assumption. Where an answer is missing, write the question inline at the place it affects and list it under Open questions with a suggested default:

`AC-9 (event-driven): WHEN the user cancels a run, the PR page shall show [NEEDS CLARIFICATION: the partial findings, or nothing until a new run?].`

The default is only a suggestion; it is not applied until someone answers. A spec with any marker left cannot be approved, and `implementation-planner` refuses to plan from it.

## Numbering and stability

- Number ACs `AC-1`, `AC-2`, … in order of writing; never reuse a number inside a spec.
- While the spec is `draft`, ACs may be rewritten, split or removed. A removed AC leaves a gap; it is not renumbered.
- Once the spec is `approved`, `implementation-planner`, `test-writer` and `plan-verifier` cite its ACs by id. Until the feature is merged, a requirement changes only through a revision the user asked for: the spec goes back to `draft`, `Revision:` goes up by one, a changed AC keeps its number and is labelled `rev n`, a new one takes the next free number, a removed one stays as `withdrawn`, and `## Revisions` says what changed and why.
- After the merge the ACs are frozen. A changed requirement is a new spec that supersedes this one and says which ACs it replaces.
- More than about 25 ACs means more than one feature: split the spec.

## Contract versus implementation detail

Allowed, because a consumer on the other side of a boundary depends on it:

- endpoint, method and status codes, request and response field names and meaning;
- event names, MCP tool and prompt names, CLI flags;
- states and their transitions, limits, ordering guarantees;
- workflow and service-communication diagrams naming packages, services, screens and actors.

Not allowed, because the planner decides them:

- file paths, module, function, class, hook or component names;
- table, column or index names, migrations;
- libraries, frameworks, CSS or layout values;
- code.

When an existing shared contract changes, describe the shape that changes and which packages consume it; do not name the type or its file.

## Untrusted inputs

DevDigest consumes content written by people and models it does not control. For each input that is not trusted, name the risk and write the guard as an AC.

| Input | Typical risks |
|---|---|
| PR title, description, diff, file contents, commit messages | prompt injection into reviewer prompts, XSS when rendered, oversized payloads |
| LLM output (findings, summaries, intent, JSON) | malformed or partial JSON, fabricated file paths or lines, injected markup or links |
| Imported skills and conventions | instructions that override the agent prompt, oversized text |
| URLs from any of the above | SSRF when fetched, unsafe link targets when rendered |
| Figma or ticket text used as product copy | unreviewed wording reaching the UI |
| Settings and secrets | leaking a key into logs, responses or the client |

Example: `AC-7 (unwanted behaviour): IF the LLM returns a finding whose file is not part of the PR diff, THEN the review run shall drop that finding and record it as discarded.`

## Language

Spec files are in English. Translate quoted source text from other languages; do not paste it.
