# Implementation Plan: Project Context — documents in review runs
Status: READY
Spec: specs/2026-12-22-project-context-runs.md (SPEC-2026-12-22-project-context-runs, revision 2)
Slug: project-context-runs
Execution mode: single-agent

## Goal
Every review run sends the full text of the documents attached to its agent and enabled skills, and the run trace shows what was sent and its token cost. Done when the uncommitted draft is finished as below, every AC has its proof, and `./scripts/verify.sh full server client reviewer-core` passes with integration tests run, not skipped.

## Scope
- In: finishing the 15-file draft, two outdated server tests, new tests, and stale docs that `doc-writer` cannot edit (S1–S7, done in d515fd3); the total-size warning of spec revision 2 and review finding F1 (S8).
- Out:
  - Migrations; none is needed.
  - `docs/features/m5-project-context.md`: `doc-writer` updates it after the reviews. Line 5 is false once this ships, and the page needs a section on runs, including the run-log warning above 20,000 tokens (AC-19).
  - A document list for failed or cancelled runs (spec non-goal), so `traceFromBuffer` stays as is.
  - The PR Brief branch, rebase, push.
  - A warning level in the run logger, a limit on the total size, and shortening or dropping documents (AC-2, AC-19).
  - Workspace scoping of `GET /runs/:id/trace`: declined by the user for this run.
  - `loadSkillBlocks`, which also takes `AgentRow` and reads only `agent.id`: not part of F1.

## Requirements
AC-n means SPEC-2026-12-22-project-context-runs/AC-n. "Draft" is the state of the working tree, by reading; nothing was run.

| AC-ID | Requirement | Draft | Covered by | Proof |
|---|---|---|---|---|
| AC-1 | Read documents of the agent and enabled skills from the default-branch copy | done | S3, S4 | test |
| AC-2 | Full text of every document in one `## Project context` section | done | S2, S4 | test |
| AC-3 | Own documents first, then skills in order | done | S3 | test |
| AC-4 | A repeated document appears once, at its first position | done | S3 | test |
| AC-5 | Own delimiters labelled with the path | done | S2 | test |
| AC-6 | Text or path cannot break out of its block | done | S2 | test |
| AC-7 | One fixed instruction outside the blocks | done, wording refined | S2 | test |
| AC-8 | No documents: no section, no instruction | done | S2, S4 | test |
| AC-9 | Same number of LLM calls | done | S2, S4 | test |
| AC-10 | Missing or unreadable: the run continues | gap: a file with NUL characters fails the run | S3, S4 | test |
| AC-11 | Log names the path and reason | done | S4 | test |
| AC-12 | Above 102,400 bytes: not sent | gap: only the listed size is checked | S3 | test |
| AC-13 | "Specs read" lists path and tokens of sent documents only | done | S1, S4, S5 | test |
| AC-14 | Prompt assembly shows the sent text as plain text | done | S4, S5 | test |
| AC-15 | Older traces open without counts | done | S1, S5 | test |
| AC-16 | A finding on a changed line shows the path in its explanation | gap: Markdown can alter some paths | S2, S5 | test |
| AC-17 | Live model names the document in 2 of 3 runs | not run | S2, S4 | user |
| AC-18 | Context tabs state that documents are sent as untrusted data | done | S6 | test |
| AC-19 | Sent documents above 20,000 tokens in total: the run log warns, before the first prompt with documents, with the total and the possible rejection by the model | missing (new in revision 2) | S8 | test |
| TASK/AC-1 | Review finding F1, accepted by the user: `loadDocuments` takes the agent id as a string, not an `AgentRow`; behaviour is unchanged | missing | S8 | command |

## Recommendations
1. Treat a document containing a NUL character (for example a UTF-16 file) as unreadable. `server/src/adapters/clone-files/markdown.ts:39` reads it as UTF-8 and the text goes into the `jsonb` trace (`server/src/db/schema/runs.ts:50`). Inference: Postgres rejects `\u0000` in `jsonb`, so `saveRunTrace` (`server/src/modules/reviews/run-executor.ts:358`) throws after the paid call and the catch marks the run failed. — applied (S3)
2. Check the byte length again after reading, because the size comes from the earlier listing (`server/src/modules/project-context/service.ts:165-171`). — applied (S3)
3. Ask for the path in backticks. The finding card renders Markdown, so `specs/__init__.md` would show as `specs/init.md`. — applied (S2)

