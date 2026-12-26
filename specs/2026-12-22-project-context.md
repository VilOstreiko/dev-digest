# Spec: Project Context — documents and attachments
Spec ID: SPEC-2026-12-22-project-context
Status: approved
Revision: 2
Packages: server, client
Supersedes: none

## Problem and user
A developer who reviews pull requests with DevDigest keeps the project's rules in Markdown: specs, architecture notes, incident insights. DevDigest does not show these files and has no way to say which of them matter to which reviewer agent, so the developer copies rules into agent prompts by hand. This spec lets the developer find and read these documents in DevDigest, attach them to agents or skills for each repository, and see their size in tokens.

This is the first of two specs. Attached documents do not affect reviews until [SPEC-2026-12-22-project-context-runs](2026-12-22-project-context-runs.md) ships; that spec sends them to the reviewer and shows them in the run trace.

## Goals / Non-goals
- Goal: the user can find and read every Markdown document in the repository's `specs`, `docs` and `insights` folders inside DevDigest.
- Goal: the user chooses by hand which documents are attached to each agent and each skill, separately for each repository.
- Goal: the user sees the size of the attached documents in tokens while choosing them.
- Non-goal: sending attached documents to a reviewer, or showing them in a run trace; SPEC-2026-12-22-project-context-runs covers both.
- Non-goal: automatic selection of documents by PR content; it is a separate feature.
- Non-goal: creating, uploading, editing or deleting documents in DevDigest. Documents are changed in the repository itself.
- Non-goal: attaching documents from the Project Context page. Attaching happens in the agent and skill editors.
- Non-goal: a coverage score, splitting documents into chunks, or an index of document content.
- Non-goal: a preview of how a skill "serializes" its documents.
- Non-goal: a settings screen for the search roots, or different roots per repository.
- Non-goal: recording attachment changes in agent or skill versions.

## User stories
- US-1: As a developer, I want to browse and read the project's documents, so that I know which ones are worth attaching.
- US-2: As a developer, I want to attach documents to an agent in a chosen order, so that the agent has its own set of project rules for each repository.
- US-3: As a developer, I want to attach documents to a skill, so that every agent using the skill inherits them.
- US-4: As a developer, I want to see how many tokens the attached documents have, so that I can keep the set small.

## Acceptance criteria (EARS)

### Finding and reading documents
- AC-1 (ubiquitous): The API shall list, for a repository, every `.md` file located at any depth inside a folder whose name is a search root, where the default search roots are `specs`, `docs` and `insights`.
- AC-2 (ubiquitous): The document list shall leave out files inside `.git`, `node_modules`, `dist`, `build`, `coverage`, `.next`, `out` and `vendor` folders and files reachable only through symbolic links, while keeping files in other hidden folders such as `.devdigest/specs/`.
- AC-3 (optional feature): WHERE the server configuration defines search roots, the API shall use them instead of the defaults for every repository.
- AC-4 (ubiquitous): The document list shall give each document a type equal to the name of the search-root folder nearest to the file, so that `docs/specs/api.md` has the type `specs`.
- AC-5 (ubiquitous): The sidebar shall show a Project Context item in the Workspace group that opens the Project Context page of the selected repository.
- AC-6 (event-driven): WHEN the user opens the Project Context page, the page shall list the repository's documents with their path and type under the number of documents found.
- AC-7 (event-driven): WHEN the user selects a document, the Project Context page shall show its rendered text, its approximate token count and the number of agents it is attached to for this repository, directly or through an enabled skill.
- AC-8 (event-driven): WHEN the user activates refresh, the API shall update DevDigest's copy of the repository to the latest commit of the default branch.
- AC-9 (event-driven): WHEN a refresh finishes, the Project Context page shall show the updated document list without a page reload.
- AC-10 (unwanted behaviour): IF a refresh has not finished within 120 s, THEN the Project Context page shall show that the refresh did not complete and keep the previous list.
- AC-11 (state-driven): WHILE the repository has no matching documents, the Project Context page shall show an empty state that names the search-root folders where documents must be placed.
- AC-12 (state-driven): WHILE the repository has not been cloned yet, the Project Context page shall show that the repository must be synced first.
- AC-13 (unwanted behaviour): IF a document contains HTML or script, THEN the document preview shall not execute it.
- AC-14 (unwanted behaviour): IF a read request names a path that is not in the repository's document list, THEN the API shall respond with 404 and return no file content.

