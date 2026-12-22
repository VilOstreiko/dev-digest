# Implementation Plan: Project Context — documents and attachments
Status: READY
Spec: specs/2026-12-22-project-context.md (SPEC-2026-12-22-project-context, revision 2)
Slug: project-context
Execution mode: multi-agent (approved by the user on 2026-12-22) — wave 4 holds two substantial batches with no shared files (page, Context tabs), and the client runs do not carry the server context. Only wave 4 is parallel; single-agent also works.

## Goal
The user can browse and read the repository's Markdown documents, attach them in order to agents and skills per repository, and see token totals. Done when all 31 ACs have their proof and `./scripts/verify.sh full server client` passes.

## Scope
- In: document list, preview, refresh, attachments, Project Context page, two Context tabs, sidebar item.
- Out: review prompts, runs, traces, `reviewer-core`, agent/skill versions, everything in `specs/2026-12-22-project-context-runs.md`.

## Requirements
AC-IDs are `SPEC-2026-12-22-project-context/AC-n`. The source of every row is the spec.

| AC-ID | Requirement | Covered by | Proof |
|---|---|---|---|
| AC-1 | List every `.md` under a search root, any depth | S4, S5 | test |
| AC-2 | Skip excluded folders and symlinks, keep hidden folders | S4 | test |
| AC-3 | Roots from server configuration | S4, S5 | test |
| AC-4 | Type = nearest root folder | S4 | test |
| AC-5 | Sidebar item | S11 | test |
| AC-6 | Page lists path and type under the count | S8 | test |
| AC-7 | Selected document: text, tokens, agent count | S5, S8 | test |
| AC-8 | Refresh updates the copy to the default branch | S3, S8 | test |
| AC-9 | List updates after refresh | S6, S8 | test |
| AC-10 | 120 s without finish: message, old list kept | S6, S8 | test |
| AC-11 | Empty state names the root folders | S5, S8 | test |
| AC-12 | Not cloned: "sync first" | S5, S8 | test |
| AC-13 | HTML and script not executed | S7 | test |
| AC-14 | Unlisted path: 404, no content | S4, S5 | test |
| AC-15 | Tab lists documents, attached first | S9, S10 | test |
| AC-16 | Check/uncheck saves at once | S5, S9, S10 | test |
| AC-17 | Move saves the order | S5, S9 | test |
| AC-18 | Case-insensitive path filter | S9 | test |
| AC-19 | Preview with tokens and attached state | S9 | test |
| AC-20 | Agent total: own + inherited, once each, ok only | S5, S9 | test |
| AC-21 | Skill total, ok only | S9 | test |
| AC-22 | Inherited rows read-only, skill named | S5, S9 | test |
| AC-23 | Unattached above 100 KB: disabled, reason shown | S9 | test |
| AC-24 | Bad added path: 422, nothing saved | S4, S5 | test |
| AC-25 | Warning above 20,000 tokens | S9 | test |
| AC-26 | "missing" row with remove | S4, S9 | test |
| AC-27 | "too large" row with remove | S4, S9 | test |
| AC-28 | Failed save: error, last saved state | S6, S9 | test |
| AC-29 | Other workspace: 404 | S3, S5 | test |
| AC-30 | Attachments deleted with their owner | S2 | test |
| AC-31 | "Not used in reviews yet" notice | S9, S10 | test |

## Recommendations
No spec problem was found; every point below is settled inside the spec's ACs unless marked proposed.

