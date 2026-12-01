# Development Plan: M3 Smart Diff (role-ordered Files changed tab with inline findings)
Status: READY
Slug: m3-smart-diff

## Goal
On the PR page, the "Files changed" tab groups files by role in the order core → tests → wiring → docs → boilerplate. Each group header shows the role label, a description, the file count, and a counter of files with findings. A file card with findings shows a red dot. Findings appear under the matching code line as compact FindingCards with Accept/Dismiss, and findings whose line is not in the patch go into an end-of-file block. An "Original order" toggle restores GitHub order. Classification is deterministic: one constants file on the server, no LLM call.

Done when acceptance criteria 1–18 hold (see Traceability), `GET /pulls/:id/smart-diff` passes `SmartDiff` validation, and every verification command is green.

## Scope
- **In:**
  - specs in both packages;
  - the `SmartDiffRole` enum in both vendor copies;
  - a new server module `modules/smart-diff/`;
  - `latestReviewIdsByPrAgent` moved to `modules/_shared/`;
  - container getter and module registration;
  - client hook `lib/hooks/smart-diff.ts`;
  - a findings API on `components/diff-viewer`;
  - an inline variant of FindingCard;
  - DiffTab groups, toolbar and comments toggle;
  - refresh after a run in `page.tsx`;
  - a sticky offset from PrDetailHeader;
  - i18n strings;
  - one e2e assertion.
- **Out:**
  - a producer for `pseudocode_summary`, and the "summary" chip / "What this does:" line;
  - split-suggestion UI (`proposed_splits` is always `[]`);
  - any LLM call;
  - changes to `client/src/vendor/ui/`;
  - DB schema or migrations.

## Context applied
- `CLAUDE.md:24-26`: two `@devdigest/shared` copies, so the enum change goes into both.
- `server/CLAUDE.md:33,35,36`: register the module by hand; prefer a route zod `schema`; `getContext` in every route.
- `server/CLAUDE.md:45`: `pulls/routes.ts` queries Drizzle directly. Do not extend it.
- `server/INSIGHTS.md:24`: `domain.ts` must not import its own `constants.ts`, so rules and thresholds are passed in as parameters.
- `server/INSIGHTS.md:18`: cross-module internals fail `onion-no-cross-module-internals`. `server/.dependency-cruiser.cjs:75` allows `src/modules/_shared/`, which is why `latestReviewIdsByPrAgent` moves there.
- `server/INSIGHTS.md:36` and `server/.route-container-calls-baseline.json:6-9`: `lint:arch:routes` is already red on main. Use `lint:arch:imports` plus a diff of the routes report.
- `client/INSIGHTS.md:14`: the client imports only types from `@devdigest/shared`. Runtime constants stay local with `as const satisfies`.
- `client/INSIGHTS.md:18`: new PR-page strings go into `prReview.json`. Do not copy the hard-coded neighbours (`DiffTab.tsx:55,60`).
- `client/INSIGHTS.md:25`: mutation errors already toast globally, so hooks add no `onError` notify.
- `client/INSIGHTS.md:32`: `user-event` is not installed, so tests use `fireEvent`.
- `client/INSIGHTS.md:33,41`: use border longhands only. jsdom does not split `var()` shorthands.
- `server/src/modules/intent/routes.ts:7-18`: the route shape to copy: `withTypeProvider<ZodTypeProvider>`, `{ params: IdParams, response: { 200: … } }`, `getContext`.
- `server/src/app.ts:64-65`: zod `serializerCompiler` is installed, so the response schema validates output.
- `server/src/platform/container.ts:123-142`: conventions builds its service directly in the container. This is the precedent for skipping `wiring.ts`.
- `server/src/modules/reviews/run-executor.ts:255,281`: the review row is inserted before the run is marked `done`. So when `reviewRunning` flips to false, the findings are already readable.
- `server/src/db/schema/pulls.ts:36-45`: `pr_files` has no position column, so server-side order is not guaranteed.
- `server/src/db/seed.ts:126-181`: seeded PR #482 has 4 `src/` files (all core), no patches, and one `kind:'review'` with 2 findings on `src/config.ts` and `src/api/users.ts`.
- `client/src/vendor/ui/shell/AppFrame.tsx:29`: the scroll container is `<main overflow:auto>`. `PrDetailHeader/styles.ts:5-7` is sticky at `top:0` with a height that depends on its content.

## Design decisions
1. **Route and module (D1).** `GET /pulls/:id/smart-diff` → `SmartDiffResponse`, validated by the route `response` schema.
   - Module files: `modules/smart-diff/{constants,domain,ports,repository,service,routes}.ts`.
   - No `wiring.ts`: the service has a single repository dependency, so the container constructs it directly (conventions precedent; onion "no pass-through layer").
   - No LLM, GitHub or git port in the module.
2. **Enum (D2).** `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])` in both copies. The two copies must stay byte-identical.
3. **Classifier (D3).** Rules are data: `RoleRule { role; patterns: readonly RegExp[] }` listed in precedence order boilerplate → tests → wiring → docs, with fallback `core`.
   - Basename rules match at any depth (`(^|\/)…$`).
   - `dist/` and `build/` match at any depth as full path segments.
   - `e2e/`, `docs/`, `.github/`, `.claude/` are anchored at the repo root (`^`).
   - Tests use `\.(test|spec)\.[cm]?[jt]sx?$`, a superset of the ts/tsx forms in the requirement.
   - `e2e/README.md` → tests.
   - The display order `SMART_DIFF_ROLE_ORDER` is a separate constant in the same file.
