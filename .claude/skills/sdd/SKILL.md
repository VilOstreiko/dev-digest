---
name: sdd
description: Runs a DevDigest feature end to end with spec-driven development. Takes a spec, requirements text, Figma links or screenshots and a Jira key in any combination, then drives spec-creator, researcher, implementation-planner, implementer, test-writer and the reviewers, with a bounded fix loop after the reviews. Stops for the user's decisions and can be resumed in a new chat. Manual only, `/sdd` or `/sdd resume <slug>`.
argument-hint: "<spec path | requirements | Figma links | screenshots | Jira key> | resume <slug>"
disable-model-invocation: true
---

# Spec-driven development run

You are the conductor. The agents write the spec, plan, code, tests and reviews; you pass their output on, keep the run file, run the checks, commit, and stop where the user decides. What each agent does and accepts is in [`.claude/agents/README.md`](../../agents/README.md).

Input: `$ARGUMENTS`

Rules for the whole run:

- Do not write or fix the feature's code, tests, spec or plan content yourself. Send the work to the agent that owns it, even when the fix looks trivial.
- Pass agents paths and exact lists, not your opinion of the code. Never tell a reviewer what the implementer was thinking.
- "Resume" an agent means SendMessage to the same agent. In a new chat it no longer exists: launch a new one of the same type and give it the paths and the ledger rows it needs.
- Decisions for the user are one numbered list, one decision per number, each with your recommendation. Wait for the answer at every stop (⏸). A stop is never skipped because the answer seems obvious.
- `/sdd` authorises the local commits named below and nothing else. Never push, open a PR, or post to Jira, GitHub or Figma. Commit only files this run changed, by path, never `git add -A`. Messages follow Conventional Commits, with `Refs <KEY>` when there is a Jira key.
- Update the run file after every phase, decision and round, before you start the next one. Format: [references/run-file.md](references/run-file.md).
- Between stops, report progress in one or two lines per phase.

## Phase 0 — Intake

`resume <slug>`: read `.claude/plans/<slug>.run.md`, check that the branch matches and that `git log` contains its last commit, say in two lines where the run stands, and continue from its `Phase:`. If the file is missing or does not match, say so and stop.

Otherwise:

