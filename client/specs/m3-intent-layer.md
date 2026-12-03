# PR intent layer (client)

## Goal

Show what the PR is meant to do on the Overview tab: an INTENT card with the derived
summary, what is in and out of scope, how reliable it is and where it came from, with
a way to derive it again when it is stale. Findings that the reviewer marked as out of
scope get a chip.

## Scope

- **Data access.** `lib/hooks/intent.ts`, built on `apiFetch`, not in the hooks barrel.
  - `usePrIntent(prId)` → `GET /pulls/:id/intent` (`PrIntentResponse`); the key
    `intentKeys.detail(prId)` lives next to it.
  - `useDeriveIntent(prId)` → `POST /pulls/:id/intent/derive`; on success it writes the
    record into the cache with `setQueryData`, on error it shows a toast.
  - Shared types are imported with `import type` only.
- **IntentCard** at the top of the Overview tab, above the description.
  - **Loading** and **error** states.
  - **Empty state** (no intent yet): explanation and a *Derive* button.
  - **Full card**:
    - the summary as a quote;
    - IN SCOPE list (`Icon.Check`) and OUT OF SCOPE list (`Icon.X`); an empty
      out-of-scope list is shown as empty, not hidden;
    - confidence badge (`high` / `medium` / `low`); at `low` a hint that the PR
      description is empty or no source could be read;
    - sources list: kind, reference or host, status (fetched / unavailable) and the
      reason for an unavailable source (no credentials, not found, fetch failed,
      unsupported, rejected, over the limit);
    - a note listing the unavailable sources as missing context;
    - derived time as relative time (`useNow`), and the model name;
    - a *stale* badge when `stale` is true, and an always-visible *Re-derive* button (a
      PR description can change without a new commit); the button is disabled and shows
      a pending label while the request runs.
- **FindingCard** shows an "Out of scope" chip when `finding.scope === 'out'`.
- **Page wiring.** `page.tsx` passes `prId` to `OverviewTab`; when a review run
  finishes, the intent query is invalidated, because a review may have derived or
  refreshed the intent.
- **Strings** live in `messages/en/prReview.json`: an `intent.*` block (title, inScope,
  outOfScope, confidence.{high,medium,low}, lowHint, sources, status.*, reason.*, stale,
  rederive, derive, deriving, empty, emptyHint, error, missingContext) and
  `finding.outOfScope`.
- **Structure.** The card is a route-private folder `IntentCard/` with `IntentCard.tsx`,
  `index.ts`, `styles.ts`, `helpers.ts` (maps confidence and reason to message keys) and
  `IntentCard.test.tsx`.

## Acceptance criteria

- With a stored intent the Overview tab shows the summary, both scope lists, the
  confidence badge and the sources with their status.
- An unavailable source shows its reason; the card never shows a source as fetched when
  the server reported it unavailable.
- A `low` confidence intent shows the hint; the badge text follows the server value, not a
  client calculation.
- A stale intent shows the *stale* badge and *Re-derive*; clicking it sends
  `POST /pulls/:id/intent/derive` and the card then shows the new record without a reload.
- A fresh intent shows no stale badge but still offers *Re-derive*.
- With no intent the card shows the empty state and *Derive*; clicking it derives and
  shows the full card.
- A failed derive shows a toast and keeps the previous card.
- Finishing a review run refreshes the card.
- A finding with `scope === 'out'` shows the chip; `in`, `null` and missing show none.
- The summary and lists are rendered as plain text (no HTML), the icon-only controls
  have an `aria-label`, and list items have stable keys.
- No hard-coded English in the new components; no `fetch` in components.
- `IntentCard.test.tsx` and `FindingCard.test.tsx` pass; `pnpm test` and `pnpm typecheck` pass.

## Out of scope

- Editing the summary or the scope lists by hand.
- Risk areas, Blast radius and Smart Diff.
- Opening or fetching a source (including Jira) from the card.
- A setting for filtering out-of-scope findings; the filter runs on the server.
- Hiding or toggling the out-of-scope findings in the list.
