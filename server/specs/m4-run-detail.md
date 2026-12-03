# Run detail and idempotent review start (server)

## Goal

Let a caller that only holds a run id (the MCP server) read that run's status and review,
and stop a second paid review from starting for the same PR and agent while one is running.

## Scope

- **Route.** `GET /runs/:id` returns `RunDetail`, validated by the route response schema;
  tenancy via `getContext`; the id must be a UUID (422 otherwise); an unknown run, or a run
  of another workspace, returns 404 `not_found`.
- **Contract.** `RunDetail` = `{ run_id, pr_id, agent_id, agent_name, status, error,
  ran_at, duration_ms, review }`; every field except `run_id` is nullable. `review` is a
  `ReviewRecord` with its findings, present only when `status` is `done`. Added to both
  `@devdigest/shared` copies (`contracts/review-api.ts`), which stay identical.
- **Use case.** `ReviewService.getRun`; the rule "review only when `done`" lives there. The
  review is the newest `kind='review'` row for the run in the workspace.
- **Idempotent start.** `POST /pulls/:id/review` no longer starts a second run for an agent
  that already has a `running` run on that PR. `ReviewService.runReview` returns the existing
  `run_id` with `reused: true`; new runs carry `reused: false`. Applies to `agentId` and
  `all: true` (per agent) and to every caller. Request body, status codes and the rate
  limit are unchanged. `ReviewRunTarget.reused` is added to both contract copies.
- **Concurrency.** The check-and-create is serialized per `prId:agentId` by an in-instance
  lock, so two concurrent requests create one run. Two API processes sharing one database
  are not covered (a unique index would need a migration).
- When every target is reused, no background execution starts.

## Acceptance criteria

- `GET /runs/:runId` returns `status 'done'`, the review verdict and findings equal to those
  of `GET /pulls/:id/reviews`.
- A run with status `running` returns `review: null`.
- An unknown UUID returns 404 `not_found`; `not-a-uuid` returns 422.
- With a running run for the PR and agent, `POST /pulls/:id/review {agentId}` returns that
  `run_id` with `reused: true` and creates no `agent_runs` row.
- Once no run is active, the next POST creates a run with `reused: false`.
- `all: true` with one agent active and the others idle returns one reused and the rest new.
- Two concurrent POSTs for the same PR and agent return the same `run_id` and create one row.
- `lint:arch:imports` reports nothing new; no new `container.*` call in routes; no schema change.

## Out of scope

- A unique index or migration for the guard; cross-process locking.
- Client UI changes (the UI re-reads active runs after the call).
