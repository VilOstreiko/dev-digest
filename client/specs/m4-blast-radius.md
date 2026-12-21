# Blast radius (client)

## Goal

Show on the PR Overview tab what the diff can affect: a BLAST RADIUS card with counts,
each changed symbol with its callers as GitHub links and the endpoints and cron jobs
behind them, as a tree or a graph, plus a collapsible list of prior PRs that touched the
same files. When the index is incomplete, say why and offer a resync.

Server side: [server/specs/m4-blast-radius.md](../../server/specs/m4-blast-radius.md).

## Scope

- **Data access.** `lib/hooks/blast.ts`, built on `apiFetch`, imported directly (not
  through the hooks barrel); key factory `blastKeys` next to the hooks.
  - `useBlastRadius(prId)` → `GET /pulls/:id/blast-radius` (`BlastRadiusResponse`).
  - `usePrHistory(prId)` → `GET /pulls/:id/history` (`PrHistoryResponse`), fetched on
    mount so the collapsed card can show the count.
  - Resync reuses `useResyncRepoIntel(repoId)` and `useRepoIntelStatus(repoId, poll)`
    from `lib/hooks/repo-intel.ts`.
  - Shared types are imported with `import type` only; mutation errors rely on the global
    `MutationCache` toast (no own `onError` notify).
- **Layout.** `OverviewTab` takes `prId`, `repoId` and `repoFullName` from `page.tsx`.
  INTENT and BLAST RADIUS sit in a grid `repeat(auto-fit, minmax(480px, 1fr))` (two
  columns on a wide screen, one on a narrow one); the PRIOR PRS accordion is the last
  block inside the BLAST RADIUS card, below a divider; the description stays last. The
  Overview container is up to 1440px wide (other tabs keep 1080px), and INTENT, BLAST
  RADIUS and DESCRIPTION each show their title inside their own card.
