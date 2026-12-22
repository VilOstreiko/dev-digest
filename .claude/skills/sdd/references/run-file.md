# Run file

`.claude/plans/<slug>.run.md` is the only memory of a run between chats. It is ignored by git. It must be enough for a session that has seen nothing else to continue, and it holds pointers, not copies: never paste a report, a plan or a spec into it.

```md
# SDD run: <feature>
Slug: <slug>
Phase: <0–6 | done> — <what is next, one line>
Waiting for user: <the question> | no
Branch: <branch>
Base: <sha of HEAD at the start>
Last commit: <sha>
Jira: <KEY> | none
Spec: <path>, revision <n>, <status> | none — task mode
Plan: <path>, <status> | none
Design pack: <path> | none
Execution mode: single-agent | multi-agent | pending
Packages: <server, client, …>
Review round: <0–3>

## Input
- <each source as the user gave it>

## Decisions
- <phase> — <question> → <answer>

## Steps
| Batch | Steps | Agent status | Note |
|---|---|---|---|

## Ledger
| ID | Severity | Source | path:line | Problem and what must change | Status | Rounds tried |
|---|---|---|---|---|---|---|

## For the user to check
1. <AC-ID> — <what to open and what must appear> — open | ok | rejected

## Insight candidates
- <finding, package, path · symbol>
```

- Ledger `Status`: `open`, `accepted`, `declined`, `closed`, `info` (nits). A closed row keeps its line, with the commit that closed it.
- `Source` names the reviewer and its own number, for example `architecture-reviewer 2` or `plan-verifier SPEC-…/AC-4`.
- When a wave or a round is interrupted, `Steps` and `Rounds tried` tell the next session what not to repeat. Compare them with `git log <Base>..HEAD` and `git status` before you continue: the code wins over the file.