1. Sort the input: spec path, requirements text, Figma links, image paths, Jira key. With no input at all, ask what to build and stop.
2. Check `git status`. Uncommitted changes that are not part of the input: ask the user to commit them, or to let you commit them separately, and wait: `implementer` stops on changes its plan does not explain. On `main`, create a branch with `~/.tgo/scripts/create-branch.sh` when it exists; otherwise ask for a name.
3. Choose a short kebab-case slug (a spec's own slug without the date) and create the run file. `Base:` is the current `HEAD`, so that earlier commits on the branch stay out of every review.
4. Pick the entry phase:

| Input | Start |
|---|---|
| no spec | Phase 1 |
| spec with `Status: draft` | Phase 1: `spec-creator` finishes it |
| `approved` spec, nothing else | Phase 2 |
| `approved` spec plus requirements or designs | compare them with the ACs. What changes behaviour is a revision: ask the user, then Phase 1. What only says how to build it goes to the planner: Phase 2 |
| spec `implemented` or `superseded` | say so and stop |
| a task that changes no behaviour (refactor, tooling, a fix back to specified behaviour) | Phase 2 without a spec |

The chain covers `client/`, `server/` and `reviewer-core/`. When the feature also needs `mcp/` or `e2e/`, tell the user before Phase 2 that those parts are outside the run.

## Phase 1 — Spec

1. Launch `spec-creator` with every source as given.
2. `NEEDS_RESEARCH`: one `researcher` per request, in parallel, then resume it with the reports.
3. ⏸ `NEEDS_INPUT`: relay the numbered decisions with their defaults; resume it with the answers. Repeat until it has no blocking question.
4. `READY_TO_WRITE`: nothing is written yet. ⏸ relay the remaining non-blocking decisions, if any, then resume it to write the spec.
5. ⏸ When the written spec has `[NEEDS CLARIFICATION]` markers, get an answer for each first; it cannot be approved with one left. Then show the spec path and the ACs in one line each, and ask for approval. Changes go back to `spec-creator`; after the approval set `Status: approved` yourself and edit nothing else in the spec.

## Phase 2 — Plan

1. **Design pack**, only when there are Figma links or images. Planner and implementer cannot open Figma, and the spec leaves layout out. Create `.claude/plans/<slug>.design/`:
   - Figma: load the `figma:figma-design-to-code` skill, then read each named frame with `get_design_context` and `get_screenshot`. Save the screenshot when the tool gives a file or a download URL.
   - Images from the user: copy them in.
   - `README.md`: per frame its name, link, image file, the ACs it illustrates, and notes on structure, spacing, states and copy, mapped to the existing UI kit and tokens. Note where the design and the spec disagree and ask the user about it at the next stop.
2. **Planning brief.** One `researcher` per affected package, in parallel, with the question from the README's "Planning brief". Skip it when the change touches one or two known files.
3. Launch `implementation-planner` with the slug, the spec path or the task, the reports verbatim, and the design pack path.
   - `NEEDS_RESEARCH`: run the requests, resume it.
   - `NEEDS_CLARIFICATION`: ⏸ relay the questions, resume it.
   - `BLOCKED`: ⏸ show the spec problems and go back to Phase 1 with what the user decides.
4. Save the plan verbatim to `.claude/plans/<slug>.md`.
5. ⏸ Show the goal, the steps in one line each, the waves, the recommended execution mode with its reason, the ACs marked `Proof: user`, the open questions, the `proposed` recommendations and every `applied` one that changes a contract, route, schema or existing behaviour. Ask for approval. The recommended mode counts as accepted unless the user changes it. An accepted `proposed` recommendation goes back to the planner first.
6. Write the answers, the `Execution mode:` line and `Status: READY` into the plan. Commit the plan with everything `spec-creator` changed (the spec, the `specs/` README index, a superseded spec), so that the tree is clean for Phase 3: `docs(<scope>): add spec and plan for <feature>`.
7. ⏸ Recommend a new chat, because everything the implementation needs is now in files. Print `/sdd resume <slug>` on its own line and say that "continue" goes on here.

## Phase 3 — Code and tests

1. Install missing dependencies once: `pnpm install --frozen-lockfile --offline` in `server/` and `client/`, `npm ci` in `reviewer-core/`.
2. Run `implementer`: one run for single-agent, or wave by wave, one run per batch, all batches of a wave in one message. Start the next wave only when every batch is `DONE`.
3. Run `test-writer`, one per touched package, in parallel, with the plan path and the package.
4. Run `./scripts/verify.sh full <packages>`, naming the packages, so that the run does not depend on `origin/main`.
5. A failure or a product defect found by `test-writer` goes to `implementer` as `Fixes:`; a wrong test goes to `test-writer`. When `test-writer` stops because the code cannot be tested without a source change, that change goes to `implementer` as `Fixes:` and `test-writer` runs again. Repeat step 4. After two attempts without a pass: ⏸ stop and show what fails.
6. Commit code and tests together, for example `feat(<scope>): <what it does>`.

`PARTIAL` or `BLOCKED` from `implementer` or `test-writer` is never retried unchanged. See "When the plan or the spec is wrong".

## Phase 4 — Reviews

Launch in parallel, with `Base:` as the base ref:

- `plan-verifier` with the plan path and the output of `./scripts/verify.sh status`;
- `architecture-reviewer` with the plan path;
- the `code-review` skill at `medium`, on this branch's changes since `Base:`;
- the `security-review` skill on the same range.

When a review cannot start, or ends `INCOMPLETE` or `BLOCKED`, remove the cause and run it again; if you cannot, ⏸ tell the user. Never count it as clean or leave Phase 4 without it. If a skill refuses to be started by you, ask the user to type it and wait.

Merge the results into the ledger in the run file. One problem reported twice is one row with both sources. Give every row an ID (`F1`, `F2`, …) that never changes, and one severity:

| Severity | What counts |
|---|---|
| `blocker` | architecture `blocker`; an AC that is `not met` or `partial`; a code-review bug with a concrete failure; a security finding rated high or critical |
| `warning` | architecture `warning`; another plan row that is `not met` or `partial`; a less certain code-review finding; a medium security finding |
| `nit` | everything marked nit, low or optional; anything that existed before `Base:` |

A `not verifiable` row is not a finding: get the missing evidence by running the command it names and record the row as `closed` with the command and its exit code, or put it on the user's list for Phase 6.

⏸ Show the ledger once:

- blockers are fixed without asking; list them. A blocker you believe is false is shown with your evidence, and the user decides;
- warnings are a numbered list to accept or decline;
- nits are listed for information and are fixed only when the user names them.

With no blocker and no warning, go to Phase 6 without a stop.

## Phase 5 — Fix loop

At most **three rounds**. The scope is the accepted rows; the user is not asked again inside the loop. One round:

1. Run one `implementer` with the plan path and `Fixes:`, one line per open accepted row: ID, source, `path:line`, what must change. Name the ACs the fix touches and state the required result, not the solution. Check it against those ACs for every consumer of the code before you send it.
2. Run `test-writer` for ACs without a test and for fixes that change behaviour. A code-review bug gets a test that would have caught it.
3. Run `./scripts/verify.sh full <packages>`. A failure caused by the round goes back to `implementer` once, inside the same round. If it still fails, add it to the ledger as an accepted `blocker` with source `verify.sh`.
4. Commit: `fix(<scope>): address review findings, round <n>`. This commit is the round's diff.
5. Re-check in parallel, and only what is needed:
   - `plan-verifier`, always: resume it with the fixes, the round's commit and the new status;
   - `architecture-reviewer`, when one of its rows was open or the round touched another module or layer than the finding: resume it with the open rows and the round's commit;
   - `code-review` or `security-review`, when one of its rows was open: run it on the files of the round's commit.
6. Update the ledger. A row is `closed` only when a reviewer or a passing check says so, never because the implementer reported it done. A new finding enters the ledger only when the round's diff introduced it and it is a `blocker` or a `warning`; it counts as accepted. Drop new nits and new remarks about code the round did not touch.

Leave the loop when no accepted row is open, `verify.sh` passes, and `plan-verifier` returns `VERIFIED` or its remaining rows are all declined by the user, on the user's list, or closed by a command you ran.

Stop early, ⏸, when:

- the same row is still open after two rounds: it is probably not a coding problem;
- two rounds in a row opened a finding in the same file: the design is missing, not a fix. Recommend a table of states and expected behaviour from `implementation-planner`, approved by the user, before the next round;
- a round opens as many rows as it closes, twice in a row;
- an agent returns `BLOCKED` and no route below resolves it without the user;
- three rounds are over and rows are still open.

Show what is open, what was tried, and a recommendation: change the plan, revise the spec, accept the finding as it is, or give more rounds. Continue only as the user says.

## When the plan or the spec is wrong

| Symptom | Route |
|---|---|
| The plan contradicts the code, misses a file or needs another step | resume `implementation-planner` with the evidence, save the amended plan, tell the user what changed, continue |
| The change needs a contract, route, schema or migration the plan lacks | the same, but ⏸ the user approves the amended plan |
| An AC is wrong, missing or contradicts another | ⏸ the user decides, then `spec-creator` revises the spec, the user approves it, the planner is resumed for the changed ACs only |

An amended plan keeps the `Execution mode:` the user approved: state it in the planner's prompt, and set `Status: READY` once nothing blocks. Commit the amended plan and spec before you go on.

Then return to Phase 3 with `Steps:` naming only the new and changed steps, and say in the prompt that the plan was amended. After reviews have already run, go through Phase 4 again only for `plan-verifier` and `architecture-reviewer`. The round counter of Phase 5 starts again only after a spec revision.

## Phase 6 — Finish

1. ⏸ Give the user the UI check: the "For the user to check" rows of `plan-verifier` and the `not verifiable` rows you could not prove, as a numbered list of what to open and what must appear, with the design frame when there is one. Say how to start the app (`./scripts/dev.sh`). Skip the stop when the list is empty.
   - What the user rejects becomes ledger rows with severity `blocker` and goes through Phase 5 as one more round, outside the limit of three.
2. Run `doc-writer` with the plan path and the implementation reports. Commit: `docs(<scope>): document <feature>`.
3. Record the insight candidates of all reports with the `engineering-insights` skill; commit them with the docs when there are any.
4. Set `Phase: done` and report: the ACs met, the commits, rounds used, declined warnings and nits, what was not verified.
5. Ask the user to type `/pr-self-review`; you cannot start it. Mention its size limits when the diff since `origin/main` is over them. Pushing and the PR are the user's.
