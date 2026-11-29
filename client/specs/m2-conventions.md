# Conventions extractor (client)

## Goal

Give each repo a Conventions page in the Skills Lab where the user runs an
extraction, reviews the evidence-backed candidates, accepts or rejects them, and
turns the accepted ones into a skill — following the Conventions designs.

## Scope

- **Navigation.** A *Conventions* item in the SKILLS LAB sidebar section after
  Agents, linking to `/repos/:repoId/conventions` for the active repo.
- **Page** (`/repos/:repoId/conventions`), crumbs *Skills Lab › Conventions*.
  - **Empty state** until the first scan: icon, title, body, *Run extraction*.
  - **Header**: "Conventions in <repo>", "Detected from N sample files · last scan
    <relative time>", *Re-scan* (spinner while running).
  - **Toolbar**: *Deselect all* (accepted → pending), "X of Y accepted",
    *Create skill* (disabled when nothing is accepted).
  - **Errors**: a load failure shows an error state; a failed extraction shows a
    banner with the server's message (e.g. repo not cloned, missing API key).
  - After an extraction a toast reports added / merged / dropped / skipped counts.
- **Candidate card.**
  - Rule text, editable inline (Enter / Save, Esc cancels).
  - Evidence block: `path:start-end` links to the file on GitHub at that commit
    and line range (new tab), snippet, copy button, remove-proof button when there
    is more than one. The first proof is shown; *Show N more* reveals the rest.
  - Confidence bar with percentage (green ≥ 80 %, amber below).
  - *Accept* / *Accepted* and *Reject* buttons; a rejected card is dimmed and
    offers *Undo*.
- **Create skill modal.** Banner "Merged from N accepted conventions in <repo>",
  Name *, Description, Type, Enabled toggle, Skill body * editor with file name,
  "unsaved" badge and token estimate. Saves with `POST /skills`, or `PUT /skills/:id`
  when the repo's conventions skill already exists (a new version). The footer
  shows the version it will be saved as. A name clash shows an inline error.
  After a successful save the app opens the skill's setup page
  (`/skills/:id?tab=config`).
- **Agent linking** uses the existing agent Skills tab; no change there.
- All strings live in `messages/en/conventions.json`.

## Acceptance criteria

- Running the extraction shows the found candidates on the page.
- Each candidate can be accepted or rejected, and the decision can be undone.
- The skill modal is prefilled only from accepted candidates; name, description
  and body can be edited before saving.
- Saving the skill opens its setup page in the Skills editor.
- Each proof shows file and snippet, and its link opens the file on GitHub at the lines.
- The page shows the empty state before the first scan and a clear error when
  loading or extracting fails.
- Re-scan does not add duplicates of existing candidates.
- No hard-coded English in the new components.

## Out of scope

- Filtering or searching candidates.
- Editing evidence text.
- Linking the skill to an agent from this page.
