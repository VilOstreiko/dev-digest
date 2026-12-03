# Development Plan: Four new project subagents (test-writer, architecture-reviewer, plan-verifier, doc-writer)
Status: READY
Slug: add-four-project-subagents

## Goal
Add four leaf subagents under `.claude/agents/`, the guard hooks they need, a root `docs/` index, and an updated agents map. Done when:
- each agent file has documented frontmatter only;
- every write or read-only limit is enforced by the tool list or a hook, not only by the prompt;
- the guard scripts pass the piped-JSON acceptance checks below;
- `.claude/agents/README.md` shows all seven agents in the overview, flow, per-agent sections, skills lists and sources table.

## Scope
- In: `.claude/agents/*.md`, `.claude/agents/hooks/*.mjs`, `.claude/agents/README.md`, `.claude/skills/README.md` (sync rule), `docs/README.md` (new), one link line in root `README.md`.
- Out: product code in `client/`, `server/`, `reviewer-core/`, `e2e/`. Also out: `routing.json` paths, a security-review agent, adding test dependencies, commits and pushes.

## Context applied
- `.claude/agents/README.md:5,9-13` — every agent is a leaf; the overview table has 6 columns. New rows follow the same shape.
- `.claude/agents/README.md:17-30` — the current flow already reserves a slot for "architecture & security review agents" after `implementer`.
- `.claude/agents/README.md:112` and `.claude/skills/README.md:45` — sync rule: `routing.json` plus the planner and implementer `skills:` lists. It must grow to cover any agent that preloads the full set.
- `.claude/agents/implementer.md:18-23`, `hooks/implementer-guard.mjs:4-20,41-49` — the existing PreToolUse guard: Bash denylist, protected paths, exit 2.
- `.claude/agents/researcher.md:15` — its read-only Bash rests on the prompt only (README:37). The new reviewers must not repeat that weakness.
- `.claude/skills/pr-self-review/routing.json:38-84` — test files under `client/src/app/**` map to four frontend skills. `server/test/**` and `reviewer-core/test/**` match no primary skill, only `zod`/`typescript-expert`. So the skills for a test must be routing(test file) ∪ routing(file under test).
- `.claude/skills/pr-self-review/SKILL.md:26-31` — `route.mjs` exits 12 only for skills missing from routing. New agents add no skill, so `routing.json` stays unchanged.
- `TESTING.md:8-23,77-90` — the typological strategy (one happy path plus the edge that matters), mock via `server/src/adapters/mocks.ts`, `.it.test.ts` for Postgres, deterministic e2e JSON flows.
- `.claude/skills/onion-architecture/references/testing.md:5-29` — test type and file name per ring.
- `client/src/test/render.tsx:7` — `renderWithProviders` is the client test harness.
- `client/package.json:28-29` — only `@testing-library/react` and `jest-dom` are installed. There is no `user-event` or `msw`. About 25 existing tests use `fireEvent`/`vi.mock`. This conflicts with `react-testing-library` ("ALWAYS userEvent", "MSW preferred").
- `server/package.json:12-15` — `lint:arch` = `lint:arch:imports` (depcruise) + `lint:arch:routes`. `lint:arch:baseline` and `check-route-container-calls.mjs --update` (`server/scripts/check-route-container-calls.mjs:43-44`) write baselines.
- `server/.dependency-cruiser.cjs:9-100` — 10 named `onion-*` rules. The client has no eslint or depcruise boundary config, so client boundaries are checked only by reading code.
- `server/INSIGHTS.md:18,33,35` — symlinked `node_modules` breaks `lint:arch`; `lint:arch:routes` already fails on main; a missing `reviewer-core` install breaks the typecheck.
- `client/INSIGHTS.md:14,23` — the client imports only types from shared; the two `vendor/shared` copies have drifted.
- `.claude/skills/onion-architecture/SKILL.md:48,111` — the hard rules and the numbered review-report format with `introduced | extends-legacy | pre-existing` tags.
- `server/docs/README.md:7-15` (same file in `client/`, `reviewer-core/`, `e2e/`) — package `docs/` folders exist with the convention "one topic per file, kebab-case, add an index line".
- `server/specs/README.md:12-21` — specs have "Acceptance criteria". plan-verifier traces them.
- `docs/agent-prompts/README.md:15-17` — these files mirror DB prompts and are edited together with `PUT /agents`. doc-writer must not touch them.
- `README.md:60-64,87` — there is no docs link yet. "Plan Verifier" is a product M6 feature, which collides with the agent name.

