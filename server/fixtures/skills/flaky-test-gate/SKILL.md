---
name: flaky-test-gate
description: Flag tests in the diff that can pass or fail without any code change — real timers and sleeps, real network, shared state, order dependence, uncontrolled time and randomness.
type: custom
allowed-tools: Bash
---

# Flaky test gate

A test that sometimes fails on unchanged code trains people to ignore red builds.
Flag every test in the diff whose result depends on something other than the code
under test.

## Flag these
- **Real time.** `setTimeout`, `sleep`, `await new Promise(r => setTimeout(r, n))`
  used to wait for async work. Use fake timers (`vi.useFakeTimers()`) or await the
  actual promise or event.
- **Uncontrolled clock.** Assertions that depend on `Date.now()`, `new Date()` or
  the local time zone without freezing the clock (`vi.setSystemTime`).
- **Randomness.** `Math.random`, `crypto.randomUUID` or generated data asserted on
  directly, without a seed or a stub.
- **Real network.** Calls to real hosts (GitHub, LLM providers, public APIs) from
  unit tests. Use the existing `Mock*` adapters.
- **Shared state.** Module-level variables, singletons, a shared DB schema or
  files on disk mutated by one test and read by another without reset.
- **Order dependence.** A test that only passes after another test ran, or that
  relies on `it.only` / file order.
- **Unordered results.** Assertions on the order of DB rows without `ORDER BY`,
  of `Object.keys`, or of `Promise.all` side effects.
- **Polling with tight timeouts.** `waitFor` with a short timeout around slow
  work, or retry loops that hide a real race.
- **Port and resource collisions.** Fixed ports, fixed temp paths, or containers
  shared across parallel test files.

## Reporting
- Cite the exact test line that introduces the nondeterminism.
- Name the source (time, network, state, order) and the deterministic replacement.
- Severity: WARNING by default; CRITICAL when the flaky test guards a release
  gate (CI-blocking suite) and will fail intermittently on main.
- Use category "test".

## Do not flag
- Integration tests that deliberately use a real Postgres container, as long as
  each test isolates its data.
- Timeouts that only bound a test's total duration.
