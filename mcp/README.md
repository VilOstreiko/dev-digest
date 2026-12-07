# devdigest-mcp

A stdio [MCP](https://modelcontextprotocol.io) server that lets an AI assistant
(Claude Code, the MCP Inspector) use the local DevDigest API: list reviewer
agents, run one on a pull request, read findings and repository conventions.

It is a thin client of the API. It imports nothing from `server/` and holds no
state beyond a small PR-id cache. Logs go to **stderr**; stdout carries only the
protocol.

## Quick start from a clean clone

The MCP server never starts with the app. `./scripts/dev.sh` runs Postgres, the API
and the web app only; the MCP server runs when a client (the Inspector or Claude Code)
starts it.

1. Prerequisites: Node >= 22, pnpm >= 10, Docker. Running a review also needs
   `OPENROUTER_API_KEY` (the seeded agents use OpenRouter): put it in `server/.env`,
   `~/.devdigest/secrets.json` or the Settings UI. Listing agents and reading findings
   or conventions need no key.
2. Start the API, in its own terminal, and leave it running:

   ```sh
   ./scripts/dev.sh --no-client   # Postgres, migrations, seed, API on :3001
   ```

   The seed adds the demo repository `acme/payments-api` with PR `482` and a sample review.
3. Build the MCP server, in a second terminal:

   ```sh
   cd mcp && npm ci && npm run build
   ```

4. Check it from the command line (lists the tools and calls the free read tools; no LLM calls):

   ```sh
   npm run smoke -- --repo acme/payments-api --pr 482
   ```

5. Check it in the MCP Inspector: `npm run inspector`, then **Connect** in the page it
   opens and go through the [checklist](#mcp-inspector-checklist). Stopping the Inspector (Ctrl-C)
   stops the server.
6. Check it in Claude Code: open the repo, and when asked about the project server
   `devdigest` from `.mcp.json`, approve it. In `/mcp` it must show as connected. Then ask,
   for example, "Use devdigest to list the reviewer agents" (calls `devdigest_list_agents`)
   or "Use devdigest to show the findings on acme/payments-api PR 482"
   (calls `devdigest_get_findings`). To keep the server off when you do not need it,
   disable `devdigest` in `/mcp` and enable it again when you do.

Stop the API with Ctrl-C; `docker compose down` stops Postgres.

## Registration (`.mcp.json`)

The repo-root `.mcp.json` registers the server for Claude Code:

```json
{
  "mcpServers": {
    "devdigest": {
      "type": "stdio",
      "command": "node",
      "args": ["mcp/dist/index.js"],
      "env": { "DEVDIGEST_API_URL": "${DEVDIGEST_API_URL:-http://localhost:3001}" }
    }
  }
}
```

It runs `dist/`, so rebuild after every edit under `src/` (`npm run build`, or
`./scripts/dev.sh --mcp`, which builds once and keeps a watcher running) and restart
`devdigest` from `/mcp`.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://localhost:3001` | Base URL of the DevDigest API (http or https). An invalid value falls back to the default with a stderr warning. |
| `DEVDIGEST_MCP_WAIT_SECONDS` | `90` | How long `devdigest_run_agent_on_pr` waits for a review. Clamped to 0-120; also the advertised default of its `wait_seconds` input. |
| `DEVDIGEST_MCP_HTTP_TIMEOUT_MS` | `15000` | Timeout of each HTTP call to the API. |

If `localhost` does not reach the API (IPv6 vs IPv4), set
`DEVDIGEST_API_URL=http://127.0.0.1:3001`.

## Tools

Repositories are `owner/name`, PRs are numbers. Every tool takes
`response_format` (`concise` default, or `detailed`). Errors are returned as
`isError` text with a next step, never as a stack trace.

| Tool | Kind | Inputs | Returns |
|---|---|---|---|
| `devdigest_list_agents` | read | `response_format` | Agents with id, name, enabled flag and short description (detailed: provider, model, strategy, skill count). |
| `devdigest_run_agent_on_pr` | write (costs LLM calls) | `repo`, `pr`, `agent`, `wait_seconds` (0-120, default 90) | The finished review (verdict, score, summary, up to 20 findings), or `run_id` plus a next step when it is still running. An active run of the same agent on the PR is reused (`reused: true`). |
| `devdigest_get_findings` | read | `repo` + `pr`; optional `run_id` (only that run), `agent`, `severity`, `limit` (1-100, default 20) | The latest review per agent on the PR, or one run when `run_id` is given (an unknown run id is an error). `limit` applies per review; counts are after the severity filter; failed or cancelled runs are listed only when newer than that agent's latest review. |
| `devdigest_get_conventions` | read | `repo`, `status` (`accepted` default, `pending`, `rejected`, `all`), `limit` (1-100, default 30) | Extracted conventions with counts; detailed adds file:line evidence. |
| `devdigest_get_blast_radius` | read | `repo`, `pr`, `limit` (1-100, default 20 symbols), `response_format` | The PR's changed symbols with their callers, endpoints and background jobs, totals, and prior PRs touching the same files; same data as the Blast radius block on the PR page. A degraded index is a normal result with a reason and a "Re-sync index" hint; the tool never re-syncs. |

`devdigest_get_blast_radius` is titled "Get PR blast radius" and described to the model as:

> Map what a pull request can break: its changed symbols, the callers of each, the API endpoints and background jobs they reach, and earlier PRs that touched the same files. Same data as the Blast radius block on the PR page. Read-only and free. degraded=true means the repo code index is missing or partial: the result explains why and says to press "Re-sync index" on the PR page; do not retry before that. Use devdigest_get_findings for review results.

The `review-pr` prompt (`repo`, `pr`, optional `agent`) walks through list agents,
run, poll findings, summarise.

## Smoke test

Needs a built `dist/` and the API running with a seeded repository.

```sh
npm run smoke -- --repo owner/name --pr 123
```

It starts `dist/index.js` over stdio, lists the tools, calls `list_agents`,
`get_conventions`, `get_findings` and `get_blast_radius` (concise and detailed), and prints each response's size in characters
and estimated tokens (`chars / 4`); every response should stay under 10k tokens.
Add `--run --agent <id>` to also start a real review; that calls an LLM and costs money,
so it is never the default.

## MCP Inspector checklist

```sh
npm run build && npm run inspector
```

- The five tools are listed in the order above, each with a title, description and annotations (read tools `readOnlyHint: true`; the run tool `readOnlyHint: false`, `openWorldHint: true`).
- `devdigest_list_agents` returns agents; `devdigest_get_conventions` and `devdigest_get_findings` work on a seeded repo.
- `devdigest_get_findings` without `run_id` returns the latest review per agent; with a `run_id` from the run tool it returns only that run, and an unknown `run_id` returns the "Run <id> not found on <owner/name>#<n>" error.
- A bad `repo` (for example `acme`) returns an `isError` result with the `owner/name` hint.
- `devdigest_get_blast_radius` lists the same symbols and callers as the PR page's Blast radius block; a repo with a degraded index returns a reason and the "Re-sync index" hint, not an error.
- The `review-pr` prompt is listed and renders the four steps.
- With the API stopped, any tool returns the "API not reachable" message naming `DEVDIGEST_API_URL`.

## Commands

- `npm test` - hermetic; the API is stubbed and the server runs in-process
- `npm run typecheck`, `npm run build` (`dist/`), `npm run build:watch`
- `npm run dev` - run the server from source (`tsx`), for the Inspector or a manual client