## Affected modules
| Package | Module / folder | Layer |
|---|---|---|
| tooling | `.claude/agents/` | agent definitions |
| tooling | `.claude/agents/hooks/` | PreToolUse guards |
| docs | `docs/README.md`, root `README.md` | documentation index |

## Constraints
- No new comments in any file, including `.mjs` and markdown frontmatter (user global rule).
- English only in repo files. No commit, no push.
- Use only documented frontmatter fields: `name, description, model, tools, disallowedTools, skills, hooks`.
- Every new agent denies `Agent` and `Skill`.
- Hooks block with exit 2 and a reason on stderr.
- Never let a guard allow baseline rewrites, `db:migrate` or `db:seed` on the shared DB, or edits to `client/src/vendor/ui/`.

## Steps

### S1 Generalise the write guard
- Files:
  - create `.claude/agents/hooks/write-guard.mjs` — the current `implementer-guard.mjs` logic plus `--profile implementer|test-writer|doc-writer`.
    - Every profile keeps the existing `BASH_RULES` and `PROTECTED_PATHS`.
    - `test-writer` adds:
      - an Edit/Write allowlist: `^client/.+\.test\.(ts|tsx)$`, `^client/src/test/`, `^server/test/`, `^reviewer-core/test/`;
      - Bash blocks on `vitest … (-u|--update)`, `pnpm add`, and `npm (i|install) <name>`. Plain `pnpm install --frozen-lockfile` and `npm install` stay allowed.
    - `doc-writer` adds an Edit/Write allowlist: `^docs/(?!agent-prompts/).+\.md$` and `^(server|client|reviewer-core|e2e)/docs/.+\.md$`.
    - The block message is prefixed with the profile name.
  - modify `.claude/agents/implementer.md:23` — command becomes `node "$CLAUDE_PROJECT_DIR/.claude/agents/hooks/write-guard.mjs" --profile implementer`.
  - delete `.claude/agents/hooks/implementer-guard.mjs` — as the LAST action of the whole run (see Amendments A1).
- Tests: no test infrastructure for `.claude` scripts. Acceptance uses piped JSON.
- Acceptance (exit codes):
  - `git push` → 2 under every profile.
  - Edit `client/src/app/x/Foo.tsx` with `--profile test-writer` → 2; `Foo.test.tsx` → 0.
  - Write `docs/features/m2-skills.md` with `--profile doc-writer` → 0; `docs/agent-prompts/general-reviewer.md` → 2; `README.md` → 2.
  - Implementer profile: same results as today for the README example.
- Depends on: —

### S2 Read-only Bash guard
- Files: create `.claude/agents/hooks/readonly-bash-guard.mjs` — deny by default.
  - Split the command on `&&`, `||`, `;`, `|`. Reject `>`/`>>` (except `2>&1`), `tee`, `$(`, backticks, `xargs`, `sed -i`, `find -delete|-exec`.
  - Each segment must match an allowlist:
    - `cd`;
    - `git diff|log|show|status|merge-base|rev-parse|ls-files|grep|blame` (no `--output`);
    - `pnpm [-s] lint:arch[:imports|:routes]`, `pnpm typecheck`, `pnpm test`, `pnpm exec vitest run …` (no `-u|--update`);
    - `npm test`, `npm run typecheck`;
    - `npx depcruise … --output-type err` (no `--output-to`);
    - `ls|cat|rg|grep|wc|head|tail|diff|cmp|find`.
  - Explicitly reject `lint:arch:baseline`, `--update`, `db:*`, and any install.
- Acceptance:
  - `pnpm -s lint:arch:imports` → 0; `pnpm lint:arch:baseline` → 2; `git diff origin/main... > x` → 2; `rm -rf a` → 2.
  - `diff -r server/src/vendor/shared client/src/vendor/shared` → 0.
- Depends on: —

### S3 `test-writer.md`
- Files: create `.claude/agents/test-writer.md`.
- Frontmatter:
  - `model: sonnet` — it executes against a defined target, like implementer.
  - `tools: Read, Grep, Glob, Edit, Write, Bash`; `disallowedTools: Skill, Agent, NotebookEdit, WebSearch, WebFetch`.
  - `skills:` the same ten as implementer.
  - `hooks: PreToolUse matcher "Bash|Edit|Write"` → `write-guard.mjs --profile test-writer`.
  - The description names triggers ("add tests for…", plan steps with missing tests, reviewer findings about coverage) and boundaries ("never changes production code, no e2e flows, no new dependencies").