- **BlastRadiusCard** (route-private folder under `OverviewTab/_components/`):
  - one card that holds everything: header (icon and title) inside the card, then the
    stats row with a Tree | Graph segmented toggle on its right (tree by default; the
    choice is local state);
  - stats row: symbols, callers, endpoints, crons, computed from the response
    (distinct values over all symbols), each with its icon (`Code`, `CornerDownRight`,
    `Globe`, `Clock`) and an ICU-plural label;
  - loading (skeleton) and error states;
  - an *incomplete index* badge whenever `degraded` is true, with the text for its
    `reason`; when data is present (`index_partial`, `repo_too_large`) it is shown above
    the data, when there is none it replaces the body.
  - a *Resync* button next to the badge for every reason except `flag_off`. It calls
    `POST /repos/:id/resync`; a 202 body with `degraded: true` (`no_handler`) shows an
    error message instead of starting to poll. Otherwise it polls `index-state` until
    `updatedAt` moves past its value at click time or about 2 minutes pass (then a
    timeout message), and then refetches the blast query. The button is disabled with a
    pending label while it runs.
  - a note listing `unindexed_symbols` ("new in this PR, not indexed yet") when present;
  - a plain text when no symbol has callers ("N changed symbols, no downstream callers
    found."), and a different one when there are no changed symbols at all.
- **Tree view.**
  - One row per symbol in server order: chevron, `<>` icon, mono name, kind, and
    "{count} callers" on the right. Rows start expanded; clicking the chevron (a button
    with `aria-expanded` and an `aria-label`) collapses and expands the symbol.
  - Under it, its callers as `↳ file:line` in monospace; each is a link to
    `githubBlobUrl(repoFullName, indexed_sha, file, line)` opened in a new tab
    (`rel="noopener noreferrer"`). Depth-2 callers are indented and show "via {name}".
  - Then endpoint chips (blue, globe icon) and cron chips (amber, clock icon), endpoints
    and crons in separate groups. A symbol without callers shows "no callers".
  - A cron chip (and graph node) names a background job (`job:<kind>`) by its kind with
    "(on demand)", and a simple cron expression with its frequency ("0 * * * *
    (hourly)", daily, weekly, monthly, every N minutes or hours); any other expression
    is shown as it is.
- **Graph view.** A hand-rolled SVG, left to right: changed symbols → caller function
  names → endpoints (crons as a separate node style). Caller nodes are `<a href>` to the
  same GitHub line; colours come from CSS variables; a legend "changed symbol · callers
  · endpoints affected"; `role="img"` with an `aria-label`; the empty text when there are
  no callers. A label longer than its node is shortened with "…" and clipped to the node;
  only such a node shows its full label in a tooltip on hover or keyboard focus. Layout math lives in `helpers.ts` as pure functions.
- **PriorPrsCard** (route-private folder under `BlastRadiusCard/_components/`, rendered
  inside the BLAST RADIUS card in every state): header with a history icon, "Prior PRs
  touching these files" and the count, a chevron on the right, collapsed by default, a
  button with `aria-expanded`. Each row: `#number`
  and title as a link to `githubPrUrl(repoFullName, number)`, an `Avatar` with the
  author's initials, `author · relative merged date` (`useNow`), and `notes` when not
  empty. Empty state when the list is empty; a hint when `reason` is `no_token` or
  `github_error`.
- **Strings** in `messages/en/blast.json`, ICU plurals for every count: `stat.*`,
  `view.*`, `callerCount`, `noCallers`, `noDownstream`, `noSymbols`, `via`,
  `reason.{flag_off,index_failed,index_partial,repo_too_large,no_data}`,
  `resync.{action,pending,timeout,unavailable}`, `unindexed`, `graph.{empty,ariaLabel,
  legend.*}`, `history.{title,empty,noToken,error}`, `title`, `error`. Existing keys are
  reused and fixed where they are not plurals.
- **Structure.** Each component folder has `Name.tsx`, `index.ts`, `constants.ts`,
  `helpers.ts`, `styles.ts` (`CSSProperties` with `var(--…)` tokens) and
  `Name.test.tsx`; `vendor/ui` is used, not changed.

## Acceptance criteria

- (P1) The Overview tab shows the BLAST RADIUS card next to INTENT with the four counts.
- (P1) Under each symbol the tree lists its callers as `file:line`, then its endpoints;
  clicking a caller opens that line on GitHub at `indexed_sha`.
- (P1) With no callers the card shows the plain text instead of an empty tree.
- (P1/P2) A degraded response shows the badge with the reason text; `index_partial`
  shows the badge and the data together.
- (P3) The chevron collapses and expands a symbol; the toggle switches between Tree and
  Graph, and the graph shows the same symbols, callers and endpoints.
- (P3) Crons are shown as their own chips and graph nodes, never mixed with endpoints.
- (P3) The badge offers *Resync* (except for `flag_off`); clicking it sends
  `POST /repos/:id/resync`, then the card refreshes when the index state changes; a
  `no_handler` answer and the timeout each show their message.
- (P3) The PRIOR PRS card shows the count while collapsed and the rows when expanded,
  with working PR links.
- (P3) Every visible string comes from `messages/en/blast.json`; no hard-coded English
  in the new components; no `fetch` in components.
- Tests (`fireEvent`, hand-wrapped `NextIntlClientProvider`) cover: the counts, caller
  links and their href, depth-2 "via", the no-callers text, every degraded reason, the
  resync flow (accepted, `no_handler`, timeout), collapse, the Tree/Graph toggle, crons
  separate from endpoints, and the prior PRs card collapsed and expanded.
- `pnpm test` and `pnpm typecheck` pass.

## Out of scope

- The PR BRIEF card and risk areas.
- Persisting the Tree/Graph choice or the collapsed state.
- Zoom, pan or drag in the graph; a graph library.
- Avatar images from GitHub (initials only).
- MCP and any optional LLM summary.
