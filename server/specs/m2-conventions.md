# Conventions extractor (server)

## Goal

Scan a cloned repo for its house rules, keep each proposed rule only when code
can prove it with a real file and snippet, let the user accept, reject or edit
the candidates, and merge the accepted ones into one `convention` skill that can
be linked to a review agent.

## Scope

- **Storage** (migration 0013).
  - `conventions`: `status` (`pending` / `accepted` / `rejected`, default `pending`),
    `rule`, `rule_key` (normalized rule, unique per repo), `confidence`,
    `created_at`, `updated_at`. The unused `accepted`, `evidence_path` and
    `evidence_snippet` columns are dropped.
  - `convention_evidence`: one row per proof — `path`, `start_line`, `end_line`,
    `snippet`, `commit_sha` (clone HEAD at scan time, used for GitHub links), `ord`.
  - `convention_scans`: one row per extraction — commit, sample file count,
    provider, model, tokens, cost and the added / merged / dropped / skipped counts.
- **API** (`modules/conventions`):
  - `POST /repos/:id/conventions/extract` → `ExtractResult`
  - `GET /repos/:id/conventions` → `ConventionsList` (`repo_full_name`, candidates
    with their evidence, `last_scan` or `null`)
  - `PATCH /conventions/:id` `{ rule?, status? }` — `rule_key` keeps the extracted
    wording so a re-scan never brings it back; an edited rule that matches another
    candidate of the repo (its key or its current text) returns 409
  - `POST /repos/:id/conventions/status` `{ ids, status }` — bulk status change
    (the client's *Deselect all*)
  - `DELETE /conventions/:id/evidence/:evidenceId` — the last proof cannot be removed (422)
  - `GET /repos/:id/conventions/skill-draft` → `ConventionsSkillDraft` built from
    accepted candidates only; `existing_skill_id` is set when a skill with the
    default name `<repo>-conventions` already exists in the workspace. The client
    saves it with `POST /skills` or, when it exists, `PUT /skills/:id` (new version).
- **Extraction pipeline** (synchronous; a second extract for the same repo while
  one runs returns 409):
  1. The repo must belong to the workspace and be cloned (422 otherwise).
  2. Code picks the input: known config files at the clone root (eslint, tsconfig,
     prettier) and the top 12 files from `repoIntel.getConventionSamples()`, each
     truncated. No samples (repo-intel off or not indexed) → 422.
  3. One structured call (`schemaName: 'ConventionExtraction'`) to the
     `conventions` feature model (default `openrouter` / `deepseek/deepseek-v4-flash`,
     overridable in Settings). The model returns rules, each with a confidence and
     an array of evidence `{ path, snippet }`, and is told to group repeated rules.
  4. Code merges records whose normalized rule is equal (one candidate, evidence
     unioned without repeats, confidence = max, at most 5 proofs).
  5. Code verifies every proof: a relative path inside the clone that exists and
     contains the snippet (whitespace-tolerant). Line numbers are computed by code.
     Unverified proofs are dropped; a candidate with no proof left is dropped
     before anything is written. No model call is made for this.
  6. Candidates whose normalized rule equals an existing candidate's `rule_key`
     or current text (any status) are skipped, so a re-scan never duplicates accepted, pending or rejected rules.
- **Skill draft body**: a header line, then per accepted rule `## <slug>`, the rule,
  `Detected in \`path:start-end\`:` with the first proof's snippet, and the other
  proof files as a list. Type `convention`, source `extracted`.

## Acceptance criteria

- Extracting on a cloned, indexed repo stores the verified candidates and returns
  their counts; the list endpoint returns them with evidence and the last scan.
- A candidate can be accepted, rejected, reset to pending and have its rule edited.
- The skill draft contains only accepted candidates.
- Every stored proof has a path, line range, snippet and commit sha that exist in the clone.
- Candidates without a verified proof are never stored.
- The model is called exactly once per extraction, with files chosen by code.
- Duplicate rules in one model response become one candidate with several proofs.
- A re-scan adds no candidate whose normalized rule already exists for the repo.
- The service is covered by a test with a mocked LLM; `pnpm test` and `pnpm typecheck` pass.

## Out of scope

- Semantic (embedding) dedup and dedup against the body of an existing skill.
- Background extraction jobs and progress streaming.
- Editing evidence text.
- Automatically linking the skill to agents (done in the agent's Skills tab).
