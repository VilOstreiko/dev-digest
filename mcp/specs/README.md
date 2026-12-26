# mcp specs

Feature specs for `mcp/` (`@devdigest/mcp`), written before and kept current during implementation.
Read the relevant spec before implementing a feature.

## Conventions

- Only specs for features that touch this package alone. A feature that touches two or
  more packages has one spec in the top-level [`specs/`](../../specs/README.md).
- One spec per feature: `YYYY-MM-DD-<feature-slug>.md`, Spec ID
  `SPEC-YYYY-MM-DD-<feature-slug>`. Specs are written by the
  [`spec-creator`](../../.claude/agents/spec-creator.md) agent.
- Add a line to the index below when you add a spec.
- When the required behaviour changes after the merge, write a new spec that supersedes the old one.
- Older specs keep their `<milestone>-<feature>.md` name and layout.

## Template

The format (template, EARS acceptance criteria, statuses) is defined in
[`specs/README.md`](../../specs/README.md#template).

## Index

- [m4-devdigest-mcp.md](m4-devdigest-mcp.md) — stdio MCP server: five `devdigest_*` tools and the `review-pr` prompt over the DevDigest API, including the blast-radius map
