# Spec: PR Brief — navigation and verdict banner
Spec ID: SPEC-2026-12-23-pr-brief-navigation
Status: approved
Revision: 1
Packages: client
Supersedes: none

## Problem and user
A reviewer who reads the PR Brief ([SPEC-2026-12-23-pr-brief](../../specs/2026-12-23-pr-brief.md)) knows which lines to read first and which files are risky. Without this spec they still have to find each file by hand in the Files changed tab, cannot see why something is a risk, and have to open the Agent runs tab for the verdict of the last review. This spec lets them open a line straight from the brief, read the explanation of a risk and see the verdict and the PR score above the summary.

## Goals / Non-goals
- Goal: one click on a Review focus item or a risk's file opens the Files changed tab at the right place.
- Goal: the reviewer can read why something is a risk without leaving the Overview tab.
- Goal: the verdict and the score of the newest review are visible next to the summary of the brief.
- Non-goal: generating, storing and validating the brief; SPEC-2026-12-23-pr-brief covers them.
- Non-goal: showing the content of a file that is not in the PR's diff, or linking to it on GitHub.
- Non-goal: combining the verdicts or scores of several agents.
- Non-goal: showing the verdict banner before a brief exists; the Agent runs tab shows it already.
- Non-goal: the "Compose review" button and the per-file "summary" lines of the screenshots.
- Non-goal: links from callers in the Blast radius block to the Files changed tab; they open GitHub as today.

## User stories
- US-1: As a reviewer, I want to click a Review focus item and land on its line, so that I start reading at once.
- US-2: As a reviewer, I want to open the file of a risk the same way, so that I can check the risk in the code.
- US-3: As a reviewer, I want to be told when a file is not in this PR's diff, so that I do not look for it.
- US-4: As a reviewer, I want to expand a risk and read its explanation, so that I understand it.
- US-5: As a reviewer, I want to see the verdict and the score of the newest review with the brief, so that I know its result before I read.

## Acceptance criteria (EARS)

### Opening files from the brief
- AC-1 (event-driven): WHEN the user activates a Review focus item whose file is in the PR's diff, the PR page shall open the Files changed tab with that file expanded, even if its role group or the file is collapsed by default.
- AC-2 (event-driven): WHEN the Files changed tab opens from a brief reference to a line shown in the diff, the tab shall scroll until that line is visible below the page's fixed headers.
- AC-3 (unwanted behaviour): IF the referenced file is in the diff but the reference has no line or its line is not shown there, THEN the Files changed tab shall scroll to the header of that file.
- AC-4 (event-driven): WHEN the user activates a file of a risk, the PR page shall open it in the same way as a Review focus item, using the first line of a line range.
- AC-5 (unwanted behaviour): IF the referenced file is not in the PR's diff, THEN the PR page shall stay on the Overview tab and show the short message "File not in this PR's diff".
- AC-6 (event-driven): WHEN the user activates the same reference again after returning to the Overview tab, the Files changed tab shall scroll to it again.

### Risk details
- AC-7 (event-driven): WHEN the user expands a risk, Risk areas shall show its explanation and the rest of its files, up to 3 files in total.
- AC-8 (ubiquitous): Each risk shall have an expand button, separate from its file, that a keyboard can operate and whose name and expanded state a screen reader announces.

### Verdict banner
- AC-9 (state-driven): WHILE a PR has a brief and at least one review with a verdict, the PR Brief shall show above its lists a banner with the newest review's verdict, PR score, findings and blocker counts, cost and agent name.
- AC-10 (ubiquitous): The banner shall show the summary of the brief, not the summary of the review.
- AC-11 (state-driven): WHILE a PR has a brief but no review with a verdict, the PR Brief shall show the summary without a verdict and a score.
- AC-12 (event-driven): WHEN a review of the PR finishes while the Overview tab is open, the banner shall show that review without a page reload.

## Edge cases
- File in a docs or boilerplate group, which are collapsed by default → AC-1.
- File with a large diff that is collapsed by default → AC-1.
- Files changed tab in Original order → AC-1, AC-2 (the chosen order is kept).
- The diff or its grouping is still loading after the click → AC-2 (the scroll happens when the file is shown).
- File known only from the blast radius → AC-5.
- Stale brief whose file is no longer in the diff → AC-5.
- Stale brief whose line is no longer in the diff → AC-3.
- Caller line outside the changed fragments of a changed file → AC-3.
- Binary file or a file without diff text → AC-3.
- Risk with one file → AC-7 (only the explanation is added).
- Several agents reviewed the PR → AC-9 (the newest review, whichever agent made it).
- Newest review was made for an older commit → AC-9 (it is still shown; the brief's own "Stale" mark does not depend on it).
- The review shown in the banner is deleted → AC-9 or AC-11 (the next newest review, or the summary only).

## Non-functional requirements
- LLM cost: none. Navigation, expanding and the banner make no model call.
- Accessibility: Review focus items, risk files and expand buttons are reachable by keyboard and have names a screen reader announces (AC-8); the message of AC-5 is announced; the verdict is shown as text, not only by colour.
- Labels: new labels of the brief come from the same message catalogue as in SPEC-2026-12-23-pr-brief/AC-8.

## Workflows and contracts
```mermaid
flowchart TD
  A[Reviewer activates a reference on the Overview tab] --> B{File in the PR's diff?}
  B -- no --> C[Stay on Overview, show the message]
  B -- yes --> D[Open Files changed with the file expanded]
  D --> E{Line shown in the diff?}
  E -- yes --> F[Scroll to the line]
  E -- no, or no line --> G[Scroll to the file header]
```

- The client uses `risks`, `review_focus` and `summary` as defined in SPEC-2026-12-23-pr-brief. No server contract changes.
- A line of a reference is a line in the new version of the file.
- Verdict, score, counts, agent name and cost come from the existing reviews and runs of the PR. The counts follow the same rules as in the Agent runs tab, so both places show the same numbers for one review.

## Dependencies and rollout
- Requires SPEC-2026-12-23-pr-brief. Both specs are planned and delivered together.
- No feature flag and no stored data.

## Inputs and provenance
- Summary, risks and review focus — an LLM provider, through the stored brief of SPEC-2026-12-23-pr-brief.
- Changed files and their diff — GitHub, through the API.
- Verdict, score, findings and cost — the newest stored review of the PR.
- Clicks and expanded state — the user; the expanded state is not stored.

## Untrusted inputs
- File references written by a model: they can point to a file that is no longer in the PR → AC-5, or to a line that is not there → AC-3. The client compares them with the PR's own file list and never opens them as an address.
- Explanations and reasons written by a model: injected markup or links → SPEC-2026-12-23-pr-brief/AC-29, which also applies to the explanation in AC-7.

## Open questions
none
