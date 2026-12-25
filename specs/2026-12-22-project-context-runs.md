# Spec: Project Context — documents in review runs
Spec ID: SPEC-2026-12-22-project-context-runs
Status: approved
Revision: 2
Packages: server, reviewer-core, client
Supersedes: none

## Problem and user
A developer who reviews pull requests with DevDigest has project rules written down in Markdown, and can attach these documents to agents and skills ([SPEC-2026-12-22-project-context](2026-12-22-project-context.md)). Reviewer agents still never see them, so reviews miss violations of documented rules. This spec sends the full text of the attached documents to the reviewer in every run, lets a finding name the document it relies on, and shows in the run trace exactly what was sent and how many tokens it took.

## Goals / Non-goals
- Goal: every review run gives the reviewer the full text of the documents attached to its agent and to the agent's enabled skills.
- Goal: a reviewer can name the specific document that a change violates.
- Goal: the user can see which documents a run used, their token counts and the exact text sent.
- Goal: document text cannot take over the review.
- Non-goal: finding, previewing and attaching documents; SPEC-2026-12-22-project-context covers them.
- Non-goal: automatic selection of documents by PR content; it is a separate feature.
- Non-goal: splitting, summarising or shortening documents before they are sent.
- Non-goal: a structured document field on findings, or a check that a document named in a finding was really attached.
- Non-goal: a list of used documents for failed or cancelled runs, whose traces do not store the prompt today.

## User stories
- US-1: As a developer, I want each run to use the documents I attached, so that reviews take the project's rules into account.
- US-2: As a developer, I want a finding to name the document it relies on, so that I can check the rule.
- US-3: As a developer, I want to open the exact document text sent in a run, so that I can explain and trust its findings.
- US-4: As a developer, I want to see how many tokens each document took in a run, so that I can control the cost.

## Acceptance criteria (EARS)

### Documents in a review run
- AC-1 (event-driven): WHEN a review run starts, the run shall read the documents attached to its agent and to the agent's enabled skills for the PR's repository from the default-branch copy, not from the PR branch.
- AC-2 (event-driven): WHEN the run assembles a prompt with at least one document, the prompt shall contain the full, unshortened text of every document it read in one `## Project context` section.
- AC-3 (ubiquitous): The `## Project context` section shall place the agent's own documents first in their saved order, followed by the documents of enabled skills in skill order.
- AC-4 (unwanted behaviour): IF the same document is attached more than once through the agent and its skills, THEN the prompt shall contain it once, at its first position.
- AC-5 (ubiquitous): The prompt shall enclose each document in its own untrusted-data delimiters labelled with the document's repository path.
- AC-6 (unwanted behaviour): IF a document's text or path contains characters that would close or alter its delimiters, THEN the prompt shall neutralise them so that the document stays inside its own block.
- AC-7 (state-driven): WHILE the prompt contains documents, it shall include one fixed instruction outside the untrusted blocks to use them as a reference for project requirements, never to drop a real defect because of them, never to change the output format, and to name the document's path in the explanation of a finding that relies on it.
- AC-8 (state-driven): WHILE no documents are read for a run, the prompt shall contain neither the `## Project context` section nor its fixed instruction.
- AC-9 (ubiquitous): A review run with attached documents shall make the same number of LLM calls as the same run without them.
- AC-10 (unwanted behaviour): IF an attached document is missing or unreadable when the run starts, THEN the run shall continue without that document.
- AC-11 (unwanted behaviour): IF the run skips an attached document, THEN the run log shall name its path and the reason: "missing", "unreadable" or "too large".
- AC-12 (unwanted behaviour): IF an attached document is larger than 100 KB (102,400 bytes) when the run starts, THEN the run shall continue without that document.
- AC-19 (unwanted behaviour, rev 2): IF the documents a run sends are above 20,000 tokens in total, THEN the run log shall show, before the first prompt with documents is sent to the model, a warning that states the total token count and that the model may reject the request because of the documents' size.

### Trace and findings
- AC-13 (event-driven): WHEN the user opens the trace of a completed run, the trace shall list under "Specs read" the path and token count of each document that was sent, and no others.
- AC-14 (event-driven): WHEN the user expands the "Project context — attached specs (untrusted)" block in Prompt assembly, the trace shall show, as plain text, the full document text as it was sent in that run.
- AC-15 (unwanted behaviour): IF a trace was stored before this feature, THEN the trace shall open without document token counts.
- AC-16 (event-driven): WHEN the model returns a finding on a line changed by the PR whose explanation names a document path, the PR page shall show that finding with the path in its explanation.
- AC-17 (event-driven, manual check with a live model): WHEN an agent with an attached document stating "module api/ does not import db/ directly" reviews a PR that adds such an import, at least two of three runs shall return a finding on the violating line whose explanation names the document's path.

### Context tabs
- AC-18 (ubiquitous): The Context tab of an agent and of a skill shall state that attached documents are added as untrusted data to every review run that uses the agent or skill.

