# Agents

Project subagents for DevDigest. Each is a leaf agent: it cannot spawn other agents.

| Agent | Role | Model | Writes code | Output |
|-------|------|-------|-------------|--------|
| [researcher](researcher.md) | Answers one concrete question from the repo or external sources | sonnet | no | Research report with evidence and a "not found" list |
| [planner](planner.md) | Turns a task into a step-by-step Development Plan | opus | no (Read, Grep, Glob only) | Development Plan, `Status: READY \| NEEDS_CLARIFICATION` |
| [implementer](implementer.md) | Executes an approved plan in client/, server/, reviewer-core/ and verifies it | sonnet | yes, guarded by [hooks/implementer-guard.mjs](hooks/implementer-guard.mjs) | Implementation Report, `Status: DONE \| PARTIAL \| BLOCKED` |

## Flow

1. The main session sends the task to `planner`.
2. The main session saves the plan verbatim to `.claude/plans/<slug>.md` (gitignored; `<slug>` comes from the plan's `Slug:` line).
3. The user approves the plan or answers its open questions; answers are written into the same file.
4. The main session passes the plan file path in the `implementer` prompt.
5. The main session records the report's insight candidates with the `engineering-insights` skill.
6. Architecture and security review run as separate agents, then `/pr-self-review`. The user commits.

## Skills

`planner` and `implementer` preload the same implementation skills through `skills:` in their frontmatter, so the plan is written against the rules the implementer applies. Which of them apply to a given file comes from [`../skills/pr-self-review/routing.json`](../skills/pr-self-review/routing.json).

When you add, rename or remove an implementation skill, update all three lists together: `routing.json`, `planner.md` `skills:` and `implementer.md` `skills:`. Skills deliberately not preloaded: `security` (separate security review), `engineering-insights` (the main session writes insights), `pr-self-review` (manual only), `mermaid-diagram` (not used for code).

## Implementer guard

`hooks/implementer-guard.mjs` runs as a `PreToolUse` hook only inside `implementer`. It blocks `git push`, `commit`, `reset --hard`, `checkout --`, `restore`, `clean`, `stash`, any `gh` command, `db:migrate` / `db:seed` without a per-branch `devdigest_<branch>` `DATABASE_URL`, edits to `lint:arch` baselines, applied migrations, `migrations/meta/` and `client/src/vendor/ui/`. Test it by piping hook JSON into it:

```sh
echo '{"tool_name":"Bash","tool_input":{"command":"git push"}}' | node .claude/agents/hooks/implementer-guard.mjs; echo $?
```
