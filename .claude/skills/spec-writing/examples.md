# Worked example

An illustrative spec in the current format, still `draft` because two `[NEEDS CLARIFICATION]` markers are open. The feature, endpoint and numbers are invented to show the shape; they are not a plan or a real contract. Specs written before this format (`<milestone>-<feature>.md`) are not style examples: they contain implementation detail.

````md
# Spec: Cancel a running review
Spec ID: SPEC-2026-12-21-cancel-review-run
Status: draft
Revision: 1
Packages: server, client
Supersedes: none

## Problem and user
A reviewer who starts a review on the wrong PR or with the wrong agent has to wait until the run ends, often several minutes, and pays for every LLM call it makes. They need to stop a run they no longer want.

## Goals / Non-goals
- Goal: a running review can be stopped from the PR page, and no further LLM calls are made for it after the stop is confirmed.
- Goal: findings produced before the stop stay visible and are marked as partial.
- Non-goal: pausing and resuming a run.
- Non-goal: cancelling runs started from the MCP server from inside the MCP client.

## User stories
- US-1: As a reviewer, I want to cancel a running review, so that I stop paying for a run I do not need.
- US-2: As a reviewer, I want to see what the cancelled run found, so that the work already paid for is not lost.

## Acceptance criteria (EARS)
- AC-1 (state-driven): WHILE a review run is queued or running, the PR page shall show a Cancel button for that run.
- AC-2 (event-driven): WHEN the user confirms Cancel, the API shall mark the run `cancelling` and respond within 1 s.
- AC-3 (event-driven): WHEN a run becomes `cancelling`, the review run shall start no new LLM call.
- AC-4 (event-driven): WHEN the LLM call in progress at cancel time ends, the review run shall store its findings, mark them partial and set the run status to `cancelled`.
- AC-5 (state-driven): WHILE a run is `cancelling`, the PR page shall show "Cancelling…" and disable the Cancel button.
- AC-6 (unwanted behaviour): IF the user cancels a run that has already finished, THEN the API shall respond with 409 and the PR page shall show the final status.
- AC-7 (unwanted behaviour): IF a run stays `cancelling` for more than 60 s, THEN the review run shall be marked `cancelled` without waiting for the provider.
- AC-8 (ubiquitous): The run cost shown for a cancelled run shall include every LLM call made before the cancel.

## Edge cases
- Cancel clicked twice → AC-5 (button disabled), AC-6 (second request after finish).
- Provider never answers the call in progress → AC-7.
- Run finishes between the click and the request → AC-6.
- Two browser tabs on the same PR → [NEEDS CLARIFICATION: should a second tab show "Cancelling…" without a reload?] (Open question 1).

## Non-functional requirements
- Cancel responds within 1 s (AC-2).
- No LLM call starts after `cancelling` (AC-3); verified by the run's call log.

## Workflows and contracts
```mermaid
sequenceDiagram
  actor U as Reviewer
  participant C as PR page (client)
  participant S as API (server)
  participant R as Review run
  U->>C: Cancel, confirm
  C->>S: POST /runs/:id/cancel
  S-->>C: 202 {status: "cancelling"}
  S->>R: stop scheduling LLM calls
  R-->>S: last call ends, findings stored as partial
  S-->>C: run status "cancelled" (next poll)
```
- `POST /runs/:id/cancel` → `202 {status: "cancelling"}`; `409 {status: <final>}` when the run already ended; `404` for an unknown run.
- Run status gains `cancelling` and `cancelled`; every consumer of run status (PR page, PR list, MCP tools) must accept both.

## Inputs and provenance
- Cancel request — the user on the PR page.
- Run status and findings — the server's stored run.
- Cost of calls made — the LLM provider's usage response.

## Untrusted inputs
- Run id in the request path — a run of another repository or a malformed id → AC-6 covers finished runs; ownership is [NEEDS CLARIFICATION: is a cancel for another workspace's run a 404?] (Open question 2).

## Open questions
1. Should a second tab see "Cancelling…" without a reload? — default: yes, on its next status poll — non-blocking.
2. Are runs scoped per workspace, so that a cancel for another workspace's run is 404? — default: yes — blocking.
````

Coverage table returned in the Spec Report:

| Item | ACs |
|---|---|
| US-1 | AC-1, AC-2, AC-3, AC-5 |
| US-2 | AC-4, AC-8 |
| Edge: double click | AC-5, AC-6 |
| Edge: provider hangs | AC-7 |
| Edge: finished before request | AC-6 |
| Edge: two tabs | [NEEDS CLARIFICATION], Open question 1 |
| Untrusted: run id | AC-6, [NEEDS CLARIFICATION], Open question 2 |
