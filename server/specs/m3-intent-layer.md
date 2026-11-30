# PR intent layer (server)

## Goal

Before a review, a cheap model (feature model `review_intent`, default
`openrouter` / `deepseek/deepseek-v4-flash`, overridable in Settings) turns the PR
metadata, linked sources and the file/hunk outline into
`{ summary, in_scope[], out_of_scope[] }`. The result is stored per PR with its
head sha, confidence and sources, injected into the reviewer prompt, and used to
filter out-of-scope findings while keeping at most one serious out-of-scope signal.

## Scope

- **Storage** (migration 0015, additive only).
  - `pr_intent` adds `head_sha`, `input_hash` (both nullable), `confidence`
    (`high` / `medium` / `low`, NOT NULL, default `low`), `sources` (jsonb, NOT NULL,
    default `[]`), `provider`, `model`, `tokens_in`, `tokens_out`, `derived_at`
    (timestamptz, NOT NULL, default `now()`).
  - `findings` adds `scope` (`in` / `out`, nullable).
  - `pr_intent.intent` keeps its column name; the repository maps it to `summary`.
- **Contracts** (both `vendor/shared` copies).
  - `Intent.intent` is renamed `summary`.
  - `IntentSource` = `{ kind: github_issue | repo_doc | jira | external_link, ref,
    url_host | null, status: fetched | unavailable, reason: no_credentials | not_found |
    fetch_failed | unsupported | rejected | limit | null }`.
  - `PrIntentRecord` = `Intent` + `pr_id`, `head_sha | null`, `confidence`, `sources`,
    `model | null`, `derived_at`, `stale`. `PrIntentResponse` = `{ intent: PrIntentRecord | null }`.
  - `Finding.scope` is nullish; `PromptAssembly.intent` is nullish.
  - `GitHubClient.getFileContent(repo, path, ref)` returns the text, or `null` on 404.
- **API** (`modules/intent`).
  - `GET /pulls/:id/intent` → `PrIntentResponse`.
  - `POST /pulls/:id/intent/derive` → `PrIntentRecord`, synchronous, rate limit 10 per minute.
- **Data sources**, collected in this order.
  1. PR title and body.
  2. GitHub issues: closing keywords plus `#N`, `owner/repo#N`, `github.com/o/r/(issues|pull)/N`.
     At most 3, fetched with `getIssue`. Only repos of the same owner as the PR repo;
     a ref to another owner becomes `unavailable` / `rejected` and is never fetched.
  3. Docs: GitHub blob URLs to `.md` / `.mdx` / `.txt`, repo-relative doc paths named
     in the body, and changed files matching `(^|/)(specs|plans)/.+\.mdx?$` or
     `docs/adr/`. At most 3, read at the PR head sha through `getFileContent`.
     Unsafe paths (`..`) are rejected.
  4. Jira (`*.atlassian.net/browse/KEY-N`, a `[KEY-N]` title prefix or the branch
     name): always `unavailable` / `unsupported`. No credential exists.
  5. Other links whose path looks like a doc: `external_link`, `unavailable` /
     `unsupported`, never fetched.
  6. File outline: `path (+a/-d)` and the numeric `@@ -a,b +c,d @@` header of each
     hunk. Diff bodies are never sent.
  - Every fetch failure (no token, 404, timeout, rejected path, over the limit)
     becomes `{ status: 'unavailable', reason }`; nothing is skipped silently or invented.
- **Call sequence.**
  - On demand, the derive endpoint always calls the LLM.
  - Before a review, after the diff loads, `ensureForReview` runs:
    - no stored intent → derive;
    - `head_sha` equals the PR head → reuse, no LLM call;
    - `head_sha` differs → compute the input fingerprint (sha256 over title, body,
      sorted changed file paths and extracted refs; hunk headers excluded). Same as the
      stored `input_hash` → only update `head_sha`, no LLM call. Different → re-derive.
  - A derive failure before a review is non-fatal: it is logged and the review runs
    without intent.
  - Concurrent derives for one PR share one in-flight promise.