1. AC-8 cannot be met today for a repository whose default branch is not `main`: `repos.default_branch` defaults to `main` (`server/src/db/schema/repos.ts:15`), the insert never sets it (`server/src/modules/repos/repository.ts:44`), and resync uses it (`server/src/modules/repo-intel/service.ts:151`). S3 asks the remote for its default branch on every resync, which also fixes already added repositories. — applied
2. AC-29 says "a request" and the spec's contracts include `POST /repos/:id/resync` and `GET /repos/:id/index-state`, so both get the workspace check (`server/src/modules/repo-intel/routes.ts:32-64`). An unknown repository now gets 404 there instead of 202 or a synthetic state. — applied
3. AC-3 with AC-11 needs the configured roots in the client. `GET /repos/:id/context` therefore returns `{ search_roots, documents }`. — applied
4. Store the ordered list as one `text[]` row per owner and repository. A replace is one atomic upsert, so "last one wins" holds without the delete-then-insert of `server/src/modules/agents/repository.ts:230`. — applied
5. Token cost: cache counts by path, size and mtime; estimate documents above 100 KB as `ceil(bytes / 4)` without reading them. — applied
6. File access: a path is served only if it is in the freshly built list, and the reader also rejects any path whose real path differs (`server/src/adapters/git/simple-git.ts:129` has no guard). — applied
7. The kit `Checkbox` has no `disabled` or accessible name. Rows use a native `<input type="checkbox">` with `aria-label`; the kit stays untouched. — applied
8. AC-17 names no input method. Besides drag, the handle is a focusable button that moves the row with ArrowUp/ArrowDown. — applied
9. A failed sync is visible only as the 120 s message, which satisfies AC-10. Showing it at once needs a failure signal in `index-state`, a contract change for `spec-creator`. — declined by the user for now

## Context applied
- `server/INSIGHTS.md:25-26` — `domain.ts` cannot import `constants.ts` or `ports.ts`: pass limits as parameters, define types in `domain.ts`.
- `server/INSIGHTS.md:12` — test the migration on its own database.
- `client/INSIGHTS.md:14` — only `import type` from `@devdigest/shared`.
- `client/INSIGHTS.md:25` — mutation errors already toast globally; hooks add no notify.
- `client/INSIGHTS.md:35` — no `user-event`; tests use `fireEvent`.
- `server/src/modules/repo-intel/pipeline/incremental.ts:96-122` — `updatedAt` moves even without new code or for `.md`-only commits, so it is a valid finish signal.
- AC-7 counts agents a document "is attached to" and does not mention the agent's enabled flag, so disabled agents count.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server | `src/modules/project-context/` (new) | domain, service, ports, repository, routes |
| server | `src/adapters/clone-files/` (new), `src/adapters/git/` | adapter |
| server | `src/modules/repo-intel/` | service, repository, routes |
| server | `src/db/schema/`, `src/platform/` | infrastructure, root |
| client | `src/lib/hooks/`, `src/components/` | hooks, cross-route UI |
| client | `src/app/repos/[repoId]/context/`, agent and skill editors | route UI |

## Diagrams
Step dependencies by batch.
```mermaid
flowchart LR
  subgraph W1["Wave 1 · B1"]
    S1[S1 contracts]
    S2[S2 schema]
    S3[S3 refresh]
  end
  subgraph W2["Wave 2 · B2"]
    S4[S4 finding documents]
    S5[S5 API]
  end
  subgraph W3["Wave 3 · B3"]
    S6[S6 hooks]
    S7[S7 shared UI]
  end
  subgraph W4a["Wave 4 · B4"]
    S8[S8 page]
  end
  subgraph W4b["Wave 4 · B5"]
    S9[S9 panel]
    S10[S10 tabs]
  end
  subgraph W5["Wave 5 · no implementer"]
    S11[S11 sidebar item]
  end
  S1 --> S4
  S1 --> S5
  S2 --> S5
  S4 --> S5
  S1 --> S6
  S6 --> S8
  S7 --> S8
  S6 --> S9
  S7 --> S9
  S9 --> S10
  S8 --> S11
```

## Constraints
- No new code comments (user rule).
- `service.ts`, `ports.ts`, `domain.ts` import no db, adapters, fs or Container (onion rule 1). Routes call one use case (rules 2–3).
- Never raise a `lint:arch` baseline.
- Colours come from the tokens in `client/src/vendor/ui/styles.css`, never hex. No edits in `client/src/vendor/ui/` outside S11.
- UI strings live in `client/messages/en/`. Imports use `@/lib/hooks/<domain>`.
- The implementer skips S11 and reports it as not done.