### Attaching documents
- AC-15 (event-driven): WHEN the user opens the Context tab of an agent or a skill, the tab shall list the selected repository's documents with a checkbox, path and type, attached documents first in their saved order and the others after them by path.
- AC-16 (event-driven): WHEN the user checks or unchecks a document, the Context tab shall save the change for that agent or skill and the selected repository without a separate save action.
- AC-17 (event-driven): WHEN the user moves an attached document to another position, the Context tab shall save the new order.
- AC-18 (event-driven): WHEN the user types in the document filter, the Context tab shall show only documents whose path contains the typed text, ignoring letter case.
- AC-19 (event-driven): WHEN the user activates Preview on a document, the Context tab shall open its rendered text with its token count and its attached state.
- AC-20 (ubiquitous): The agent's Context tab shall show the approximate token total of its own and inherited documents, counting each document once and leaving out documents marked "missing" or "too large".
- AC-21 (ubiquitous): The skill's Context tab shall show the approximate token total of the documents attached to the skill, leaving out documents marked "missing" or "too large".
- AC-22 (ubiquitous): The agent's Context tab shall show each document inherited from an enabled skill, and not attached to the agent itself, as a read-only row that names the skill.
- AC-23 (state-driven): WHILE a document that is not attached is larger than 100 KB (102,400 bytes), the Context tab shall show it with a disabled checkbox and the size limit as the reason.
- AC-24 (unwanted behaviour): IF a save request adds a document that cannot be attached because it is not in the document list or exceeds 100 KB, THEN the API shall respond with 422 and leave the saved attachments unchanged.
- AC-25 (state-driven): WHILE the token total of a Context tab is above 20,000, the tab shall show a size warning without blocking any action.
- AC-26 (state-driven): WHILE an attached path is no longer in the repository's document list, the Context tab shall mark its row "missing" and offer to remove it.
- AC-27 (state-driven): WHILE an attached document is larger than 100 KB, the Context tab shall mark its row "too large" and offer to remove it.
- AC-28 (unwanted behaviour): IF saving an attachment change fails, THEN the Context tab shall show an error and return to the last saved state.
- AC-29 (unwanted behaviour): IF a request names a repository, agent or skill of another workspace, THEN the API shall respond with 404.
- AC-30 (event-driven): WHEN an agent, a skill or a repository is deleted, the API shall delete the attachments that belong to it.
- AC-31 (state-driven): WHILE review runs do not yet use attached documents, which is until SPEC-2026-12-22-project-context-runs ships, the Context tab shall state that attached documents are not used in reviews yet.

## Edge cases
- No documents in the repository → AC-11.
- Repository added but not cloned → AC-12.
- Same file name in different folders → AC-6, AC-15 (the path is shown).
- Nested search-root folders → AC-4.
- Documentation of installed packages → AC-2.
- Same path in two repositories → AC-16 (attachments belong to one repository).
- Document attached to the agent and to its skill → AC-20, AC-22.
- Skill disabled, or its link to the agent disabled → AC-20, AC-22 (its documents are not inherited).
- Document renamed or deleted after it was attached → AC-26.
- Attached document no longer under a search root because the server configuration changed → AC-26.
- Document grows above the limit after it was attached → AC-27.
- Very large token total → AC-25.
- User expects an attached document to change reviews before the second spec ships → AC-31.
- Two browser tabs editing the same attachments → AC-16, AC-17 (each save replaces the whole list, the last one wins).