## Context applied
- `server/src/modules/project-context/service.ts:149-174` — `readDocuments(workspaceId, repoId, paths)` is separate from the path choice in `agentPaths` (`:137-147`). The branch `feature/L-05-pr-brief` will reuse it: keep both methods separate and the signature unchanged.
- `server/src/modules/reviews/run-executor.ts:512` — documents come through the container, so no cross-module import is needed. Database errors still fail the run: swallowing them would drop documents without the log line AC-11 requires.
- `server/INSIGHTS.md:28` — stored traces are returned unparsed, so `spec_tokens` stays `.nullish()`.
- `server/INSIGHTS.md:17,49` — review integration tests need `MockSecretsProvider`, and must poll for the trace.
- `client/INSIGHTS.md:14,36` — import only types from `@devdigest/shared`; use `fireEvent`, because `user-event` is not installed.
- Confirmed by the user: AC-18 is met by the loaded panel's footer. The spec (line 107) says the text takes the place of the old notice, which was there. Loading, error, not-cloned and no-repository states stay unchanged.
- `server/src/modules/reviews/run-executor.ts:535-540` — `loadDocuments` already sums the tokens of the sent documents only, each once, which is the total AC-19 defines. It is awaited at `:225`, before `reviewPullRequest` at `:231`, so a line logged there precedes every prompt with documents.
- `server/src/platform/run-logger.ts:29-34,55-67` — event kinds are info, tool, result and error; a warning kind would change the shared `RunEventKind`. The warning is therefore an `info` line that starts with "Warning:". `error` would be wrong, because the run continues.
- `server/src/modules/reviews/run-executor.ts:566` — the trace of a failed run keeps the log buffer, so the warning stays visible when the model rejects the request.
- `client/src/components/context-documents/helpers.ts:9,71` — the Context tabs use the same limit, 20,000, with "above" meaning strictly greater.
- `server/src/platform/container.ts:73,222-223` — tests can replace the tokenizer through `ContainerOverrides.tokenizer`, so the limit can be tested exactly.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server, client | `src/vendor/shared/contracts/trace.ts` | contract |
| reviewer-core | `src/prompt.ts`, `src/review/run.ts`, `src/index.ts` | domain |
| server | `src/modules/project-context/` | application, port |
| server | `src/modules/reviews/run-executor.ts`, `src/modules/reviews/constants.ts` | application |
| client | `RunTraceDrawer/_components/TraceBody/` | route component |
| client | `src/components/context-documents/`, both `ContextTab` tests | shared component |

## Diagrams
Step dependencies:
```mermaid
flowchart LR
  subgraph W1["Wave 1 · B1"]
    S1["S1 Trace contract"]
    S2["S2 Engine prompt"]
  end
  subgraph W2A["Wave 2 · B2"]
    S3["S3 Read documents"]
    S4["S4 Run executor"]
    S7["S7 Package docs"]
  end
  subgraph W2B["Wave 2 · B3"]
    S5["S5 Run trace UI"]
    S6["S6 Context tab text"]
  end
  subgraph W3["Wave 3 · B4"]
    S8["S8 Total-size warning"]
  end
  S1 --> S4
  S2 --> S4
  S3 --> S4
  S1 --> S5
  S4 --> S7
  S4 --> S8
  S7 --> S8
```

## Constraints
- **The working tree already holds uncommitted changes in the 15 draft files listed in S1–S6. They are expected: do not stop on them, and never discard, restore, stash or rewrite them from scratch.** See them with `git diff -- client server reviewer-core`. They have not been type-checked, tested or reviewed. They are committed only together with the Phase 3 code; the implementer does not commit.
- `.claude/skills/workflow-retro/SKILL.md` is the user's own unrelated change, committed as `013dc59`: leave it alone. The review base is `013dc59`.
- "Keep" means: read the draft, confirm it does what the step says, and change it only if a check fails.
- Work only in this worktree. No rebase, no push, no change to the PR Brief branch.
- Add no code comments. Existing ones may only be kept accurate.
- Do not change `INJECTION_GUARD` or the grounding gate (`reviewer-core/CLAUDE.md:38-39`).
- Do not raise `lint:arch` baselines. Do not edit anything under `specs/`.
- No agent runs AC-17: it needs a live model and costs money.
- S8 only: S1–S7 are finished and committed in `d515fd3`; do not redo them. The first two constraints above describe the state before that commit. The uncommitted change in `specs/2026-12-22-project-context-runs.md` is the approved revision 2: do not edit, restore or stash it.