## Steps
### S1 Shared contracts
- Package: server (and the client copy)
- Covers: AC-3, AC-7, AC-11, AC-16, AC-22
- Files:
  - create `server/src/vendor/shared/contracts/project-context.ts` and an identical `client/src/vendor/shared/contracts/project-context.ts`:
    - `ContextDocument` {path, type, size, tokens, used_by_agents}
    - `ContextDocumentList` {search_roots, documents}
    - `ContextDocumentContent` = `ContextDocument` + content
    - `ContextDocumentStatus` enum `ok | missing | too_large`
    - `AttachedDocument` {path, type nullable, tokens, status}
    - `InheritedDocument` = `AttachedDocument` + `skills: {id, name}[]`
    - `SkillContext` {documents}; `AgentContext` {documents, inherited}
    - `SetContextInput` {repo_id uuid, paths non-empty strings}
  - modify `server/src/vendor/shared/index.ts` (`:26`) and `client/src/vendor/shared/index.ts` (same export list) — export the file
- Skills: onion-architecture, zod
- Rules to honour: export schema and inferred type; enum for fixed values; no `any`
- Tests: none — covered by S5
- Acceptance: both packages typecheck; the two files are identical
- Depends on: —

### S2 Attachment tables
- Package: server
- Covers: AC-16, AC-17, AC-30
- Files:
  - modify `server/src/db/schema/context.ts` (`:120`) — add `agent_context` (agent_id, repo_id, `paths text[] NOT NULL`, updated_at timestamptz) with PK (agent_id, repo_id); `skill_context` the same with skill_id. All FKs `ON DELETE CASCADE`; index `repo_id` on both
  - modify `server/src/db/schema.ts` (`:36`, `:72`) — import and register both
  - create the next migration (0016) with `pnpm db:generate`
- Skills: onion-architecture, drizzle-orm-patterns, postgresql-table-design
- Rules to honour: index FK columns the PK does not lead with; never hand-edit generated SQL
- Tests: add `server/test/project-context.it.test.ts` — deleting an agent, a skill and a repository removes their rows (AC-30)
- Acceptance: the migration only creates two tables and their indexes and keys
- Depends on: —

### S3 Refresh: real default branch and workspace check
- Package: server
- Covers: AC-8, AC-29
- Files:
  - modify `server/src/vendor/shared/adapters.ts` (`:229`) and `client/src/vendor/shared/adapters.ts` (`:194`) — add `defaultBranch(repo): Promise<string | null>` to `GitClient`
  - modify `server/src/adapters/git/simple-git.ts` (`:77`) — implement it with `ls-remote --symref origin HEAD`, null when no symref is returned. In `sync`, fetch `+refs/heads/<branch>:refs/remotes/origin/<branch>`, because a shallow clone tracks only its original branch
  - modify `server/src/adapters/mocks.ts` (`:259`, `:285`) — option `defaultBranch`, default null
  - modify `server/src/modules/repo-intel/service.ts` (`:143-152`) — inside the existing `try`, sync to `git.defaultBranch(ref) ?? repo.defaultBranch`; add `requireRepo(workspaceId, repoId)` throwing `NotFoundError`
  - modify `server/src/modules/repo-intel/repository.ts` (`:137`) — workspace-scoped existence query
  - modify `server/src/modules/repo-intel/routes.ts` (`:35-47`) — both handlers call `service.requireRepo` first
- Skills: onion-architecture, fastify-best-practices, drizzle-orm-patterns
- Rules to honour: no new `container.*` port calls in the route
- Tests:
  - add `server/test/git-sync.test.ts` — temp origin with default branch `develop`: `defaultBranch` returns `develop`, and `sync` moves the clone to its newest commit; origin's default changed after a shallow clone: `sync` still works (AC-8)
  - update `server/test/repo-intel-resync.test.ts` — the remote default wins; null falls back to the stored branch (AC-8)
  - in `server/test/project-context.it.test.ts` — both routes return 404 for a repository of a second workspace and for an unknown id (AC-29)
- Acceptance: existing resync tests pass
- Depends on: —

