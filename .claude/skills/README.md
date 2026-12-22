# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.claude/skills/` with a symlink at `.cursor/skills/ → ../.claude/skills` for Cursor compatibility. Shared with the team via version control.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [onion-architecture](onion-architecture/SKILL.md) | Backend | Onion layering for server/ and reviewer-core: rings, ports & adapters, `pnpm lint:arch`; version and sources in its [README](onion-architecture/README.md) |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [frontend-ui-architecture](frontend-ui-architecture/SKILL.md) | Frontend | Code placement and boundaries: components, constants, helpers/utils, business-logic layers |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [spec-writing](spec-writing/SKILL.md) | Specs | EARS acceptance criteria, testability, coverage, AC stability, contract vs implementation detail, untrusted inputs; worked example |
| [spec-analysis](spec-analysis/SKILL.md) | Specs | Pre-spec analysis: missing states, edge cases, module interactions, UX heuristics, decisions with evidence and defaults |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |
| [engineering-insights](engineering-insights/SKILL.md) | Shared | Capture non-obvious findings into the package INSIGHTS.md (append-only) |
| [sdd](sdd/SKILL.md) | Shared | Spec-driven run of a feature (manual `/sdd` only): spec → plan → code and tests → reviews → bounded fix loop; resumable with `/sdd resume <slug>` |
| [workflow-retro](workflow-retro/SKILL.md) | Shared | Retrospective of a multi-agent run (manual `/workflow-retro` only, `deep` also digs into the transcripts): agents, order, tokens, per-agent difficulties, duplicates and misses, numbered proposals; writes `docs/retro/ledger.md` |
| [pr-self-review](pr-self-review/SKILL.md) | Shared | Pre-PR gate (manual `/pr-self-review` only): routes the local diff to the owning skills, runs typecheck/lint:arch, blocks `gh pr create` on unwaived criticals |

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.mdc`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)

A new implementation skill must also be added to `pr-self-review/routing.json` and to the `skills:` list of `implementation-planner`, `implementer` and `test-writer` in `.claude/agents/` (see [../agents/README.md](../agents/README.md)).