4. **Response (D4).**
   - Always five groups, in display order.
   - `finding_lines` = distinct `start_line` values, sorted ascending, from counted findings.
   - `pseudocode_summary: null`.
   - `split_suggestion = { total_lines: Σ(additions+deletions), too_big: total_lines > SPLIT_TOO_BIG_LINES (1000), proposed_splits: [] }`.
   - Within a group the server keeps repository order. The client is the authority on order: it renders `pr.files` order inside each group (decision 6).
5. **Counted findings (D5).**
   - Only findings of the latest review per agent with `kind === 'review'` are used.
   - `latestReviewIdsByPrAgent` moves to `server/src/modules/_shared/latest-reviews.ts`. `pulls/status.ts` re-exports it, so `pulls/routes.ts:10` and `pulls-status.test.ts:12` are unchanged.
   - Dismissed findings are excluded from `finding_lines` and from counters and dots, but are still rendered inline, muted.
   - The client mirrors the selection in one pure helper, `latestReviewFindings` (DiffTab `helpers.ts`).
6. **Client data (D6).**
   - `useSmartDiff(prId)` with `smartDiffKeys.detail(prId) = ["smart-diff", prId]`.
   - Group membership and counters/dots come from smart-diff: a file is flagged when its `finding_lines` is non-empty.
   - Inline cards come from `usePrReviews` through `latestReviewFindings`.
   - `buildRoleGroups(smartDiff, pr.files)` walks `pr.files` in GitHub order and buckets each file by its role.
   - A path missing from the response goes to `core`.
   - If the smart-diff query errors, DiffTab falls back to original order and shows a hint.
   - The order lives in the URL as `?order=original`; absent means smart order (react-best-practices: "URL-dependent state (filters…) belongs in URL search params"). `page.tsx` already owns `setParam` (`page.tsx:63-69`).
   - FileCard key is `file.path`.
7. **Diff viewer (D7).**
   - `diff-viewer/findings.ts` exports `DiffFindingApi { findings: FindingRecord[]; flaggedPaths: ReadonlySet<string>; show: boolean; renderFinding: (f: FindingRecord) => ReactNode }`. This mirrors `DiffCommentApi` (`comments.ts:9-22`).
   - Matching uses the existing `lineKey("RIGHT", start_line)` and `keysForLine`.
   - `partitionThreads` (`comments.ts:89-106`) is generalised into `partitionByKey<T>`. `partitionThreads` delegates to it, and `partitionFindings` reuses it.
   - Unmatched findings render in `UnmatchedFindings`, modelled on `OutdatedComments`.
   - CodeLine gets a severity stripe (`boxShadow: inset 3px 0 0 <SEV.c>`, no border shorthand) and a right-aligned `SEV[sev].icon` plus `SEV[sev].label` from `@devdigest/ui`.
   - FileCard gets the red dot next to the comment counter and a `defaultOpen?: boolean` override.
   - `renderFinding` must return one `<FindingCard …/>` element. It is a render prop, not an inline JSX tree (react-best-practices: render factories).
   - The group header, order control and empty hint are route-private under `DiffTab/_components/`: they know roles and `prReview` copy (frontend-ui-architecture: "shared code never imports feature code").
8. **Toggle (D8).**
   - One toggle governs both GitHub comments and inline findings.
   - It is visible when `comments + inline findings > 0`.
   - Its state is derived as `show = override ?? inlineFindings.length > 0`, with no effect.
   - Its strings move to i18n.
   - When off, stripes, labels, inline cards and unmatched blocks are hidden. Card dots and group counters stay.
9. **Refresh (D9).** `useRefreshAfterRuns(prId, reviewRunning)` in `lib/hooks/smart-diff.ts`.
   - When `reviewRunning` goes from true to false, it invalidates `["reviews", prId]` and the smart-diff key. This is a ref plus effect that syncs with the polled server state.
   - `onRunDone` (`page.tsx:157-162`) also invalidates smart-diff.
   - `useFindingAction` (`reviews.ts:157-159`) invalidates smart-diff together with reviews.
10. **Empty state and sticky header (D10).**
    - With no `kind:'review'` review, the toolbar shows `reviewNotRun` and no counters. With a review that has 0 findings, no counter is shown.
    - Group header: `position: sticky; top: var(--pr-header-h, 0px)`.
    - PrDetailHeader measures itself with a `ResizeObserver` (guarded for jsdom) and sets `--pr-header-h` on its parent element (`<main>`).
    - No `overflow: hidden` on group wrappers. The existing one on `s.fileCard` sits below the header and does not matter.
11. **i18n (D11).** DiffTab, group and FindingCard strings go into `prReview.smartDiff`.
    - The shared diff-viewer keeps its own `shell.diffViewer.*` namespace (precedent `outdatedTitle`, `OutdatedComments.tsx:16`) for the unmatched-block title and the dot `aria-label`. See Open question 1.
    - `coreLabel` changes to "Core logic"; no code reads it today.
12. **Specs first (D12).** S1; full text in the Appendix.
13. **e2e (D13).** Add `wait --text "Core logic"` to `05-pr-diff.flow.json`. It is deterministic: the seeded PR has only core files.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| server, client | `vendor/shared/contracts/brief.ts` | contract kernel |
| server | `modules/smart-diff/` (new) | domain, service, port, repository, route |
| server | `modules/_shared/latest-reviews.ts` (new), `modules/pulls/status.ts` | shared pure helper |
| server | `platform/container.ts`, `modules/index.ts` | root |
| client | `lib/hooks/smart-diff.ts` (new), `lib/hooks/reviews.ts` | hooks |
| client | `components/diff-viewer/` | cross-route UI |
| client | PR `_components/{DiffTab,FindingCard,PrDetailHeader}`, `page.tsx` | route view |
| client | `messages/en/{prReview,shell}.json` | i18n |
| e2e | `specs/05-pr-diff.flow.json` | flow |

