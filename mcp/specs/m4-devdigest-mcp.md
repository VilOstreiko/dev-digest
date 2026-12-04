# DevDigest MCP server

## Goal

Let Claude Code use DevDigest from a coding session: list the reviewer agents, run one on a
pull request, read its verdict and findings, and read a repository's conventions. A local
stdio MCP server (`@devdigest/mcp`, binary `devdigest-mcp`) is a thin HTTP client of the
running Fastify API, registered at project scope through a root `.mcp.json`.

## Scope

- **Package.** `mcp/`, own `package.json` and `package-lock.json` (npm), Node 20+, no
  imports from `server/`, `client/` or `reviewer-core/`, no secrets. Only the configured
  `DEVDIGEST_API_URL` (default `http://localhost:3001`) is called.
- **SDK.** MCP TypeScript SDK v2 (`@modelcontextprotocol/server`, zod v4), exact versions;
  v1 `@modelcontextprotocol/sdk` 1.x is the fallback, recorded in `mcp/INSIGHTS.md`.
- **Transport.** stdio. stdout carries only the protocol; logs go to stderr.
- **Tools** (names are a stable contract, registered in this order):
  1. `devdigest_list_agents` — read; lists agents, never returns `system_prompt`.
  2. `devdigest_run_agent_on_pr` — the only write tool; costs LLM calls; waits up to
     `wait_seconds` (default 90, max 120), else returns `run_id` and a next step; reports
     `reused` when the server returned an already running run.
  3. `devdigest_get_findings` — `repo` + `pr` (required) with an optional `run_id`
     filter (+ `agent`, `severity`
     as "this level and above", `limit`); unfinished runs are reported as a status.
  4. `devdigest_get_conventions` — `status` defaults to `accepted`.
  5. `devdigest_get_blast_radius` — honest `not_implemented` stub, makes no API call.
- **Prompt.** `review-pr` (args `repo`, `pr`, optional `agent`).
- **Inputs.** Flat: `repo` ("owner/name"), `pr` (integer), `agent` (id, or an exact unique
  name), `run_id`, simple enums; `response_format` is `concise` (default) or `detailed`.
- **Outputs.** Compact Markdown `content` plus `structuredContent` with an `outputSchema`;
  every response stays under about 10k tokens.
- **Annotations.** Read tools: `readOnlyHint: true, destructiveHint: false,
  idempotentHint: true, openWorldHint: false`. Run tool: `readOnlyHint: false,
  destructiveHint: false, idempotentHint: false, openWorldHint: true`.
- **Instructions.** Server `instructions` of 300-600 chars; no `_meta["anthropic/alwaysLoad"]`.
- **Errors.** `isError: true` with an actionable next step and no stack trace; validation
  errors are tool execution errors. A failed or cancelled run is a normal result.
- **Server dependency.** The idempotent `POST /pulls/:id/review` with `reused`.
  Run state comes from `GET /pulls/:id/runs` and
  `GET /pulls/:id/reviews`. The guard against a second paid run lives in the
  server, not in the MCP.
- **Wiring.** Root `.mcp.json` runs `node mcp/dist/index.js`; `scripts/dev.sh --mcp` builds
  `mcp/` and keeps `dist/` fresh; CI workflow `mcp.yml`.

## Acceptance criteria

- `listTools` returns exactly `devdigest_list_agents`, `devdigest_run_agent_on_pr`,
  `devdigest_get_findings`, `devdigest_get_conventions`, `devdigest_get_blast_radius`, in that
  order, with the annotations above and no nested object inputs.
- Server `instructions` are 300-600 chars; no `alwaysLoad` meta; `review-pr` is listed.
- The run tool returns a review within the wait, or `run_id` plus a next step, and passes
  `reused` through from the API.
- `get_findings` takes `repo` + `pr` (required) with an optional `run_id` filter; filters and the truncation hint work.
- `get_conventions` defaults to `accepted`.
- Blast radius returns `not_implemented` as a non-error result.
- Every error case returns `isError` text with a next step and no stack.
- Nothing is written to stdout except the protocol (a test checks it).
- `npm run typecheck`, `npm test` and `npm run build` pass in `mcp/`; the smoke script shows
  every response under 10k estimated tokens.
- Docs exist: `mcp/README.md`, `mcp/CLAUDE.md`, `mcp/INSIGHTS.md`.

## Out of scope

- Tool evals; conventions as an MCP resource; a real blast-radius implementation.
- SSE-based waiting; an HTTP transport; publishing to npm.
- Client UI changes; schema or migration changes.
