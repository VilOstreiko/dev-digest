---
name: workflow-retro
description: Retrospective of a finished multi-agent run (`/sdd`, a Workflow, or agents launched by hand). Reports which agents ran, in what order and at what token cost, what was hard, easy, duplicated or missed for each agent, and proposes numbered improvements to the agents, skills and workflow. Writes to the chat and to docs/retro/ledger.md. Manual only, `/workflow-retro` or `/workflow-retro deep`.
argument-hint: "[deep] [<slug> | <session id>…]"
disable-model-invocation: true
---

# Workflow retro

You look at how the agents worked, not at the feature they built. The result is a short report in the chat, an entry in [`docs/retro/ledger.md`](../../../docs/retro/ledger.md) and proposals the user picks by number.

Input: `$ARGUMENTS`

- Never launch agents for the retro and never re-run a part of the workflow.
- Change nothing except the ledger until the user picks proposals. Never commit or push.
- Every statement about an agent has evidence: a line of its report, a ledger row of the run, a tool error, a number. Without evidence it is left out, or marked `guess` when it is worth checking next time.
- "Nothing to improve here" is a valid result. Do not fill a section to have one.
- The chat report is in the user's language, the ledger in English.

## 1. Sources

| Mode | Reads | Can tell | Cannot tell |
|---|---|---|---|
| default | this conversation; `.claude/plans/<slug>.run.md` when the run has one; the numbers from `collect.mjs --brief` | agents, order, parallelism, resumes, duration, tokens by class, statuses, findings, fix rounds, user decisions | what happened inside an agent |
| `deep` | the same, with the full output of the script and single agent timelines | also tool errors, files opened by several agents, cache rewrites, the steps of an agent | why an agent decided something, unless it said so |

Both modes take numbers only from the script, never from `subagent_tokens` in a task notification: that is the size of the agent's context when it stopped, not what it spent. If the script fails, write "tokens not available" with its error. Run it from the repository root and read its output, never the `.jsonl` files:

```bash
S=.claude/skills/workflow-retro/scripts/collect.mjs
node $S --list
node $S --brief [--session <id>]... [--since <ISO time>] [--until <ISO time>]   # default
node $S [--session <id>]... [--since <ISO time>] [--until <ISO time>]           # deep
node $S --session <id> --agent <agent id>                                       # deep
```

1. Without `--session` it takes this chat. For a run that was resumed in other chats, find them with `--list` and pass every id. When the list does not make clear which chats belong to the run, ask.
2. Everything from the last `/workflow-retro` on is left out. Use `--since` when the chat did something else before the run.
3. Deep only: `--agent` prints one agent's timeline. Open it for at most three agents: the ones with the most errors, tokens or resumes, or whose report does not explain the result.

If the conversation was compacted, or the run took several chats, say for which part you have numbers but no observations, and recommend `deep` when you are in default mode.

"Total" counts every request again, so most of it is cache read, which costs a fraction of the other classes. Compare agents by cache write and output, and do not convert tokens to money.

## 2. Look back

Read the ledger first. For every proposal with status `applied`, check whether this run shows the effect it promised, and set `Effect` to `confirmed`, `no effect`, `worse` or `not seen yet`. Known observations that came back matter more than new ones.

## 3. Assess

Per agent type (several runs of one type together):

| Question | Look for |
|---|---|
| What was hard? | `PARTIAL`, `BLOCKED`, resumes, repeated attempts, guard blocks, tool errors, wrong assumptions, a report over its target length |
| What was easy? | finished in one run with nothing sent back; could a cheaper model or a smaller prompt do it? |
| What was duplicated? | the same files or searches as another agent, a brief that the next agent searched for again, one finding from two reviewers |
| What did it miss? | a problem found by a later stage or by the user that this agent should have caught; name both stages |
| Was the input right? | something it had to look up or ask although the conductor knew it; input it never used |

For the whole run:

- **Order:** what ran in sequence without needing the previous result; what ran in parallel and collided.
- **Review value:** per reviewer, findings accepted, declined and false, and how many only this reviewer found.
- **Fix rounds:** why each round was needed: code, plan, spec, or a wrong finding.
- **Stops:** questions to the user that had an obvious default, and decisions taken without the user that they later corrected.
- **Conductor:** you ran the workflow, so judge your own part as strictly: skipped steps, wrong hand-offs, work done instead of delegated.
- **Cache** (deep): large rewrites after a pause. An agent resumed after more than five minutes pays for its whole context again.

An insight about the code of a package is not for this ledger. List it as a candidate for the `engineering-insights` skill.

## 4. Propose

At most five, strongest first. Each one names the file to change, the exact change (the text to add, replace or delete), the evidence, the expected effect and how the next retro will see it.

- An observation from one run becomes a proposal only when the cause is certain, such as a guard that blocks a legitimate command. Otherwise it goes to the ledger as an observation and waits for a second run.
- Prefer removing or shortening an instruction, or fixing a script or guard, to adding a rule. Agents already start with long prompts.
- Do not repeat a proposal the user declined, unless there is new evidence; then say what is new.

## 5. Write and report

1. Update the ledger as described in [references/ledger.md](references/ledger.md). It is committed to git, so keep out secrets, personal data, raw transcript text and the user's messages.
2. Report in the chat as tables, about one screen. Cells hold a few words, `–` when there is nothing to say; text outside the tables is at most a line or two each:
   - **Run:** two columns, one row each for what it delivered, agents and runs, duration, tokens by class, the order as a compact chain (`∥` for parallel), user stops and how many were avoidable;
   - **Agents:** one row per agent type and one for the conductor: runs, cost (cache write / output), hard, easy, duplicated, missed;
   - **Earlier proposals:** ID, change, effect; only when there are any;
   - **Proposals:** number, ledger ID, what to change, file, why, recommendation. Any other decision for the user continues the same numbering;
   - below the tables: what you could not see, and the question which proposals to apply.
3. When the user picks proposals, make exactly those edits and set their status to `applied`, the rest to `declined` or `open` as the user says. Do not edit agents or skills while a run is still in progress: say so and leave them `open`.
4. Remind the user that the ledger and the edits are uncommitted. They change the fingerprint of `/pr-self-review`, so they are committed before that gate runs, or after the PR is open.