## Diagrams

Step dependency graph; one subgraph per wave, matching "Parallel groups".
```mermaid
flowchart LR
  subgraph W1[Wave 1]
    S1[S1 Specs]
    S3[S3 latest-reviews to _shared]
    S7[S7 Client smart-diff hooks]
    S8[S8 diff-viewer findings API]
    S9[S9 FindingCard inline + i18n]
  end
  subgraph W2[Wave 2]
    S2[S2 SmartDiffRole both copies]
  end
  subgraph W3[Wave 3]
    S4[S4 Domain + constants]
    S10[S10 DiffTab groups]
  end
  subgraph W4[Wave 4]
    S5[S5 Ports, repository, service]
    S11[S11 Refresh + sticky offset]
  end
  subgraph W5[Wave 5]
    S6[S6 Route, container, registration]
  end
  subgraph W6[Wave 6]
    S12[S12 e2e assertion]
  end
  S2 --> S4
  S2 --> S10
  S7 --> S10
  S8 --> S10
  S9 --> S10
  S3 --> S5
  S4 --> S5
  S7 --> S11
  S10 --> S11
  S5 --> S6
  S6 --> S12
  S10 --> S12
  S11 --> S12
```

Load and refresh sequence on the Files changed tab.
```mermaid
sequenceDiagram
  participant P as page.tsx
  participant D as DiffTab
  participant H as lib/hooks (smart-diff, reviews)
  participant R as smart-diff/routes
  participant S as SmartDiffService
  participant DB as Postgres (pr_files, reviews, findings)
  P->>H: usePrReviews, usePrActiveRuns, useRefreshAfterRuns
  P->>D: files, order, onOrderChange
  D->>H: useSmartDiff(prId)
  H->>R: GET /pulls/:id/smart-diff
  R->>S: get(workspaceId, prId)
  S->>DB: listPullFiles, listReviewKeys(kind=review)
  S->>S: latestReviewIdsByPrAgent
  S->>DB: listFindings(latest ids)
  S->>S: buildSmartDiff(files, findings, SMART_DIFF_OPTIONS)
  R-->>H: 200 SmartDiff (schema-validated)
  D->>D: buildRoleGroups(pr.files order) + latestReviewFindings(reviews)
  D->>D: RoleGroup -> DiffViewer -> FileCard -> CodeLine + FindingCard(inline)
  Note over P,H: reviewRunning true->false or Accept/Dismiss -> invalidate reviews + smart-diff
```

Classifier precedence (first match wins).
```mermaid
flowchart LR
  path([path]) --> b{boilerplate rules?}
  b -->|yes| B[boilerplate]
  b -->|no| t{tests rules?}
  t -->|yes| T[tests]
  t -->|no| w{wiring rules?}
  w -->|yes| W[wiring]
  w -->|no| d{docs rules?}
  d -->|yes| Dc[docs]
  d -->|no| C[core]
```

## Constraints
- No new code comments of any kind (user rule). Existing comments may only be kept accurate.
- Onion hard rules 1–9:
  - The route calls only `app.container.smartDiffService`.
  - The domain imports only `@devdigest/shared` types and `platform/errors.ts`.
  - The service imports no drizzle or fastify.
  - Row types stay in the repository.
- Never raise a `lint:arch` baseline. Add no `container.db` call to `pulls/routes.ts`.
- Client: `import type` only from `@devdigest/shared`. No `fetch` in components. Import `@/lib/hooks/<domain>` directly, not through the barrel.
- No edits under `client/src/vendor/ui/`. No new dependencies (no minimatch, no user-event).
- Tests use `fireEvent` and `renderWithProviders` (`client/src/test/render.tsx:7`). Border styles use longhands only.

## Steps

### S1 Specs
- Package: server, client
- Files:
  - create `server/specs/m3-smart-diff.md` and `client/specs/m3-smart-diff.md` with the Appendix text.
  - modify `server/specs/README.md` (`:29`) and `client/specs/README.md` (`:29`): add an index line each.
- Skills: none
- Tests: none
- Acceptance: every criterion 1–18 appears in exactly one spec, matching the Traceability table.
- Depends on: —

### S2 SmartDiffRole in both vendor copies
- Package: server, client
- Files:
  - modify `server/src/vendor/shared/contracts/brief.ts` (`:109`) and `client/src/vendor/shared/contracts/brief.ts` (`:109`): change the enum to five roles.
  - modify `server/test/contracts.test.ts` (`:146-157`): add a sample with all five roles and assert that `'unknown'` is rejected.
- Skills: zod, onion-architecture, frontend-ui-architecture (client copy)
- Rules to honour: `schema-use-enums`; `type-use-z-infer` (keep `z.infer`); before editing, run `diff` on the two `brief.ts` files and confirm they are empty; after editing, confirm `diff` is empty again.
- Tests: `contracts.test.ts`
- Acceptance: AC8 (enum in both copies); `pnpm typecheck` passes in server and client.
- Depends on: —

### S3 Move `latestReviewIdsByPrAgent` to `_shared`
- Package: server
- Files:
  - create `server/src/modules/_shared/latest-reviews.ts`: `ReviewKeyRow` and `latestReviewIdsByPrAgent`, moved verbatim.
  - modify `server/src/modules/pulls/status.ts` (`:77-95`): replace the definitions with `export { latestReviewIdsByPrAgent, type ReviewKeyRow } from '../_shared/latest-reviews.js'`.
- Skills: onion-architecture
- Rules to honour: rule 8, so share through `_shared` and never import another module's internals; the helper stays pure.
- Tests: `server/test/pulls-status.test.ts` stays green, unchanged.
- Acceptance: unit tests pass; `pnpm -s lint:arch:imports` is clean.
- Depends on: —