### S4 Finding and reading documents
- Package: server
- Covers: AC-1, AC-2, AC-3, AC-4, AC-14, AC-24, AC-26, AC-27
- Files:
  - modify `server/src/platform/config.ts` (`:31`, `:46`, `:69`) — `DEVDIGEST_CONTEXT_ROOTS`, comma-separated folder names → `contextRoots: string[]`; empty means `specs, docs, insights`; a name containing a slash fails at startup
  - modify `server/.env.example` (`:28`) and `server/README.md` (`:103`) — document it
  - create `server/src/adapters/clone-files/markdown.ts` — `CloneMarkdownFiles(clonePathFor, excludedDirs)`. `list(repo)` returns `{path, size, mtimeMs}[]` for `.md` files with posix paths, skipping symlinks and excluded folders; null when the clone folder is unreadable. `read(repo, path)` returns null unless `realpath(file)` equals `realpath(root)` joined with the path
  - create `server/src/modules/project-context/domain.ts` — pure functions: `documentType(path, roots)` (nearest folder or null), attachment status by limit, `rejectedPaths(next, saved, documents, limit)`, `mergeInherited` (one entry per path, skills in link order), `countAgentsByPath` (each agent once per path)
  - create `server/src/modules/project-context/constants.ts` — `MAX_DOCUMENT_BYTES = 102_400`
- Skills: onion-architecture, fastify-best-practices, zod
- Rules to honour: adapters import no modules; `domain.ts` takes the limit as a parameter
- Tests:
  - add `server/test/clone-markdown-files.test.ts` — temp folder with nested roots, every excluded folder of AC-2, `.devdigest/specs/`, a real file symlink and a real folder symlink; `read` of `../x` and of a symlink returns null (AC-1, AC-2, AC-14)
  - add `server/test/project-context-domain.test.ts` — `docs/specs/api.md` → `specs`; exactly 102,400 bytes is allowed, one more is rejected; an already saved missing or large path is accepted (AC-4, AC-24, AC-26, AC-27)
  - add `server/test/config-context-roots.test.ts` — default, custom, empty, invalid (AC-3)
- Acceptance: `pnpm -s lint:arch:imports` passes
- Depends on: S1

### S5 Project Context API
- Package: server
- Covers: AC-1, AC-3, AC-7, AC-11, AC-12, AC-14, AC-16, AC-17, AC-20, AC-22, AC-24, AC-29
- Files:
  - create `server/src/modules/project-context/ports.ts` — repository, files and token-counter ports; re-export domain types
  - create `server/src/modules/project-context/repository.ts` — workspace-scoped repo, agent and skill lookups; read and upsert paths; inherited paths ordered by `agent_skills.order` where both `agent_skills.enabled` and `skills.enabled` are true; own and inherited paths per agent for a repository
  - create `server/src/modules/project-context/service.ts` — list, document, get/set for agent and skill. Not cloned or unreadable clone → `ConflictError` with `details.reason = 'not_cloned'` (409). Duplicate or rejected paths → `ValidationError` before any write. Token cache as in recommendation 5, documents read one after another. A missing document has 0 tokens
  - create `server/src/modules/project-context/routes.ts` — the six routes of the spec's Contracts section with zod params, query, body and response schemas. `inherited` lists every inherited document, including those also attached to the agent
  - modify `server/src/platform/container.ts` (`:98`, `:170`) — `projectContextService` getter; inject `EXCLUDED_DIRS` from `modules/repo-intel/constants.ts`, `config.contextRoots` and the tokenizer closure (as at `:162`)
  - modify `server/src/modules/index.ts` (`:14`, `:42`) — register
  - modify `server/README.md` (`:79`) — add the module to the API map
- Skills: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod
- Rules to honour: repositories return domain types; constructor injection; every route uses `getContext`
- Tests:
  - add `server/test/project-context-service.test.ts` (fake ports) — unchanged file counted once, changed mtime recounted, large file never read (AC-7); not cloned → 409 (AC-12); rejected save writes nothing (AC-24)
  - extend `server/test/project-context.it.test.ts` (real clone folder through `DEVDIGEST_CLONE_DIR`) — list and custom roots (AC-1, AC-3); saved order returned, repositories separate (AC-16, AC-17); disabled skill or disabled link not inherited (AC-20, AC-22); `used_by_agents` counts an agent once when both it and its skill attach the document (AC-7); traversal and unlisted path 404 without content (AC-14); 422 leaves the list unchanged (AC-24); foreign repo, agent and skill 404 on every route (AC-29)
