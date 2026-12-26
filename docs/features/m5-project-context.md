# Project Context

Project Context lets you browse a repository's Markdown documents, attach them in order to agents and skills, and see their size in tokens. Review runs send the attached documents to the model. This page describes how the code behaves. For requirements, see the [spec for documents and attachments](../../specs/2026-12-22-project-context.md) and the [spec for review runs](../../specs/2026-12-22-project-context-runs.md).

## Where you find it

| Place | What you can do | Code |
|---|---|---|
| Sidebar item **Project Context**, `/repos/:repoId/context` | List and read documents, see tokens and the agent count, refresh the clone | `client/src/app/repos/[repoId]/context/` |
| Agent editor, **Context** tab | Attach and order documents, see inherited ones and the total | `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/` |
| Skill editor, **Context** tab | Attach and order documents, see the total | `client/src/app/skills/[id]/_components/SkillEditor/_components/ContextTab/` |
| Pull request page, run trace | See which documents a run sent, their tokens and the sent text | `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/` |

Both tabs work on the repository selected in the sidebar and share one panel, `client/src/components/context-documents/`.

## How the parts connect

```mermaid
flowchart LR
  UI["Page and Context tabs"] --> API["project-context routes"]
  API --> SVC["ProjectContextService"]
  SVC --> CLONE[("Repository clone<br/>.md files")]
  SVC --> DB[("agent_context<br/>skill_context")]
  UI -->|"refresh"| RESYNC["repo-intel resync"]
  RESYNC -->|"fetch and reset to default branch"| CLONE
  RUN["Review run"] -->|"documentsForAgent"| SVC
  RUN -->|"path and text"| ENGINE["reviewer-core prompt"]
```

The server module is `server/src/modules/project-context/`. It reads files through `server/src/adapters/clone-files/markdown.ts`.

## Which files are documents

A file is a document when all of these are true (`markdown.ts`, `domain.ts`, `service.ts`):

- Its name ends in `.md`. The match is case-sensitive.
- One of its parent folders has the name of a search root. The nearest such folder is the document's type, so `docs/specs/api.md` has the type `specs`.
- It is not inside `node_modules`, `dist`, `build`, `coverage`, `.next`, `out`, `vendor` or `.git` (`EXCLUDED_DIRS` in `server/src/modules/repo-intel/constants.ts`). Other hidden folders are included.
- It is a regular file that the listing reaches without following a symbolic link.

The document route serves only a path that is in this list, and the reader rejects `.` and `..` segments and any path whose real path differs.

The preview renders Markdown with the kit `Markdown` component, which adds no raw HTML support (`client/src/components/context-document/DocumentContent.tsx`).

## Configuration

| Variable | Default | Effect |
|---|---|---|
| `DEVDIGEST_CONTEXT_ROOTS` | `specs,docs,insights` | Comma-separated folder names, for all repositories. An empty value means the default. A name with a slash or backslash fails at startup. |
| `DEVDIGEST_CLONE_DIR` | `~/.devdigest/workspace` | Clones are read from `<dir>/<owner>/<name>`. A relative value is resolved against the server's working directory. `server/.env.example` sets `./clones`. |

Both are read in `server/src/platform/config.ts`. The clone path comes from the current setting, not from the path stored with the repository. If you change `DEVDIGEST_CLONE_DIR`, a repository cloned under the old folder reads as not cloned.

The attachment tables come from migration `server/src/db/migrations/0016_exotic_boomerang.sql`. The server does not migrate on boot, so run `pnpm db:migrate` in `server/`.

## API

Routes are in `server/src/modules/project-context/routes.ts`, and contracts in `server/src/vendor/shared/contracts/project-context.ts`.

| Route | Returns |
|---|---|
| `GET /repos/:id/context` | `search_roots` and `documents` (`path`, `type`, `size`, `tokens`, `used_by_agents`), sorted by path |
| `GET /repos/:id/context/document?path=` | One document with `content` |
| `GET /agents/:id/context?repo_id=` | `documents` (own, in saved order) and `inherited` |
| `GET /skills/:id/context?repo_id=` | `documents`, in saved order |
| `PUT /agents/:id/context`, `PUT /skills/:id/context` with `{ repo_id, paths }` | The same shape as the matching `GET` |