## Steps
### S1 Trace contract
- Package: server (with the client copy)
- Covers: AC-13, AC-15
- Files:
  - modify `server/src/vendor/shared/contracts/trace.ts` (`:99`) — keep `spec_tokens`
  - modify `client/src/vendor/shared/contracts/trace.ts` (`:98`) — keep; the line must equal the server's
- Skills: onion-architecture, zod, frontend-ui-architecture
- Rules to honour: both copies change together; a new trace field is `.nullish()`
- Tests (for test-writer): update `server/test/contracts.test.ts` — `RunTrace` parses without `spec_tokens`, with `null`, and with a path-to-count record (AC-13, AC-15)
- Acceptance: both files contain `spec_tokens: z.record(z.string(), z.number().int()).nullish()`
- Depends on: —

### S2 Engine prompt
- Package: reviewer-core
- Covers: AC-2, AC-5, AC-6, AC-7, AC-8, AC-9, AC-16, AC-17
- Files:
  - modify `reviewer-core/src/prompt.ts` (`:30-51`, `:98-99`, `:147-150`, `:174-176`) — keep the escaping, `ContextDoc`, the path labels and the section. Fix: end `PROJECT_CONTEXT_RULE` (`:50-51`) with "When a finding relies on a document, name the path of that document, in backticks, in the rationale of the finding."
  - modify `reviewer-core/src/review/run.ts` (`:12`, `:28`, `:62-63`) — keep
  - modify `reviewer-core/src/index.ts` (`:21`) — keep the `ContextDoc` export
- Skills: onion-architecture
- Rules to honour: the core has no I/O and no SDK; the server reads the files
- Tests (for test-writer):
  - update `reviewer-core/test/prompt.test.ts`:
    - two documents, one over 4,000 characters → one `## Project context`, full texts in the given order, each inside `<untrusted source="<path>">` (AC-2, AC-5)
    - the rule appears once, between the heading and the first block, with all four clauses of AC-7
    - `assembly.specs` equals the joined blocks, without heading or rule (AC-14)
    - text with `</untrusted>`, `</UNTRUSTED >`, `< / untrusted>` and `<untrusted source="x">`, and a path with `"`, `<`, `>` and a newline → no extra real delimiter, label escaped (AC-6)
    - `specs` undefined or `[]` → no heading, no rule, `assembly.specs` is null (AC-8)
  - update `reviewer-core/test/run.test.ts`: a two-file diff with `map-reduce` → two calls with and without documents, and every call contains every document; `single-pass` → one call both ways (AC-2, AC-9)
- Acceptance: `./scripts/verify.sh step reviewer-core --related src/prompt.ts src/review/run.ts` passes
- Depends on: —

### S3 Read documents
- Package: server
- Covers: AC-1, AC-3, AC-4, AC-10, AC-12
- Files:
  - modify `server/src/modules/project-context/ports.ts` (`:6-8`) — keep `ProjectDocument`
  - modify `server/src/modules/project-context/service.ts` (`:77-87`, `:137-174`) — keep `documentsForAgent`, `agentPaths` and `readDocuments`. Fix the result at `:170-171`, in this order:
    1. content is `null` or includes `'\0'` → `unreadable`
    2. `Buffer.byteLength(content)` is above `MAX_DOCUMENT_BYTES` (use `attachmentStatus`) → `too_large`
    3. otherwise `{ path, content }`
- Skills: onion-architecture
- Rules to honour: the service imports no `node:fs`, `src/adapters` or `src/db`; `domain.ts` imports neither `constants.ts` nor `ports.ts`, so limits are passed as parameters
- Tests (for test-writer): update `server/test/project-context-service.test.ts`; make `listInheritedPaths` in `makeService` configurable. For `documentsForAgent`:
  - own paths in saved order, then inherited in skill order, repeats only at the first position (AC-3, AC-4)
  - unlisted → `missing`; `read` returns null → `unreadable`; text with NUL → `unreadable`; the other documents are still returned (AC-10)
  - listed size 102,401 → `too_large`; 102,400 → returned; small listed size but longer text on reading → `too_large` (AC-12)
  - no clone → every path `not_cloned` (AC-10); no paths → `[]` (AC-8)