- Acceptance: the six routes answer as the spec's contracts say
- Depends on: S1, S2, S4

### S6 Client hooks
- Package: client
- Covers: AC-9, AC-10, AC-16, AC-28
- Files:
  - create `client/src/lib/hooks/project-context.ts` — `contextKeys` (all under `"context"`), `useContextDocuments`, `useContextDocument`, `useAgentContext`, `useSkillContext`, `useSaveAgentContext`, `useSaveSkillContext`, `isRepoNotCloned(error)`. URL-encode `path`. Save hooks use a mutation `scope.id` per owner and repository so saves run in order; `onSuccess` writes the response to the cache and invalidates the document queries, and for skills also the agent contexts
  - create `client/src/lib/hooks/repo-resync.ts` — `useRepoResync(repoId, onFinished)`, `RESYNC_TIMEOUT_MS`, `isNewerThan`, moved from the blast card; also returns `isReady` (index state loaded)
  - modify `useBlastResync.ts` (`:12-42`), `constants.ts` (`:3`), `helpers.ts` (`:83`) and the import in `BlastRadiusCard.test.tsx` (`:7`) under `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastRadiusCard/` — delegate to the shared hook
  - modify `client/src/lib/hooks/agents.ts` (`:76`, `:111`) and `client/src/lib/hooks/skills.ts` (`:67`, `:80`) — invalidate `contextKeys.all`
  - modify `client/src/lib/hooks/core.ts` (`:18-19`, `:122-137`) and `client/src/lib/types.ts` (`:30-31`) — remove the two unused context hooks and their type imports
- Skills: frontend-ui-architecture, react-best-practices
- Rules to honour: promote on the second consumer; query keys sit with their queries
- Tests: add `client/src/lib/hooks/project-context.test.tsx` — two quick saves are sent one after the other (AC-16); a failed save keeps the cached list (AC-28)
- Acceptance: the blast card tests pass with only the import changed
- Depends on: S1

### S7 Shared document pieces and strings
- Package: client
- Covers: AC-6, AC-13, AC-15, AC-17
- Files:
  - create in `client/src/components/context-document/`: `DocumentTypeBadge.tsx`, `DocumentPath.tsx` (bright name, muted folder), `DocumentContent.tsx` (kit `Markdown`), `helpers.ts` (split path, badge tint)
  - create `client/src/lib/move-item.ts` — `moveItem`, moved from `helpers.ts` (`:3`) in `client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/`; update `SkillsTab.tsx` (`:10`) and `helpers.test.ts` there
  - modify `client/messages/en/context.json` (`:1-24`) — replace the unused keys with every string S8 and S9 need
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: one component per file; no aggregating barrel
- Design: `1-agent-context-tab.png`, "Shared pieces" in the pack's `README.md`
- Tests: add `client/src/components/context-document/DocumentContent.test.tsx` — `<script>`, `<img onerror>` and a `javascript:` link create no script element, handler or such href (AC-13)
- Acceptance: type is shown as text, not only by colour
- Depends on: —

### S8 Project Context page
- Package: client
- Covers: AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12
- Files:
  - create `client/src/app/repos/[repoId]/context/page.tsx` — thin, modelled on `client/src/app/repos/[repoId]/conventions/page.tsx:11`
  - create `client/src/app/repos/[repoId]/context/_components/ProjectContextView/` — view, styles, index, `_components/DocumentList/`, `_components/DocumentPane/`
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: derive the selection (chosen path, else first document); early returns for loading, error, not cloned, empty; `aria-label` on the refresh button; `aria-live="polite"` for refresh status
- Behaviour: refresh is disabled until `isReady`; finish invalidates `contextKeys.all`; timeout and `unavailable` show "did not complete" above the unchanged list. Not cloned shows no refresh, because resync does nothing without a clone, only "Check again", which refetches
- Design: `4-project-context-page.png`, `5-project-context-empty.png`; no add, upload, edit or coverage elements
- Tests: add `ProjectContextView.test.tsx` beside the view — count, path and type (AC-6); select → text, tokens, agents (AC-7); refresh posts, then the list changes (AC-8, AC-9); 120 s → message and old list (AC-10); custom roots named in the empty state (AC-11); 409 → sync first (AC-12)
- Acceptance: `/repos/<id>/context` renders each state
- Depends on: S6, S7

