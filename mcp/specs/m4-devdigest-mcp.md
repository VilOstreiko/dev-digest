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
  5. `devdigest_get_blast_radius` — read; the PR page's Blast radius block as a tool (see
     "Blast radius tool" below).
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

### Blast radius tool

`devdigest_get_blast_radius` returns the same map as the Blast radius block on the PR page:
the symbols the PR changes, their callers (file:line, two hops with "via"), the endpoints and
background jobs they reach, symbols too new to be indexed, the index-degraded reason, and the
prior merged PRs that touched the same files.

- **API calls.** After the usual repo/PR resolution: `GET /pulls/:id/blast-radius` and
  `GET /pulls/:id/history`, in parallel, inside the stale-PR-id retry. No server, client or
  contract change.
- **Inputs (flat).** `repo`, `pr`, `limit` (symbols, 1-100, default 20), `response_format`.
- **Read-only.** Never triggers a re-index or `POST /repos/:id/resync`; read annotations.
- **Concise** is at parity with the PR card: stats (symbols, unique caller sites, endpoints,
  background jobs, counted as the card's `blastStats` does), then per symbol every caller
  site `file:line` (with "via" for depth 2), its endpoints and background jobs. Symbols keep
  the server's order. **Detailed** adds per caller the caller name, depth and that caller's
  own endpoints and jobs, the prior PRs' overlapping files, and `index_status` with
  `indexed_sha`.
- **Background jobs** are labelled as on the page: `job:<kind>` → `<kind> (on demand)`; a
  cron expression → `<expr> (<frequency>)` with the page's English frequency words
  (every minute, every N minutes, hourly, every N hours, daily, weekly, monthly); an
  unrecognised expression stays raw. The `job:` prefix is never shown.
- **Degraded index** is a normal result: `degraded: true`, `reason`, `reason_text` (the UI
  wording), and a hint. For every reason except `flag_off` the hint says to press
  "Re-sync index" in the PR page's Blast radius block, then call again, and not to retry
  before that. An unknown `reason` gives a generic text; an unknown `index_status` is shown
  as is; neither fails the call (lenient parsing).
- **Prior PRs** degrade softly: `no_token`, `github_error` or a failed history call sets
  `prior_prs_status` and leaves `prior_prs` empty; the blast map is still returned.
- **Errors (`isError`).** Repo not added, PR not found, API unreachable, a blast-radius
  contract mismatch, a server 5xx; existing error texts.
- **Budget.** Output fits the shared character budget; when symbols are dropped,
  `truncated: true` and a "Showing N of M symbols" hint.

## Acceptance criteria

- `listTools` returns exactly `devdigest_list_agents`, `devdigest_run_agent_on_pr`,
  `devdigest_get_findings`, `devdigest_get_conventions`, `devdigest_get_blast_radius`, in that
  order, with the annotations above and no nested object inputs.
- Server `instructions` are 300-600 chars; no `alwaysLoad` meta; `review-pr` is listed.
- The run tool returns a review within the wait, or `run_id` plus a next step, and passes
  `reused` through from the API.
- `get_findings` takes `repo` + `pr` (required) with an optional `run_id` filter; filters and the truncation hint work.
- `get_conventions` defaults to `accepted`.
- Blast radius: title "Get PR blast radius"; for a fixture PR the stats and the symbol,
  caller and job/endpoint lists equal what the UI card shows for the same response,
  including the `job:` and cron labels; a degraded response is a non-error result with the
  reason text and the Re-sync hint (none for `flag_off`); a history failure still returns
  the map with `prior_prs_status` set; an unknown PR is an `isError` "PR #n not found";
  `limit` and the budget truncate with a hint.
- Manual: after a `/mcp` restart in Claude Code, asking for the blast radius of a seeded PR
  returns the same symbols, callers, jobs and prior PRs as its Overview tab.
- Every error case returns `isError` text with a next step and no stack.
- Nothing is written to stdout except the protocol (a test checks it).
- `npm run typecheck`, `npm test` and `npm run build` pass in `mcp/`; the smoke script shows
  every response under 10k estimated tokens.
- Docs exist: `mcp/README.md`, `mcp/CLAUDE.md`, `mcp/INSIGHTS.md`.

## Out of scope

- Tool evals; conventions as an MCP resource.
- Blast radius: triggering a re-sync from the MCP; a separate prior-PRs tool; the graph view.
- SSE-based waiting; an HTTP transport; publishing to npm.
- Client UI changes; schema or migration changes.