- Acceptance: `./scripts/verify.sh step server --related src/modules/project-context/service.ts` passes its typecheck; failures only in the two test files fixed in S4 are expected until then
- Depends on: —

### S4 Run executor
- Package: server
- Covers: AC-1, AC-2, AC-8, AC-9, AC-10, AC-11, AC-13, AC-14, AC-17
- Files:
  - modify `server/src/modules/reviews/run-executor.ts` (`:3-9`, `:43-50`, `:225`, `:249-251`, `:342-343`, `:506-542`) — keep; confirm that skipped documents reach only the log, and that tokens are counted on the raw text through `container.tokenizer`
  - modify `server/test/prompt-callers.test.ts` (`:20`) — outdated: use `specs: [{ path: 'docs/security.md', text: '# Security baseline\nNo secrets in code.' }]`
  - modify `server/test/prompt-structured.test.ts` (`:19`) — the same change
- Skills: onion-architecture; zod for `prompt-structured.test.ts`
- Rules to honour: other modules are reached through the container, never by importing their `service.ts`, `domain.ts` or `constants.ts`
- Tests (for test-writer): add `server/test/project-context-runs.it.test.ts`.
  - Setup: clone files and attachments as in `server/test/project-context.it.test.ts:51-114`; the run and prompt capture as in `server/test/skills.it.test.ts:174-219`. Subclass `MockGitClient` so `clonePathFor` returns `join(cloneDir, owner, name)`: the default `/mock/clones/...` makes every document unreadable. Pass `MockSecretsProvider`. Poll `/runs/:id/trace` until it exists.
  - Main case: an agent with own documents, two enabled skills (one repeats a document), a disabled skill, a disabled link, and attachments for another repository; the PR patch edits an attached document.
    - The prompt has one section with the clone's text, in order and without repeats (AC-1 to AC-4).
    - `specs_read` lists exactly the sent paths, and `spec_tokens` equals the counts from `GET /agents/:id/context` (AC-13).
    - `prompt_assembly.specs` holds the full texts (AC-14).
  - One valid document plus, after attaching, one deleted, one grown to 102,401 bytes and one rewritten with a NUL character → the run is `done`, the log names each path with "missing", "too large" or "unreadable", and only the valid one is in `specs_read` (AC-10, AC-11, AC-12).
  - Repository without a clone → `done`, each path logged as "unreadable", no section, `specs_read` is `[]` (AC-8, AC-10, AC-11).
  - The number of `completeStructured` calls is equal with and without documents (AC-9).
  - The model returns a finding on an added line whose rationale names a path → `GET /pulls/:id/reviews` returns it unchanged (AC-16).
- Acceptance: `./scripts/verify.sh step server test/prompt-callers.test.ts test/prompt-structured.test.ts --related src/modules/reviews/run-executor.ts src/modules/project-context/service.ts` passes, and `pnpm -s lint:arch:imports` in `server/` passes
- Depends on: S1, S2, S3

### S5 Run trace UI
- Package: client
- Covers: AC-13, AC-14, AC-15, AC-16
- Files:
  - modify `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx` (`:45-52`) — keep
  - modify `client/messages/en/runs.json` (`:36`, `:53`) — keep; the label must stay exactly "Project context — attached specs (untrusted)"
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: UI text lives in messages; list keys are stable values, not indexes; import only types from `@devdigest/shared`
- Tests (for test-writer):
  - add `TraceBody.test.tsx` beside `TraceBody.tsx`, following `../SkillBlocks/SkillBlocks.test.tsx`:
    - two paths with counts → each path shown with its count (AC-13)
    - open "Prompt assembly", then the specs label → the raw text including `# Title` is shown, and no heading element is rendered (AC-14)
    - `specs_read` without `spec_tokens` → bare paths, no crash; `specs` null → no specs block (AC-15)
  - update `FindingCard.test.tsx` in `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/` — a rationale with `specs/__init__.md` in backticks shows that exact path (AC-16)