### S9 Context documents panel
- Package: client
- Covers: AC-15, AC-16, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22, AC-23, AC-25, AC-26, AC-27, AC-28, AC-31
- Files:
  - create `client/src/components/context-documents/` — `ContextDocumentsPanel.tsx`, `index.ts`, `styles.ts`, `helpers.ts` (rows, filter, toggle, total, size limit, warning threshold), `_components/DocumentRow/`, `_components/InheritedRow/`, `_components/DocumentPreviewDrawer/`
- Skills: frontend-ui-architecture, react-best-practices
- Rules to honour: derive rows, do not sync them with effects; key by path; at most 5–7 props per component
- Behaviour:
  - shown paths = `draft ?? saved`. A change sets `draft` and saves the full list; that call's `onSettled` clears `draft`, which returns to the last saved state on failure
  - a checked document goes to the end of the attached ones. Drag and arrow keys are off while filtering; focus stays on the moved handle
  - inherited rows hide paths the agent attaches itself. Rows "missing" have no Preview; "missing" and "too large" have a Remove button
  - the drawer closes on Escape and shows "Attached", "Not attached" or "Inherited from <skill>" as static text (Assumption)
- Design: `1-agent-context-tab.png`, `2-agent-context-preview-drawer.png`, `3-skill-context-tab.png`; the footer note is the AC-31 notice, and the hint must not claim that runs use the documents
- Tests:
  - add `helpers.test.ts` beside the panel — order (AC-15), filter (AC-18), totals without duplicates, missing or too large (AC-20, AC-21), 20,000 no warning and 20,001 warning (AC-25)
  - add `ContextDocumentsPanel.test.tsx` — check, uncheck, drag and ArrowDown send the full list (AC-16, AC-17); preview (AC-19); inherited read-only row (AC-22); disabled checkbox with reason (AC-23); remove rows (AC-26, AC-27); failed save restores (AC-28); notice (AC-31)
- Acceptance: every checkbox, handle and preview button has an accessible name containing the path
- Depends on: S6, S7

### S10 Context tabs
- Package: client
- Covers: AC-15, AC-16, AC-21, AC-22, AC-31
- Files:
  - create `_components/ContextTab/` in `client/src/app/agents/[id]/_components/AgentEditor/` and in `client/src/app/skills/[id]/_components/SkillEditor/` — read `useActiveRepo().activeRepo`, call the hooks, render the panel keyed by owner and repository; without a repository show a "select a repository" text
  - modify `client/src/app/agents/[id]/_components/AgentEditor/constants.ts` (`:13`) and `AgentEditor.tsx` (`:23`) — tab after Skills
  - modify `client/src/app/skills/[id]/_components/SkillEditor/constants.ts` (`:8`, `:12`), `SkillEditor.tsx` (`:31`) and `SkillEditor.test.tsx` (`:27`, now five tabs) — tab after Config
  - modify `client/messages/en/agents.json` (`:48`) and `client/messages/en/skills.json` (`:33`) — tab label, title, hint
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library
- Rules to honour: no imports between the two routes
- Design: `1-agent-context-tab.png`, `3-skill-context-tab.png` (icon-only preview in the skill tab)
- Tests: add `ContextTab.test.tsx` in both folders, mocking `@/lib/repo-context` — loads and saves for the selected repository (AC-15, AC-16); another repository shows its own list; the skill tab shows a total and no inherited rows (AC-21)
- Acceptance: `?tab=context` opens in both editors
- Depends on: S9