Each attached document has a `status` of `ok`, `missing` (no longer a document) or `too_large` (above 102,400 bytes). A missing one has 0 tokens.

| Status code | When |
|---|---|
| 404 | The repository, agent or skill is not in your workspace, or the document path is not in the list |
| 409, `details.reason = "not_cloned"` | The repository has no clone, or the clone folder cannot be read |
| 422 | The request is invalid, a path appears twice, or a newly added path is missing or too large |

A `PUT` replaces the whole list for that owner and repository, so the last write wins. A path that is already saved stays accepted after it goes missing or grows too large.

## Attachments and inheritance

`agent_context` and `skill_context` (`server/src/db/schema/context.ts`) hold one ordered `paths` array per owner and repository. Only paths are stored. Deleting the agent, skill or repository deletes its rows.

An agent inherits the documents of a skill only while the skill and its link to the agent are both enabled. In the agent's tab:

- An inherited document is a read-only row that names every skill it comes from.
- A document the agent also attaches itself appears once, as the agent's own row.
- Inherited rows are listed by path among the unattached documents, not in skill order.

## The agent count

`used_by_agents` counts distinct agents that reach a document in this repository, directly or through an enabled skill (`countAgentsByPath` in `domain.ts`, `listAttachmentsByAgent` in `repository.ts`).

- One agent that attaches a document itself and also inherits it counts once.
- A skill adds each agent it is enabled on. Two agents that share it count as 2.
- A skill that no agent uses adds nothing.
- Disabled agents count.

## Token counts

The server counts the document text with `cl100k_base` (`server/src/adapters/tokenizer/index.ts`). Special tokens count as plain text, long unbroken runs are counted in pieces, and a tokenizer failure falls back to characters divided by four. A document above 102,400 bytes is estimated as bytes divided by four. The server caches counts in memory by path, size and modification time.

In a Context tab, the total covers attached and inherited documents with status `ok`, each path once. A warning appears above 20,000 tokens and blocks nothing.

## Review runs

Each agent run reads its documents before its first review prompt is sent (`loadDocuments` in `server/src/modules/reviews/run-executor.ts`, `documentsForAgent` in `server/src/modules/project-context/service.ts`).

### Which documents, in what order

- The agent's own documents for the pull request's repository come first, in saved order.
- Documents of enabled skills follow, in the order of the agent's skill links and then in each skill's saved order (`listInheritedPaths` in `repository.ts`). A skill or link that is disabled adds nothing.
- A path that is attached more than once is sent once, at its first position.
- The text comes from the local clone, which holds the default branch as of the last clone or refresh, not the pull request branch. An edit to a document in the pull request has no effect on that run.

### Skipped documents

The run continues without a skipped document and logs `Project document skipped: <path> (<reason>)`.

| Reason | When |
|---|---|
| `missing` | The path is not in the document list |
| `too large` | The file is above 102,400 bytes, checked in the listing and again after reading |
| `unreadable` | The read fails, the text has a NUL character, or the repository has no readable clone |

### What the run logs

- `No project documents attached`, when the agent and its enabled skills have none.
- `Loaded N project document(s), ~T tokens: <paths>`, when at least one document is sent.
- `Warning: project documents total ~T tokens; the model may reject the request because of their size`, when the sent documents exceed 20,000 tokens in total (`DOCUMENTS_WARNING_TOKENS` in `server/src/modules/reviews/constants.ts`).

The warning is an ordinary `info` line. Nothing limits the total, and every document is still sent in full.

### In the prompt

`assemblePrompt` in `reviewer-core/src/prompt.ts` adds one `## Project context` section before the diff. The section starts with a fixed instruction, followed by one untrusted block per document, labelled with its path. The instruction tells the model:

- to use the documents as a reference for the project requirements;
- that they never justify leaving out a real defect or change the output format;
- to name the document's path, in backticks, when a finding relies on it.