- Input: either a plan path plus step IDs, or a list of source files and the behaviours to cover.
- Prompt body:
  - Clarification gate: no target, or no observable behaviour.
  - Skill selection rule: routing(test) ∪ routing(file under test).
  - Placement:
    - client: colocated `<Name>.test.tsx` using `renderWithProviders`;
    - server: `server/test/<m>-<layer>.test.ts`, with `.it.test.ts` for anything importing `test/helpers/pg.ts`;
    - reviewer-core: `reviewer-core/test/*.test.ts` with a stubbed `LLMProvider`.
  - Follow the typological strategy of `TESTING.md`.
  - Repo tooling wins over `react-testing-library` where deps are missing: no `user-event`/`msw`, so follow the neighbours. Record the conflict as an insight candidate.
  - Every new assertion is seen failing once by temporarily inverting it inside the test file.
  - Stop rules:
    - a source change is needed for testability → BLOCKED;
    - a product defect is found → keep the failing test, Status PARTIAL, attach evidence;
    - three failed fix attempts.
  - `.it.test.ts` that self-skip without Docker are reported as "not run", never as "pass".
- Output (≈800 words): `# Test Report` / `Status: DONE|PARTIAL|BLOCKED`, then:
  - Tests (file · cases · behaviour · kind · skills applied)
  - Verification (command · exit · tail)
  - Product defects found
  - Not covered and why (including e2e candidates)
  - Insight candidates
  - Not done
- Not responsible for: production code, e2e flows, fixtures in `src/`, coverage targets, review.
- Depends on: S1

### S4 `architecture-reviewer.md`
- Files: create `.claude/agents/architecture-reviewer.md`.
- Frontmatter:
  - `model: opus` — responsibility checks need judgment, not only import rules.
  - `tools: Read, Grep, Glob, Bash`; `disallowedTools: Write, Edit, NotebookEdit, Skill, Agent, WebSearch, WebFetch`.
  - `skills: onion-architecture, frontend-ui-architecture`.
  - `hooks: PreToolUse matcher "Bash"` → `readonly-bash-guard.mjs`.
  - Read-only stands on three layers: the tool list (no Write/Edit), the deny-by-default Bash allowlist, and the prompt.
- Input: base ref (default `origin/main`). Optionally the plan path and the implementer's "Handoff to reviewers".
- Checks, each tied to a source:
  - onion hard rules 1–9 (`onion-architecture/SKILL.md:48`) and `references/legacy.md`;
  - `pnpm -s lint:arch:imports` plus `lint:arch:routes` vs baseline (pre-existing per `server/INSIGHTS.md:33`);
  - new modules registered in `server/src/modules/index.ts`;
  - every client API call has a route;
  - contract files touched in one `vendor/shared` copy are mirrored in the other (pre-existing drift is not a finding);
  - the client imports only types from shared;
  - no cross-route imports or `fetch` outside `lib/api.ts` (`frontend-ui-architecture/SKILL.md:167,194`);
  - reviewer-core stays SDK-free.
  - If `node_modules` is missing, it never installs. It marks the mechanical check "not run" and continues statically.
- Output (≈1,000 words): `# Architecture Review` / `Verdict: CLEAN|FINDINGS|INCOMPLETE`, then:
  - Mechanical checks (command · exit · tail)
  - Findings: a numbered list, most severe first. Each finding has tag, severity, `path:line`, rule source (`skill:line`, depcruise rule name, or `CLAUDE.md:line`), quoted code (≤3 lines) and a fix direction.
  - Not checked
  - Not found
  - A finding without all of `path:line`, rule source and quote is dropped.
- Not responsible for: security, style, test quality, plan conformance, fixing.
- Depends on: S2

### S5 `plan-verifier.md`
- Files: create `.claude/agents/plan-verifier.md`.
- Frontmatter:
  - `model: opus` — a false "met" defeats the agent.
  - Tools and hook as in S4. No preloaded skills: it reads a step's named `SKILL.md` with Read only when a quoted rule needs its context.
