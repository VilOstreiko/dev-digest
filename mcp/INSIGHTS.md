# mcp insights

Log of non-obvious findings about `mcp/`: things the code does not make obvious
and that cost time to discover. Written by the `engineering-insights` skill.

- Format: ``- YYYY-MM-DD — <finding> — <why / what to do> (`path` · `symbol`)``, under the matching section.
- Append-only: never edit or delete a line; correct a wrong entry with a new dated entry.
- Consolidation (promote to [`CLAUDE.md`](CLAUDE.md) Gotchas, merge, drop stale) is a separate human-reviewed commit.

## What Works

- 2026-12-03 — SDK v2 (`@modelcontextprotocol/server` 2.4.0, zod 4.6.7) passed the S4 gate, so no fallback to v1 `@modelcontextprotocol/sdk` was needed — `McpServer`, `registerTool`/`registerPrompt` with `z.object` schemas, `StdioServerTransport` (subpath `@modelcontextprotocol/server/stdio`) and `InMemoryTransport.createLinkedPair()` (exported by `@modelcontextprotocol/client`) all exist; tests run in-process with no child process.
  Evidence: `mcp/test/sdk-smoke.test.ts`, `mcp/test/server.test.ts`
- 2026-12-07 — `npm run smoke` prints only sizes per tool, not the response. To see a tool's real output against a live API without the Inspector, pipe three JSON-RPC lines (`initialize`, `notifications/initialized`, `tools/call`) plus a short `sleep` into `DEVDIGEST_API_URL=… node dist/index.js` and read the `id: 2` line; this is the same stdio path Claude Code uses.
  Evidence: `mcp/scripts/smoke.ts`, `mcp/src/index.ts`

## What Doesn't Work

- 2026-12-07 — Looping over PRs against a live API (e.g. to find one with a non-empty blast radius) hits the server's global limit of 120 requests per minute within one sweep; every MCP tool call also costs 2-4 requests (`/repos`, `/repos/:id/pulls`, then the tool's routes). After that every tool returns `isError` "rate limit reached" for about a minute. Pick a test PR from the UI or with a few targeted calls, and wait 60 s after a 429.
  Evidence: `server/src/app.ts` · `rateLimit` (`max: 120, timeWindow: '1 minute'`), `mcp/src/domain/errors.ts` · `describeError`

## Codebase Patterns

- 2026-12-03 — The SDK turns an `inputSchema` failure into a tool result with `isError: true` (text `Input validation error: Invalid arguments for tool <name>: ...`) and skips `outputSchema` validation when `isError` is true — so regex/min/max checks can stay in the advertised schema and error results need no `structuredContent`; the custom zod messages still appear inside the text.
  Evidence: `mcp/test/server.test.ts` · `returns invalid input as an isError tool result`, `mcp/node_modules/@modelcontextprotocol/server/dist/mcp-*.mjs` · `validateToolInput`, `validateToolOutput`

- 2026-12-03 — `registerTool` handlers must be annotated `Promise<CallToolResult>` when they return either `ok(...)` or an error result; an inferred union of the two fails overload resolution, and error results must be a `type` alias (not an `interface`) to satisfy the SDK's index-signature result type.
  Evidence: `mcp/src/tools/shared.ts` · `ok`, `mcp/src/domain/errors.ts` · `ToolError`

## Tool & Library Notes

- 2026-12-03 — In zod 4, `.refine()` after `.url()` still runs when `.url()` fails and `new URL()` then throws; use `z.url({ protocol: /^https?$/ })` to restrict schemes.
  Evidence: `mcp/src/config.ts` · `HttpUrl`

## Recurring Errors & Fixes

## Session Notes

## Open Questions
