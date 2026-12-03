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
