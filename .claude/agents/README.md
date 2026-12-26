# Agents

Project subagents for DevDigest. This file is a map of the set: who does what, with which permissions, and what goes in and out. The agent files themselves hold the full instructions.

All eight are leaf agents: none of them can spawn other agents.

Division of labour: `spec-creator` answers *what and why* (a spec with EARS acceptance criteria), `implementation-planner` answers *how and in what order* (a plan whose every step covers AC-IDs), and `plan-verifier` closes the chain by proving every AC-ID in the working tree.

## Overview

| Agent | Responsibility | Model | Can change files | Input | Output |
|-------|----------------|-------|------------------|-------|--------|
| [researcher](researcher.md) | Answers one concrete question from the repo or external sources | sonnet | no | A question in the prompt | Research report (`Mode: repo \| external \| both`) or "Needs clarification" |
| [spec-creator](spec-creator.md) | What and why: walks six clarification categories over the user's sources, designs and the system state (DevDigest MCP, read-only), then writes one feature spec with EARS acceptance criteria and `[NEEDS CLARIFICATION]` instead of guesses | opus | yes, spec Markdown only, guarded | Sources from the user: text, Figma or screenshots, code pointers, a Jira key | Spec Analysis (`Status: NEEDS_INPUT \| NEEDS_RESEARCH \| READY_TO_WRITE`), then the spec file plus a Spec Report (`Status: WRITTEN \| NEEDS_INPUT`) |
| [implementation-planner](implementation-planner.md) | How and in what order: turns an approved spec (or, without one, a clarified task) into a step-by-step Implementation Plan whose every step covers AC-IDs; never writes specs | opus | no | A task and the spec path, `researcher` reports, optionally the execution mode | Implementation Plan (`Status: READY \| NEEDS_DECISION \| NEEDS_CLARIFICATION \| NEEDS_RESEARCH \| BLOCKED`), saved by the main session to `.claude/plans/<slug>.md` |
| [implementer](implementer.md) | Executes an approved plan, or a list of accepted fixes, in `client/`, `server/`, `reviewer-core/`; writes no new tests | sonnet | yes, guarded | Path to `.claude/plans/<slug>.md`, plus `Steps:` or `Fixes:` | Code changes in the working tree, plus an Implementation Report (`Status: DONE \| PARTIAL \| BLOCKED`) |
| [test-writer](test-writer.md) | Writes the tests of every plan from its ACs; also adds tests for existing code | sonnet | yes, test files only, guarded | A plan path plus step IDs, or source files plus behaviours | Test files in the working tree, plus a Test Report (`Status: DONE \| PARTIAL \| BLOCKED`) |
| [architecture-reviewer](architecture-reviewer.md) | Reviews a diff for architectural integrity | opus | no, read-only Bash allowlist | A base ref, optionally the plan path and the implementer handoff | Architecture Review (`Verdict: CLEAN \| FINDINGS \| INCOMPLETE`) |
| [plan-verifier](plan-verifier.md) | Checks the working tree against an approved plan and every AC-ID behind it; re-checks after fixes | opus | no, read-only Bash allowlist | Path to `.claude/plans/<slug>.md`, the `verify.sh status` output, optional specs and base ref | Plan Verification with a traceability matrix (`Status: VERIFIED \| GAPS \| BLOCKED`) |
| [doc-writer](doc-writer.md) | Documents implemented changes under `docs/` and `<package>/docs/` | sonnet | yes, Markdown docs only, guarded | A plan path plus the implementation report, or material paths | Doc pages in the working tree, plus a Doc Report |

## Flow

[`/sdd`](../skills/sdd/SKILL.md) runs this chain: it takes a spec, requirements, designs or a Jira key, stops for the user's decisions, commits locally after each phase and keeps its state in `.claude/plans/<slug>.run.md`, so `/sdd resume <slug>` continues in a new chat. The steps below also work by hand, one agent at a time.

```
sources ─▶ spec-creator ─▶ analysis ─▶ [researcher ∥ researcher …] ─▶ user decides ─▶ spec (draft ─▶ approved)
   ─▶ researcher (planning brief) ─▶ implementation-planner ─▶ plan ─▶ user approves, picks execution mode
   ─▶ implementer(s), one per batch ─▶ test-writer ─▶ scripts/verify.sh full
   ─▶ plan-verifier ∥ architecture-reviewer ∥ /code-review ∥ /security-review
   ─▶ one list of findings ─▶ user decides on warnings
   ─▶ up to 3 rounds: implementer (Fixes) ─▶ [test-writer] ─▶ scripts/verify.sh full ─▶ re-check of open findings
   ─▶ user checks the UI ─▶ doc-writer ─▶ /pr-self-review ─▶ user commits
```