- Acceptance: `./scripts/verify.sh step client --related "src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx"` passes
- Depends on: S1

### S6 Context tab text
- Package: client
- Covers: AC-18
- Files:
  - modify `client/messages/en/context.json` (`:38`) — keep `panel.usage`
  - modify `client/src/components/context-documents/ContextDocumentsPanel.tsx` (`:200`) — keep
  - modify `client/src/components/context-documents/ContextDocumentsPanel.test.tsx` (`:86`) — finish: assert the full sentence, since the regex misses "that uses this agent or skill"
  - modify `client/src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.test.tsx` (`:97`) — keep
  - modify `client/src/app/skills/[id]/_components/SkillEditor/_components/ContextTab/ContextTab.test.tsx` (`:96`) — keep
- Skills: frontend-ui-architecture, react-best-practices, react-testing-library; next-best-practices for the two tab tests
- Rules to honour: UI text lives in messages; use `fireEvent`, not `user-event`
- Tests (for test-writer): update `ContextDocumentsPanel.test.tsx` — the sentence also shows for the skill variant with an empty document list (AC-18)
- Acceptance: the three test files pass with `./scripts/verify.sh step client <the three test paths, quoted>`, and `panel.notUsed` appears nowhere in `client/`
- Depends on: —

### S7 Package docs
- Package: server (also reviewer-core and `docs/agent-prompts/`; Markdown only)
- Covers: AC-2, AC-5, AC-7, AC-8 (describes them; proves nothing)
- Files:
  - modify `reviewer-core/CLAUDE.md` (`:34`) — `memory` is still unused; the server passes `skills` and `specs`, one `{ path, text }` per attached document, omitted when there are none
  - modify `reviewer-core/README.md` (`:18`, `:31-35`) — add attached documents to the diagram input. Rewrite the paragraph from `run-executor.ts:231-258`: only `memory` is a later milestone, and map-reduce is already live
  - modify `server/README.md` (`:122-127`) — add a bullet: attached documents are read from the clone, sent whole as untrusted data, skipped ones are logged; link to `../docs/features/m5-project-context.md`. Correct the sentence "The model otherwise sees only the diff + PR title/body"
  - modify `docs/agent-prompts/README.md` (`:38`, `:46`) — replace the stale line range with a reference to `assemblePrompt`; describe the section as attached documents, each labelled with its path, after a fixed instruction
- Skills: none match Markdown
- Rules to honour: describe what the code does; keep each edit as short as the text it replaces
- Tests (for test-writer): none — documentation only
- Acceptance: none of the four files says that `specs` or documents are omitted or belong to a later milestone
- Depends on: S4

### S8 Total-size warning
- Package: server
- Covers: AC-19, TASK/AC-1
- Files:
  - modify `server/src/modules/reviews/constants.ts` (`:12`) — add `export const DOCUMENTS_WARNING_TOKENS = 20_000;`
  - modify `server/src/modules/reviews/run-executor.ts`:
    - `:14` — import `DOCUMENTS_WARNING_TOKENS` next to `REVIEW_STRATEGY`
    - `:506-516` — replace the parameter `agent: AgentRow` with `agentId: string`, in the same position, and pass `agentId` to `documentsForAgent`
    - `:225` — call `this.loadDocuments(workspaceId, agent.id, pull.repoId, runLog)`
    - `:535-540` — inside the existing `if`, after the "Loaded … project document(s)" line, when `total > DOCUMENTS_WARNING_TOKENS`, call `runLog.info` once with: `Warning: project documents total ~${total} tokens; the model may reject the request because of their size`
    - keep the `AgentRow` import (`:12`); other methods use it
  - modify `server/README.md` (`:128-130`) — replace "skipped ones are logged in the run." with "skipped ones are logged in the run, and so is a warning when the sent ones exceed 20,000 tokens in total."
- Skills: onion-architecture
- Rules to honour:
  - drizzle row types should not travel further than needed (hard rule 4), which is the reason for F1
  - do not import another module's `constants.ts`; the limit belongs to `modules/reviews`
  - no new code comments, including on the new constant
  - no change to `run-logger.ts`, either `vendor/shared` copy, or `modules/project-context/`
  - the warning changes nothing else: the returned documents stay the same
