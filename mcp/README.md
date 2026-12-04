# devdigest-mcp

A stdio [MCP](https://modelcontextprotocol.io) server that lets an AI assistant
(Claude Code, the MCP Inspector) use the local DevDigest API: list reviewer
agents, run one on a pull request, read findings and repository conventions.

It is a thin client of the API. It imports nothing from `server/` and holds no
state beyond a small PR-id cache. Logs go to **stderr**; stdout carries only the
protocol.

## Setup

```sh
cd mcp && npm ci && npm run build   # rebuild after every edit under src/
./scripts/dev.sh --mcp              # or let the script build and watch it for you
```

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

Open the repo in Claude Code, approve the project server, and check `/mcp`: `devdigest`
must be connected. After a rebuild, restart it from `/mcp`. The API must be running
(`./scripts/dev.sh`).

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
| `devdigest_get_blast_radius` | read | `repo`, `pr` | Always `status: not_implemented` (not an error); calls nothing. |

The `review-pr` prompt (`repo`, `pr`, optional `agent`) walks through list agents,
run, poll findings, summarise.

## Smoke test

Needs a built `dist/` and the API running with a seeded repository.

```sh
npm run smoke -- --repo owner/name --pr 123
```

It starts `dist/index.js` over stdio, lists the tools, calls `list_agents`,
`get_conventions` and `get_findings`, and prints each response's size in characters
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
- `devdigest_get_blast_radius` returns `not_implemented` without an error flag.
- The `review-pr` prompt is listed and renders the four steps.
- With the API stopped, any tool returns the "API not reachable" message naming `DEVDIGEST_API_URL`.

## Commands

- `npm test` - hermetic; the API is stubbed and the server runs in-process
- `npm run typecheck`, `npm run build` (`dist/`), `npm run build:watch`
- `npm run dev` - run the server from source (`tsx`), for the Inspector or a manual client
