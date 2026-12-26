# Workflow retro ledger

What multi-agent runs in this repository taught about the agents, skills and the order of work. Written by the manual [`/workflow-retro`](../../.claude/skills/workflow-retro/SKILL.md) skill; the format is in its [references/ledger.md](../../.claude/skills/workflow-retro/references/ledger.md). Insights about a package's code belong to that package's `INSIGHTS.md`.

## Proposals

| ID | Raised in | Target | Change | Evidence | Status | Effect |
|---|---|---|---|---|---|---|
| P1 | R1 | `.claude/skills/sdd/SKILL.md`, Phase 2 step 5 | Also show every `applied` recommendation that changes a contract, route, schema or existing behaviour | The plan changed the response of `GET /repos/:id/context` against the approved spec and added a 409; the step lists only `proposed` ones, so the user approved the plan without seeing it | applied | not seen yet |
| P2 | R1 | `.claude/agents/hooks/write-guard.mjs`, `implementer.md`, `.claude/agents/README.md`, `client/CLAUDE.md` | Exempt `client/src/vendor/ui/nav.ts` from the UI kit protection: `/^client\/src\/vendor\/ui\/(?!nav\.ts$)/` | A sidebar item can only be added there (commit `fa12ba2` did the same), so one line became its own step, wave and user decision | open | - |
| P3 | R1 | `.claude/skills/spec-analysis/SKILL.md`, Placement | Estimate the number of ACs in the analysis; above about 25, propose the split as a numbered decision | The limit is checked only after writing (`spec-creator.md`, Pass 2 quality gate): 46 ACs were written, then split in an extra run | applied | not seen yet |
| P4 | R1 | `.claude/skills/sdd/SKILL.md`, Phase 1 step 5; `.claude/agents/README.md`, step 0 | The main session sets `Status: approved` itself after the user's approval, and edits nothing else in the spec | An agent with a 307k-token context was resumed only to change one line in two files | applied | not seen yet |
| P5 | R2 | `.claude/skills/spec-analysis/SKILL.md`, category 5 Feedback | Add the line: "an action that keeps running after the user leaves the page: what a returning page, another page and a timeout show, and what a second click does;" | Neither the spec nor the plan says what happens when the page is left during a refresh (no match for `leav`, `unmount` or `navigat` about it); F18-F21 and F23-F27, all in `repo-resync.ts`, are such cases and took rounds 3 to 5 | applied | not seen yet |
| P6 | R2 | `.claude/skills/sdd/SKILL.md`, Phase 5, "Stop early" | Add the bullet: "two rounds in a row opened a finding in the same file: the design is missing, not a fix. Recommend a table of states and expected behaviour from `implementation-planner`, approved by the user, before the next round;" | Each of rounds 1 to 5 opened new findings in `client/src/lib/hooks/repo-resync.ts` (F15; F18; F20, F21; F23-F25; F26, F27); the existing rules stopped the loop only after round 3 | applied | not seen yet |
| P7 | R2 | `.claude/skills/sdd/SKILL.md`, Phase 5 step 1 | Append: "Name the ACs the fix touches and state the required result, not the solution. Check it against those ACs for every consumer of the code before you send it." | Two blockers were written by the conductor's own fix instructions: F18 ("a late GET sends no POST", against AC-8) and F26 ("shown only by the consumer that started the attempt", against AC-10) | applied | not seen yet |
| P8 | R2 | `.claude/agents/hooks/write-guard.mjs`, `checkFile` | Let `test-writer` write under the session scratchpad: return early when the resolved path matches `/^\/private\/tmp\/claude-\d+\//` | The server test-writer was refused a throwaway Vitest config there and mocked `drizzle-orm` in the real test file instead, then removed it; the client one proved its tests with such a config | applied | not seen yet |

## Agents

### spec-creator

