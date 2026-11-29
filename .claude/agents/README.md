# Agents

Project subagents for DevDigest. This file is a map of the set: who does what, with which permissions, and what goes in and out. The agent files themselves hold the full instructions.

All three are leaf agents: none of them can spawn other agents.

## Overview

| Agent | Responsibility | Model | Can change files | Input | Output |
|-------|----------------|-------|------------------|-------|--------|
| [researcher](researcher.md) | Answers one concrete question from the repo or external sources | sonnet | no | A question in the prompt | Research report (`Mode: repo \| external \| both`) or "Needs clarification" |
| [planner](planner.md) | Turns a task into a step-by-step Development Plan | opus | no | A task in the prompt | Development Plan (`Status: READY \| NEEDS_CLARIFICATION`), saved by the main session to `.claude/plans/<slug>.md` |
| [implementer](implementer.md) | Executes an approved plan in `client/`, `server/`, `reviewer-core/` and verifies it | sonnet | yes, guarded | Path to `.claude/plans/<slug>.md` | Code and test changes in the working tree, plus an Implementation Report (`Status: DONE \| PARTIAL \| BLOCKED`) |

## Flow

```
task ─▶ planner ─▶ .claude/plans/<slug>.md ─▶ user approves ─▶ implementer ─▶ report
                                                                     │
                     architecture & security review agents ◀─────────┘ ─▶ /pr-self-review ─▶ user commits
```

