---
name: spec-analysis
description: "Analyse the sources of a DevDigest feature before its spec is written: designs and descriptions checked for missing states, uncovered edge cases, module interactions and UX problems, sources checked against each other and the code, and each finding turned into one numbered decision with evidence and a default. Use in the analysis pass of spec writing or when reviewing a design or ticket for gaps."
---

# Spec analysis

The goal of analysis is a short list of decisions the user can answer by number, so that the spec is written once. Report only what is missing, unclear or contradictory; do not restate what the sources already settle.

## Design and description checklist

### States of every screen, card and list

- empty (no data yet, nothing matches a filter), first use (nothing configured);
- loading, including a slow load; refetch while old data is shown;
- error: network, server, upstream provider; whether the user can retry;
- partial or degraded data and its reason (index incomplete, repository too large, feature flag off, background job missing), as on the PR overview's blast-radius card;
- missing configuration: no API key for the provider the agent uses (seeded agents need `OPENROUTER_API_KEY`), no GitHub token, no synced repository;
- long text, long file paths, large counts, many items; truncation and overflow;
- permissions and ownership: whose data is shown, what happens with another workspace's ids.

### Edge cases

- repeated clicks and double submits; concurrent actions from two tabs or the MCP server;
- stale data after a background change (a new push to the PR, a finished review run, a resync);
- slow or failing upstreams: GitHub rate limits and outages, LLM timeouts, malformed model output;
- very large PRs, diffs and repositories; binary or generated files;
- deletion of a referenced entity: an agent, a skill, a repository, a PR closed or force-pushed;
- idempotency: what repeating the same request does;
- cost: actions that start paid LLM calls, and how the user learns the cost.

### Module interactions

For each flow, name who asks whom for what, and whether that path exists today:

- client ↔ server API (routes, polling, error shapes);
- server ↔ reviewer-core (review engine inputs and outputs);
- MCP server ↔ API (tools and prompts that expose the feature to coding agents);
- background jobs and indexing (repo-intel) ↔ API;
- database state the feature reads or changes.

Flag every change to a shared contract: the server and the client each hold a copy of the shared contracts, and they have drifted, so a contract change affects both. Flag every new status or enum value: every consumer of it must accept it.

Placement: count the packages whose observable behaviour or contract changes. A package that only passes data through unchanged does not count; a thin wrapper that exposes the feature (for example a new MCP tool over an existing API) does.

### UX heuristics

- feedback after every action: pending, success, failure; nothing silent;
- error messages say what happened and what to do next;
- destructive or paid actions are confirmed or undoable;
- keyboard access and focus order; screen-reader names for icons and toggles; colour is never the only signal;
- consistency with existing screens: wording, icons, placement of actions, empty-state style;
- discoverability: how a user finds the feature the first time.

## Cross-checks

- description ↔ designs ↔ ticket: contradictions and things only one source mentions;
- sources ↔ code: behaviour, endpoints or states the sources assume but the code does not have, or has differently;
- new spec ↔ existing specs: overlaps, and whether the new spec supersedes an older one.

## Turning findings into decisions

- One decision per number. Mark it `[blocking]` when its answers lead to different behaviour, contracts or data; otherwise it is non-blocking.
- Each carries evidence (a Figma frame name, `path:line`, a ticket field, a research report, or "Inference:") and a suggested default.
- Each says where it lands if accepted: an AC, Edge cases, Workflows and contracts, Non-goals.
- Prioritise: blocking first, then by user impact. At most 10 per round; the rest wait.
- Questions that need evidence you cannot gather quickly become research requests, not decisions.