Characters that would close a block or alter its label are escaped. Without documents to send, the prompt has neither the section nor the instruction. Documents add no model calls, but with the map-reduce strategy every call repeats them (`reviewer-core/src/review/run.ts`). A finding that names a document passes the same grounding and scope filters as any other.

### In the run trace

The trace of a completed run lists the sent paths under **Specs read** (`specs_read`) with their token counts (`spec_tokens`). **Prompt assembly** shows the sent blocks as plain text. A trace stored before this feature has no token counts.

A failed or cancelled run lists no documents and stores no prompt. Its trace still has the log, including the lines above.

## Editing in a Context tab

- Each check, uncheck or move saves the full list. Saves for one owner and repository run one after another (`client/src/lib/hooks/project-context.ts`).
- If a save fails, the tab shows an error and returns to the saved list.
- A newly checked document goes to the end of the attached ones.
- To reorder, drag a row, or focus its handle and press the up or down arrow. Both are off while the filter has text.
- A `missing` or `too large` attached row has a **Remove** button. An unattached document above the limit has a disabled checkbox.

The client keeps its own copy of the 102,400-byte limit in `client/src/components/context-documents/helpers.ts`. Change it together with `server/src/modules/project-context/constants.ts`.

## Refresh

The refresh button calls `POST /repos/:id/resync`. The job asks the remote for its default branch, falls back to the stored one if the remote names none, then fetches it and resets the clone to it (`server/src/modules/repo-intel/service.ts`, `server/src/adapters/git/simple-git.ts`). `resync` and `GET /repos/:id/index-state` answer 404 for a repository outside your workspace.

The client treats a newer `updatedAt` in the index state as the finish. The Project Context page and the Blast radius card share this mechanism (`client/src/lib/hooks/repo-resync.ts`).

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> starting : click
  starting --> pending : resync accepted
  starting --> unavailable : response is degraded
  starting --> failed : request error
  pending --> idle : newer updatedAt
  starting --> timeout : 120 s after click
  pending --> timeout : 120 s after click
  unavailable --> starting : click
  failed --> starting : click
  timeout --> starting : click
```

- There is one attempt per repository and query client. It lives outside the page, so a page you return to shows it still running.
- A sync that fails inside the job is not reported to the client. You see it as the 120 s timeout.
- Any index job that moves `updatedAt` can end the wait early. Refresh again if the list looks old.

A repository that is not cloned shows a "sync first" state with **Check again**, which reloads and does not clone.

## Known limitations

### Cited lines in review findings

A model can apply a document correctly and still cite the wrong line. In a manual check on 2026-12-25 (General Reviewer, `deepseek/deepseek-v4-flash`, one small pull request), all three runs with the document reported the rule violation and named the document's path, and the one run without it did not. Only one of the three cited the exact violating line, so [AC-17 of the runs spec](../../specs/2026-12-22-project-context-runs.md), which asks for that in two of three runs, was not met. The diff in the prompt has no number on each line. This sample is too small to say how often it happens.

### Refresh messages

Both limitations are in `client/src/lib/hooks/repo-resync.ts`. In each case the previous list stays.

- **The outcome shows only where you started the refresh.** Every page of the repository shows a running refresh, but only the one that started it shows that it timed out, failed or was unavailable. For example, you start a re-sync on a pull request's Blast radius card and open the Project Context page while it runs. The page shows it as running, and shows no message when it times out. In that case [AC-10 of the spec](../../specs/2026-12-22-project-context.md) is not met.
- **Leaving the starting page counts as seeing the outcome.** This applies even if that page showed only its loading or error state. The message is not shown on your next visit.

## Differences from the plan

The code differs from `.claude/plans/project-context.md` in these ways, beyond the decisions recorded at the end of that plan:

- `useRepoResync` keeps the attempt in a store outside the component and takes a query key to invalidate, rather than only moving the Blast radius card's hook.
- The "did not complete" message also covers a failed resync request, not only a timeout or a degraded response.