- **Prompts** (`reviewer-core`).
  - Classifier prompt: every PR-derived text (title, body, issue and doc text, paths,
    hunk headers) is wrapped in `<untrusted>`. The trusted system prompt says data is
    not instructions, never to invent unavailable sources, and to leave `out_of_scope`
    empty when unknown. A trusted "Missing context" list names unavailable refs.
  - Caps: body 4000 chars, each source 3000, 200 files, 20 hunks per file. The output
    schema caps string lengths and array sizes.
  - Reviewer prompt: a `## PR intent (derived, may be incomplete)` section wrapped with
    `wrapUntrusted('intent', ...)`, plus a trusted rule outside the block: set `scope`
    `in` / `out` on every finding; report out-of-scope issues only if CRITICAL or security.
    `INJECTION_GUARD` is unchanged.
- **Out-of-scope filter** (after grounding, before the score).
  - Active only when intent is present and its confidence is not `low`; at `low`
    findings are only tagged.
  - A finding without `scope` counts as in scope.
  - Out-of-scope findings are dropped except the single most serious one: severity
    CRITICAL, or category `security` at WARNING or above, ranked by severity then
    confidence. Dropped findings are returned as `scopeDropped` and logged.
  - The score is recomputed from the surviving findings.
  - `findings.scope` is persisted and returned in the finding DTO.
- **Confidence** is computed in the domain, never by the model.
  - `low`: empty description and no fetched source.
  - `medium`: a description but no fetched source, or any source unavailable.
  - `high`: a description, at least one fetched source, none unavailable.
- **Logging.** Through `RunLogger` during a review and `req.log` on demand.
  - Logged: section names with chars and token estimates, provider/model, total token
    estimate, sources as `{ kind, url_host, status, reason }`, actual tokens in/out,
    duration, confidence, item counts.
  - Never logged: PR body, issue or doc text, diff, full URLs (host only), secrets.

## Acceptance criteria

- `GET /pulls/:id/intent` returns `{ intent: null }` before a derive; after
  `POST /pulls/:id/intent/derive` it returns the stored record with `stale: false`.
- A PR of another workspace or an unknown id returns 404 on both endpoints.
- `stale` is true when the stored `head_sha` differs from the PR head or is null.
- Only same-owner GitHub issues are fetched, at most 3; a ref to another owner is stored as
  `unavailable` / `rejected` and no request is made for it.
- At most 3 docs are read, at the PR head sha; `..` paths are rejected; surplus refs
  get reason `limit`.
- A Jira reference is always `unavailable` / `unsupported`; `UTF-8` is not read as a Jira key.
- A missing token, 404 or timeout yields `unavailable` with the matching reason, and the
  source is listed in the prompt's "Missing context".
- The LLM input contains paths and hunk headers only, never diff bodies, and every
  PR-derived text sits inside `<untrusted>`; `</untrusted>` inside it is escaped.
- Confidence follows the matrix above for every combination of description and sources.
- A review on a PR with no intent derives it first; with a matching `head_sha` it makes
  no intent LLM call; with a new sha and an unchanged fingerprint it only updates
  `head_sha`; with a changed title, body, changed paths or refs it re-derives.
- Hunk-header-only changes (ordinary follow-up commits) do not change the fingerprint,
  and neither does the order of changed paths.
- A derive failure before a review does not fail the review.
- Two concurrent derives for one PR cause one LLM call.
- With intent at `medium` or `high`, out-of-scope findings are dropped except the one
  most serious (CRITICAL, or security WARNING+); missing `scope` is kept; at `low` nothing
  is dropped; the score reflects the kept findings.
- `scopeDropped` findings appear in the run log and `PromptAssembly.intent` in the trace.
- Logs contain no body text, doc text or full URL.
- Migration 0015 contains only `ALTER TABLE ... ADD COLUMN` and applies cleanly on a
  scratch database.
- Both `vendor/shared` copies carry the same contract change.
- Unit tests with fake ports and a mocked LLM cover the domain, service and filter;
  an integration test covers the repository and both routes. `pnpm typecheck`, the unit
  suite, `.it.test` and `pnpm -s lint:arch:imports` pass.

## Out of scope

- Risk areas and Blast radius (still mock) and Smart Diff.
- Editing intent by hand.
- Jira fetching (no credential) and fetching arbitrary non-GitHub URLs.
- GitHub issues of another owner.
- Re-deriving automatically on every new commit; only an input-fingerprint change does.
- End-to-end browser flows.
