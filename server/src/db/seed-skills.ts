import type { SkillType } from '@devdigest/shared';

export interface SeedSkill {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export const UNTESTED_BRANCHES_SKILL: SeedSkill = {
  name: 'untested-branches',
  description:
    'Flag every branch the diff adds or changes (if/else, switch case, early return, catch, ternary) that no test takes and asserts; cite the branch line in production code.',
  type: 'rubric',
  body: `# Untested branches

Every branch the diff adds or changes must have a test that takes that branch
and asserts its outcome. A branch the tests never enter is unprotected code.

## What counts as a branch
- \`if\` / \`else if\` / \`else\` blocks, including guard clauses.
- Early \`return\`, \`throw\`, \`continue\` and \`break\` inside a condition.
- Each \`case\` of a \`switch\`, including \`default\`.
- Both sides of a ternary \`a ? b : c\` and of \`??\` / \`||\` fallbacks when the
  fallback value changes behaviour.
- \`catch\` and \`finally\` blocks, and \`.catch()\` handlers on promises.
- Optional chaining that short-circuits to a different result (\`x?.y ?? def\`).
- Validation failures: a zod \`.safeParse\` that returns \`success: false\`.

## How to check
1. List every branch the diff adds or modifies in production code (not in tests).
2. For each branch, find a test in the diff (or an existing test named in it)
   whose input makes the condition take that side.
3. Confirm the test asserts the observable result of that side: return value,
   thrown error, response status, written row, emitted event. A test that only
   runs the code without asserting on the branch's result does not cover it.
4. A branch with no such test is a finding.

## Reporting
- Cite the line of the branch condition in the production file, not the test.
- Title the finding after the behaviour, e.g. "Rejected refund path has no test",
  not "Missing test".
- State the input that would take the branch and the result a test should assert.
- Severity:
  - WARNING for an untested branch of ordinary logic.
  - CRITICAL only when the untested branch guards money, auth, data deletion or
    data writes, and a wrong result would ship silently.
  - SUGGESTION for a trivial branch (logging only, a default label).
- Use category "test".

## Do not flag
- Branches that only exist in test files or fixtures.
- Branches the diff does not touch.
- Exhaustiveness guards that TypeScript already proves unreachable (\`never\`).
- A branch covered by an existing test outside the diff when the diff names or
  updates that test.

## Example
Production:
\`\`\`ts
export function discount(total: number) {
  if (total >= 100) return total * 0.9;
  return total;
}
\`\`\`
Test:
\`\`\`ts
it('applies discount', () => expect(discount(200)).toBe(180));
\`\`\`
Finding: the \`total < 100\` path (\`return total\`) is never taken by a test.
Cite the \`if\` line. Suggest a test with \`discount(50)\` expecting \`50\`.`,
};

export const CORNER_CASE_CHECKLIST_SKILL: SeedSkill = {
  name: 'corner-case-checklist',
  description:
    'Check that tests for changed code cover empty/null inputs, exact boundaries and off-by-one, unicode, time zones, concurrency and error paths; flag the missing cases most likely to break.',
  type: 'rubric',
  body: `# Corner-case checklist

For every function or route the diff changes, check that the tests exercise the
inputs that usually break code. Flag a missing case only when the changed code
actually handles, or should handle, that input.

## Empty and missing values
- Empty string, empty array, empty object, empty result set from the DB.
- \`null\` and \`undefined\` for every optional parameter and nullable column.
- A missing key in a lookup (\`map.get()\` returns \`undefined\`).
- \`0\`, \`false\` and \`''\` where the code uses \`||\` or a truthiness check.

## Boundaries
- The exact boundary value of every comparison the diff adds: for \`x >= 100\`
  test \`99\`, \`100\` and \`101\`.
- \`0\`, \`1\` and the maximum for counts, limits, page sizes and indexes.
- Off-by-one on slices, ranges and pagination (\`offset + limit\`, last page,
  page past the end).
- Negative numbers where the code assumes non-negative.
- Very large inputs: long strings, big arrays, numbers past \`Number.MAX_SAFE_INTEGER\`.

## Text and encoding
- Unicode outside ASCII: accents, emoji (surrogate pairs), right-to-left text.
- Whitespace-only strings, leading/trailing whitespace, mixed case where the code
  compares or normalizes.

## Time
- Time zones other than UTC, daylight-saving transitions, month and year ends,
  leap days.
- Code that reads the current time without a controllable clock.

## Concurrency and ordering
- Two requests changing the same row at once; a retry after a partial failure.
- Results whose order is not guaranteed (DB rows without \`ORDER BY\`, \`Promise.all\`
  side effects).

## Error paths
- The dependency throws or rejects: DB error, network error, timeout.
- Invalid input rejected by validation: assert the status and error body, not
  only that "it throws".

## Reporting
- Cite the production line where the unhandled or untested case enters.
- Name the concrete input and the expected result, e.g. "\`limit = 0\` should return
  an empty page, no test covers it".
- Severity: WARNING by default; CRITICAL only when the missing case corrupts data,
  bypasses auth or crashes a request path; SUGGESTION for cosmetic cases.
- Use category "test".
- Pick the two or three cases most likely to fail for this specific change. Do
  not paste the whole checklist into findings.`,
};

export const MOCK_DISCIPLINE_SKILL: SeedSkill = {
  name: 'mock-discipline',
  description:
    'Flag tests that mock the unit under test, mock cheap internal logic, assert only on mock calls, encode the implementation in mocks, or churn large snapshots.',
  type: 'convention',
  body: `# Mock discipline

Tests must check behaviour, not wiring. Flag tests in the diff that mock so much
that they would still pass if the production code were broken.

## Flag these
- **Mocking the unit under test.** A test that stubs a method of the very
  class or module it claims to test proves nothing about that code.
- **Over-mocking.** Mocks for pure helpers, value objects or in-memory logic that
  are cheap to run for real. Mock only process boundaries: network, LLM providers,
  GitHub, git, the clock, randomness. In this repo prefer the \`Mock*\` adapters and
  \`ContainerOverrides\` over ad-hoc \`vi.mock\` of internal modules.
- **Asserting on mocks instead of outcomes.** A test whose only assertions are
  \`toHaveBeenCalled\` / \`toHaveBeenCalledWith\` while the function returns or
  persists something observable. Assert the result first; call assertions are
  supporting evidence only.
- **Mocks that encode the implementation.** A mock that returns exactly what the
  current code happens to request, so any refactor breaks the test while a real
  bug passes it.
- **Mocked return values that cannot happen.** A stub returning a shape the real
  dependency never returns (missing required fields, wrong types), so the test
  covers a fiction.
- **Snapshot churn.** Large snapshots added or updated without a targeted
  assertion, especially snapshots of whole objects that include timestamps, ids
  or unrelated fields. A snapshot update in the same diff as a behaviour change
  hides whether the change was intended.
- **Leaky mocks.** \`vi.mock\` or spies set up without restore, so one test's mock
  changes another test's result.

## Do not flag
- Mocks of real external boundaries listed above.
- Call assertions that are the behaviour, e.g. "sends exactly one email",
  "does not call the LLM when the cache is warm".
- Small inline snapshots of a deliberate, stable output.

## Reporting
- Cite the test line with the mock or the assertion.
- Explain which production bug would still pass the test.
- Suggest the concrete replacement: the real helper, the existing \`Mock*\`
  adapter, or the outcome to assert.
- Severity: WARNING when the test would pass on a broken change; SUGGESTION for
  style-level over-mocking that still asserts the right outcome.
- Use category "test".`,
};

export const API_BREAKING_CHANGE_SKILL: SeedSkill = {
  name: 'api-breaking-change',
  description:
    'Flag route and contract changes that break existing callers: path/method, params, request/response shape, status codes or semantics changed without a compatible path or deprecation.',
  type: 'rubric',
  body: `# API breaking change

Treat every HTTP route, exported contract schema and client call as a public
contract. Flag any change in the diff that breaks an existing caller without a
compatible path.

## Breaking changes to look for
- **Path or method** renamed, removed or moved (\`PUT\` → \`PATCH\`,
  \`/agents/:id/skills\` → \`/agents/:id/skill-links\`).
- **Path or query parameters** renamed, removed, made required, or changed type
  (string id → uuid, number → string, single value → array).
- **Request body**: a field renamed or removed, an optional field made required,
  a type narrowed, an enum value removed, stricter validation that rejects input
  that used to pass.
- **Response body**: a field removed or renamed, a type changed, a nullable field
  that callers rely on being present, an array changed to an object, pagination
  shape changed.
- **Status codes and errors**: a success code changed (200 → 201/204), an error
  code or error body shape changed, a previously successful request now fails.
- **Semantics**: same shape, different meaning (units, defaults, sort order,
  inclusive vs exclusive bounds, tenancy scope).
- **Shared contracts**: a zod schema in \`vendor/shared\` changed in one copy only,
  or changed in a way the other side does not handle.

## How to check
1. Find every route registration, route schema and shared contract the diff
   touches.
2. Compare old and new: path, method, params, body, response, status codes.
3. Search the diff for callers (client hooks, tests, other services). A caller
   still using the old shape is a definite break; no visible caller still means
   external callers may break.
4. Look for a compatible path: the old field still accepted, a deprecation alias,
   a versioned route, a migration of all callers in the same diff.

## Reporting
- Cite the line in the route or schema where the contract changes.
- Name the old and new shape and one caller (or "external callers") that breaks.
- Suggest a compatible alternative: accept both names, add the new field next to
  the old one, keep the old route as a deprecated alias, or bump the version.
- Severity: CRITICAL when an existing caller breaks with no compatible path;
  WARNING when only external callers could break or a deprecation is missing;
  SUGGESTION for additive changes that lack documentation.
- Use category "bug".

## Do not flag
- Purely additive changes: new optional fields, new routes, new enum values that
  callers ignore.
- Internal functions that are not exported or not reachable over HTTP.`,
};

export const TEST_QUALITY_SKILLS: SeedSkill[] = [
  UNTESTED_BRANCHES_SKILL,
  CORNER_CASE_CHECKLIST_SKILL,
  MOCK_DISCIPLINE_SKILL,
];