1. The main session sends the task to `planner`.
2. The main session saves the plan verbatim to `.claude/plans/<slug>.md` (gitignored; `<slug>` comes from the plan's `Slug:` line).
3. The user approves the plan or answers its open questions; answers are written into the same file.
4. The main session passes the plan file path in the `implementer` prompt.
5. The main session records the report's insight candidates with the `engineering-insights` skill.
6. Architecture and security review run as separate agents, then `/pr-self-review`. The user commits.

`researcher` stands outside this chain. Any session or the user calls it when a question needs evidence.

## researcher

- **Responsibility:** one concrete question → an evidence-backed answer with `path:line` or source links, plus a mandatory "Not found / open" list. With a vague question it returns up to five numbered clarifying questions with defaults.
- **Model:** `sonnet`. The work is search and reading, not design.
- **Permissions:** `Read, Grep, Glob, Bash, WebSearch, WebFetch`; denied `Write, Edit, NotebookEdit, Skill, Agent`.
  - Bash is limited to read-only commands by the prompt only, so its read-only status rests on the prompt rather than on the tool list.
- **Not responsible for:** changing files, using skills, planning.

## planner

- **Responsibility:** read the context, place every change in a module and layer, map each file to the project skills that govern it, and output ordered steps. Each step names its files, skills, rules to honour, tests and acceptance check, so the implementer does not have to guess.
- **Model:** `opus`. Planning is inference: layer placement, ordering, cross-package impact.
- **Permissions:** `Read, Grep, Glob` only; denied `Write, Edit, NotebookEdit, Bash, Skill, Agent, WebSearch, WebFetch`. Read-only is enforced by the tool list.
- **Preloaded skills:** the ten implementation skills (see [Skills](#skills)).
- **Reads:** root and package `CLAUDE.md`, `INSIGHTS.md`, `<package>/specs/*.md`, [`routing.json`](../skills/pr-self-review/routing.json), and skill `examples.md` / `references/` when needed.
- **Output sections:** Goal, Scope, Context applied, Affected modules, Constraints, Steps, Contract & cross-package changes, Verification commands, Risks, Open questions, Not found. Target length is about 1,500 words.
- **Not responsible for:** writing code, reviewing existing code, external research (ask `researcher`).

## implementer

- **Responsibility:** execute the plan step by step and apply the rules of each step's skills. Cross-check every touched file against `routing.json`. Run typecheck, tests and `lint:arch` for each touched package, and fix its own failures (at most three attempts per check). Self-check the diff.
- **Model:** `sonnet`. The plan already makes the design decisions; this agent executes them.
- **Permissions:** `Read, Grep, Glob, Edit, Write, Bash`; denied `Skill, Agent, NotebookEdit, WebSearch, WebFetch`. Bash and file edits pass through [the guard hook](#implementer-guard).
- **Preloaded skills:** the same ten as `planner`.
- **Stops instead of expanding scope** when it would need:
  - a file the plan does not list;
  - a contract, route, schema or migration change the plan lacks;
  - to work past a contradiction between the plan and the code.
- **Output sections:** Steps (with skills applied), Deviations from plan, Verification (command, exit code, output tail), Pre-existing failures, Self-check, Insight candidates, Handoff to reviewers, Not done / open. Target length is about 1,000 words.
- **Not responsible for:** architecture or security review, writing `INSIGHTS.md`, committing, pushing, editing the plan.

## Sources behind planner and implementer

`researcher` collected these sources on 2026-11-29. Items marked *inference* are not stated in the sources; they are design choices derived from them.

| Practice | Source | Applied in |
|----------|--------|------------|
| Use only documented frontmatter fields; unknown ones are silently ignored | [Subagents](https://code.claude.com/docs/en/sub-agents) | Frontmatter of both agents |
| The description drives delegation: triggers, "use proactively", explicit boundaries | Subagents | `description` of both agents |
| The tool list guarantees read-only; Bash can still write | Subagents, [Best practices](https://code.claude.com/docs/en/best-practices) | `planner` has no Bash, Write or Edit |
| `disallowedTools` is applied before `tools`; omitting `tools` inherits everything | Subagents | Explicit allow and deny lists in both |
| `skills:` injects full skill content, up to 32 skills | Subagents | Ten preloaded skills; `Skill` denied to avoid loading them twice |
| Leaf agents should deny `Agent` | Subagents | Both agents |
| Block specific commands with a `PreToolUse` hook that exits 2; keep hooks few | Subagents, Best practices | `implementer` `hooks:` and the guard script |
| Return a condensed summary of about 1–2k tokens; use a minimal tool set | [Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) | Fixed output templates with length targets |
| Give the agent a check to run and demand evidence: the command and its output | Best practices | `implementer` Verify step; exit codes in the Verification table |
| Independent review by a separate agent that has not seen the author's reasoning | Best practices | Architecture and security review are kept out of `implementer` |
| Plan-validate-execute with a checkable intermediate plan; validate-fix loops | [Agent Skills best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | Plan steps with files, skills and acceptance; plan as a file; three fix attempts |
| Progressive disclosure: `SKILL.md` first, `references/` on demand | Agent Skills best practices, [Skills](https://code.claude.com/docs/en/skills) | Both agents read `examples.md` / `references/` only when needed |
| Clarification gate and mandatory "Not found" section | *inference*, house style of [researcher.md](researcher.md) | `planner` Step 0, `implementer` plan gate |
| Stop rules instead of widening scope | *inference* from Best practices | `implementer` Stop rules |

Rules taken from this repository:

| Rule | Source | Applied in |
|------|--------|------------|
| `lint:arch:routes` already fails on `main`; never raise a baseline | `server/INSIGHTS.md` | `implementer` Verify step; guard |
| A fresh worktree needs `npm install` in `reviewer-core/`; never symlink `node_modules` | `server/INSIGHTS.md` | `implementer` Prepare step |
| Worktrees share one Postgres database; migrate on `devdigest_<branch>` | `server/INSIGHTS.md` | `planner` Method; `implementer` Hard limits; guard |
| There are two `vendor/shared` copies; the client imports only types | root `CLAUDE.md`, `client/INSIGHTS.md` | `planner` Method; `implementer` Self-check |
| File → skill mapping | [`routing.json`](../skills/pr-self-review/routing.json) | `planner` Method; `implementer` Implement step |
| No new code comments; no commit or push | the user's global instructions | `implementer` Hard limits; guard |

## Skills

`planner` and `implementer` preload the same implementation skills through `skills:`, so the plan is written against the rules the implementer applies:

`onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`, `frontend-ui-architecture`, `react-best-practices`, `next-best-practices`, `react-testing-library`, `zod`, `typescript-expert`. Together they are about 25k tokens per run.

[`routing.json`](../skills/pr-self-review/routing.json) decides which of these skills apply to a given file.

Skills deliberately not preloaded:

| Skill | Why |
|-------|-----|
| `security` | covered by the separate security review |
| `engineering-insights` | the main session writes insights |
| `pr-self-review` | manual invocation only |
| `mermaid-diagram` | not used for code |

When you add, rename or remove an implementation skill, update all three lists together: `routing.json`, the `skills:` list in `planner.md`, and the `skills:` list in `implementer.md`.

## Implementer guard

[`hooks/implementer-guard.mjs`](hooks/implementer-guard.mjs) runs as a `PreToolUse` hook only inside `implementer`. It blocks:

- **Git and GitHub:** `git push`, `commit`, `reset --hard`, `checkout --`, `restore`, `clean`, `stash`, and any `gh` command.
- **Database:** `db:migrate` and `db:seed` without a per-branch `devdigest_<branch>` `DATABASE_URL`.
- **Protected files:** edits to `lint:arch` baselines, applied migrations, `migrations/meta/` and `client/src/vendor/ui/`.

Test it by piping hook JSON into it:

```sh
echo '{"tool_name":"Bash","tool_input":{"command":"git push"}}' | node .claude/agents/hooks/implementer-guard.mjs; echo $?
```