### S4 Smart-diff domain and constants
- Package: server
- Files:
  - create `server/src/modules/smart-diff/domain.ts`:
    - `RoleRule`;
    - `classifyPath(path, rules, fallback)`;
    - `isCountedFinding({ dismissedAt })`;
    - `buildSmartDiff(files, findings, { rules, roleOrder, fallbackRole, tooBigLines }): SmartDiff` per decision 4.
  - create `server/src/modules/smart-diff/constants.ts`:
    - `SMART_DIFF_ROLE_ORDER` (`as const satisfies readonly SmartDiffRole[]`);
    - `ROLE_RULES` per decision 3;
    - `FALLBACK_ROLE = 'core'`;
    - `SPLIT_TOO_BIG_LINES = 1000`;
    - `SMART_DIFF_OPTIONS` bundling the above.
- Skills: onion-architecture, zod (types only)
- Rules to honour: the domain imports only `@devdigest/shared` types (`onion-domain-pure`, no own constants); pure, with no I/O and no `Date.now`; all patterns and order live only in `constants.ts`.
- Tests: create `server/test/smart-diff-domain.test.ts`:
  - an `it.each` path→role table using `ROLE_RULES`:
    - `__tests__/__snapshots__/x.snap`→boilerplate;
    - `.claude/skills/security/SKILL.md`→wiring;
    - `e2e/README.md`→tests;
    - `pnpm-lock.yaml`, `client/pnpm-lock.yaml`, `reviewer-core/package-lock.json`, `yarn.lock`, `Cargo.lock`→boilerplate;
    - `packages/a/dist/index.js`, `build/out.js`, `src/api.generated.ts`, `vendor/x.min.js`→boilerplate;
    - `src/foo.test.ts`, `src/Foo.test.tsx`, `server/test/x.it.test.ts`, `a.spec.ts`, `server/test/helpers/pg.ts`, `src/__tests__/a.ts`→tests;
    - `src/index.ts`, `vitest.config.ts`, `tsconfig.base.json`, `.eslintrc.cjs`, `.env.example`, `docker-compose.yml`, `.github/workflows/ci.yml`→wiring;
    - `docs/guide.ts`, `CHANGELOG.md`, `LICENSE`, `server/README.md`, `notes.md`→docs;
    - `src/config.ts`, `src/rebuild/x.ts`, `src/testing/util.ts`, `nested/e2e/x.ts`→core.
  - `buildSmartDiff`:
    - five groups in order, empty ones included;
    - `finding_lines` distinct and sorted;
    - a dismissed finding is excluded;
    - a finding for an unknown path is ignored;
    - `too_big` flips at the threshold;
    - `pseudocode_summary` is null;
    - the result passes `SmartDiff.parse`.
- Acceptance: AC7, and AC2 for lock-file classification; `pnpm -s lint:arch:imports` is clean.
- Depends on: S2

### S5 Ports, repository, service
- Package: server
- Files:
  - create `server/src/modules/smart-diff/ports.ts`:
    - `PullFile { path; additions; deletions }`;
    - `ReviewFinding { file; startLine; dismissedAt: Date | null }`;
    - `SmartDiffRepositoryPort { listPullFiles(ws, prId): Promise<PullFile[] | undefined>; listReviewKeys(prId): Promise<ReviewKeyRow[]>; listFindings(reviewIds): Promise<ReviewFinding[]> }`.
    - `listReviewKeys` returns reviews newest first, `kind='review'` only.
  - create `server/src/modules/smart-diff/repository.ts`:
    - `listPullFiles` checks the PR in the workspace first (`pullRequests.workspaceId`) and returns `undefined` if it is not there.
    - Uses `inArray`, `desc(createdAt)`, and maps rows to port types.
  - create `server/src/modules/smart-diff/service.ts`: `SmartDiffService.get(ws, prId)`:
    - throws `NotFoundError` when the PR is missing;
    - runs `latestReviewIdsByPrAgent` from `_shared`;
    - skips `listFindings` when there are no ids;
    - returns `buildSmartDiff(…, SMART_DIFF_OPTIONS)`.
- Skills: onion-architecture, drizzle-orm-patterns (`repository.ts`), zod
- Rules to honour:
  - constructor injection;
  - drizzle stays in the repository;
  - typed domain error, no HTTP codes;
  - workspace scoping in the query;
  - select only the needed columns.
- Tests: create `server/test/smart-diff-service.test.ts` with a fake port:
  - an older review's finding from the same agent is ignored;
  - a `summary` review is ignored;
  - two agents both count;
  - no reviews gives five groups with empty `finding_lines`;
  - a missing PR gives `NotFoundError`.
- Acceptance: AC9 (no LLM port exists in the module); unit tests are green.
- Depends on: S3, S4

### S6 Route, container, registration
- Package: server
- Files:
  - create `server/src/modules/smart-diff/routes.ts`: `GET /pulls/:id/smart-diff` with `{ schema: { params: IdParams, response: { 200: SmartDiffResponse } } }`, then `getContext`, then `service.get`.
  - modify `server/src/platform/container.ts` (`:89-90`, `:123-156`): `private _smartDiffService` and `get smartDiffService()` returning `new SmartDiffService(new SmartDiffRepository(this.db))`.
  - modify `server/src/modules/index.ts` (`:12`, `:38`): import and register `smartDiff`.
- Skills: onion-architecture, fastify-best-practices, zod
- Rules to honour:
  - route rules 2 and 3: one use case, only the service from the container;
  - schema-first response serialization;
  - `getContext` for tenancy.