- Input: `.claude/plans/<slug>.md` (must be READY), optional spec paths, base ref.
- Gate: no plan, or plan not READY → `Status: BLOCKED`.
- Method:
  - Enumerate requirement IDs mechanically from the plan:
    - Goal done-criteria `G#`;
    - each step's Files, Tests and Acceptance `S#.f/t/a`;
    - Constraints `C#`;
    - Scope-Out `O#`;
    - spec acceptance criteria `SP#`.
  - Diff the file list against the plan's files (an unplanned file is a factual row, not advice).
  - Run the plan's Verification commands to prove acceptance.
- Anti-generic rules in the prompt:
  - Every row needs evidence: `path:line` plus a quote, or a command with its exit code.
  - "met" requires positive evidence; missing evidence means "not verifiable", never "met".
  - No recommendations, "consider", best-practice or style remarks, and no section for them.
  - Anything not traceable to a requirement ID is omitted.
- Output (≈1,200 words): `# Plan Verification: <title>` / `Status: VERIFIED|GAPS|BLOCKED`, then:
  - Summary counts
  - Traceability matrix (ID · requirement quoted with plan line · verdict met/partial/not met/not verifiable · evidence · gap in one factual sentence)
  - Unplanned changes
  - Commands run
  - Not found
  - VERIFIED only if every row is met.
- Not responsible for: architecture or security judgement, suggesting improvements, editing the plan.
- Depends on: S2

### S6 `doc-writer.md` and the docs index
- Files:
  - create `.claude/agents/doc-writer.md`.
    - Frontmatter:
      - `model: sonnet`;
      - `tools: Read, Grep, Glob, Edit, Write`; `disallowedTools: Bash, NotebookEdit, Skill, Agent, WebSearch, WebFetch`;
      - `skills: mermaid-diagram`;
      - `hooks: PreToolUse "Edit|Write"` → `write-guard.mjs --profile doc-writer`.
    - Input: a plan path plus the implementation report, or other material paths.
    - Rules:
      - document only what the code does, and cite paths;
      - when plan and code differ, the code wins and the divergence is noted;
      - link to specs, never copy them;
      - one topic per kebab-case file, and add the index line in the same change;
      - use diagrams only where they clarify, with the mermaid type chosen by the skill's decision guide;
      - never touch `docs/agent-prompts/`, `INSIGHTS.md` or READMEs outside `docs/`.
    - Output: written files plus a Doc Report (≈500 words): files · section · diagrams · sources used · unverified claims · Not found.
  - create `docs/README.md` with:
    - purpose;
    - conventions (one topic per file, kebab-case, `features/<milestone>-<feature>.md`, `decisions/NNNN-<title>.md`);
    - sections: `architecture/`, `features/`, `how-to/`, `decisions/`, `agent-prompts/` (existing; synced with DB);
    - a mapping table from kind of material to section:
      | Material | Section |
      |---|---|
      | cross-package implemented feature plan | `docs/features/` |
      | single-package feature | `<pkg>/docs/` |
      | new module, layer or data flow | `docs/architecture/` or `<pkg>/docs/` |
      | runbook or procedure | `docs/how-to/` |
      | decision with alternatives | `docs/decisions/` |
      | spec | link only |
      | reviewer prompt | not doc-writer |
    - Section folders are created lazily, on the first document.
  - modify `README.md:60-64` — add one line linking `docs/README.md`.
- Acceptance: S1 doc-writer profile checks pass, and `docs/README.md` links resolve.
- Depends on: S1

### S7 Agents map and sync rule
- Files:
  - modify `.claude/agents/README.md`:
    - line 5: "All seven…";
    - 9-13: four new overview rows;
    - 17-30: new flow (below);
    - after 61: four per-agent sections in the existing shape;
    - 63-93: add rows to the sources tables (use the Sources section of this plan), with *inference* marks;
    - 95-112: skills lists — add test-writer to the sync rule, list the architecture-reviewer subset, plan-verifier none, doc-writer `mermaid-diagram`, and move `mermaid-diagram` out of the "not preloaded" table;
    - 114-126: rename the section to "Guards", describe both scripts and their profiles, and update the test example path.
  - modify `.claude/skills/README.md:45` — the sync list becomes "planner, implementer and test-writer".
- Flow to write:
  ```
  task ─▶ planner ─▶ plan ─▶ user approves ─▶ implementer ─▶ [test-writer if tests missing]
     ─▶ architecture-reviewer ∥ plan-verifier (∥ security review) ─▶ fixes via implementer
     ─▶ doc-writer ─▶ /pr-self-review ─▶ user commits
  ```
  doc-writer runs before `/pr-self-review` because any edit changes the gate fingerprint. test-writer is also callable standalone.
