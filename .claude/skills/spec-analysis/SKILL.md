---
name: spec-analysis
description: "Analyse the sources of a DevDigest feature before its spec is written: walk the six clarification categories (data and loading, display and sorting, interactions, state and persistence, feedback, edge cases), check the sources against each other and the code, and turn each gap into one numbered decision with evidence and a default. Unanswered questions become [NEEDS CLARIFICATION] markers, never assumptions. Use in the analysis pass of spec writing or when reviewing a design or ticket for gaps."
---

# Spec analysis

The goal of analysis is a short list of decisions the user can answer by number, so that the spec is written once. Report only what is missing, unclear or contradictory; do not restate what the sources already settle.

## The six clarification categories

Before a spec is written, walk all six groups. They are DevDigest's working checklist, not an SDD standard. Every decision carries the tag of its group. A group with nothing to ask is still reported, with one line saying why the sources settle it.

### 1. Data & loading — `[data]`

What data the feature needs, where it comes from, and what happens when it fails.

- which package provides each piece: the API, reviewer-core, the repository index (repo-intel), GitHub, an LLM provider, settings or secrets; whether that path exists today;
- when it is loaded: with the page, on demand, by polling, by a background job; how stale it may be;
- failures: network, server, GitHub rate limit or outage, LLM timeout or malformed output, missing API key (seeded agents need `OPENROUTER_API_KEY`), no synced repository, feature flag off;
- shared contracts: the server and the client each hold a copy of the shared contracts and they have drifted, so a contract change affects both; a new status or enum value must be accepted by every consumer, including the MCP server.

### 2. Display & sorting — `[display]`

What is shown, in which order, and in which states.

- fields, grouping, default order and secondary order, ties;
- states: loading, loaded, empty, error, partial or degraded with its reason;
- long text, long paths, large counts, truncation and overflow; what a collapsed view shows;
- consistency with existing screens: wording, icons, placement, empty-state style; colour is never the only signal.

### 3. Interactions — `[interactions]`

Which actions the user has.

- every action, where it is, and who may use it; keyboard access and focus order; screen-reader names for icons and toggles;
- actions that start paid LLM calls or destroy data, and whether they are confirmed or undoable;
- the same action from another surface (another tab, the MCP server, a background job);
- how a user discovers the feature the first time.

### 4. State & persistence — `[state]`

What is stored, for how long and where.

- what survives a reload, a new session, a new push to the PR, a resync;
- per user, per workspace, per repository or per PR;
- retention and cleanup; what happens when a referenced agent, skill, repository or PR is deleted, closed or force-pushed;
- idempotency: what repeating the same request does.

### 5. Feedback — `[feedback]`

How the product reports success, progress and failure.

- pending, success and failure after every action; nothing silent;
- progress for long work (review runs, indexing) and how it ends;
- an action that keeps running after the user leaves the page: what a returning page, another page and a timeout show, and what a second click does;
- error messages that say what happened and what to do next;
- cost or usage shown for paid actions.

### 6. Edge cases — `[edge]`

- empty states and first use (nothing configured yet);
- large volumes: very large PRs, diffs and repositories, many findings, binary or generated files;
- concurrency: double submits, two tabs, an action racing a background change;
- partial data: an incomplete index, a run that failed halfway, a provider that answered for some files only.

## Cross-checks

- description ↔ designs ↔ ticket: contradictions and things only one source mentions;
- sources ↔ system state: behaviour, endpoints, agents or states the sources assume but the code or the running system (read through the DevDigest MCP tools) does not have, or has differently;
- new spec ↔ existing specs: overlaps, and whether the new spec supersedes an older one.

## Placement

Count the packages whose observable behaviour or contract changes. A package that only passes data through unchanged does not count; a thin wrapper that exposes the feature (for example a new MCP tool over an existing API) does.

Estimate the number of ACs as well. Above about 25, propose the split as a numbered decision in this analysis, not after the spec is written.

## Turning findings into decisions

- One decision per number, tagged with its category. Mark it `[blocking]` when its answers lead to different behaviour, contracts or data.
- Each carries evidence (a Figma frame name, `path:line`, an MCP tool result, a ticket field, a research report, or "Inference:") and a suggested default.
- Each says where it lands if accepted: an AC, Edge cases, Workflows and contracts, Non-goals.
- Prioritise: blocking first, then by user impact. At most 10 per round; the rest wait.
- Questions that need evidence you cannot gather quickly become research requests, not decisions.

## Unanswered questions

The spec never fills a gap with an assumption. A decision the user answers, including "use the default", is settled. A decision left unanswered goes into the spec as an inline marker at the place it affects, `[NEEDS CLARIFICATION: <question>]`, and is listed under Open questions with its suggested default. A spec with any marker left cannot be approved.
