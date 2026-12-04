# Idempotent review start (server)

## Goal

Stop a second paid review from starting for the same PR and agent while one is running,
and tell the caller which run it got.

## Scope

- **Idempotent start.** `POST /pulls/:id/review` no longer starts a second run for an agent
  that already has a `running` run on that PR. `ReviewService.runReview` returns the existing
  `run_id` with `reused: true`; new runs carry `reused: false`. Applies to `agentId` and
  `all: true` (per agent) and to every caller. Request body, status codes and the rate
  limit are unchanged. `ReviewRunTarget.reused` is added to both `@devdigest/shared` copies
  (`contracts/review-api.ts`), which stay identical.
- **Concurrency.** The check-and-create is serialized per `prId:agentId` by an in-instance
  lock, so two concurrent requests create one run. Two API processes sharing one database
  are not covered (a unique index would need a migration).
- When every target is reused, no background execution starts.

## Acceptance criteria

- With a running run for the PR and agent, `POST /pulls/:id/review {agentId}` returns that
  `run_id` with `reused: true` and creates no `agent_runs` row.
- Once no run is active, the next POST creates a run with `reused: false`.
- `all: true` with one agent active and the others idle returns one reused and the rest new.
- Two concurrent POSTs for the same PR and agent return the same `run_id` and create one row.
- `lint:arch:imports` reports nothing new; no new `container.*` call in routes; no schema change.

## Out of scope

- A unique index or migration for the guard; cross-process locking.
- Client UI changes (the UI re-reads active runs after the call).