- [R1] works: every decision came with evidence and a default; in rounds 2 to 4 the user accepted all of them unchanged.
- [R1] hard: 5 runs for one feature. Run 2 came from new user input, run 4 from the late split, run 5 only set the status.
- [R1] missed: the "attached document later grows above 100 KB" case followed from its own limit in round 1, but came up only as a marker in the written spec and cost a stop.
- [R1] missed: gaps in the approved spec that the planner had to fill: the client cannot know the configured search roots (AC-3 with AC-11), the response for a repository that is not cloned is not in the contracts, and AC-7 does not say whether disabled agents count.
- [R1] hard: round 2 returned 14 decisions, although `spec-analysis` allows at most 10 per round (9 old ones stayed open and 5 were new).
- [R1] hard: spec A still has 31 ACs after the split, above the guideline of about 25.
- [R2] easy: spec revision 2 (contracts only) took one run of 1 min; a second run of 0.1 min only set the status → fixed by P4.
- [R2] missed: no question about what a refresh does when the user leaves the page; the cases surfaced one by one in code review (F18-F21, F23-F27).

### researcher

- [R1] easy: both planning briefs finished in one run of 1.9 min, without errors, on sonnet.
- [R1] works: the "Traps" list of the server brief led directly to four applied plan recommendations (default branch, workspace check, token cache, file access).
- [R1] duplicated: both briefs describe the `SpecFile` contract and the drift between the two `vendor/shared` copies, because both prompts asked for it.

### implementation-planner

- [R1] easy: one run, no research or clarification round, no spec sent back.
- [R1] works: it proved in the code that AC-8 fails for a default branch other than `main`, which the spec stage had not noticed.
- [R1] hard: the plan has about 3,200 words without the table and diagram; its own limit is about 1,800. The spec has 31 ACs.
- [R1] duplicated guess: 79 tool calls although both briefs were passed to it; whether it repeated their searches needs a `deep` retro.
- [R2] missed: S6 only moved the blast card's resync hook to a second page and has no test for leaving and returning, so AC-9 failed there from the first commit until round 4 (F19).
- [R2] input guess: B3 (client hooks) waited for B2 (server), although the plan names no file they share; both needed only wave 1.

### implementer

- [R2] easy: five batches (S1-S10) finished `DONE` in one run each, 1.4 to 3.3 min, no tool errors, on sonnet.
- [R2] works: it reported existing defects outside its steps instead of fixing them (F1 tokenizer, F2 Markdown styles).
- [R2] hard: the write guard refuses `server/.route-container-calls-baseline.json` even when an entry is removed, although its message says baselines only shrink; F14 stayed undone.
- [R2] missed: the fixes of rounds 1 to 5 in `repo-resync.ts` each passed its own checks and opened new findings.

### test-writer

- [R2] works: every round's new tests were proved to fail on the previous commit with sources swapped at load time.
- [R2] missed: its Strict Mode cases of rounds 3 and 4 put `<StrictMode>` inside the `renderHook` wrapper and tested nothing; it found this itself with a mutant in round 5.
- [R2] hard: a throwaway config in the scratchpad was blocked by the write guard for the server run, see P8.

### plan-verifier

- [R2] works: found F19 (AC-9) and F17, and F15 and F16 together with code-review.
- [R2] missed: AC-9 was `met` in the first check although F19 existed since `68bb0ae`; AC-10 was `met` on `863ae59` although F26 breaks it from the blast card.
- [R2] hard: the largest cache write of all agents (1.24M in 6 runs, output 41k, context up to 300k), because it was resumed for every round.

### architecture-reviewer

- [R2] easy: 3 runs, 1.9 min in total; findings F5 (declined), F6 and F7 (accepted), then clean twice.

### code-review

- [R2] works: 14 findings in 6 runs, 11 of them found by no one else, none false; every blocker of rounds 2 to 5 except F19 came from it or was confirmed by it.
- [R2] works: running it on each round's commit is what showed that the fixes opened new problems.

### security-review

- [R2] easy: one run of 0.9 min without a finding; it saw only the first version, not the fix rounds.

### doc-writer

- [R2] easy: one run of 1.9 min, the page matched the code; it also listed three stale READMEs, which it may not edit, so the main session did.

### Conductor

