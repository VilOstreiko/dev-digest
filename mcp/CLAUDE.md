# mcp - @devdigest/mcp

Stdio MCP server (`devdigest-mcp`): a thin client of the DevDigest API for AI
assistants. It never imports from `server/`; the only coupling is HTTP.

## Stack

TypeScript 5.9 · `@modelcontextprotocol/server` 2.4.0 (SDK v2) · zod 4.6.7 ·
vitest 2.1 · tsx. Dev: `@modelcontextprotocol/client` 2.4.0 (in-memory and stdio test clients).
Package manager: **npm**. Versions are pinned exactly.

## Commands

- `npm test` - hermetic: stubbed `Api`, in-process server over `InMemoryTransport`, no network
- `npm run typecheck` - covers `src`, `test` and `scripts`
- `npm run build` - emits `dist/` (what `.mcp.json` runs); `npm run build:watch` rebuilds on change
- `npm run smoke -- --repo o/n --pr N` - real stdio client against a running API (never pass `--run` without intent: it costs LLM money)
- `npm run inspector` - MCP Inspector (pinned) on `dist/index.js`
- `./scripts/dev.sh --mcp` builds `dist/` once and keeps the watcher running.

## Map

- `src/index.ts` - entry: config, API client, `StdioServerTransport` (`@modelcontextprotocol/server/stdio`)
- `src/server.ts` - `createServer`, `TOOL_ORDER`; `src/instructions.ts` - server instructions
- `src/tools/` - one file per tool plus `shared.ts`; `src/prompts/review-pr.ts`
- `src/api/` - HTTP client, response zod schemas, repo/PR/agent resolver with an id cache
- `src/domain/` - input schemas, formatters, error mapping; `src/config.ts`, `src/logger.ts`
- `test/` - unit tests per tool and `server.test.ts` (listTools, annotations, stdout cleanliness)

## Conventions (non-default)

- No imports from `server/`, `client/` or `@devdigest/shared`; API responses are re-parsed with local zod schemas in `src/api/schemas.ts`.
- stdout is the protocol: log only through `src/logger.ts` (stderr). Never `console.log`.
- Tool and prompt names, titles, descriptions, annotations and error texts are a contract with the model; change them only on purpose.
- Tool input is flat (no nested objects); results carry `structuredContent` plus a short text.

## Gotchas

- Run `npm run build` after editing `src/`; `.mcp.json` runs `dist/`. Restart the server with `/mcp` in Claude Code.
- The `reused` flag of `POST /pulls/:id/review` comes from the server; an older API without it gives a "contract mismatch" error. A run's state is read from `GET /pulls/:id/runs` and its review from `GET /pulls/:id/reviews` (`src/api/read-run.ts`); there is no per-run endpoint.
- `DEVDIGEST_MCP_WAIT_SECONDS` (default 90, clamp 0-120) is also the advertised default of `wait_seconds`.
- `get_findings`: `repo` and `pr` are required, `run_id` only filters to one run on that PR (unknown run id gives an error). `limit` applies per review, counts are after the severity filter, failed or cancelled runs show only when newer than that agent's latest review.
- `get_blast_radius` makes two API calls inside `withPr` (`/blast-radius`, `/history`). A history failure (`ApiError` only) is soft: `prior_prs_status: unavailable`. It never re-syncs the index; degraded is a normal result with a hint. Job labels in `src/domain/blast.ts` (`jobLabel`) mirror the client's `describeCron`; keep both in sync.
- A handler that returns `ok(...)` or an error result must be annotated `Promise<CallToolResult>`; see INSIGHTS.md.

## Do not touch

- The five tool names (`devdigest_list_agents`, `devdigest_run_agent_on_pr`, `devdigest_get_findings`, `devdigest_get_conventions`, `devdigest_get_blast_radius`) and their order: clients and prompts refer to them.
- Nothing may write to stdout except the MCP transport.

## Docs - read when relevant (not auto-loaded)

- README.md - setup, env vars, tools table, Inspector checklist
- specs/ - feature specs; read the relevant spec before changing a tool
- INSIGHTS.md - non-obvious findings by section; read first, append via `engineering-insights`
- ../TESTING.md - test strategy
