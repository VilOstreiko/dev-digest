# Ledger format

`docs/retro/ledger.md` has three sections, always in this order: Proposals, Agents, Runs. IDs are never reused: runs are `R1`, `R2`, …, proposals `P1`, `P2`, ….

## Proposals

One row per proposal. Only `Status` and `Effect` change later.

| Field | Values |
|---|---|
| Status | `open`, `applied`, `declined` |
| Effect | `-` until applied, then `not seen yet`, `confirmed (R<n>)`, `no effect (R<n>)`, `worse (R<n>)` |

```md
| P1 | R1 | `.claude/agents/hooks/readonly-bash-guard.mjs` | Allow `git -C <path> log` | spec-creator blocked on it in R1 | applied | confirmed (R3) |
```

## Agents

A `###` heading per agent type, plus `### Conductor` for the main session and `### Workflow` for order, stops and hand-offs. One bullet per observation:

```md
- [R1, R3] hard: read-only `git -C … log` is blocked by the Bash guard, so it repeats the command another way.
```

- Tags: `hard`, `easy`, `duplicated`, `missed`, `input`, `works`. Add `guess` after the tag when the evidence is indirect.
- The same cause seen again adds the run ID to the existing bullet. Do not write a second one in other words: the number of runs in the brackets shows how often it happens.
- When a change removed the cause, append `→ fixed by P<n>` and keep the bullet.
- Put a file path, command or number in the bullet, so that it is useful without the transcript.

## Runs

Newest last, never edited later. Leave out a line that has nothing to say.

```md
### R1 — 2026-01-31 — /sdd <slug> — deep

- Outcome: <what was delivered, final status, commits>
- Agents: 6 agents, 11 runs, peak 3 in parallel, 48 min
- Tokens: total 11.5M (cache read 10.1M, cache write 1.2M, output 150k); main session 4.4M, agents 7.1M
- Order: spec-creator (5 runs) → researcher ∥ researcher → implementation-planner → …
- Review: plan-verifier 3 accepted / 0 declined; architecture-reviewer 1 / 2; found by one reviewer only: 3
- Fix rounds: 2 (1 plan, 1 code)
- User stops: 5, avoidable 1
- Proposals: P1, P2
- Not visible: <parts of the run without data>
```

When the script gave no numbers, the token line is `Tokens: not available`.