- Acceptance: every agent file linked from the README exists; Grep shows no `implementer-guard` references remain.
- Depends on: S1–S6

## Contract & cross-package changes
- None to `@devdigest/shared`, routes or schema. `routing.json` is unchanged because no new skill is added.

## Verification commands
1. tooling: `node --check .claude/agents/hooks/write-guard.mjs && node --check .claude/agents/hooks/readonly-bash-guard.mjs`
2. tooling: the piped-JSON cases in S1 and S2, `echo '<json>' | node <script> [--profile p]; echo $?`
3. tooling: `grep -rn "implementer-guard" .claude` → no output
4. tooling: `git diff -U0 | grep '^+' | grep -nE '^\+\s*(//|/\*)'` on `.mjs` files → no new comments

## Risks
- Renaming the guard breaks implementer if one path is missed. Mitigation: S7 grep check and Amendment A1.
- A Bash allowlist can still have side effects (vitest cache, testcontainers). Accepted as outside the repo tree; document in README.
- A regex Bash parser can be bypassed by exotic quoting. Deny by default keeps the failure mode "blocked".
- Overlap with `/pr-self-review` (onion subagent, api-contract and vendor checks). architecture-reviewer is earlier and advisory; the gate stays authoritative.

## Decisions (user, 2026-11-29)
1. Keep the name `plan-verifier`; its description says it verifies Claude development plans, not the product's M6 Plan Verifier feature.
2. test-writer never writes `e2e/specs/*.flow.json`; it lists e2e candidates under "Not covered".
3. Do not add `@testing-library/user-event` in this plan; follow neighbouring tests.
4. Do not change `routing.json`; test-writer uses the union rule.
5. Rename the guard to `write-guard.mjs` with profiles.
6. architecture-reviewer and plan-verifier get Bash behind the deny-by-default allowlist.
7. Sources were re-verified by fetching; see Sources. Unconfirmed claims are reworded or marked *inference*.
8. Fitness functions: cite the Thoughtworks wording ("how close an architecture is to achieving an architectural aim"); do not claim "objective, automated" from it.
9. ISO/IEC/IEEE 29148 is dropped as a source. Traceability rests on spec-kit and Claude Code best practices.
10. "Report only verified findings" stays as a rule marked *inference*, backed by the confirmed "skip style" and "will always find something" quotes.
11. architecture-reviewer severity scale stays `blocker / warning / nit`, aligned with dependency-cruiser `error / warn / info`.

## Amendments (from the source verification)
- A1. Delete `implementer-guard.mjs` only after `implementer.md` points to `write-guard.mjs` and all other steps are done: the running implementer session still calls the old hook path.
- A2. plan-verifier: `VERIFIED` with zero gaps is an explicit valid outcome; the length or detail of evidence never changes a verdict (verbosity bias).
- A3. architecture-reviewer: `CLEAN` is an explicit valid outcome; it reviews architectural integrity only and skips style.
- A4. test-writer: `TESTING.md` is authoritative; the test pyramid and testing trophy are background only. Query priority follows Testing Library (`getByRole` first, `getByTestId` last). Time is pinned with `vi.useFakeTimers` / `vi.setSystemTime` and restored after each test. Stryker is not added; the "see it fail" check stays manual.
- A5. doc-writer: ADRs in `docs/decisions/` use Nygard's sections (Title, Status, Context, Decision, Consequences), one decision per record, sequential numbers. No C4 code-level diagrams. One Diátaxis type per page; tutorials are out of scope.

## Sources
Fetched 2026-11-29. "Partial" means the page supports only the reworded claim given here.