- Tests: create `server/test/smart-diff.it.test.ts`, modelled on `pulls-comments.it.test.ts:17-75` (`dockerAvailable`, `buildApp`, `seed`):
  - a PR with `src/a.ts`, `src/a.test.ts`, `src/index.ts`, `README.md`, `pnpm-lock.yaml`;
  - two reviews from one agent (older finding on line 3, newer on line 7), a `summary` review, and a dismissed finding;
  - expect 200, `SmartDiff.parse` passes, roles in order, `finding_lines` equal to `[7]`;
  - a PR without reviews returns five groups;
  - an unknown id returns 404.
- Acceptance: AC8 and AC9; routes report shows no new container calls.
- Depends on: S5

### S7 Client hooks
- Package: client
- Files:
  - create `client/src/lib/hooks/smart-diff.ts`:
    - `smartDiffKeys.detail(prId)`;
    - `useSmartDiff(prId: string | null)` (`enabled: !!prId`, `api.get<SmartDiffResponse>`);
    - `useRefreshAfterRuns(prId, running)` per decision 9.
  - modify `client/src/lib/hooks/reviews.ts` (`:157-159`): `useFindingAction` `onSuccess` also invalidates `smartDiffKeys.detail(prId)`.
- Skills: frontend-ui-architecture, react-best-practices, react-testing-library (test)
- Rules to honour:
  - the query key sits next to the query;
  - every input goes in the key;
  - the effect only syncs external (polled) state and declares all deps;
  - no `onError` notify;
  - not added to the `lib/hooks/index.ts` barrel.
- Tests: create `client/src/lib/hooks/smart-diff.test.tsx`: `renderHook` with a `QueryClient` spy; a true→false rerender invalidates `["reviews", id]` and `["smart-diff", id]`; false→false does nothing.
- Acceptance: AC17 at the hook level; `pnpm typecheck` passes.
- Depends on: —

### S8 Diff viewer findings API
- Package: client
- Files:
  - create `client/src/components/diff-viewer/findings.ts`: `DiffFindingApi`, `partitionFindings(findings, renderedKeys)`.
  - modify `client/src/components/diff-viewer/comments.ts` (`:89-106`): generic `partitionByKey<T>`; `partitionThreads` delegates to it.
  - modify `client/src/components/diff-viewer/FileCard/FileCard.tsx` (`:33-37`, `:51-74`, `:76-92`):
    - `findings?` and `defaultOpen?` props;
    - filter findings by path; partition;
    - red dot when `flaggedPaths.has(path)`;
    - pass line findings to CodeLine;
    - `<UnmatchedFindings>` when `show`, also when the patch is null.
  - modify `client/src/components/diff-viewer/CodeLine/CodeLine.tsx` (`:12-22`, `:44-71`): when `show` and there are line findings:
    - stripe and label from the most severe non-dismissed finding (`sortBySeverity` from `@/lib/severity`);
    - then `renderFinding(f)` for each finding.
  - create `client/src/components/diff-viewer/UnmatchedFindings/{UnmatchedFindings.tsx,index.ts}`: uses `cs.outdatedWrap`/`cs.outdatedTitle`.
  - modify `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx` (`:14-31`): forward `findings` and `defaultOpen`; `key={f.path}`.
  - modify `client/src/components/diff-viewer/styles.ts` (`:5-67`): `findingDot`, `lineStripe(color)`, `severityLabel(color)`.
  - modify `client/src/components/diff-viewer/index.ts` (`:4`): `export type { DiffFindingApi }`.
  - modify `client/messages/en/shell.json` (`:33-41`): `diffViewer.findingsNotInDiff` (plural) and `diffViewer.hasFindings`.
- Skills: frontend-ui-architecture, react-best-practices, react-testing-library (test)
- Rules to honour:
  - shared code never imports route code; FindingCard is injected;
  - stable keys (`f.id`, `file.path`);
  - pure helpers outside components;
  - `{n > 0 && …}`, never `{n && …}`;
  - `aria-label` on the icon-only dot.
- Tests: create `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` with a stub `renderFinding`:
  - a finding on `RIGHT:12` renders under that line with its severity label;
  - a finding on a line outside the patch appears in the "outside the diff" block;
  - a null patch puts every finding in the block;
  - `show:false` hides the card and the label but keeps the dot;
  - `defaultOpen={false}` starts collapsed.
- Acceptance: AC4, AC10, AC12 (component level).
- Depends on: —

### S9 FindingCard inline variant and smartDiff strings
- Package: client
- Files:
  - modify `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx` (`:26-118`): `variant?: "panel" | "inline"`. Inline:
    - no `MonoLink`;
    - meta shows `smartDiff.findingLine` and `ConfidenceNum`;
    - an × `IconBtn` (`aria-label` `smartDiff.collapseFinding`) collapses the card to one line (severity and title);
    - clicking the header expands it;
    - starts expanded unless dismissed;
    - the panel variant is unchanged.
  - modify `FindingCard/styles.ts` (`:27-83`): inline padding and a one-line header.
  - modify `client/messages/en/prReview.json` (`:55-64`), `smartDiff` block:
    - `coreLabel`→"Core logic"; new `testsLabel`, `docsLabel`;
    - `{core,tests,wiring,docs,boilerplate}Description`;
    - `sectionLabel`, `filesChanged`, `summary`;
    - `smartOrder`, `originalOrder`, `orderLabel`;
    - `filesWithFindings` (plural), `reviewNotRun`;
    - `showComments`, `hideComments`;
    - `findingLine`, `collapseFinding`, `groupFallback`.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library
- Rules to honour: one component file; `aria-label` on the icon button; border longhands; no hard-coded English.
- Tests: `FindingCard.test.tsx`:
  - inline shows "line 11" and no `src/config.ts:11`;
  - × hides the rationale and Accept;
  - a header click restores them;
  - existing cases stay green.
