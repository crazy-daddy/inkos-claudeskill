# Record: Claude Code provider plan

Finished operator entries and wave reports, oldest first.

### Plan written (2026-12-08)

- **This plan builds:** wave 1 only: a `pnpm check` command, the fake `claude`, gate part 4 as red tests, and the plumbing (spawn, MCP server, prompt rendering, the `claude-code` client) that lets one real InkOS step, the chapter-length classifier, run through `claude -p` against the fake. Nothing user-visible changes yet.
- **Left after it:** wave 2 (review-step tool rules, text and long-form path, config loading and HTTP overrides), wave 3 (CLI and Studio wiring, disabled chat and daemon, doctor, usage log, the `inkos` skill), then your manual run (gate part 7).
- **Goal gate:** 8 parts (1-6, 6b, 7 manual). No part differs from the spec's wording. Part 4 is written in wave 1; parts 1-3, 5, 6 and 6b are written by the first later task that has their interface, as the spec marks them "built here".
- **Deviations:**
  - The semantic-pattern audit already fails today (29 findings in untouched code). `pnpm check` fails only on findings that are not in a committed baseline. The goal checks are unaffected.
  - In this cloud box the egress proxy blocks the tests' localhost stubs (70 core tests fail with it, 0 without). `pnpm check` removes the proxy variables for its test runs; nothing changes on your machine.
  - The fake `claude` gets two small additions to the spec's test double: script entries can pick their invocation by tool name (so a whole `write next` can be scripted), and it prints the partial-message text events the real CLI prints. The spec's per-invocation list still works unchanged.
- **Assumptions checked:** 1 of the 15 rows could be settled from the code and held (doctor already pings a non-OpenAI provider with one plan). The other 14 need a real run or later code and carry over.
- **Questions:** none.
- **Next:** start `harness:build` with this plan's path.

## Wave 1 final report (2026-12-08)

```
Result: wave 1 held
Goal gate: red as planned (part 4 written, 7 marked tests XFAIL in their zones; parts 1-3, 5, 6, 6b not yet written); planted violation: not applicable before graduation
Checks: pnpm check: passed (after the review fixes)
Fallbacks fired: none
Blocks: none
Deviations from the plan: per-task pnpm check skipped after Tasks 2, 4, 5, 6, 7 (each ran its own tests, tsc and the audit); new file llm/claude-code/client.ts; refused-call text carries the code as JSON; tripwire in a child process; server/discover answered with method-not-found as in the spike
Review: not ready -> ready, 1 re-review cycle, rejected findings: none
Needs the operator: accept the four rule-touching mechanisms (gate env isolation, Studio test project fields, fake 30 ms wait, commented ignored stdout lines), or name one to change
```