| Practice | Source | Status | Applied in |
|---|---|---|---|
| A fresh subagent reviews the diff without the author's reasoning | [Claude Code best practices](https://code.claude.com/docs/en/best-practices) | confirmed | architecture-reviewer, plan-verifier |
| A reviewer with only `Read, Grep, Glob` is enforced read-only by Claude Code | Claude Code best practices | confirmed | S2, S4, S5 |
| Review against a spec: check every requirement, report gaps, skip style | Claude Code best practices | confirmed | plan-verifier anti-generic rules |
| "A reviewer that's asked to find problems will always find something" | Claude Code best practices | confirmed | A2, A3 |
| Report only verified findings | *inference* from the two rows above | inference | S4 finding drop rule |
| Bash in a read-only subagent can still write; use a hook | [Subagents](https://code.claude.com/docs/en/sub-agents) | confirmed | S2 |
| Look at design first; mark optional points "Nit" | [Google eng-practices](https://google.github.io/eng-practices/review/reviewer/looking-for.html) | confirmed | S4 severity |
| Boundaries as named `forbidden` / `allowed` rules with severity | [dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md) | confirmed | S4, Decision 11 |
| Fitness function: how close an architecture is to its aim | [Thoughtworks](https://www.thoughtworks.com/insights/articles/fitness-function-driven-development) | partial | S4 mechanical checks |
| Architecture rules as TypeScript tests | [ArchUnitTS](https://github.com/LukasNiessen/ArchUnitTS) | confirmed | README background |
| Dependency policies enforced by ESLint | [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) | confirmed | README background (client has no boundary lint) |
| Code cannot depend on layers further out from the core | [Palermo, Onion Architecture](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/) | confirmed | S4 |
| Features trace to acceptance criteria; checklists as tests for the spec | [spec-kit spec-driven.md](https://github.com/github/spec-kit/blob/main/spec-driven.md) | confirmed | S5 |
| Analysis is strictly read-only; coverage gaps and conflicts as findings | [spec-kit analyze.md](https://github.com/github/spec-kit/blob/main/templates/commands/analyze.md) | confirmed | S5 |
| Specs: requirements, design, tasks; EARS acceptance criteria | [Kiro specs](https://kiro.dev/docs/specs/), [feature specs](https://kiro.dev/docs/specs/feature-specs/) | confirmed | S5 requirement IDs |
| LLM judges have position, verbosity and self-enhancement biases | [Zheng et al.](https://arxiv.org/abs/2306.05685) | confirmed | A2 |
| Mostly integration tests; do not chase coverage; fewer mocks | [Kent C. Dodds, Write tests](https://kentcdodds.com/blog/write-tests) | confirmed | S3, A4 |
| Many unit tests, very few end-to-end | [Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) | confirmed | A4 background |
| Tests should resemble how the software is used | [Testing Library principles](https://testing-library.com/docs/guiding-principles/) | confirmed | S3 |
| Query priority: `getByRole` first | [Testing Library queries](https://testing-library.com/docs/queries/about/#priority) | confirmed | A4 |
| `inject`, app built separately from `listen` | [Fastify Testing](https://fastify.dev/docs/latest/Guides/Testing/) | confirmed | S3 server |
| Real services in throwaway containers instead of mocks | [Testcontainers](https://testcontainers.com/) | confirmed | S3 `.it.test.ts` |
| Fake timers and system time control | [Vitest vi](https://vitest.dev/api/vi.html) | confirmed | A4 |
| A surviving mutant probably means a missing test | [Stryker](https://stryker-mutator.io/docs/) | confirmed | S3 "see it fail" |
| Write a failing test first; give the agent a check to run | Claude Code best practices | confirmed | S3 |
| Do not remove or edit tests to pass; no hard-coding | [Anthropic prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) | confirmed | S3 |
| Four documentation types, kept distinct | [Diátaxis](https://diataxis.fr/) | partial (no verbatim "do not mix") | S6, A5 |
| ADR: one decision per record, sequential numbers, Context/Decision/Status/Consequences | [Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions.html), [adr.github.io](https://adr.github.io/) | confirmed | S6, A5 |
| C4 levels; code level is optional | [C4 model](https://c4model.com/diagrams/code) | confirmed | A5 |
| Mermaid in fenced code blocks | [GitHub docs](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams) | confirmed | S6 |
| Docs with code tools: Git, review, automated tests | [Write the Docs](https://www.writethedocs.org/guide/docs-as-code/) | confirmed | S6 |
| "you", active voice, sentence-case headings | [Google developer style](https://developers.google.com/style/highlights) | confirmed | S6 |

## Not found
- Client boundary lint (eslint boundaries, `no-restricted-paths`, depcruise): none in `client/`, `reviewer-core/`, `e2e/`.
- `msw` and `@testing-library/user-event` in `client/package.json`: not installed.
- A test harness for `.claude/**/*.mjs` scripts: none.
- ISO/IEC/IEEE 29148 text: paywalled, not verified.