## Non-functional requirements
- LLM cost: none. Listing, previewing, counting and attaching documents make no LLM call.
- Limits: 100 KB per attached document (AC-23, AC-24, AC-27); size warning above 20,000 tokens in total (AC-25).
- Refresh: reported as not completed after 120 s (AC-10).
- Token counts are approximate: they count the document text only, and an LLM provider may count differently.
- Accessibility: every checkbox, preview button and refresh button has a name that a screen reader announces; type, "missing", "too large" and warning states are shown as text, not only by colour.

## Workflows and contracts

### Attach documents
```mermaid
sequenceDiagram
  actor U as Developer
  participant C as Context tab (client)
  participant S as API (server)
  participant R as Default-branch copy of the repository
  U->>C: Open the Context tab of an agent or skill
  C->>S: Get documents and attachments for the selected repository
  S->>R: Find Markdown files under the search roots
  R-->>S: Paths and sizes
  S-->>C: Documents, attached paths, token counts
  U->>C: Check, uncheck or move a document
  C->>S: Save the ordered list of paths
  alt Every added path can be attached
    S-->>C: 200 with the saved list
  else A path is unknown or too large
    S-->>C: 422, saved list unchanged
  end
```

### Contracts
- `GET /repos/:id/context` → `200` with `{ search_roots, documents }`: `search_roots` is the list of configured search-root folder names (AC-3, AC-11); `documents` is the list of documents, each with `path`, `type`, `size` in bytes, `tokens`, `used_by_agents`.
- `GET /repos/:id/context/document?path=<path>` → `200` with the same fields and `content`; `404` for a path outside the document list.
- `GET /agents/:id/context?repo_id=<id>` and `GET /skills/:id/context?repo_id=<id>` → `200` with the attached paths in order, each with `tokens` and a `status` of `ok`, `missing` or `too_large`. The agent response also lists inherited documents with the skill they come from.
- `PUT /agents/:id/context` and `PUT /skills/:id/context` with `{ repo_id, paths }` → `200` with the saved list. The request replaces the whole ordered list for that repository. A path that is already attached but now missing or too large is accepted; `422` for a newly added path that cannot be attached.
- All six routes above (`GET /repos/:id/context`, `GET /repos/:id/context/document`, and `GET` and `PUT` of `/agents/:id/context` and `/skills/:id/context`) → `409` with `details.reason = "not_cloned"` while the repository has not been cloned yet (AC-12).
- Refresh uses the existing `POST /repos/:id/resync` (`202`); the existing `GET /repos/:id/index-state` shows when it has finished.
- Only paths are stored with an attachment, never document text.
- SPEC-2026-12-22-project-context-runs relies on the document list, the saved order, the inheritance from enabled skills and the 100 KB limit defined here.

## Dependencies and rollout
- Builds on the existing skills feature: enabled skills and their order decide which documents are inherited.
- Ships before SPEC-2026-12-22-project-context-runs. Until that spec ships, review prompts and run traces do not change.
- No feature flag; the notice in the Context tabs tells the user that attachments are not used yet (AC-31).
- Existing agents and skills start with no attached documents.
- The search roots are one server-wide setting, read when the server starts.
- Shared contract changes go to the server and client copies together. `server` ships before `client` or together with it.

## Inputs and provenance
- Documents (path, text, size) — the repository's default branch on GitHub, through DevDigest's local copy as of the last sync.
- Search roots — server configuration.
- Attached paths and their order — the user, in the Context tabs; stored in the database.
- Enabled skills and their order — the database.
- Selected repository — the user, in the sidebar.
- Token counts — calculated by the server from the document text.

## Untrusted inputs
- Document text: script or HTML in the preview → AC-13; oversized text → AC-24. Prompt injection is not possible here, because the text reaches no LLM; SPEC-2026-12-22-project-context-runs guards it.
- Path in an API request: reading files outside the documents, including secrets on the user's machine → AC-14, AC-24.
- Repository, agent and skill ids in requests: access to another workspace → AC-29.

## Open questions
none

## Revisions
- Revision 2 (2026-12-22): no AC changed; Contracts now give the `{ search_roots, documents }` response of the document list and the `409` `not_cloned` response — to record the implemented behaviour.