0. **Spec.** For a feature that needs a spec, the main session passes the user's sources to `spec-creator`. With research requests (`R1`, `R2`, …) it launches one `researcher` per request in parallel and resumes the same agent (SendMessage) with the reports. It relays the numbered decisions to the user and resumes the agent with the answers; the agent writes the spec as `draft`. When the user approves it, the main session sets `Status: approved` itself and edits nothing else in the spec.
1. **Planning brief.** The planner is the most expensive run of the chain, and most of it is searching. So the main session first runs one `researcher` per affected package, in parallel, with this question: "For the ACs of `<spec path>` (or: for this task), which existing modules, hooks, contracts and tests in `<package>` does the change touch or extend? Give `path:line` anchors, the closest neighbour to follow, and the `INSIGHTS.md` points that apply." Skip it for a change to one or two known files.
2. **Plan.** The main session sends `implementation-planner` the task, the spec path when there is one, and the reports verbatim. With a spec, the planner does not re-clarify requirements: `BLOCKED` (spec not approved, `[NEEDS CLARIFICATION]` markers, contradictions) goes back to `spec-creator`. Without a spec, a task that changes behaviour or a contract is `BLOCKED` until a spec exists; any other task is clarified by the planner itself (`NEEDS_CLARIFICATION`). `NEEDS_RESEARCH` means another `researcher` round, then the planner is resumed.
3. The main session saves the plan verbatim to `.claude/plans/<slug>.md` (tracked in git; `<slug>` comes from the plan's `Slug:` line). It asks the user the plan's open questions, always including the execution mode while it is pending, and the numbered `proposed` recommendations. Answers are written into the same file; the main session sets the `Execution mode:` line and `Status: READY`. An accepted `proposed` recommendation changes the plan, so `implementation-planner` runs again with that answer; one that changes an AC goes through `spec-creator` first.
4. **Implement.** Single-agent: the main session passes the plan path in one `implementer` prompt. Multi-agent: it installs dependencies once, then runs the waves from "Parallel groups" in order, launching one `implementer` per batch of a wave in parallel with the plan path and `Steps: S<n>, S<m>`. A batch is two to four adjacent steps: every extra run starts with about 54k tokens of context and reads the plan again.
5. **Test.** `test-writer` writes the tests from the plan's `Tests:` lines and the ACs, one run per touched package, in parallel. It did not write the code, so it tests what the AC demands. A product defect it finds goes into the fix list.
6. **Verify once.** The main session runs `./scripts/verify.sh full`. A failure goes back to `implementer` as a fix, or to `test-writer` when the test is wrong, before any review starts.
7. **Review.** In parallel, in fresh contexts: `plan-verifier` (with the output of `./scripts/verify.sh status`), `architecture-reviewer`, and in the main session the built-in `/code-review` (correctness bugs) and `/security-review`. The two agents do not look for bugs or security problems, and in `/pr-self-review` the `security` skill sees only files no other skill claims, so without these two commands nobody does.
8. **Fix.** The main session merges all findings into one numbered list without duplicates. Blockers and unmet ACs are fixed without asking, the user accepts or declines warnings once, nits are only shown. The accepted ones go to one `implementer` run as `Fixes:` with the plan path; ACs without a test go to `test-writer`. Then `./scripts/verify.sh full` again.
9. **Re-check.** The main session resumes the same `plan-verifier`, and `architecture-reviewer` when its findings were open, with the fixes and the new status. Both re-check only open rows and what the fix changed, and `architecture-reviewer` reports no new nits. At most three rounds; a finding still open after two goes back to the plan or the spec. Rows marked `user check` do not block: the user checks the UI personally, from the "For the user to check" list.
10. **Document and close.** `doc-writer` runs after the fixes and before `/pr-self-review`, because any later edit changes the gate fingerprint. The main session records the insight candidates from all reports with the `engineering-insights` skill, runs `/pr-self-review`, and the user commits.

A requirement that turns out wrong during planning, implementation or review goes to `spec-creator` as a revision of the same spec while the feature is not merged; after the user approves it, `implementation-planner` is resumed to amend the plan.

### scripts/verify.sh

One entry point for the checks of `server/`, `client/` and `reviewer-core/`. It prints one line per check with the real exit code, and the end of the log only when a check fails.

- `step <package> [test files] [--related <source files>]` — used by `implementer` and `test-writer` while they work: typecheck plus only the tests that matter for the edit.
- `full [packages]` — used by the main session: everything, packages in parallel (about 40 s for all three, integration tests included). Without arguments it takes the packages touched since `origin/main`.
- `status` — the last full run and whether the code has changed since (`CURRENT` or `STALE`; Markdown does not count). `plan-verifier` uses it as evidence instead of running the suites again.

Logs and state live in the worktree's git directory, never in the repository.

`researcher` stands outside this chain. Any session or the user calls it when a question needs evidence.

## researcher

- **Responsibility:** one concrete question → an evidence-backed answer with `path:line` or source links, plus a mandatory "Not found / open" list. With a vague question it returns up to five numbered clarifying questions with defaults.
- **Model:** `sonnet`. The work is search and reading, not design.
- **Permissions:** `Read, Grep, Glob, Bash, WebSearch, WebFetch`; denied `Write, Edit, NotebookEdit, Skill, Agent`.
  - Bash is limited to read-only commands by the prompt only, so its read-only status rests on the prompt rather than on the tool list.
- **Not responsible for:** changing files, using skills, planning.

## spec-creator

- **Responsibility:** answer what and why. Turn the sources the user supplies (text, Figma links or screenshots, existing code, a Jira ticket) into one feature spec. Pass 1 writes nothing: it walks the six clarification categories of `spec-analysis` (data & loading, display & sorting, interactions, state & persistence, feedback, edge cases), reports each category as asked or settled, checks the sources against the code and the running system, and returns at most ten numbered decisions per round (blocking ones marked), each with evidence and a default. Pass 2, resumed with the answers, re-checks the code, writes the spec and its index line, runs a quality gate and returns a decision ledger, a coverage table and the evidence behind statements about existing code.
- **Research:** it cannot start agents. Questions that need broad repo search or external documentation come back as up to five research requests per round; the main session runs one `researcher` per request in parallel and resumes `spec-creator` with the reports.
- **Handoff:** `implementation-planner`, `test-writer` and `plan-verifier` cite `<Spec ID>/AC-n`, so AC numbers never change meaning. Until the feature is merged, a requirement changes through a revision the user asked for (`Revision:` plus one, back to `draft`, approval again); after the merge, through a new superseding spec.
- **Placement:** a feature in one package goes to `<package>/specs/`, a feature across packages to the top-level `specs/`. Files are `YYYY-MM-DD-<feature-slug>.md` with Spec ID `SPEC-YYYY-MM-DD-<feature-slug>`; acceptance criteria are `AC-n` in EARS. The format is defined in [`specs/README.md`](../../specs/README.md).
- **No guesses:** an unanswered question goes into the spec as `[NEEDS CLARIFICATION: <question>]` plus an Open question, never as an assumption. A spec with a marker left cannot be approved, and `implementation-planner` refuses it.
- **Status:** writes `draft`; sets `approved` only on the user's explicit approval and with no marker left; marks a replaced spec `superseded by <link>`; never sets `implemented`.
- **Model:** `opus`. Finding gaps in designs and requirements is inference.
- **Permissions:** `Read, Grep, Glob, Edit, Write, Bash, WebSearch, WebFetch`, Figma read tools, Jira/Confluence read tools and the read-only DevDigest MCP tools (`devdigest_list_agents`, `devdigest_get_conventions`, `devdigest_get_findings`, `devdigest_get_blast_radius`; `devdigest_run_agent_on_pr` is excluded because it starts a paid review); denied `NotebookEdit, Skill, Agent`. Edit and Write pass through the [write guard](#guards) with `--profile spec-creator`; Bash passes through the read-only Bash guard. "No files in Pass 1", "only the Status line and an index line in existing files" and "no secrets through Read" are prompt-enforced; the guards enforce the paths, no Write over an existing file and no secret paths in Bash.
- **Preloaded skills:** `spec-writing` (EARS, testability, coverage, contract vs implementation, untrusted inputs; worked example in `examples.md`), `spec-analysis` (the six clarification categories, cross-checks, decision rules) and `mermaid-diagram`.
- **Language:** spec files in English; analysis, questions and report in the language of the request.
- **Not responsible for:** implementation details, plans, code, e2e flows, posting to Jira or GitHub.

## implementation-planner

- **Responsibility:** answer how and in what order. With a spec (spec mode) it takes the approved ACs as the requirements without re-clarifying them, and returns `BLOCKED` when the spec is not approved, has `[NEEDS CLARIFICATION]` markers or contradicts itself or the code. Without a spec (task mode) it returns `BLOCKED` when the task changes behaviour or a contract, and otherwise derives `TASK/AC-n` requirements, gives each a verdict and asks when they are ambiguous. In both modes it recommends a better approach where the code or skills show one, then places every change in a module and layer, map each file to the project skills that govern it, and output ordered steps. Each step names its files, skills, rules to honour, tests, acceptance check and a mandatory `Covers:` list of AC-IDs, so the implementer does not have to guess and `plan-verifier` can trace every AC.
- **Specs:** read-only input. It never writes, drafts or updates a spec, never lists a `specs/` file in Steps, and sends a missing, unapproved or wrong spec back to `spec-creator` through `BLOCKED`.
- **Research input:** starts from the `researcher` reports in the prompt and opens only the anchors it plans to modify; a gap that needs a broad search comes back as `NEEDS_RESEARCH`.
- **Proof:** marks each AC `test`, `command` or `user`. `user` means only a look at the running UI can show it; the user does that personally, and no agent opens a browser.
- **Execution mode:** recommends single-agent or multi-agent from the waves and asks the user unless the prompt states the mode. While the mode is pending the plan is `NEEDS_DECISION`, which the implementer refuses.
- **Model:** `opus`. Planning is inference: layer placement, ordering, cross-package impact.
- **Permissions:** `Read, Grep, Glob` only; denied `Write, Edit, NotebookEdit, Bash, Skill, Agent, WebSearch, WebFetch`. Read-only is enforced by the tool list.
- **Preloaded skills:** the ten implementation skills (see [Skills](#skills)) and `mermaid-diagram` for the plan's Diagrams section.
- **Parallel groups:** steps are grouped into batches of two to four adjacent steps, and batches into waves from `Depends on` and non-overlapping file lists, mirrored by a dependency graph in Diagrams. In single-agent mode one `implementer` runs the steps in order; in multi-agent mode the main session runs one `implementer` per batch of a wave in parallel.
- **Reads:** root and package `CLAUDE.md`, `INSIGHTS.md`, `specs/*.md` and `<package>/specs/*.md` (written by `spec-creator`), [`routing.json`](../skills/pr-self-review/routing.json), and skill `examples.md` / `references/` when needed.
- **Output sections:** Goal, Scope, Requirements (by AC-ID), Recommendations, Context applied, Affected modules, Diagrams, Constraints, Steps, Parallel groups, Contract & cross-package changes, Verification commands, Risks, Open questions, Not found. Target length is about 1,800 words.
- **Not responsible for:** writing or updating specs, writing code, reviewing existing code, external research (ask `researcher`).

## implementer

- **Responsibility:** execute the plan step by step and apply the rules of each step's skills. Cross-check every touched file against `routing.json`. Check each step with `./scripts/verify.sh step`, and fix its own failures (at most three attempts per check). Self-check the diff. New tests belong to `test-writer`; it only updates existing tests its change makes outdated.
- **Model:** `sonnet`. The plan already makes the design decisions; this agent executes them.
- **Permissions:** `Read, Grep, Glob, Edit, Write, Bash`; denied `Skill, Agent, NotebookEdit, WebSearch, WebFetch`. Bash and file edits pass through [the write guard](#guards).
- **Preloaded skills:** the same ten as `implementation-planner`.
- **Input:** the plan path, plus `Steps: S<n>, S<m>` (one batch) in multi-agent mode, or `Fixes:` with the numbered findings the user accepted. With a step list it touches only those steps' files and skips installs; with fixes, only the files they name. Full verification is always the main session's.
- **Stops instead of expanding scope** when it would need:
  - a file the plan does not list;
  - a contract, route, schema or migration change the plan lacks;
  - to work past a contradiction between the plan and the code.
- **Output sections:** Steps (with skills applied), Deviations from plan, Verification (command, exit code, output tail), Pre-existing failures, Self-check, Insight candidates, Handoff to reviewers, Not done / open. Target length is about 1,000 words.
- **Not responsible for:** architecture or security review, writing `INSIGHTS.md`, committing, pushing, editing the plan.

## test-writer

- **Responsibility:** write the tests of a plan after `implementer`, or tests for code that already exists, following `TESTING.md` (one happy path plus the edge that matters). Expected values come from the AC, spec or plan, never from what the code returns, and an assertion that would hold without the behaviour is dropped. Place tests by package convention and run them with `./scripts/verify.sh step`.
- **Model:** `sonnet`. The target and behaviours are given; this agent executes them.
- **Permissions:** `Read, Grep, Glob, Edit, Write, Bash`; denied `Skill, Agent, NotebookEdit, WebSearch, WebFetch`. The [write guard](#guards) with `--profile test-writer` allows edits only in test files and in the session scratchpad under `/private/tmp/claude-<uid>/`, and blocks snapshot updates and new dependencies.
- **Preloaded skills:** the same ten as `implementation-planner`. For a test file it applies the union of the skills `routing.json` maps for the test file and for the file under test.
- **Stops instead of expanding scope** when a source change is needed for testability (BLOCKED), when it finds a product defect (it keeps the failing test and reports PARTIAL), or after three failed fix attempts.
- **Output sections:** Tests, Verification, Product defects found, Not covered and why (including e2e candidates), Insight candidates, Not done. Target length is about 800 words.
- **Not responsible for:** production code, e2e flows, fixtures in `src/`, coverage targets, review.

## architecture-reviewer

- **Responsibility:** check the diff against the `onion-architecture` hard rules, the `lint:arch` results, module registration, client-to-route coverage, `vendor/shared` mirroring, client import and `fetch` boundaries and `reviewer-core` purity. Every finding needs `path:line`, a rule source and a quoted line, or it is dropped. `CLEAN` is a valid outcome.
- **Model:** `opus`. Responsibility checks need judgment, not only import rules.
- **Permissions:** `Read, Grep, Glob, Bash`; denied `Write, Edit, NotebookEdit, Skill, Agent, WebSearch, WebFetch`. Read-only stands on three layers: no Write or Edit, the deny-by-default [read-only Bash guard](#guards), and the prompt.
- **Preloaded skills:** `onion-architecture`, `frontend-ui-architecture`.
- **Output sections:** Mechanical checks, Findings (numbered, severity `blocker | warning | nit`, tag `introduced | extends-legacy | pre-existing`), Not checked, Not found. Target length is about 1,000 words.
- **Not responsible for:** security, style, test quality, plan conformance, fixing.

## plan-verifier

- **Responsibility:** runs read-only in parallel with the reviews, and again as a short re-check after the fixes. Enumerate every requirement of an approved plan (goal criteria, step files, tests and acceptance, constraints, scope exclusions) and every AC-ID behind it, read from the spec itself (`<Spec ID>/AC-n`) or the plan (`TASK/AC-n`); an AC no step covers is `not met`. Prove each with evidence and list unplanned changes. It verifies Claude implementation plans; it is not the product's M6 Plan Verifier feature.
- **Model:** `opus`. A false "met" defeats the agent.
- **Permissions:** `Read, Grep, Glob, Bash`; denied `Write, Edit, NotebookEdit, Skill, Agent, WebSearch, WebFetch`. Bash goes through the [read-only Bash guard](#guards).
- **Preloaded skills:** none. It reads a step's named `SKILL.md` with Read only when a quoted rule needs context.
- **Verdict rules:** `met` needs positive evidence; missing evidence is `not verifiable`. An AC with `Proof: user` gets `user check` once its code path is found, and does not hold back `VERIFIED`. A plan written for another spec revision is `BLOCKED`. No recommendations. `VERIFIED` with zero gaps is a valid outcome, and the length of evidence never changes a verdict.
- **Output sections:** Summary (with AC coverage), Traceability matrix, Unplanned changes, Commands run, Not found. Target length is about 1,200 words.
- **Not responsible for:** architecture or security judgement, suggesting improvements, editing the plan.

## doc-writer

- **Responsibility:** document implemented changes from what the code does, citing paths, linking to specs instead of copying them, and adding the index line in the same change. When the plan and the code differ, the code wins and the divergence is noted.
- **Model:** `sonnet`.
- **Permissions:** `Read, Grep, Glob, Edit, Write`; denied `Bash, NotebookEdit, Skill, Agent, WebSearch, WebFetch`. The [write guard](#guards) with `--profile doc-writer` allows Markdown only under `docs/` (not `docs/agent-prompts/`) and `<package>/docs/`.
- **Preloaded skills:** `mermaid-diagram`.
- **Output:** written files plus a Doc Report (files, section, diagrams, sources used, unverified claims, Not found). Target length is about 500 words. Conventions live in [`docs/README.md`](../../docs/README.md).
- **Not responsible for:** `docs/agent-prompts/`, `INSIGHTS.md`, READMEs outside `docs/`, code.

## Sources behind implementation-planner and implementer

`researcher` collected these sources on 2026-11-29. Items marked *inference* are not stated in the sources; they are design choices derived from them.

| Practice | Source | Applied in |
|----------|--------|------------|
| Use only documented frontmatter fields; unknown ones are silently ignored | [Subagents](https://code.claude.com/docs/en/sub-agents) | Frontmatter of both agents |
| The description drives delegation: triggers, "use proactively", explicit boundaries | Subagents | `description` of both agents |
| The tool list guarantees read-only; Bash can still write | Subagents, [Best practices](https://code.claude.com/docs/en/best-practices) | `implementation-planner` has no Bash, Write or Edit |
| `disallowedTools` is applied before `tools`; omitting `tools` inherits everything | Subagents | Explicit allow and deny lists in both |
| `skills:` injects full skill content, up to 32 skills | Subagents | Ten preloaded skills; `Skill` denied to avoid loading them twice |
| Leaf agents should deny `Agent` | Subagents | Both agents |
| Block specific commands with a `PreToolUse` hook that exits 2; keep hooks few | Subagents, Best practices | `implementer` `hooks:` and the guard script |
| Return a condensed summary of about 1–2k tokens; use a minimal tool set | [Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) | Fixed output templates with length targets |
| Give the agent a check to run and demand evidence: the command and its output | Best practices | `implementer` Verify step; exit codes in the Verification table |
| Independent review by a separate agent that has not seen the author's reasoning | Best practices | Architecture and security review are kept out of `implementer` |
| Plan-validate-execute with a checkable intermediate plan; validate-fix loops | [Agent Skills best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | Plan steps with files, skills and acceptance; plan as a file; three fix attempts |
| Progressive disclosure: `SKILL.md` first, `references/` on demand | Agent Skills best practices, [Skills](https://code.claude.com/docs/en/skills) | Both agents read `examples.md` / `references/` only when needed |
| Clarification gate and mandatory "Not found" section | *inference*, house style of [researcher.md](researcher.md) | `implementation-planner` Step 0, `implementer` plan gate |
| Stop rules instead of widening scope | *inference* from Best practices | `implementer` Stop rules |

Sources behind the four later agents were fetched on 2026-11-29. "Partial" means the page supports only the reworded claim given here.

| Practice | Source | Status | Applied in |
|----------|--------|--------|------------|
| A fresh subagent reviews the diff without the author's reasoning | [Best practices](https://code.claude.com/docs/en/best-practices) | confirmed | `architecture-reviewer`, `plan-verifier` |
| A reviewer with only `Read, Grep, Glob` is enforced read-only by Claude Code | Best practices | confirmed | the three read-only agents |
| Review against a spec: check every requirement, report gaps, skip style | Best practices | confirmed | `plan-verifier` verdict rules |
| "A reviewer that's asked to find problems will always find something" | Best practices | confirmed | `CLEAN` and `VERIFIED` as valid outcomes |
| Report only verified findings | *inference* from the two rows above | inference | `architecture-reviewer` finding drop rule |
| Bash in a read-only subagent can still write; use a hook | [Subagents](https://code.claude.com/docs/en/sub-agents) | confirmed | `readonly-bash-guard.mjs` |
| Look at design first; mark optional points "Nit" | [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/looking-for.html) | confirmed | `architecture-reviewer` severity |
| Boundaries as named `forbidden` / `allowed` rules with severity | [dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md) | confirmed | severity scale `blocker / warning / nit` |
| Fitness function: how close an architecture is to achieving an architectural aim | [Thoughtworks](https://www.thoughtworks.com/insights/articles/fitness-function-driven-development) | partial | mechanical checks of `architecture-reviewer` |
| Architecture rules as TypeScript tests | [ArchUnitTS](https://github.com/LukasNiessen/ArchUnitTS) | confirmed | background |
| Dependency policies enforced by ESLint | [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) | confirmed | background; the client has no boundary lint |
| Code cannot depend on layers further out from the core | [Palermo, Onion Architecture](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/) | confirmed | `architecture-reviewer` |
| Features trace to acceptance criteria; checklists as tests for the spec | [spec-kit spec-driven.md](https://github.com/github/spec-kit/blob/main/spec-driven.md) | confirmed | `plan-verifier` |
| Analysis is strictly read-only; coverage gaps and conflicts as findings | [spec-kit analyze.md](https://github.com/github/spec-kit/blob/main/templates/commands/analyze.md) | confirmed | `plan-verifier` |
| Specs: requirements, design, tasks; EARS acceptance criteria | [Kiro specs](https://kiro.dev/docs/specs/), [feature specs](https://kiro.dev/docs/specs/feature-specs/) | confirmed | `plan-verifier` requirement IDs; `spec-creator` AC format |
| EARS: five patterns (ubiquitous, event-driven, state-driven, unwanted behaviour, optional feature) | Mavin, Wilkinson, Harwood, Novak, "Easy Approach to Requirements Syntax", IEEE RE'09 | course material, not fetched | `spec-creator` |
| LLM judges have position, verbosity and self-enhancement biases | [Zheng et al.](https://arxiv.org/abs/2306.05685) | confirmed | evidence length never changes a verdict |
| Mostly integration tests; do not chase coverage; fewer mocks | [Kent C. Dodds, Write tests](https://kentcdodds.com/blog/write-tests) | confirmed | `test-writer` |
| Many unit tests, very few end-to-end | [Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) | confirmed | background; `TESTING.md` is authoritative |
| Tests should resemble how the software is used | [Testing Library principles](https://testing-library.com/docs/guiding-principles/) | confirmed | `test-writer` |
| Query priority: `getByRole` first | [Testing Library queries](https://testing-library.com/docs/queries/about/#priority) | confirmed | `test-writer` |
| `inject`, app built separately from `listen` | [Fastify Testing](https://fastify.dev/docs/latest/Guides/Testing/) | confirmed | `test-writer` server tests |
| Real services in throwaway containers instead of mocks | [Testcontainers](https://testcontainers.com/) | confirmed | `.it.test.ts` |
| Fake timers and system time control | [Vitest vi](https://vitest.dev/api/vi.html) | confirmed | `test-writer` |
| A surviving mutant probably means a missing test | [Stryker](https://stryker-mutator.io/docs/) | confirmed | `test-writer` drops assertions that would hold without the behaviour; Stryker is not added |
| Write a failing test first; give the agent a check to run | Best practices | confirmed | `test-writer` |
| Do not remove or edit tests to pass; no hard-coding | [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) | confirmed | `test-writer` hard limits |
| Four documentation types, kept distinct | [Diátaxis](https://diataxis.fr/) | partial (no verbatim "do not mix") | `doc-writer` |
| ADR: one decision per record, sequential numbers, Context/Decision/Status/Consequences | [Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions.html), [adr.github.io](https://adr.github.io/) | confirmed | `docs/decisions/` |
| C4 levels; code level is optional | [C4 model](https://c4model.com/diagrams/code) | confirmed | no code-level diagrams |
| Mermaid in fenced code blocks | [GitHub docs](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams) | confirmed | `doc-writer`, `implementation-planner` Diagrams |
| Docs with code tools: Git, review, automated tests | [Write the Docs](https://www.writethedocs.org/guide/docs-as-code/) | confirmed | `doc-writer` |
| "you", active voice, sentence-case headings | [Google developer style](https://developers.google.com/style/highlights) | confirmed | `doc-writer` style |

Not found: a client boundary lint (none in `client/`, `reviewer-core/`, `e2e/`), `msw` and `@testing-library/user-event` in `client/package.json`, a test harness for `.claude/**/*.mjs` scripts. ISO/IEC/IEEE 29148 is paywalled and was dropped as a source.

Rules taken from this repository:

| Rule | Source | Applied in |
|------|--------|------------|
| `lint:arch:routes` already fails on `main`; never raise a baseline | `server/INSIGHTS.md` | `implementer` Verify step; guard |
| A fresh worktree needs `npm install` in `reviewer-core/`; never symlink `node_modules` | `server/INSIGHTS.md` | `implementer` Prepare step |
| Worktrees share one Postgres database; migrate on `devdigest_<branch>` | `server/INSIGHTS.md` | `implementation-planner` Method; `implementer` Hard limits; guard |
| There are two `vendor/shared` copies; the client imports only types | root `CLAUDE.md`, `client/INSIGHTS.md` | `implementation-planner` Method; `implementer` Self-check |
| File → skill mapping | [`routing.json`](../skills/pr-self-review/routing.json) | `implementation-planner` Method; `implementer` Implement step |
| No new code comments; no commit or push | the user's global instructions | `implementer` Hard limits; guard |

## Skills

`implementation-planner`, `implementer` and `test-writer` preload the same implementation skills through `skills:`, so the plan is written against the rules the implementer and the test-writer apply:

`onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`, `frontend-ui-architecture`, `react-best-practices`, `next-best-practices`, `react-testing-library`, `zod`, `typescript-expert`. Together they are about 40k tokens at the start of every run, measured as the difference between the first request of `implementer` (54k) and of `plan-verifier`, which preloads none (13k).

The other agents preload a subset:

| Agent | Preloaded skills |
|-------|------------------|
| `architecture-reviewer` | `onion-architecture`, `frontend-ui-architecture` |
| `plan-verifier` | none |
| `implementation-planner` | the ten implementation skills plus `mermaid-diagram` |
| `doc-writer` | `mermaid-diagram` |
| `spec-creator` | `spec-writing`, `spec-analysis`, `mermaid-diagram` |

[`routing.json`](../skills/pr-self-review/routing.json) decides which of the implementation skills apply to a given file.

Skills deliberately not preloaded:

| Skill | Why |
|-------|-----|
| `security` | covered by the separate security review |
| `engineering-insights` | the main session writes insights |
| `pr-self-review` | manual invocation only |
| implementation skills and `security` in `spec-creator` | they are rules for building; a spec must not contain implementation detail, and the spec-level untrusted-input checklist lives in `spec-writing` |

When you add, rename or remove an implementation skill, update all four lists together: `routing.json`, and the `skills:` lists in `implementation-planner.md`, `implementer.md` and `test-writer.md`. Update `architecture-reviewer.md` too when the skill concerns architecture.

## Guards

Two `PreToolUse` hook scripts enforce limits that a prompt cannot. Both block with exit 2 and a reason on stderr.

[`hooks/write-guard.mjs`](hooks/write-guard.mjs) takes `--profile implementer|test-writer|doc-writer|spec-creator`. Every profile blocks:

- **Git and GitHub:** `git push`, `commit`, `reset --hard`, `checkout --`, `restore`, `clean`, `stash`, and any `gh` command.
- **Database:** `db:migrate` and `db:seed` without a per-branch `devdigest_<branch>` `DATABASE_URL`.
- **Protected files:** edits to `lint:arch` baselines, applied migrations, `migrations/meta/` and `client/src/vendor/ui/`.

The path rules see only Edit and Write. Writing a file through Bash (a redirect, `tee`, `sed -i`, an inline script) passes them; for `implementer` and `test-writer` that is forbidden by the prompt only.

Extra rules per profile:

- `test-writer`: Edit and Write only in `client/**/*.test.ts(x)`, `client/src/test/`, `server/test/` and `reviewer-core/test/`; Bash blocks `vitest -u` / `--update`, `pnpm add` and `npm install <name>`.
- `doc-writer`: Edit and Write only in `docs/**/*.md` (not `docs/agent-prompts/`) and `<package>/docs/**/*.md`.
- `spec-creator`: Edit and Write only in `specs/*.md` and `server|client|mcp|reviewer-core/specs/*.md`, with no subfolders; `e2e/specs/` is excluded. Write is refused on a file that already exists, so existing specs and READMEs change only through Edit.

[`hooks/readonly-bash-guard.mjs`](hooks/readonly-bash-guard.mjs) runs inside `architecture-reviewer`, `plan-verifier` and `spec-creator` and denies by default. Every segment of a command (split on `&&`, `||`, `;`, `|`) must match the allowlist: `cd`, read-only `git` subcommands, `lint:arch`, `typecheck`, `test` and `vitest run` commands, `depcruise --output-type err`, and `ls`, `cat`, `rg`, `grep`, `wc`, `head`, `tail`, `diff`, `cmp`, `find`. It rejects output redirection, `tee`, command substitution, `xargs`, `sed -i`, `find -delete|-exec`, `lint:arch:baseline`, `--update`, `-u`, `db:*`, any install, and any command naming `~/.devdigest`, `secrets.json` or a `.env*` file. Allowed test runners can still write caches or start containers outside the repository tree; that is accepted.

Test them by piping hook JSON into them:

```sh
echo '{"tool_name":"Bash","tool_input":{"command":"git push"}}' | node .claude/agents/hooks/write-guard.mjs --profile test-writer; echo $?
echo '{"tool_name":"Bash","tool_input":{"command":"pnpm lint:arch:baseline"}}' | node .claude/agents/hooks/readonly-bash-guard.mjs; echo $?
```

Gotchas when changing the guards:

- Run scripted guard tests with `bash`, not `zsh`. zsh does not word-split an unquoted `$var`, so `node write-guard.mjs $args` with `args="--profile test-writer"` passes one argument, the guard falls back to the default profile, and the test reports false passes.
- `--output-to` and `--output-type` share a prefix. The rule that rejects depcruise file output needs a `(?!-type)` lookahead, or it also blocks the allowed `--output-type err`.