- [R1] missed: did not tell the user at the plan approval that the plan changes the response shape of `GET /repos/:id/context` and adds a 409 for a repository that is not cloned.
- [R1] duplicated: read `nav.ts`, `Drawer`, `Checkbox`, `Tabs`, `Badge`, `EmptyState` and `SkillLinkRow` for the design pack while the client researcher was reading the same files.
- [R1] input: `cat .claude/agents/README.md` is cut off at the tool output limit; it took three calls to reach the "Planning brief" text. `grep -A25 "Planning brief"` is enough.
- [R1] works: the briefs and the plan were copied from the agent's hand-back by a small script instead of being typed again, and the planner got paths.
- [R2] missed: two of its own fix instructions contradicted an AC and became blockers (F18, F26).
- [R2] missed: patched `repo-resync.ts` for three rounds before giving the refresh one owner per repository; the shared cause was named only after round 3.
- [R2] missed: recommended keeping the error message after leaving the page (round 4); the next review showed it on unrelated PR pages (F23).
- [R2] hard: put three choices (F7, F8, F14) into one decision, then asked about F14 again in three messages after the guard had blocked it.
- [R2] hard: sent the user to a separate database for the browser check; the user asked why, and the usual `devdigest` database was fine for two new empty tables.
- [R2] missed: the accepted P3 and P4 were due after Phase 6 and were applied only by this retro.
- [R2] input: asked for the browser check before round 5, so the UI was not looked at again after F23-F25.

### Workflow

- [R1] works: the two planning briefs ran in parallel, and the design pack was written meanwhile.
- [R1] input: the user committed unrelated work on the same branch during planning, so `Base:` had to move by hand; `/sdd` has no rule for this.
- [R2] works: `/sdd resume` in a new chat continued from the run file without a question about the state, also after the conversation was compacted.
- [R2] hard: the contract change that the plan approval did not show (P1) came back as a review decision, spec revision 2 and an extra stop.
- [R2] hard: S11, one line in `client/src/vendor/ui/nav.ts`, was again a wave of its own, see P2.

## Runs

### R1 — 2026-12-22 — /sdd project-context — default

- Outcome: covers only the first chat, phases 0 to 2 of 6: two approved specs (31 and 18 ACs) and a READY plan for the first one, commit `e0497b1`. The run went on in a second chat, which this entry does not assess
- Agents: 4 agents, 8 runs, peak 2 in parallel, 26 min from the first launch to the last report, user waits included
- Tokens: total 13.5M (cache read 12.0M, cache write 1.3M, output 176k); main session 6.1M, agents 7.4M
- Order: spec-creator (5 runs) → researcher ∥ researcher → implementation-planner
- User stops: 5, avoidable 1 (grown document and split)
- Proposals: P1, P2, P3, P4
- Not visible: implementer, test-writer and the reviewers, which ran in the second chat; the causes of 4 tool errors of spec-creator and 1 of implementation-planner

### R2 — 2026-12-22 — /sdd resume project-context — default

- Outcome: phases 3 to 6 of 6, the second chat of the run in R1: feature, tests, docs and insights committed (`68bb0ae` to `c073686`), pushed by the user as `misc/project-context`. 30 of 31 ACs fully met, AC-10 not met in the case of F26; F26 and F27 are known limitations
- Agents: 22 agents, 39 runs (33 counted by the script plus 6 code reviews), peak 3 in parallel without the code reviews, 69 min from the first launch to the last report, user waits included
- Tokens: total 69.9M (cache read 63.4M, cache write 6.0M, output 596k); main session 34.6M, agents 35.3M
- Order: implementer (B1 → B2 → B3 → B4 ∥ B5) → test-writer ∥ test-writer → plan-verifier ∥ architecture-reviewer ∥ code-review ∥ security-review → 5 × (implementer → test-writer → plan-verifier ∥ code-review, architecture-reviewer in rounds 1 and 4) → doc-writer
- Review: code-review 12 accepted / 2 declined; plan-verifier 5 / 0 and 2 rows closed by a command; architecture-reviewer 2 / 1; security-review 0; found by one reviewer only: 17
- Fix rounds: 5, two of them beyond the limit with the user's approval (1 code, 4 missing design of the refresh, two of those also a wrong fix instruction)
- User stops: 5, avoidable 1 (spec revision 2, see P1)
- Proposals: P5, P6, P7, P8
- Not visible: the start of the chat up to the stop after round 3 was compacted, so observations for it come from the run file; the causes of 8 tool errors each of plan-verifier and architecture-reviewer, 5 of spec-creator
