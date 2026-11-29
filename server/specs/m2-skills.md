# Skills for review agents (server)

## Goal

Let a workspace keep reusable, text-only review instructions ("skills") in the
database, link them to agents in a chosen order, and inject every enabled linked
skill into the agent's prompt as its own block, visible in the run trace with its
token count.

## Scope

- **Storage.** `skills` is the source of truth (unique `name` per workspace,
  `type` rubric / convention / security / custom, `source` manual / imported / …).
  Every content change (name, description, type, body) bumps `version` and writes a
  `skill_versions` snapshot with an optional change message. Toggling `enabled`
  does not bump the version.
- **Skills API** (`modules/skills`):
  - `GET /skills`, `GET /skills/:id`, `POST /skills`, `PUT /skills/:id`, `DELETE /skills/:id`
  - `GET /skills/:id/versions`, `GET /skills/:id/versions/:version`,
    `POST /skills/:id/versions/:version/restore` (restore = a new version with the old content)
  - `GET /skills/:id/stats` — linked agents, runs in the last 30 days that included
    the skill, their findings by category, accept rate (accepted / decided)
  - `POST /skills/import/preview` — `{ filename, content_base64 }`, `.md` or `.zip`,
    max 1 MB. Returns the parsed skill, the ignored files and warnings. It saves
    nothing; the client saves with `POST /skills` after the user confirms.
- **Import rules.** A `.md` file is parsed as optional YAML frontmatter
  (`name`, `description`, `type`) plus body. In a `.zip` only `SKILL.md` (shallowest
  first, else the first markdown file) is read, in memory; every other entry is
  listed as ignored and never extracted or executed. Unsafe paths, encrypted or
  ZIP64 archives are rejected. Frontmatter fields such as `allowed-tools` are
  dropped with a warning.
- **Agent links** (`modules/agents`): `agent_skills.enabled` per link.
  - `GET /agents/:id/skills` → ordered links with a skill summary
  - `PUT /agents/:id/skills` `{ links: [{ skill_id, enabled }] }` replaces the set
    in order; every skill must belong to the workspace
  - `DELETE /agents/:id/skills/:skillId`
  - `GET /agents` includes `skill_count`
- **Prompt injection** (`reviews/run-executor.ts`). A linked skill reaches the
  prompt only when both the link and the skill are enabled. Blocks keep link
  order. Each block carries the skill name and description. Per-block tokens are
  counted with `container.tokenizer`.
- **Trace.** `prompt_assembly.skill_blocks[]` (`skill_id`, `name`, `version`,
  `tokens`, `text`) and `prompt_assembly.skills_tokens`; both nullish so older
  traces still parse. `run_skills` records which skill versions each run used.
- **Seed.** Test Quality Reviewer with `untested-branches`, `corner-case-checklist`,
  `mock-discipline` linked in that order; API Contract Reviewer with no skills:
  its skills are created in the UI. `flaky-test-gate` is not seeded: it ships as
  `server/fixtures/skills/flaky-test-gate.zip` for the import walk-through.

## Acceptance criteria

- A skill can be created, edited, toggled and deleted through the API; edits
  bump the version and the Versions list shows every snapshot; restore works.
- A duplicate name in the same workspace returns 409.
- Importing `flaky-test-gate.zip` returns a preview with `scripts/check-flaky.sh`
  in `ignored_files`, the dropped `allowed-tools` warning, and creates nothing.
- A run of an agent with linked skills shows one trace block per enabled skill,
  in link order, with tokens; a disabled link or disabled skill is absent from
  both the prompt and the trace.
- `pnpm db:seed` is idempotent: re-running adds no skills or links.
- The control experiment below reproduces on both agents.

## Control experiment

Run each case twice on the same PR: once with the relevant skill links disabled
in the agent's Skills tab, once with them enabled. Re-run the review between the
two (same model, same PR).

**Test Quality.** In a demo repo open a PR that adds:

```ts
export function shippingFee(weightKg: number): number {
  if (weightKg <= 0) throw new Error('weight must be positive');
  if (weightKg > 20) return 25;
  return 5;
}
```

with a single test:

```ts
it('charges the base fee', () => expect(shippingFee(3)).toBe(5));
```

- Skills off: Test Quality Reviewer approves or comments vaguely ("add more tests").
- Skills on: it flags the untested `weightKg > 20` branch and the untested
  `weightKg <= 0` error path, and asks for the boundaries `0`, `20` and `20.01`.

**API Contract.** In a demo repo open a PR that renames a request body field of
an existing route (for example `POST /orders` body `customerId` → `clientId`) and
changes a path parameter from a number to a uuid, without updating callers.

- Skills off (all unchecked): API Contract Reviewer misses or underrates
  the change.
- Skills on: it reports the breaking change at the route schema line, names the
  old and new shape, and suggests a compatible path.

**Inspect the trace.** Open the run → Run trace → Prompt assembly. The skills
block lists each injected skill with its own token count and the total added
tokens; the disabled-skills run has no skills block.

**Trust.** An imported skill is someone else's instructions inside your agent's
prompt. Review its body in the import preview before confirming. Executable parts
of an archive (scripts, hooks, tool permissions) are never extracted or run.

## Out of scope

- Skill evals and "Run on evals".
- Import from a URL or a community catalogue.
- On-demand skill loading through tool calls: bodies are always inlined.
- Per-skill attribution of individual findings (stats count findings of runs that
  included the skill).