- Acceptance: AC15, AC18 (keys present), AC5 (card content).
- Depends on: —

### S10 DiffTab smart groups
- Package: client
- Files:
  - create `DiffTab/constants.ts`:
    - `SMART_DIFF_ROLE_ORDER` (`as const satisfies readonly SmartDiffRole[]`);
    - `ROLE_META: Record<SmartDiffRole, { labelKey; descriptionKey; color; collapsed }>`. Colours: core `--accent`, tests `--ok`, wiring `--warn`, docs `--info`, boilerplate `--text-muted`. `collapsed` is true for docs and boilerplate.
  - create `DiffTab/helpers.ts`: `latestReviewFindings(reviews)`, `hasReviewRun(reviews)`, `flaggedPathsOf(smartDiff)`, `buildRoleGroups(smartDiff, files)`, `diffTotals(files)`.
  - create `DiffTab/_components/RoleGroup/{RoleGroup.tsx,index.ts,styles.ts}`:
    - a header `button` with `aria-expanded`, chevron, colour square, label, description;
    - a red dot plus count when `flaggedCount > 0`;
    - `filesCount`;
    - sticky `top: var(--pr-header-h, 0px)`, `zIndex` below 5;
    - body `<DiffViewer files commenting findings defaultOpen={!meta.collapsed} />`;
    - not rendered when the group has 0 files.
  - create `DiffTab/_components/DiffToolbar/{DiffToolbar.tsx,index.ts,styles.ts}`:
    - `SectionLabel`, summary line;
    - `role="group"` with two `Button`s (`active`, `aria-pressed`);
    - the comments toggle;
    - the `reviewNotRun` and `groupFallback` hints.
  - modify `DiffTab/DiffTab.tsx` (`:10-63`):
    - props `order`, `onOrderChange`;
    - hooks `useSmartDiff`, `usePrReviews`, `useFindingAction`;
    - derived `show`;
    - `renderFinding = f => <FindingCard f variant="inline" pending={…} onAction={a => action.mutate({ findingId: f.id, action: a, prId })} />`;
    - smart order renders `RoleGroup`s; original order (or a smart-diff error) renders a flat `DiffViewer`.
  - modify `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (`:166-173`): pass `order={search.get("order") === "original" ? "original" : "smart"}` and `onOrderChange` via `setParam("order", …)`.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices, react-testing-library, typescript-expert (`satisfies` typing)
- Rules to honour:
  - derive, don't store (`show`, groups);
  - max about 200 lines per component; split into RoleGroup and DiffToolbar;
  - stable keys (`role`, `file.path`);
  - no runtime import from `@devdigest/shared`;
  - early returns for loading;
  - children private in `DiffTab/_components/`.
- Tests:
  - create `DiffTab/helpers.test.ts`:
    - `latestReviewFindings` keeps only the newest per agent and ignores `summary`;
    - `buildRoleGroups` keeps `pr.files` order and sends unknown paths to core.
  - create `DiffTab/DiffTab.test.tsx` (`vi.mock` of `@/lib/hooks/smart-diff` and `@/lib/hooks/reviews`, as in `IntentCard.test.tsx:14`):
    - labels render in order "Core logic" … "Boilerplate";
    - the lock file is under Boilerplate, which is collapsed;
    - the core counter shows 1 and the flagged file has its dot;
    - the finding title shows under the file;
    - Hide comments removes it;
    - Accept calls mutate with `prId`;
    - "Original order" calls `onOrderChange("original")`, and with `order="original"` the rendering is flat with no group headers;
    - no reviews shows "Review not run yet" and no counters.
- Acceptance: AC1, 2, 3, 5, 6, 11, 13, 16, 18.
- Depends on: S2, S7, S8, S9

### S11 Refresh after run and sticky offset
- Package: client
- Files:
  - modify `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`:
    - `:41-50` call `useRefreshAfterRuns(prId, reviewRunning)`;
    - `:157-162` also invalidate `smartDiffKeys.detail(prId)`.
  - modify `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx` (`:47`): a ref on the root; a `ResizeObserver` effect (skipped when undefined) sets `--pr-header-h` on `parentElement`, with cleanup.
- Skills: frontend-ui-architecture, react-best-practices, next-best-practices
- Rules to honour: the effect syncs an external system (layout) and cleans up its observer; `page.tsx` stays thin, with logic in the hook.
- Tests: covered by S7's hook test; existing PR-page tests stay green.
- Acceptance: AC14 and AC17 (manual browser check: run a review while on Files changed; counters update without a reload; group headers stick below the PR header).
- Depends on: S7, S10

### S12 e2e assertion
- Package: e2e
- Files: modify `e2e/specs/05-pr-diff.flow.json` (`:12`): add a step `{"cmd":["wait","--text","Core logic"],"label":"smart diff groups the seeded files"}` after the `src/config.ts` wait.
- Skills: none
- Tests: `npm run e2e:hermetic`
- Acceptance: AC1 end-to-end on seeded data, with no model call.
- Depends on: S6, S10, S11

## Parallel groups
- **Wave 1: S1, S3, S7, S8, S9.** File lists are disjoint: specs; `server/src/modules/{_shared/latest-reviews,pulls/status}.ts`; `client/src/lib/hooks/{smart-diff,reviews}.ts`; `components/diff-viewer/**` with `shell.json`; `FindingCard/**` with `prReview.json`. S4 and S10 need S2's enum.
- **Wave 2: S2.** Touches both `vendor/shared` copies, so it runs alone.
- **Wave 3: S4, S10.** Server domain vs client DiffTab and `page.tsx`, which are disjoint. S5 needs S4, and S11 edits `page.tsx` after S10.
- **Wave 4: S5, S11.** Server module internals vs `page.tsx` and PrDetailHeader. S6 needs the service.
- **Wave 5: S6.** Touches `platform/container.ts` and `modules/index.ts`, so it runs alone. S12 needs the live route.
- **Wave 6: S12.** Needs the full stack.
- The implementer still runs one step at a time. Waves only show what could run concurrently.

## Contract & cross-package changes
- `SmartDiffRole` changes in both copies. `SmartDiffResponse` (`review-api.ts:74-76`) is unchanged and is reused by the route schema and the hook.
- Route ↔ hook: `GET /pulls/:id/smart-diff` ↔ `useSmartDiff`. `POST /findings/:id/(accept|dismiss)` now invalidates smart-diff.
- reviewer-core is untouched.

## Traceability
| AC | Steps | Verified by |
|---|---|---|
| 1 five groups, label, count | S4, S6, S10, S12 | domain test order; it-test; DiffTab.test; e2e 05 |
| 2 lock→boilerplate; docs and boilerplate collapsed | S4, S10 | domain table; DiffTab.test |
| 3 counter after review | S5, S6, S10 | it-test `finding_lines`; DiffTab.test counter |
| 4 file dot | S8, S10 | FileCard.test; DiffTab.test |
| 5 comment under line | S8, S9, S10 | FileCard.test; FindingCard.test; DiffTab.test |
| 6 original order | S10 | DiffTab.test |
| 7 one constants file and table test | S4 | smart-diff-domain.test |
| 8 contract validation, both enums | S2, S6 | contracts.test; it-test `SmartDiff.parse`; response schema; `diff` of brief.ts |
| 9 no LLM; works before review | S5, S6, S10 | service test (no LLM port); it-test without reviews; DiffTab.test |
| 10 stripe and label | S8 | FileCard.test label; manual |
| 11 Accept/Dismiss | S7, S9, S10 | DiffTab.test mutate; hook invalidation |
| 12 not-in-patch block | S8 | FileCard.test |
| 13 one toggle hides findings | S8, S10 | FileCard.test `show:false`; DiffTab.test |
| 14 sticky header | S10, S11 | manual browser check |
| 15 collapse to one line | S9 | FindingCard.test |
| 16 review-not-run state | S10 | DiffTab.test |
| 17 refresh without reload | S7, S11 | smart-diff.test; manual |
| 18 i18n `smartDiff` keys | S9, S10 | DiffTab.test renders from messages; review of the json |

## Verification commands
1. server: `pnpm typecheck`; `pnpm exec vitest run --exclude '**/*.it.test.ts'`; `pnpm exec vitest run .it.test`; `pnpm -s lint:arch:imports`; diff of `pnpm -s lint:arch:routes` against main.
2. client: `pnpm typecheck`; `pnpm test`.
3. contracts: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` must print nothing.
4. e2e: `npm run e2e:hermetic`.
5. Run the `engineering-insights` skill per root `CLAUDE.md`.

## Risks
- **Concurrent refresh of `pr_files`.** `GET /pulls/:id` deletes and re-inserts `pr_files` outside a transaction (`pulls/routes.ts:233-243`), so a concurrent smart-diff read may see no files.
  - Mitigation: the client puts any `pr.files` path missing from the response into core, and the query refetches on invalidation.
  - Inference: the window is small because DiffTab mounts after the detail loads.
- **Sticky offset depends on layout.** It relies on `parentElement` being `<main>`.
  - Mitigation: the fallback is `0px`, and the check is manual (AC14 is a "nice").
- **Toggle default changed.** Findings are now visible by default, and because one toggle governs both, GitHub comments appear with them by default when a review exists. See Open question 4.
- **Two sources of truth.** Counters come from smart-diff and inline cards from reviews; they could briefly disagree. Both are invalidated together; the same rule applies on both sides (decision 5).
- **Role order duplicated.** The client keeps its own copy of the role order (runtime import is not allowed). `satisfies readonly SmartDiffRole[]` catches enum drift at typecheck.

## Open questions
1. Where should the shared diff-viewer strings go (unmatched-block title, dot `aria-label`)? Suggested default: `shell.json` `diffViewer.*` (precedent), with every DiffTab and FindingCard string in `prReview.smartDiff`.
2. What line count marks a PR as `too_big`? Suggested default: `SPLIT_TOO_BIG_LINES = 1000`; no UI uses it yet.
3. Should `pr_files` get a `position` column so the server returns GitHub order? Suggested default: no; the client orders by `pr.files`.
4. Should the single toggle show GitHub comments by default once findings exist? Suggested default: yes.
5. Should severity stripes and labels hide with the toggle? Suggested default: yes; card dots and group counters stay visible.

None of these blocks a step: each default is already built into the plan.

## Not found
- No segmented-control primitive in `client/src/vendor/ui/` (only `Tabs`, `Button active`). Two `Button`s are used.
- No ordering column on `pr_files` (`server/src/db/schema/pulls.ts:36-45`).
- No existing tests for `components/diff-viewer/*`.
- No glob library in either `package.json`.

## Appendix A — `server/specs/m3-smart-diff.md`
```md
# Smart Diff (server)

## Goal

Give the Files changed tab a deterministic, role-based grouping of a PR's files and the
lines that carry findings, without any model call.

## Scope

- **Route.** `GET /pulls/:id/smart-diff` → `SmartDiffResponse`, validated by the route
  response schema; tenancy via `getContext`; 404 for a PR outside the workspace.
- **Module.** `modules/smart-diff/` — `routes.ts` → `service.ts` → `repository.ts`, pure
  `domain.ts`, `ports.ts`, `constants.ts`; the service is built in the container and the
  module is registered in `modules/index.ts`.
- **Roles.** `SmartDiffRole` = core, tests, wiring, docs, boilerplate, in both
  `@devdigest/shared` copies. Groups are returned in that order, all five, empty allowed.
- **Classification** (first match wins, path patterns in `constants.ts` only):
  - boilerplate: `*.lock`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `dist/`,
    `build/` (any depth), `__snapshots__/`, `*.snap`, `*.generated.*`, `*.min.js`;
  - tests: `*.test.*`, `*.spec.*` (incl. `*.it.test.ts`), `test/`, `tests/`,
    `__tests__/` (any depth), `e2e/` (repo root);
  - wiring: `index.ts/js` barrels, `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`,
    `docker-compose*.yml`, `.github/`, `.claude/` (repo root);
  - docs: `*.md`, `docs/` (repo root), `README*`, `CHANGELOG*`, `LICENSE`;
  - core: everything else.
- **Files** come from `pr_files` (additions, deletions); `pseudocode_summary` is null.
- **Findings.** Only the latest review per agent with kind `review` counts; dismissed
  findings are excluded. `finding_lines` = distinct `start_line`s, ascending.
- **Split suggestion.** `total_lines` = sum of additions and deletions; `too_big` above a
  constant threshold; `proposed_splits` is always empty.
- `latestReviewIdsByPrAgent` lives in `modules/_shared/latest-reviews.ts`, shared with the
  PR list.

## Acceptance criteria

- (AC2, server part) A lock file, including a nested one, is classified as boilerplate.
- (AC7) Patterns and role order live in one constants file; a unit test checks a
  "path → role" table that includes `__tests__/__snapshots__/x.snap` → boilerplate,
  `.claude/skills/security/SKILL.md` → wiring and `e2e/README.md` → tests.
- (AC8) The response passes `SmartDiff` validation; the role enum is extended in both
  copies of `brief.ts`, which stay identical.
- (AC9) Viewing Smart Diff makes no model call; the route returns the five groups for a PR
  that was never reviewed.
- `finding_lines` ignores older reviews of the same agent, `summary` reviews and dismissed
  findings.
- Unit and integration tests pass; `lint:arch:imports` reports nothing new; no new
  container calls in routes.

## Out of scope

- Pseudocode summaries and proposed splits.
- Any LLM call or stored classification; schema changes.
- Changes to `GET /pulls/:id` or `modules/pulls/routes.ts` beyond the helper move.
```

## Appendix B — `client/specs/m3-smart-diff.md`
```md
# Smart Diff (client)

## Goal

On the PR Files changed tab, show files grouped by role (core → tests → wiring → docs →
boilerplate) with review results in the diff, so a reviewer reads the substance first and
sees findings where they are.

## Scope

- **Data.** `lib/hooks/smart-diff.ts`: `useSmartDiff(prId)` → `GET /pulls/:id/smart-diff`,
  key `smartDiffKeys.detail(prId)`; `useRefreshAfterRuns(prId, running)` refreshes reviews
  and smart diff when the PR's runs settle. Accept/Dismiss also refreshes smart diff.
- **Toolbar.** Section label, "N files · +a −d", a two-option control *Smart order* /
  *Original order* (URL `?order=original`; default smart), and one *Show/Hide comments*
  toggle for GitHub comments and finding comments.
- **Groups.** Header with chevron, role colour, label, description, red dot + number of
  files with findings, and "N files"; sticky below the PR header; empty groups hidden;
  docs and boilerplate start collapsed. Files keep GitHub order inside a group.
- **Diff viewer.** `components/diff-viewer` accepts a `DiffFindingApi`: file card red dot,
  severity stripe and label on the finding's line, the finding comment under it, and an
  end-of-file block for findings whose line is not in the patch. The route injects the
  comment card; shared code does not import route code.
- **Finding comment.** FindingCard `inline` variant: severity, title, category,
  "line N · confidence", rationale, suggested fix, Accept / Dismiss; × collapses it to one
  line. Dismissed findings stay visible but muted and do not count.
- **Which findings.** Latest review per agent with kind `review`.
- **Strings.** `messages/en/prReview.json` `smartDiff.*`; diff-viewer strings in
  `shell.json` `diffViewer.*`.

## Acceptance criteria

- (AC1) Files changed shows the groups in order core → tests → wiring → docs →
  boilerplate, each with its role label and file count.
- (AC2) Docs and boilerplate groups are collapsed when the tab opens; a lock file appears
  under Boilerplate.
- (AC3) After a review the group header shows the number of files with findings.
- (AC4) A file card with findings shows an indicator dot.
- (AC5) In an expanded file the finding comment appears under its line with severity,
  title and rationale.
- (AC6) *Original order* shows the flat GitHub order; *Smart order* restores the groups.
- (AC10) The finding's line has a severity-coloured stripe and a severity label.
- (AC11) Accept and Dismiss in the comment change the finding state; counters update.
- (AC12) A finding whose line is not in the patch appears in a block at the end of the
  file.
- (AC13) The comments toggle hides and shows finding comments together with GitHub
  comments.
- (AC14) The group header sticks below the PR header while scrolling.
- (AC15) A finding comment collapses to one line and expands again.
- (AC16) Before any review the tab shows "Review not run yet" instead of zero counters.
- (AC17) After *Run review* finishes, counters, dots and comments update without a reload,
  whichever tab is open.
- (AC18) Group names and other new labels come from `prReview.json` `smartDiff`
  (`testsLabel`, `docsLabel` added).
- No runtime imports from `@devdigest/shared`; no `fetch` in components; `pnpm test` and
  `pnpm typecheck` pass.

## Out of scope

- The "summary" chip and "What this does:" pseudocode line.
- Split-suggestion UI.
- Changes to the UI kit.
```