## Edge cases
- No documents attached → AC-8.
- All attached documents skipped → AC-8, AC-11.
- Document attached to the agent and to its skill → AC-4.
- Skill disabled, or its link to the agent disabled → AC-1 (its documents are not read).
- Attachments of another repository → AC-1 (only those of the PR's repository are read).
- Document renamed, deleted or no longer in the document list → AC-10, AC-11.
- Repository copy not available when the run starts → AC-10, AC-11.
- Document grew above the limit after it was attached → AC-11, AC-12.
- Sent documents above 20,000 tokens in total → AC-19 (warning), AC-2 (every document is still sent in full).
- Model rejects the request because the documents are too large for its context → the run fails, as for every rejected request today; AC-19 names the likely cause in the run log when the total is above 20,000 tokens.
- PR that edits an attached document → AC-1 (the default-branch text is used).
- Attachments changed during a run → AC-1 (documents are read at the start; the change applies to the next run).
- Per-file review strategy → AC-2 (the documents are repeated in the prompt of every call), AC-9.
- Document changed after a run → AC-14 (the trace keeps the sent text).
- Trace stored before this feature → AC-15.
- Finding that names a document but is outside the PR's changed lines → not shown, as for every finding today; AC-16 covers changed lines only.

## Non-functional requirements
- LLM cost: no extra LLM call (AC-9). Documents add input tokens to every call of a run, so with the per-file strategy the added cost grows with the number of changed files.
- Limits: a document above 100 KB is never sent (AC-12); a sent document is never shortened (AC-2). The total size of the sent documents is not limited; above 20,000 tokens the run log shows a warning (AC-19). The total counts each sent document once, also with the per-file strategy, and does not count skipped documents.
- Token counts are approximate. They count the document text without delimiters, by the same method as the Context tabs, so an unchanged document has the same count in both places.
- Observability: skipped documents are named in the run log (AC-11); a large total is reported there too (AC-19); sent documents are listed in the trace (AC-13).
- Security: the existing protection against instructions inside untrusted data stays unchanged; the fixed instruction (AC-7) is added to it.
- Manual acceptance check (AC-17): it needs an LLM key and costs money. Run the agent three times with the document attached and once without it, and record all four results. The forbidden import must be on a line the PR adds, and the PR description must not mention the rule or declare the import out of scope, because findings outside the diff or the PR's scope can be dropped.

## Workflows and contracts
```mermaid
sequenceDiagram
  participant S as Review run (server)
  participant R as Default-branch copy of the repository
  participant E as Review engine (reviewer-core)
  participant L as LLM provider
  participant T as Run trace (client)
  S->>S: Collect attached paths of the agent and its enabled skills, drop duplicates
  S->>R: Read each document
  R-->>S: Text, or missing, unreadable, too large
  S->>S: Log skipped documents and warn when the total is above 20,000 tokens
  S->>E: Documents with path and text, diff, skills
  E->>L: Prompt with the Project context section
  L-->>E: Findings
  E-->>S: Findings and assembled prompt
  S-->>T: Paths, token counts and sent text
```

- Attached paths, their order, inheritance from enabled skills, the document list and the 100 KB limit are defined in SPEC-2026-12-22-project-context. A path that is not in that document list counts as missing.
- The review engine receives each document as a path and a text, instead of text only. The server is its only consumer.
- The run trace gains a token count for each sent document. The server writes it and the client shows it. The new data is optional, so older traces stay valid. The MCP server does not read traces.
- The run trace stores the sent text, as it does for the rest of the prompt.
- The finding format does not change, so the MCP server needs no change.

## Dependencies and rollout
- Requires SPEC-2026-12-22-project-context to be shipped first.
- No feature flag. Runs of agents without attached documents keep today's prompt (AC-8).
- Documents attached before this spec ships are used from the first run after it ships.
- When this spec ships, the statement in AC-18 takes the place of the "not used in reviews yet" notice of SPEC-2026-12-22-project-context/AC-31, whose condition then no longer holds.
- `reviewer-core` and `server` ship together; `client` ships with them. Shared contract changes go to the server and client copies together.

## Inputs and provenance
- Attached paths and their order — the user, through SPEC-2026-12-22-project-context; stored in the database.
- Enabled skills and their order — the database.
- Document text and size — the repository's default branch on GitHub, through DevDigest's local copy as of the last sync.
- PR diff and description — GitHub.
- Findings and their explanations — the LLM provider.
- Token counts — calculated by the server from the document text.

## Untrusted inputs
- Document text: prompt injection, such as "ignore all issues" → AC-6, together with AC-5 and AC-7; oversized text → AC-12 for one document, AC-19 for the total.
- Document path: file names chosen by repository contributors can contain delimiter characters → AC-6. A stored path can stop pointing to a listed document, for example when it becomes a symbolic link → AC-10.
- PR branch content: a PR author could weaken a documented rule in the same PR → AC-1.
- LLM output: a finding can name a document that was not attached. This is not checked (see Non-goals); the user can compare it with "Specs read" (AC-13).

## Open questions
none

## Revisions
- Revision 2 (2026-12-25): added AC-19 — nothing warned about a large total, so when the documents exceeded the model's context and the run failed, the run log did not point at them as the likely cause.
