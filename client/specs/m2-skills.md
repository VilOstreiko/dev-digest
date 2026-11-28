# Skills for review agents (client)

## Goal

Give users a Skills page to create, edit, version and import skills, and a Skills
tab in the agent editor to attach, enable and order the skills an agent uses —
following the Skills Lab designs.

## Scope

- **Navigation.** A **SKILLS LAB** sidebar section with Skills (`/skills`) and
  Agents (moved from WORKSPACE). Routes and shortcuts for Agents are unchanged.
- **Skills list** (`/skills`). Card grid: name, type badge, source, description,
  enabled toggle, linked-agent count. Search. **Add Skill** dropdown with
  *Create skill* and *Import from file*.
- **Skill editor** (`/skills/:id?tab=`). Left column of skill cards, editor on the
  right, tabs:
  - **Config** — name, description (hint: write it as a directive, it is how the
    agent reads the skill), type, markdown body with filename header, "unsaved"
    badge and token estimate, enabled toggle, Save with optional change message.
  - **Preview** — the body rendered as the agent receives it.
  - **Versions** — history with the current version marked, Diff and Restore.
  - **Stats** — used by N agents, runs in 30 days, findings in 30 days, accept rate,
    agents list with links, findings by category donut. Data already in the DB only.
- **Import.** Upload `.md` or `.zip` → server preview → editable name, description
  and type, rendered body, ignored files, warnings and a trust note → Confirm saves.
  Nothing is saved before Confirm.
- **Agent editor → Skills tab.** "X of Y enabled", filter, order hint, rows with a
  drag handle, enable checkbox, name, type badge and remove; *Attach skill*
  picker. Changes save immediately through `PUT /agents/:id/skills`.
- **Agent cards** show the "N skills" chip.
- **Run trace.** The skills section of Prompt assembly shows one block per injected
  skill with its token count, plus the total.
- All strings live in `messages/en/skills.json`, `agents.json` and `runs.json`.

## Acceptance criteria

- A skill can be created and edited in the UI; saving content increments the
  version shown in the header and adds a row to Versions.
- Restoring a version creates a new current version with the old content.
- Importing `server/fixtures/skills/flaky-test-gate.zip` shows the preview with
  `scripts/check-flaky.sh` listed as ignored, and creates the skill only after
  Confirm.
- On an agent's Skills tab the user can attach, toggle, reorder and remove
  skills; the order and toggles survive a reload.
- In the run trace an enabled skill appears as its own block with tokens; a
  disabled one does not appear.

## Out of scope

- Evals tab and "Run on evals".
- Import from URL and community search.
- Conventions and Eval Dashboard nav items.