### S11 Sidebar item — not for the implementer
- Package: client
- Covers: AC-5
- Files:
  - modify `client/src/vendor/ui/nav.ts` (`:25`) — add after the `pulls` item:
    ```ts
          { key: "context", label: "Project Context", icon: "Folder", href: "/repos/:repoId/context" },
    ```
- Skills: frontend-ui-architecture
- Rules to honour: the write guard blocks this folder for every agent profile; the main session or the user makes the edit (open question 2). No shortcut: the spec asks for none
- Tests: add `client/src/components/app-shell/nav-context.test.tsx` — the WORKSPACE group has the item, and `resolveHref` gives `/repos/r1/context` (AC-5)
- Acceptance: the item opens the page and is highlighted there
- Depends on: S8

## Parallel groups
- Wave 1: B1 (S1, S2, S3) — changes both `vendor/shared` copies and the schema, so it runs alone.
- Wave 2: B2 (S4, S5) — changes `container.ts` and `modules/index.ts`, so it runs alone.
- Wave 3: B3 (S6, S7) — B4 and B5 import its hooks, components and strings.
- Wave 4: B4 (S8), B5 (S9, S10) — no shared files; S11 needs the page.
- Wave 5: S11 — one line by the main session or the user, before `test-writer`.

## Contract & cross-package changes
- New `contracts/project-context.ts` and `GitClient.defaultBranch` in both `vendor/shared` copies.
- Six new routes ↔ `client/src/lib/hooks/project-context.ts`.
- `resync` and `index-state` return 404 for a foreign or unknown repository; not-cloned is 409 on the new routes.
- `reviewer-core`: none.

## Verification commands
1. `./scripts/verify.sh full server client`
2. `server`: create the database `devdigest_lab_5_2` with `CREATE EXTENSION vector`, then `DATABASE_URL=postgres://devdigest:devdigest@localhost:5432/devdigest_lab_5_2 pnpm db:migrate`. Start the API with the same `DATABASE_URL` to look at the UI.
3. `client`: `pnpm build` with `next dev` stopped — catches runtime imports from `@devdigest/shared`.

## Risks
- A full index has a 110 s budget, so a slow refresh can finish just after the 120 s message — the list is then current on the next load or refresh.
- Another index job finishing during a refresh also moves `updatedAt` and can end the wait early — the next refresh corrects it.
- The first list of a large repository counts every document on the request thread — sequential reads and the cache limit it. Tokenizer speed was not measured.
- Remote images in a document are still requested by the browser — outside AC-13.
- Two workspaces with the same `owner/name` share one clone folder — existing behaviour, unchanged.

## Open questions
1. Execution mode: single-agent or multi-agent? — suggested default: multi-agent — answered: multi-agent
2. Who adds the S11 line to `client/src/vendor/ui/nav.ts`? — suggested default: the main session, once the user agrees — answered: the main session adds this one entry; the user allowed it
3. Does a disabled agent count in "Used by N agents" (AC-7)? — suggested default: yes, as the AC is written — answered: yes

## Decisions after the reviews
Decided by the user on 2026-12-22; where they differ from a step above, they win.
1. S3: `RepoIntelService` has one workspace-scoped use case per endpoint, `getWorkspaceIndexState` and `requestResync`, which run the check themselves; `requireRepo` is private and the resync enqueue is in the service. This replaces "both handlers call `service.requireRepo` first".
2. S6: `useRepoResync` reads index-state again before the POST. The status mock in `BlastRadiusCard.test.tsx` therefore needs `refetch`, so more than its import changes; its assertions stay the same.
3. S7: `DocumentContent` styles headings, lists and code blocks itself, because the kit `Markdown` does not.
4. S4, S5: the shared tokenizer counts special tokens as plain text and long unbroken runs in bounded pieces.
5. An inherited document keeps only its read-only row (AC-22), and the client keeps its copy of the 100 KB limit.
6. The spec is at revision 2: the `{ search_roots, documents }` response and the 409 `not_cloned` are part of its Contracts.

## Not found
- A file-listing port, a clone-read guard, a list-valued environment variable, a token cache and a job-status route: none exist in `server/src`.
- Markdown escaping could not be run, because `node_modules` is not installed; the S7 test proves it.