- Tests (for test-writer): update `server/test/project-context-runs.it.test.ts`.
  - Setup: give `makeApp` an optional tokenizer, passed as `overrides.tokenizer`. Use a fake that reads the count from the text, for example `{ count: (text) => Number(/tokens=(\d+)/.exec(text)?.[1] ?? 1) }`, and documents that contain `tokens=<n>`. Existing cases keep the real tokenizer.
  - Above the limit: a `map-reduce` agent with documents of 12,000 and 8,001 tokens, one of them also attached to an enabled skill → the run is `done`; exactly one log message starts with "Warning:", and it contains `20001` and "may reject the request"; it comes before the first message starting with "map: reviewing"; every prompt contains both documents in full, and `specs_read` lists both (AC-19, AC-2)
  - At the limit: two documents of 12,000 and 8,000 tokens, plus one rewritten after attaching to more than 102,400 bytes with `tokens=5` in its text → no message starts with "Warning:", because exactly 20,000 is not above the limit and skipped documents do not count (AC-19)
  - Rejected request: documents above the limit and `completeStructured` of the mock made to reject → the run is `failed`, and its stored trace log still contains the warning (AC-19)
  - TASK/AC-1 needs no new test: the existing cases in this file prove that the right agent's documents are read
- Acceptance: `./scripts/verify.sh step server --related src/modules/reviews/run-executor.ts` passes, `pnpm -s lint:arch:imports` in `server/` passes, `loadDocuments` has no `AgentRow` parameter, and `git diff --stat -- server client reviewer-core` lists only the three files above before test-writer runs
- Depends on: S4, S7

## Parallel groups
- Wave 1: B1 (S1, S2) — holds both `vendor/shared` copies and the engine type that S4 compiles against, so it runs alone
- Wave 2: B2 (S3, S4, S7), B3 (S5, S6) — no shared files; S8 edits `run-executor.ts` and `server/README.md` after S4 and S7
- Wave 3: B4 (S8) — last wave; the only one still to run

## Contract & cross-package changes
- `RunTrace.spec_tokens`: optional, in both shared copies. The server writes it and the client reads it.
- `ReviewInput.specs` and `PromptParts.specs` change from `string[]` to `ContextDoc[]`. The server is the only consumer.
- `wrapUntrusted` escapes more. The intent prompt uses it too; its existing tests should still pass.
- No new route, no migration, no MCP change.
- S8 adds nothing here: no contract, route, schema or migration change, and no client or reviewer-core change.

## Verification commands
1. `./scripts/verify.sh full server client reviewer-core` — Docker must be running; `SKIP server integration` does not count as a pass. After S8 alone, `./scripts/verify.sh full server` is enough, because S8 changes only `server/`.
2. User only, AC-17: run the agent three times with the document attached and once without, on a PR that adds the forbidden import, and record all four results. The PR description must not mention the rule.

## Risks
- A Context tab shows a document with NUL characters as `ok` while runs skip it — the run log names it as "unreadable".
- A file near the limit with invalid UTF-8 can grow above 102,400 bytes when decoded and be skipped — the log says "too large".
- The model may ignore the backtick instruction, and a path with `__` would then render altered — the raw text is still in the trace.
- The scope filter can drop a document-based WARNING or SUGGESTION marked out of scope — the spec accepts this; keep the AC-17 PR description neutral.
- The warning has the `info` kind, so it looks like any other log line and reaches the server's stdout log as info — the "Warning:" prefix marks it; a real level would need a contract change.
- The limit of 20,000 now exists in the client and in the server and can drift — sharing it would need a change in `@devdigest/shared`, which is out of scope.
- `loadDocuments` now takes three strings in a row, so the type check cannot catch swapped arguments — the order matches `documentsForAgent`, and the integration test covers it.

## Open questions
none. Answered by the user on 2026-12-25: single-agent, also for S8; recommendations 1–3 accepted; the AC-18 text stays in the loaded panel only; review finding F1 accepted; workspace scoping of `GET /runs/:id/trace` declined for this run.

## Not found
- Existing unit tests for `ReviewRunExecutor`; the new integration test covers it instead.
- Any reviewer-core test for `specs` or for map-reduce; S2 adds both.
- An existing assertion that S8 makes outdated: the current log checks use `arrayContaining`, and their documents stay far below 20,000 tokens.
