# Claude Code provider implementation plan

**Spec:** `.planning/specs/2026-12-08-claude-code-skills-design.md` (the builder reads both)
**Approach:** Add a `claude-code` LLM provider at the worker seam. Each structured step becomes one `claude -p` child that calls InkOS's own result and supporting tools over a hand-written local MCP server; each text step becomes one `claude -p` without MCP. `runner.ts` sequencing, the Pi loop and the HTTP providers stay as they are. The plan runs in three waves: wave 1 builds the plumbing and the smallest structured step (Build step 1), wave 2 the remaining step kinds and config loading, wave 3 the CLI, Studio and skill surfaces.

## For the operator

### Wave 3 built (2026-12-08): the build is done

- **Works now:** `inkos write next` and `inkos auto` run again (they failed for every provider before). Every command that used Claude ends with a `Claude Code usage:` line and adds one line to `.inkos/claude-code-usage.jsonl`, with the longest silence per step; Studio's write buttons log there too. `inkos up`, `inkos agent`/`interact`/`tui`, Studio's daemon and chat, and Studio on a non-local host refuse with a pointer to the `inkos` skill. `inkos init` installs `.claude/skills/inkos/SKILL.md`. `inkos doctor` shows the provider and checks the `claude` CLI. Studio's model page shows "Claude Code (model: opus)" and asks before switching away.
- **Goal gate:** parts 1-6b all green, no test carries a marker, and each part's planted violation turns it red. Part 1's tokenUsage test counts the draft, settlement and review steps, as you ruled. Part 7 is your manual run: [run sheet](2026-12-08-claude-code-manual-run.md).
- **Decide:** nothing (your `--json` answer is built: the usage line goes to stderr there).
- **Approve:** nothing.
- **Confirm:**
  - The longest silence per step counts from the moment `claude` starts (its start-up) to its exit, not only between output lines, so it reads a little high. It is what your 5-minute check needs.
  - A step refused by the billing guard, or a missing `claude`, counts as one failed step with zero tokens in the usage line.
  - Studio's service page asks the server once more before saving, to know whether the project is on Claude Code.
  - On the settings page, when you type only a model, the switch question names the model ("Switch it to sonnet?").
- **Blocked:** nothing.
- **Review:** ready after one fix cycle (comments on three swallowed errors; one helper moved out of `server.ts`). It checked 12 mechanisms and found 3 the build had not listed.
- **Next:** your manual run on your PC (run sheet). Studio's radar scan and style analysis are not in the usage log yet (minor; under Wave 3 result, Open).

## Rulings

- 2026-12-08 19:46 UTC, operator: wave 1 Held answered "Yes, accept all four" (gate env isolation, Studio test project fields, fake 30 ms wait, commented ignored stdout lines). Wave 1 is done; wave 2 may be planned.
- 2026-12-08 20:08 UTC, operator: gate part 6b setup (audit to the HTTP stub; the "other step" is a chapter-length classifier run under the composer's agent context from a spy) accepted as planned.
- 2026-12-08 20:08 UTC, operator: CLI LLM flags on a claude-code project: `--model` applies; `--service`, `--llm-base-url` and `--api-key-env` are ignored with a warning (Task 16 as written).
- 2026-12-08 20:08 UTC, operator: wave-1 Confirm items confirmed: refused tool calls show Claude the error code as JSON; a failed `claude` run's error includes its stderr tail.
- 2026-12-08 20:08 UTC, operator: deviation accepted: a usage-limit result throws `CLAUDE_CODE_USAGE_LIMIT` on structured steps too (Task 15).
- 2026-12-08 21:38 UTC, operator, wave 2 entry: Decide 1 "keep it" (bare `opus`/`sonnet`/`haiku` overrides stay skipped on HTTP projects; the operator won't mix subscription and API). Confirm: env idle timeout precedence "OK"; `--api-format`/`--no-stream` ignored without a warning "not really an issue". Wave 2 is done; wave 3 may be planned.
- 2026-12-08 21:58 UTC, operator, wave 3 Questions 1: "Yes, fix it in Task 18" (write next, auto and Studio's Write next pass the next chapter number). 
- 2026-12-08 21:59 UTC, operator, wave 3 Questions 2 "yes" (A: part 1's tokenUsage test expects 1200 × the draft, settlement and review invocations) and 3 "yes" (longest silence per step goes in the usage log's `byStep`). All wave 3 questions answered; the build may start.
- 2026-12-09 04:41 UTC, operator, wave 3 Decide 1: "Stderr under --json". Built after the wave (commit after 3fab286): with `--json` the usage line goes to stderr, stdout stays JSON; the skill's text says so (both copies). Test: `usage line > with --json …` in the CLI gate file.
- 2026-12-09 05:40 UTC, operator: "Yes, check login first". Found in the manual run: the real CLI prints `system:init` only after it reads the first prompt, so waiting for init before the prompt hung every claude-code call (doctor, book create). Fix: before each run, `claude auth status` (no model call, stripped env) must report `loggedIn`, `authMethod: "claude.ai"`, `apiProvider: "firstParty"`; the prompt then goes out at spawn, and init's `apiKeySource` is still checked (the run is killed). The fake now prints init only after the first stdin line and answers `auth status`. Frozen gate edit approved: `part4: billing guard stops before the prompt` now expects `{ nonZero: true, code: true, promptRuns: 0 }` (was one invocation with no user line). Planted violation (login check always passes): the test goes red.
- 2026-12-09 06:25 UTC, found in the manual run (same upstream-2.0 gap as Task 18): `inkos short run` omitted the run tool's required `minChapterLength`, `maxChapterLength` and `openingHookChars` and failed before any model call ("does not match the expected schema"), exiting 0. Fix: the CLI passes them as `null` (no range, no hook) and a failed run sets exit code 1. Test: `write commands start at the next chapter > short run reaches its first claude step …`.

## Goal gate

Every gate test uses the vitest helpers from Task 1 (`gateAssertions`, `gateTest`, `markedGateTest`, `GateRed`) and the fake from Task 2, reached through a temp directory first on `PATH`. The parent test env sets `ANTHROPIC_API_KEY=sk-should-not-leak`.

**Vitest form of the vocabulary.** The pytest marker `xfail(strict=True, raises=GateRed)` is `markedGateTest(name, fn)`: it passes only when `fn` throws `GateRed` (XFAIL), and fails on any other error (setup failure) or on no error (XPASS). Graduation replaces `markedGateTest` with `gateTest` and changes nothing else. A zone is `gateAssertions(() => { expect(observed).toEqual(expected); })` with one `expect`, comparing an object built in setup.

### Part 1: No key, Claude Code does the writing

- Spec wording: "chapter 1's file exists under `works/gate/source/chapters/`. The chapter index has one entry whose `tokenUsage.totalTokens` equals 1200 × the number of writer-draft invocations in the fake log (the chapter counts the writer step, as today). The fake log has ≥ 4 invocations, each with `--model opus` and `--tools ""`, none with `--bare`, and none that saw an `ANTHROPIC_*` key. The tripwire server received no request. `.inkos/claude-code-usage.jsonl` gained exactly one line whose `steps` equals the fake log's invocation count and whose `input + output` equals 1200 × that count, and stdout ends with the usage line."
- Runs through: built here: the `claude-code` provider wired into the CLI, `write next` reaching the pipeline (Task 18) and the usage ledger (Task 20). Written by Task 19 (file, tokenUsage, invocation flags, tripwire) and Task 20 (usage line, test first).
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, one gate test per sentence above (file exists; tokenUsage; invocation flags; tripwire; usage line). Tasks 19 and 20 give the assertions.
- Fails today with: the four tests of Task 19 hold today (written unmarked, 2026-12-08). Planted violations: removing the Q1 early return in `resolveEffectiveLLMConfig` turned all four red (and parts 2-3 with them); `childEnv` returning `process.env` unchanged turned `part1: every invocation …` red (only it); skipping `resultTool.validate` turned the file, tokenUsage and invocation-flags tests red too (the draft never persists); keying responses by a constant turned the tokenUsage test red. The usage-line test (Task 20, 2026-12-08) was written marked and XFAILed with `{"lines":0,"steps":false,"tokens":false,"endsWithLine":false}`; **graduated by Task 20**: with the `recordRun(…)` call removed from `settle` it XFAILed, put back it XPASSed, marker removed.
- Planted violation: pass the parent env through unstripped (the invocation-flags test goes red); remove the Q1 early-return branch (the file, tokenUsage, invocation-flags and tripwire tests go red); skip `recordClaudeRun` in `spawn.ts` (the usage-line test goes red).
- Differs from the spec wording: yes (operator ruling 21:59 UTC, A): the tokenUsage test expects 1200 × the invocations the chapter counts today (draft, state settlement, continuity review), not the writer-draft invocations alone.

### Part 2: Validation still bites

- Spec wording: "the fake log records an `isError` result containing `CHAPTER_DRAFT_EMPTY`, a second submission follows in the same invocation, and chapter 1 is persisted from the second one."
- Runs through: built here (as part 1). Written by Task 19.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, three gate tests (error result; second submission same invocation; persisted from the second).
- Fails today with: holds today (Task 19, 2026-12-08, written unmarked). Skipping `resultTool.validate` in `WorkerToolSession.callTool` turned all three red.
- Planted violation: make the MCP handler skip `validate`.
- Differs from the spec wording: no.

### Part 3: Review steps keep their rules

- Spec wording: "the fake log shows the first submit refused with `WORKER_RESULT_READBACK_REQUIRED` and the second accepted. The observation appears in the chapter's persisted observations."
- Runs through: built here: `runClaudeCodeWorkerTool` with supporting tools (wave 2) and the CLI wiring (wave 3). Written by Task 19.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, two gate tests.
- Fails today with: holds today (Task 19, 2026-12-08, written unmarked). Keying `responseTurns` by a constant turned both red.
- Planted violation: count all calls of one invocation as one response (ignore `message.id`).
- Differs from the spec wording: no.

### Part 4: No unattended or in-app chat, and doctor is clean

- Spec wording: "`inkos up` and `inkos agent "hello"` each exit non-zero with stderr naming the `inkos` skill, and the fake log gains no invocation. `inkos doctor` reports no API-key failure and a passing ping, which adds one text-mode invocation." / "After `inkos init`, the project's `.claude/skills/inkos/SKILL.md` exists, has `name` and `description` frontmatter, and its body mentions `write next`, `auto`, the ban on `inkos up` and the ban on loops and schedules." / "Billing guard: with `FAKE_CLAUDE_API_KEY_SOURCE=ANTHROPIC_API_KEY`, `inkos write next gate` exits non-zero with `CLAUDE_CODE_NOT_SUBSCRIPTION`, and the fake log shows the invocation received no user line." / "Studio …: `POST /api/v1/daemon/start` and `POST /api/v1/agent` on a claude-code project return 409 with the disabled text, and the fake log gains no invocation."
- Runs through: exists today: `inkos init`, `inkos up`, `inkos agent`, `inkos doctor`, `inkos write next`, Studio's `createStudioServer`. Written by Task 3.
- Test: Task 3 lists the gate tests and their assertions.
- Fails today with (recorded by Task 3, 2026-12-08; the observed object of each zone):
  - `part4: inkos up refuses and names the skill`: `{"nonZero":true,"namesSkill":false,"newInvocations":0}` in the builder's runs, `{"nonZero":false,…}` in the reviewer's run (the daemon starts and is stopped at the 20 s timeout; whether its shutdown exits with a code depends on timing). Red on `namesSkill` either way.
  - `part4: inkos agent refuses and names the skill`: `{"nonZero":true,"namesSkill":false,"newInvocations":0}`.
  - `part4: doctor is clean and pings once`: `{"keyFailure":false,"pingOk":false,"newTextInvocations":0}`.
  - `part4: init installs the inkos skill`: `{"exists":false,"name":false,"description":false,"writeNext":false,"auto":false,"noUp":false,"noLoops":false}`.
  - `part4: billing guard stops before the prompt`: `{"nonZero":true,"code":false,"invocations":0,"userLines":-1}`.
  - `part4: studio daemon start refuses`: `{"status":500,"namesSkill":false,"newInvocations":0}`.
  - `part4: studio agent refuses`: `{"status":400,"namesSkill":false,"newInvocations":0}`.
- Re-recorded by Task 17 (2026-12-08), after claude-code projects load with no key (Task 16) and become the default (Task 17):
  - `part4: inkos up refuses and names the skill`: `{"nonZero":true,"namesSkill":false,"newInvocations":1}`. The daemon now starts on the claude-code project and makes one model call through the fake before the 20 s timeout stops it; wave 3's guard closes this.
  - `part4: inkos agent refuses and names the skill`: unchanged, `{"nonZero":true,"namesSkill":false,"newInvocations":0}`.
  - `part4: doctor is clean and pings once`: **graduated by Task 17.** It XPASSed (the key checks pass and the ping reaches the fake through the text path). Step 1: the daemon guard named below does not exist yet and does not reach doctor, so the claude-code branch of the text transport choice (Task 14) was taken out; the test XFAILed with `{"keyFailure":false,"pingOk":false,"newTextInvocations":0}`. Put back: XPASS; marker removed.
  - `part4: init installs the inkos skill`: unchanged.
  - `part4: billing guard stops before the prompt`: unchanged, `{"nonZero":true,"code":false,"invocations":0,"userLines":-1}`.
  - `part4: studio daemon start refuses`: `{"status":200,"namesSkill":false,"newInvocations":0}` (was 500: the daemon now starts).
  - `part4: studio agent refuses`: unchanged, `{"status":400,"namesSkill":false,"newInvocations":0}`.
- Re-recorded by Task 18 (2026-12-08), after `write next` passes the chapter number:
  - `part4: billing guard stops before the prompt`: `{"nonZero":true,"code":false,"invocations":1,"userLines":0}`.
- Re-recorded by Task 22 (2026-12-08), after the two Studio zones compare the exact disabled text (`errorMessage(text) === DAEMON_DISABLED_TEXT` / `CHAT_DISABLED_TEXT`):
  - `part4: studio daemon start refuses`: `{"status":200,"disabledText":false,"newInvocations":0}`.
  - `part4: studio agent refuses`: `{"status":400,"disabledText":false,"newInvocations":0}`.
- **Graduated by Task 22** (2026-12-08): `part4: inkos up refuses …`, `part4: inkos agent refuses …`, `part4: studio daemon start refuses`, `part4: studio agent refuses`. Step 1, one at a time: the `refused(refuseDaemon)` line removed from `daemon.ts`; the `chatRefusedAt` line removed from `agent.ts`; the daemon-start refusal disabled in `server.ts`; the agent refusal disabled in `server.ts`. Each XFAILed; put back, each XPASSed; markers removed.
- **Graduated by Task 23** (2026-12-08): `part4: billing guard stops before the prompt`. Step 1 with `handleEvent` accepting any `apiKeySource`: XFAIL; put back: XPASS; marker removed.
- **Graduated by Task 25** (2026-12-08): `part4: init installs the inkos skill`, after `BANS` was tied to the verb (it still XFAILed with its recorded line). Step 1 with `installInkosSkill(projectDir)` removed from the `Promise.all`: XFAIL; put back: XPASS; marker removed. No part-4 test carries a marker now.
- Found while planning wave 3: the billing-guard line's `invocations: 0` comes from `write next` failing its action schema before any model call (Task 18), not from the guard.
- Wave 3: Task 22 corrects the two Studio zones toward "the disabled text" (exact `error.message`) and graduates `inkos up`, `inkos agent` and both Studio tests; Task 23 graduates the billing guard; Task 25 ties `BANS` to the verb and graduates the init test. Each task names its planted violation.
- Planted violation: remove the guard call in `daemon.ts` (`inkos up`); the others as named in Tasks 22, 23 and 25.
- Differs from the spec wording: no.

### Part 5: Long-form continuation

- Spec wording: "the result is "PART-ONE\nPART-TWO" (`mergeExactContinuation` inserts the newline). The second invocation's user text contains `<previous-assistant-output>PART-ONE</previous-assistant-output>` and the continue sentence, and carries `CLAUDE_CODE_MAX_OUTPUT_TOKENS`."
- Runs through: built here: `chatCompletionViaClaudeCode` (Task 14). The test runs through `completeLongForm` and `runWorkerAgent`, which exist today, so Task 9 writes it.
- Test: `packages/core/src/__tests__/claude-code.flow.test.ts`, three gate tests (Task 9 gives the assertions).
- Fails today with (recorded by Task 9, 2026-12-08; the observed object of each zone):
  - `part5: continuation result is merged`: `{"result":{"error":"Error"}}` (the text step goes to pi-ai at the placeholder URL and fails).
  - `part5: second invocation carries the previous output and the continue sentence`: `{"previous":false,"continues":false}`.
  - `part5: second invocation carries CLAUDE_CODE_MAX_OUTPUT_TOKENS`: `{"carries":false}`.
- Planted violation: return the run's text without checking `apiError` (run at graduation, Task 14).
- Graduated by Task 14 (2026-12-08). Step 1 with the `isError` check removed from `chatCompletionViaClaudeCode`: all three tests XFAIL (the capped run returns "PART-ONE" as success, so no second invocation happens).
- Differs from the spec wording: no.

### Part 6: Tool list follows the review state

- Spec wording: "the fake log shows, after `lookup` returns, a `list_changed` push and a `tools/list` holding only `record_input` (collect mode, response 2); after `record_input` returns, a list holding only the result tool with `enum: ["Q1"]` (final turn, response 3); and the submission is accepted."
- Runs through: built here: supporting-tool rules of `runClaudeCodeWorkerTool` (Task 11). The test runs through `runWorkerAgentTool`, which exists today, so Task 9 writes it.
- Test: `packages/core/src/__tests__/claude-code.flow.test.ts`, three gate tests (Task 9).
- Fails today with (recorded by Task 9, 2026-12-08):
  - `part6: collect mode lists only record_input after lookup`: `{"pushed":false,"second":null}`.
  - `part6: final turn lists only the result tool with the recorded enum`: `{"names":null,"keyEnum":null}`.
  - `part6: submission is accepted`: `{"outcome":{"error":"CLAUDE_CODE_SUPPORTING_TOOLS_UNSUPPORTED"}}`.
- Planted violation: never call `notifyToolsChanged` (run at graduation, Task 11).
- Graduated by Task 11 (2026-12-08). Step 1 with `notifyToolsChanged` disabled: the first two tests XFAIL, `part6: submission is accepted` still XPASSes (calls are gated by their own response's plan, so the stale list does not stop the submission); for it, the supporting-tools refusal (`CLAUDE_CODE_SUPPORTING_TOOLS_UNSUPPORTED`) was put back, and it XFAILed.
- Differs from the spec wording: no.

### Part 6b: HTTP override beside claude-code

- Spec wording: "the stub receives one request with `Authorization: Bearer k1` and the other steps reach the fake."
- Runs through: built here: `resolveOverride` for a claude-code base (Task 16). The test runs through `PipelineRunner.reviewChapter` and `modelOverrides`, which exist today, so Task 9 writes it.
- Test: `packages/core/src/__tests__/claude-code.flow.test.ts`, two gate tests (Task 9): one marked (stub request), one unmarked (the other step reaches the fake, which holds today).
- Fails today with (recorded by Task 9, 2026-12-08):
  - `part6b: the audit step reaches the HTTP stub with the override key`: `{"requests":0,"authorization":null}` (the override inherits `claude-code`, so the audit goes to the fake, which has no entry for it).
  - `part6b: the other steps reach the fake` (unmarked) passes; with the `claude-code` branch of `createLLMClient` removed it fails (checked 2026-12-08).
- Planted violation: let `resolveOverride` inherit `claude-code` (marked test, at graduation in Task 16); remove the `claude-code` branch of `createLLMClient` (unmarked test, in Task 9).
- Graduated by Task 16 (2026-12-08). Step 1 with `resolveOverride` inheriting `claude-code`: the marked test XFAILed and the unmarked one still passed.
- Differs from the spec wording: yes, slightly. "The other steps" is one chapter-length classifier the test runs from a spy on `ComposerAgent.selectTaskContext` under the composer's agent context, because `reviewChapter` on a one-chapter book may make no other model call. The audit step itself is the real pipeline step. Accepted by the operator (Rulings).

### Part 7: Manual acceptance (operator, own machine)

- Spec wording: "a chapter and a short story are written, and `inkos analytics` shows token usage. If the key leaked, the run fails at the first step with an auth error. The run log (`model-stream-progress` evidence) gives the longest silence per step, which the builder reports against `claudeCodeIdleTimeoutMs`."
- Runs through: the finished build. Not code. Run sheet: `2026-12-08-claude-code-manual-run.md` beside this plan.

## Global constraints

- Upstream-mergeable: new behaviour in new files; existing files get small, local edits (a branch, an enum value, a guard). `provider.ts`, `server.ts`, `runner.ts` (already past 800 lines) grow only by dispatch lines.
- New files stay under 800 lines; new functions under 50 lines.
- Output contracts are the existing TypeBox tool schemas and their `validate()` callbacks, run unchanged on Claude's submissions.
- `claude -p` never gets `--bare`. The child env drops `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`.
- Production code has no environment switch to a test binary (`INKOS_AGENT_LLM_STUB`-style). The fake is reached only through `PATH`.
- No test needs a real `claude` login. The operator's OAuth login never enters a cloud session.
- `pnpm check` (Task 1) is green after every task.
- Nothing starts a model call that the operator's command did not start.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| A `list_changed` push lands before Claude's next model request, so the next response sees the new list | the manual run shows a call to a tool removed in the previous step | refuse it as designed and grant one extra response per list change; note it in the report |
| `--include-partial-messages` prints `stream_event` text deltas alongside the per-block events in this CLI version | no deltas arrive in the manual run | feed `activity` from every stdout line only and raise the claude-code idle limit to 15 min; note it |
| On an output cap, the CLI's own continuations append rather than restart, so the joined text is the partial document | the manual LF run shows repeated openings in `PartialResponseError.partialContent` | use only the text of the last response before the error as partial content |
| `tool_use` stdout always precedes its MCP call by < 2 s (spike: 4-15 ms) | a call waits 2 s with no match in the manual run | match by tool name and arguments regardless of order, waiting for the stdout event up to 10 s; no behaviour change |
| With stdin left open, the real CLI waits after a `result` event, and a second stream-json user line starts a new response in the same run | the re-prompt line gets no response, or the child exits after the first `result` | call `end()` right after the first line (as the spike did) and do the re-prompt as a fresh run on the same MCP server and tool session, with the original messages plus the re-prompt sentence; the fake changes to exit after `result` |
| Opus on the operator's plan behaves like sonnet did in the spike (events, MCP, images) | the manual run differs | stop |
| A subscription usage limit shows up as `api_error` `rate_limit_error` or status 429 (the spike never hit one) | the manual run, or a later run, ends with a limit message under another shape | map that shape to `CLAUDE_CODE_USAGE_LIMIT` too; no behaviour change |
| `PipelineRunner` lets `LLMProviderRequestError` with a `CLAUDE_CODE_*` code propagate and stop the command, as it does for HTTP request errors | a step's failure is caught and the pipeline goes on spawning steps | rethrow `CLAUDE_CODE_*` errors at the catch site; note it |
| `apiKeySource: "none"` in `system:init` means the subscription login, and a Console (API) login reports something else | the operator's Console-login check (in the manual run, if they have one) also reports `none` | stop: the billing guard needs another signal |
| The hand-written MCP server keeps working as the CLI's MCP protocol moves on (spike: `2026-07-28`, `server/discover`) | a CLI update makes `inkos doctor`'s ping pass but structured steps fail at MCP connect | switch `mcp-server.ts` to `@modelcontextprotocol/sdk`; no behaviour change |
| The spike's results on Windows also hold on Linux/macOS | a CI or user run on another OS fails at spawn | fix spawn resolution only; no behaviour change |
| Pipeline steps run sequentially enough that parallel `claude` processes don't trip login or rate limits | the manual run shows auth, lock or rate-limit errors | serialise claude-code steps with a process-wide queue of 1; note the slowdown |
| Doctor's probe-plan builder (`buildDoctorProbePlans`, doctor.ts:277-292) can be given a single plan from `llmConfig` for claude-code | — | **Checked 2026-12-08: holds.** `doctor.ts:279-281` already uses one plan from `llmConfig` for any provider other than `openai`. |
| Tests that assert `model-call-*`, `model-request-prepared` or `model-stream-progress` from the Pi path only build HTTP clients | a test fails only because the default provider changed | pin that test to its HTTP provider; never weaken its assertion |
| The 64k synthetic `maxTokens` and 200k context window fit Opus and Sonnet as served to the operator | `modelUsage.contextWindow` or `maxOutputTokens` in a manual run is lower | lower the synthetic values to what the run reports |
| Each `result` event's `usage` covers only its own turn, so summing over a re-prompted run is right (wave-1 finding) | the manual run shows a re-prompted step reporting about twice the usage `modelUsage` gives for it | use only the last `result`'s usage; note it |
| A `claude -p` started from inside a Claude Code session (which passes `CLAUDECODE` and other `CLAUDE_CODE_*` variables to the child) behaves like one started from a plain shell (wave-1 finding) | the manual run through the `inkos` skill fails at spawn, or behaves differently from the same command in a terminal | strip `CLAUDECODE` and the session-identity `CLAUDE_CODE_*` variables in `childEnv` (`spawn.ts`); note it |


## Review focus

1. A write command that ends in `process.exit(1)` after it ran claude-code steps (the billing guard, a usage limit): the usage line is still printed and logged, with the failed steps counted. Test: Task 20.
2. Two Studio actions running at the same time: each logs its own line holding only its own runs, and a run outside any action is not in either. Test: Task 21.
3. `inkos interact` with no message on a claude-code project: it refuses at once instead of waiting for stdin. Test: Task 22.
4. Ctrl+C during `inkos auto` (SIGINT): the usage of the steps that finished is still printed and logged once (a step still running is not counted), and the process exits with 130. Test: Task 20.
5. `inkos init` (or Studio's auto-init) in a folder whose `.claude/skills/inkos/SKILL.md` the operator edited: their file is kept. Test: Task 25.

## Tasks

Waves 1 and 2 (Tasks 1-17) are built; their tasks and results are in the record file `2026-12-08-claude-code-provider.record.md` beside this plan. Wave 3 starts at Task 18 and is the last wave. Every task runs `pnpm check` before its commit (run it in a separate git worktree; it takes about 10 minutes). CLI flow tests run against `packages/cli/dist`, so `pnpm --filter @actalk/inkos test:flows` rebuilds first; in the cloud, unset `HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY`, `http_proxy`, `GLOBAL_AGENT_HTTPS_PROXY` and `npm_config_https_proxy` for a direct vitest run (`pnpm check` does it itself).

Names from waves 1 and 2 that this wave consumes (exact, as built):
- Gate helpers `packages/{cli,studio}/src/__tests__/helpers/gate.ts`: `GateRed`, `gateAssertions(zone)`, `gateTest(name, fn, timeout?)`, `markedGateTest(name, fn, timeout?)`.
- Fake helpers `packages/{core,cli,studio}/src/__tests__/helpers/fake-claude.ts` (identical copies; change all three together): `FakeScriptEntry = { when?: { tool?; mode? }; responses: Array<{ text?; toolCalls?: Array<{ name; args }> }>; apiError?; apiErrorStatus?; resultText?; hangMs?; stderr?; crash? }`; `FakeInvocation = { index; argv; anthropicKeys; stdinLines; toolLists; calls: Array<{ name; args; isError; text; response }>; results; … }`; `installFakeClaude(dir, script)`, `readFakeLog(logPath)`, `argValue(argv, flag)`. The fake answers `--version` with `0.0.0 (fake)`, reports 1000 input / 200 output tokens per `result` (cache 0), and logs an `exhausted` line listing the offered tools when no script entry matches.
- CLI gate file `packages/cli/src/__tests__/claude-code.flow.test.ts`: `setupGateProject(script?: FakeScriptEntry[]): Promise<GateProject>` with `GateProject = { root; env; logPath; tripwireRequests(): string[]; run(args, extraEnv?, timeoutMs?): { code; stdout; stderr }; close() }`; `setupGateBook(root)` (book `gate`, English, 20 words a chapter); `exitedNonZero(code)`; `BANS(term)`; `NAMES_SKILL`. Each new `describe` below uses its own `setupGateProject`.
- `packages/core/src/llm/claude-code/spawn.ts`: `startClaude(input, events)`, `runClaude(input, events?)`, `resolveClaudeBin(): ClaudeBin` (`{ command; prefixArgs; shell? }`), `bareToolName(name)`, `ClaudeRunInput { model; systemPrompt; userContent; mcpUrl?; allowedTools?; maxOutputTokens?; signal? }` (`allowedTools` are bare names; the result tool is first, from `WorkerToolSession.permittedTools()`), `ClaudeUsage { input; cacheCreation; cacheRead; output }`, `ClaudeRunResult { text; usage; rawUsage?; isError; apiError?; apiErrorStatus?; resultText?; exitCode; sessionId?; stderrTail? }`. Module-local: `notSubscription(source)`, `RunControl`, `handleEvent`, `attachStdout`, `settle(control, cwd, signal, onAbort)`, `childEnv`.
- `llm/claude-code/overrides.ts`: `claudeCodeOverrideWarnings(modelOverrides): string[]` (exported from `@actalk/inkos-core`).
- `packages/cli/src/project-bootstrap.ts`: `initializeProjectDirectory(projectDir, options)` (used by `inkos init`, and through `ensureProjectDirectoryInitialized` by Studio's auto-init and bare `inkos`); `CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES`.
- `packages/cli/src/utils.ts`: `findProjectRoot()` (returns `process.cwd()`), `loadConfig(options?)`, `log(message)` (stdout), `logError(message)` (stderr, `[ERROR] ` prefix). `packages/cli/src/program.ts`: `createProgram(hooks?)`, `runProgram(argv?, hooks?)` (has a `preAction` hook).
- Studio `packages/studio/src/api/server.ts`: `createStudioServer(initialConfig, root, overrides?)`, `startStudioServer(root, port?, options?)`, module-local `loadRawConfig(root)`, `syncTopLevelLlmMirror(llm)`, in-server `state` (a `StateManager`), `executeExplicitCapabilityTool` imported from `@actalk/inkos-core` (core `harness/explicit-action.ts`, returns `Promise<ActionResult>`).

### Task 18: `write next`, `auto` and Studio's Write next start at the next chapter

**Depends on:** the operator's answer to Questions 1 (if "No", skip this task and stop the build at Task 19 with a Block)
**Rests on:** none
**Files:** modify `packages/cli/src/commands/write.ts` (the `write next` action's `parameters`, about :70), `packages/cli/src/commands/auto.ts` (`parameters`, about :88), `packages/studio/src/api/server.ts` (the `POST /api/v1/books/:id/write-next` handler, :3343-3383); test `packages/cli/src/__tests__/claude-code.flow.test.ts` (new `describe`), create `packages/studio/src/__tests__/claude-code-write.flow.test.ts`

**Interfaces:**
- Consumes: `StateManager.getNextChapterNumber(bookId): Promise<number>`; `WriteChaptersParams.startChapterNumber` (required, `core/src/harness/tools/longform-production.ts:44`); the CLI gate helpers.
- Produces: the three call sites pass `startChapterNumber`: `write next` passes `await state.getNextChapterNumber(bookId)`, `auto` passes its existing `startChapter`, Studio passes `await state.getNextChapterNumber(id)` (computed before the action starts). `write rewrite` and Studio's chat quick action (`server.ts:1225`) are not changed.

- [x] Write the failing tests. CLI, `describe("write commands start at the next chapter")` with `setupGateProject([])` (an empty script, so the first step's invocation ends `fake_script_exhausted`): `run(["write", "next", "gate"])` gives `readFakeLog` one new invocation whose `argValue(argv, "--allowedTools")` is `"mcp__inkos__submit_chapter_memo"`, and `stdout + stderr` does not contain `"does not match the expected schema"`; then `run(["auto", "gate", "1"])` gives one more such invocation and the same. Studio: a temp project with the claude-code `inkos.json` of `claude-code-guards.flow.test.ts` and book `gate` set up as the CLI gate's `setupGateBook` does (copy it into the file), the fake installed on `process.env` as in that file; `POST /api/v1/books/gate/write-next` with `{}` answers with `status: "writing"`, and within 10 s (poll every 100 ms) the fake log has one invocation with `--allowedTools` `mcp__inkos__submit_chapter_memo`.
- [x] Run `pnpm --filter @actalk/inkos test:flows` and `pnpm --filter @actalk/inkos-studio exec vitest run src/__tests__/claude-code-write.flow.test.ts`; expect FAIL (no invocation; the CLI's stderr holds "Unable to decode value as it does not match the expected schema").
- [x] Implement the three edits (one line each in `parameters`, plus the `getNextChapterNumber` line in Studio's handler).
- [x] Run both; expect PASS. The CLI part-4 test `part4: billing guard stops before the prompt` still XFAILs; record its new observed line under Goal gate part 4 (expected `{"nonZero":true,"code":false,"invocations":1,"userLines":0}`).
- [x] `pnpm check`; commit `fix: pass the next chapter number to write_chapters from write next, auto and Studio`.

### Task 19: Goal gate parts 1 (four tests), 2 and 3

**Depends on:** Task 18
**Rests on:** none
**Files:** modify `packages/cli/src/__tests__/claude-code.flow.test.ts` (new `describe`)

**Interfaces:**
- Consumes: the CLI gate helpers; `readFakeLog`, `argValue`.
- Produces, module-local in the test file: `GATE_WRITE_SCRIPT: FakeScriptEntry[]` (below), and in the new `describe`'s `beforeAll`: `project = await setupGateProject(GATE_WRITE_SCRIPT)`; `write = project.run(["write", "next", "gate"], {}, 120_000)`; `log = readFakeLog(project.logPath)`; `chaptersDir = join(project.root, "works", "gate", "source", "chapters")`; `chapterFiles` (its file names, `[]` when missing); `index` (`await new StateManager(project.root).loadChapterIndex("gate")`, `[]` when it throws); `chapterText` (the `0001_*.md` file's text, `""` when missing); `firstTool(i: FakeInvocation): string` = `argValue(i.argv, "--allowedTools")?.split(",")[0]?.replace("mcp__inkos__", "") ?? "text"`; `byTool(name)` = the first invocation whose `firstTool` is `name`. Task 20 adds the usage-line test to this `describe`.

`GATE_WRITE_SCRIPT` (found by running `write next gate` on the fake after Task 18's fix; the run makes five invocations in this order, all `--model opus`, no composer step on this book):

```json
[
  { "when": { "tool": "submit_chapter_memo" }, "responses": [{ "toolCalls": [{ "name": "submit_chapter_memo", "args": { "goal": "The witness leaves with the key.", "body": "## Plan\nThe witness closes the ledger and leaves with the key.", "threadRefs": [] } }] }] },
  { "when": { "tool": "submit_chapter_draft" }, "responses": [
    { "toolCalls": [{ "name": "submit_chapter_draft", "args": { "title": "", "content": "" } }] },
    { "toolCalls": [{ "name": "submit_chapter_draft", "args": { "title": "The Key", "content": "The witness closed the ledger. She took the key and left the room without a word." } }] }] },
  { "when": { "tool": "submit_runtime_state_delta" }, "responses": [{ "toolCalls": [{ "name": "submit_runtime_state_delta", "args": { "postSettlement": "The witness left with the key.", "title": "The Key", "characters": "The witness", "events": "The witness closed the ledger and left with the key.", "stateChanges": "The key left the room.", "hookActivity": "none", "mood": "quiet", "chapterType": "departure", "changeIds": [] } }] }] },
  { "when": { "tool": "submit_chapter_review" }, "responses": [
    { "toolCalls": [
      { "name": "record_review_observation", "args": { "code": "continuity", "summary": "The key leaves the room in line 1.", "assessment": "observation", "category": "quality", "sourceRefs": [{ "sourceId": "chapter-1", "startLine": 1, "endLine": 1 }] } },
      { "name": "submit_chapter_review", "args": { "summary": "One observation.", "observationCodes": ["continuity"] } }] },
    { "toolCalls": [{ "name": "submit_chapter_review", "args": { "summary": "One observation.", "observationCodes": ["continuity"] } }] }] },
  { "when": { "tool": "submit_state_validation" }, "responses": [{ "toolCalls": [{ "name": "submit_state_validation", "args": { "correctionIds": [], "observations": "" } }] }] }
]
```

Observed in planning with this script (a dist patched with Task 18's fix): exit 0; chapter `0001_The_Key.md`; index entry title "The Key", one observation `continuity` with `sourceRefs[0].sourceId` `chapter-1`; `tokenUsage.totalTokens` 3600; the draft invocation's calls `[CHAPTER_DRAFT_EMPTY error, accepted]`; the review invocation's submits `[WORKER_RESULT_READBACK_REQUIRED error, accepted]`. So every test below is expected to hold once written: write each as `gateTest` (unmarked) and verify it on its planted violation. If one does not hold, make it `markedGateTest`, check it is red inside its zone, and record its line under its part.

Spec: "chapter 1's file exists under `works/gate/source/chapters/`."
- [x] `part1: chapter 1's file exists`: zone `expect({ exists: chapterFiles.some((f) => /^0001_.*\.md$/.test(f)) }).toEqual({ exists: true })`.

Spec: "The chapter index has one entry whose `tokenUsage.totalTokens` equals 1200 × the number of writer-draft invocations in the fake log (the chapter counts the writer step, as today)."
- [x] `part1: the chapter's tokenUsage comes from the fake's usage`: `counted` = with the operator's A under Questions 2, `log.filter((i) => ["submit_chapter_draft", "submit_runtime_state_delta", "submit_chapter_review"].includes(firstTool(i))).length`; with B, the same filter with `["submit_chapter_draft"]` only. Zone `expect({ entries: index.length, totalTokens: index[0]?.tokenUsage?.totalTokens ?? null }).toEqual({ entries: 1, totalTokens: 1200 * counted })`.

Spec: "The fake log has ≥ 4 invocations, each with `--model opus` and `--tools ""`, none with `--bare`, and none that saw an `ANTHROPIC_*` key."
- [x] `part1: every invocation uses opus, no built-in tools, no --bare and no key`: zone `expect({ atLeastFour: log.length >= 4, opus: log.every((i) => argValue(i.argv, "--model") === "opus"), noTools: log.every((i) => argValue(i.argv, "--tools") === ""), noBare: log.every((i) => !i.argv.includes("--bare")), noKey: log.every((i) => i.anthropicKeys.length === 0) }).toEqual({ atLeastFour: true, opus: true, noTools: true, noBare: true, noKey: true })`.

Spec: "The tripwire server received no request."
- [x] `part1: the tripwire received no request`: zone `expect({ requests: project.tripwireRequests() }).toEqual({ requests: [] })`.

Spec: "the fake log records an `isError` result containing `CHAPTER_DRAFT_EMPTY`, a second submission follows in the same invocation, and chapter 1 is persisted from the second one."
- [x] `part2: the empty draft is refused with CHAPTER_DRAFT_EMPTY`: `draft = byTool("submit_chapter_draft")`; zone `expect({ refused: draft?.calls[0]?.isError === true && (draft?.calls[0]?.text.includes("CHAPTER_DRAFT_EMPTY") ?? false) }).toEqual({ refused: true })`.
- [x] `part2: a second submission follows in the same invocation`: zone `expect({ second: draft?.calls[1]?.name === "submit_chapter_draft" && draft?.calls[1]?.isError === false }).toEqual({ second: true })`.
- [x] `part2: chapter 1 is persisted from the second submission`: zone `expect({ title: index[0]?.title ?? null, prose: chapterText.includes("She took the key and left the room without a word.") }).toEqual({ title: "The Key", prose: true })`.

Spec: "the fake log shows the first submit refused with `WORKER_RESULT_READBACK_REQUIRED` and the second accepted. The observation appears in the chapter's persisted observations."
- [x] `part3: the first submit is refused for readback and the second accepted`: `submits = (byTool("submit_chapter_review")?.calls ?? []).filter((c) => c.name === "submit_chapter_review").map((c) => ({ isError: c.isError, readback: c.text.includes("WORKER_RESULT_READBACK_REQUIRED") }))`; zone `expect({ submits }).toEqual({ submits: [{ isError: true, readback: true }, { isError: false, readback: false }] })`.
- [x] `part3: the observation is persisted with the chapter`: zone `expect({ persisted: (index[0]?.observations ?? []).some((o) => o.code === "continuity" && o.sourceRefs?.[0]?.sourceId === "chapter-1") }).toEqual({ persisted: true })`.
- [x] Run `pnpm --filter @actalk/inkos test:flows`; each new test passes (or XFAILs, see above).
- [x] Planted violations, one at a time, rebuilt and run, then removed: remove the Q1 early-return line in `resolveEffectiveLLMConfig` (`core/src/utils/effective-llm-config.ts`) — the four part-1 tests go red; make `childEnv` (`spawn.ts`) return `process.env` unchanged — `part1: every invocation …` goes red; make `WorkerToolSession.callTool` skip `resultTool.validate` for the result tool (`agent/claude-code-worker.ts`) — the three part-2 tests go red; key `responseTurns` by one constant instead of `message.id` — both part-3 tests go red. Record under Goal gate parts 1-3 "holds today" and which tests went red on each violation.
- [x] `pnpm check`; commit `test: goal gate parts 1-3 for the claude-code provider`.

### Task 20: Usage ledger and the CLI usage line

**Depends on:** Task 19
**Rests on:** none
**Files:** create `packages/core/src/llm/claude-code/usage-ledger.ts`; modify `packages/core/src/llm/claude-code/spawn.ts` (`startClaude`, `settle`, `attachStdout`), `packages/core/src/index.ts` (exports); create `packages/cli/src/claude-code-usage.ts`; modify `packages/cli/src/program.ts` (one line in `runProgram`); test create `packages/core/src/__tests__/claude-code-usage-ledger.test.ts`, modify `packages/cli/src/__tests__/claude-code.flow.test.ts`

**Interfaces:**
- Consumes: `ClaudeUsage`, `ClaudeRunInput`, `bareToolName`; Task 19's `describe`, `log`, `write`.
- Produces, in `usage-ledger.ts` (all exported from `@actalk/inkos-core`):
  - `interface ClaudeRunLedgerEntry { readonly step: string; readonly model: string; readonly usage: ClaudeUsage; readonly ok: boolean; readonly apiError?: string; readonly longestSilenceMs: number }`.
  - `interface ClaudeModelUsage { steps: number; input: number; cacheCreation: number; cacheRead: number; output: number }`.
  - `interface ClaudeUsageSummary { steps: number; failedSteps: number; input: number; cacheCreation: number; cacheRead: number; output: number; byModel: Record<string, ClaudeModelUsage>; byStep: Record<string, { runs: number; longestSilenceMs: number }> }` (`byStep` only if the operator picks "Usage log" under Questions 3; otherwise leave it and `longestSilenceMs` out).
  - `type ClaudeUsageRecord = { at: string; command: string; args: string[] } & ClaudeUsageSummary` (the JSONL line, keys in that order).
  - `CLAUDE_CODE_USAGE_LOG = join(".inkos", "claude-code-usage.jsonl")`.
  - `recordClaudeRun(entry: ClaudeRunLedgerEntry): void` adds the run to the current scope (an `AsyncLocalStorage` store set by `runInClaudeUsageScope`), or to the process scope when there is none.
  - `bindClaudeRunRecorder(): (entry: ClaudeRunLedgerEntry) => void` returns `recordClaudeRun` bound to the current async context (`AsyncLocalStorage.bind`).
  - `takeProcessClaudeUsage(): ClaudeUsageSummary | undefined` returns the process scope's summary and empties it; `undefined` when it holds no run.
  - `runInClaudeUsageScope<T>(fn: () => Promise<T>, onDone: (usage: ClaudeUsageSummary | undefined) => void): Promise<T>` runs `fn` in a new scope and calls `onDone` once when `fn` settles (resolved or rejected), with `undefined` when no run was recorded.
  - `claudeUsageRecord(summary: ClaudeUsageSummary, command: string, args: readonly string[], at: Date = new Date()): ClaudeUsageRecord`.
  - `claudeUsageLine(summary: ClaudeUsageSummary): string` = `` `Claude Code usage: ${steps} steps, input ${input} tokens (cache: ${cacheCreation} written, ${cacheRead} read), output ${output} tokens, ${failedSteps} failed steps` ``.
  - `appendClaudeUsageRecord(projectRoot: string, record: ClaudeUsageRecord): void` (synchronous; creates `.inkos/`; appends `JSON.stringify(record) + "\n"`).
- `spawn.ts`: `startClaude` captures `const record = bindClaudeRunRecorder()` before spawning; `attachStdout` keeps `lastLineAt` (spawn time at first) and `longestSilenceMs` on `RunControl`; `settle`'s `close` handler, on both the resolve and the reject path, calls `record({ step, model: input.model, usage, ok, apiError, longestSilenceMs })` with `step` = the bare name of `input.allowedTools?.[0]`, or `"text"`; `usage` = the snapshot's usage; `ok` = no guard error and the snapshot is not an error. A refused shell run (`refusedRun`) spawns nothing and records nothing.
- `packages/cli/src/claude-code-usage.ts`: `installClaudeUsageReport(program: Command): void`. It adds a `preAction` hook that keeps the command path (the action command's names from below the root, joined by a space, e.g. `"write next"`) and the project root (`findProjectRoot()`); it registers, once per process, `process.once("exit", report)` and `process.once("SIGINT", () => { report(); if (process.listenerCount("SIGINT") === 0) process.exit(130); })` (with no other SIGINT listener it ends the process as Node's default would; otherwise the other listener, such as `inkos studio`'s, ends it). `report()` runs at most once: `summary = takeProcessClaudeUsage()`; if any, it appends `claudeUsageRecord(summary, commandPath, process.argv.slice(2))` to the project root when that root holds `inkos.json`, and writes `claudeUsageLine(summary) + "\n"` with `fs.writeSync(1, …)` (synchronous, so it is stdout's last line even inside `exit`). `runProgram` calls it right after `createProgram`.

Spec: "`.inkos/claude-code-usage.jsonl` gained exactly one line whose `steps` equals the fake log's invocation count and whose `input + output` equals 1200 × that count, and stdout ends with the usage line."
- [x] First, in Task 19's `describe`: `beforeAll` also reads the JSONL before (`usageBefore`, `0` lines when missing) and after the run (`usageLines`, the new lines parsed). `markedGateTest("part1: the usage log gains one line and stdout ends with it")`: `rec = usageLines[0]`; `expectedLine = rec ? \`Claude Code usage: ${rec.steps} steps, input ${rec.input} tokens (cache: ${rec.cacheCreation} written, ${rec.cacheRead} read), output ${rec.output} tokens, ${rec.failedSteps} failed steps\` : null`; zone `expect({ lines: usageLines.length, steps: rec?.steps === log.length, tokens: rec ? rec.input + rec.output === 1200 * log.length : false, endsWithLine: write.stdout.trimEnd().split("\n").at(-1) === expectedLine }).toEqual({ lines: 1, steps: true, tokens: true, endsWithLine: true })`. Run; expect XFAIL with `{"lines":0,"steps":false,"tokens":false,"endsWithLine":false}`; record it under part 1.
- [x] Write the failing core tests (`claude-code-usage-ledger.test.ts`): two `recordClaudeRun` calls (`opus` ok `{1000,0,0,200}` silence 50; `sonnet` failed `apiError: "overloaded_error"` `{10,5,7,2}` silence 70) → `takeProcessClaudeUsage()` `toEqual` the full summary (`steps: 2, failedSteps: 1, input: 1010, cacheCreation: 5, cacheRead: 7, output: 202`, both `byModel` entries, `byStep` keyed by the entries' steps), and a second call returns `undefined`; `runInClaudeUsageScope` gets runs recorded after an `await` and from a `setTimeout` started inside it, the process scope gets none of them, `onDone` is called once, and with no run `onDone(undefined)`; a recorder from `bindClaudeRunRecorder()` taken inside a scope and called from outside it records into that scope while the scope is open, and into the process scope once its `onDone` has run (no run is lost); `claudeUsageLine` of the summary above is exactly `"Claude Code usage: 2 steps, input 1010 tokens (cache: 5 written, 7 read), output 202 tokens, 1 failed steps"`; `appendClaudeUsageRecord` twice on a temp root without `.inkos` gives two parsable lines with keys in the order above; through the fake (as `claude-code-spawn.test.ts` installs it): a `runClaude` text run adds one ok step `"text"`, a run with `FAKE_CLAUDE_API_KEY_SOURCE=ANTHROPIC_API_KEY` adds one failed step, a `hangMs: 300` run killed through `kill()` adds one failed step with `longestSilenceMs >= 250`.
- [x] CLI tests (new `describe("usage line")`, own `setupGateProject` with the text entries of part 4's setup): `run(["status"])` (no model call) leaves no `.inkos/claude-code-usage.jsonl` and no `Claude Code usage:` in stdout; `run(["write", "next", "gate"], { FAKE_CLAUDE_API_KEY_SOURCE: "ANTHROPIC_API_KEY" })` exits 1 and its JSONL line has `command: "write next"`, `steps: 1`, `failedSteps: 1`, and stdout's last line starts with `Claude Code usage: 1 steps` (review focus 1); SIGINT: `spawn` (not `spawnSync`) `inkos auto gate 1` with Task 19's memo entry and a draft entry with `hangMs: 5000`, wait until stderr contains `writing chapter draft` and 300 ms more, send `SIGINT` to the CLI process, and expect exit code 130, one JSONL line with `steps: 1` (the memo), and the usage line once in stdout (review focus 4; skip on Windows).
- [x] Run the core test and `pnpm --filter @actalk/inkos test:flows`; expect FAIL (module missing; no line).
- [x] Implement.
- [x] Run; expect PASS, and the part-1 usage-line test XPASSes. Graduate it (planted violation: remove the `record(…)` call in `settle`; the test goes red).
- [x] `pnpm check`; commit `feat: log and print Claude Code usage per command`.

### Task 21: Studio logs usage per write action

**Depends on:** Task 20
**Rests on:** none
**Files:** create `packages/studio/src/api/claude-code-usage.ts`; modify `packages/studio/src/api/server.ts` (the `@actalk/inkos-core` import list, about :87, and one import line); test create `packages/studio/src/api/claude-code-usage.test.ts`

**Interfaces:**
- Consumes: Task 20's `runInClaudeUsageScope`, `claudeUsageRecord`, `appendClaudeUsageRecord`, `recordClaudeRun`; core's `executeExplicitCapabilityTool`, `ActionResult`.
- Produces: `executeWithClaudeUsage(input: Parameters<typeof executeExplicitCapabilityTool>[0]): Promise<ActionResult>`: runs `executeExplicitCapabilityTool(input)` inside `runInClaudeUsageScope`; on done with usage, appends `claudeUsageRecord(usage, \`studio ${input.binding.capabilityId}.${input.binding.actionId}\`, input.workId ? [input.workId] : [])` to `input.projectRoot`. In `server.ts`, `executeExplicitCapabilityTool` leaves the core import list and `import { executeWithClaudeUsage as executeExplicitCapabilityTool } from "./claude-code-usage.js";` is added, so every Studio write route (all 20 call sites, the fire-and-forget Write next included) logs one line per request, written when the action settles. Nothing is printed. Runs outside these actions (Studio's chapter inspiration card, `server.ts:3112`) are not logged; Studio started through `inkos studio` runs in its own process, so they are not printed either.

- [x] Write the failing tests with `vi.mock("@actalk/inkos-core", …)` keeping the real module and replacing `executeExplicitCapabilityTool` by a stub that calls `recordClaudeRun` twice around an `await` and returns a minimal `ActionResult` (cast): one call on a temp root gives one JSONL line `{ command: "studio longform.write_chapters", args: ["gate"], steps: 2, … }`, written only after the returned promise settles; a stub that records nothing writes no file; a stub that rejects after one run still writes one line (`failedSteps` as recorded) and the call rejects; two calls started together, each recording a run with its own model, give two lines with one step each and the right model (review focus 2); a `recordClaudeRun` made outside any call appears in neither line.
- [x] Run `pnpm --filter @actalk/inkos-studio exec vitest run src/api/claude-code-usage.test.ts`; expect FAIL (module missing).
- [x] Implement; swap the import in `server.ts`.
- [x] Run; expect PASS. Run Task 18's Studio test; it still passes.
- [x] `pnpm check`; commit `feat: Studio logs Claude Code usage per write action`.

### Task 22: Disabled chat, daemon and remote Studio

**Depends on:** Task 18
**Rests on:** none
**Files:** create `packages/core/src/llm/claude-code/guards.ts`, modify `packages/core/src/index.ts`; create `packages/cli/src/claude-code-guards.ts`; modify `packages/cli/src/commands/agent.ts`, `commands/interact.ts`, `commands/tui.ts`, `commands/daemon.ts` (`upCommand` only); modify `packages/studio/src/api/server.ts` (top of `POST /api/v1/agent`, :4649; top of `POST /api/v1/daemon/start`, :4255; `startStudioServer`, :6729); tests create `packages/core/src/__tests__/claude-code-guards.test.ts`, `packages/cli/src/__tests__/claude-code-guards.test.ts`, modify `packages/cli/src/__tests__/daemon.test.ts`, `packages/studio/src/__tests__/claude-code-guards.flow.test.ts`

**Interfaces:**
- Consumes: part 4's CLI and Studio gate tests.
- Produces, `guards.ts` (all exported from `@actalk/inkos-core`):
  - `CHAT_DISABLED_TEXT = "InkOS chat (inkos agent, inkos interact, inkos tui and Studio chat) is disabled for claude-code projects. Open Claude Code in this project and use the inkos skill instead, for example: write the next chapter of <book>."`
  - `DAEMON_DISABLED_TEXT = "The InkOS daemon (inkos up and Studio's daemon start) is disabled: unattended runs are not allowed. Run inkos write next or inkos auto yourself, or ask Claude Code through the inkos skill."`
  - `REMOTE_STUDIO_DISABLED_TEXT = "Studio on a claude-code project listens only on this computer (127.0.0.1, localhost or ::1), so only you can start runs on your Claude subscription. Unset INKOS_STUDIO_HOST or set it to 127.0.0.1."`
  - `type ClaudeCodeDisabledCode = "CLAUDE_CODE_CHAT_DISABLED" | "DAEMON_DISABLED" | "CLAUDE_CODE_REMOTE_STUDIO_DISABLED"`; `class ClaudeCodeDisabledError extends Error { constructor(readonly code: ClaudeCodeDisabledCode, message: string) }`.
  - `usesClaudeCode(llm: unknown): boolean` (`llm` is an object whose `provider` is `"claude-code"`).
  - `refuseChatUnderClaudeCode(llm: unknown): void` (throws the chat error when `usesClaudeCode(llm)`); `refuseDaemon(): void` (always throws the daemon error, for every provider); `refuseRemoteStudioUnderClaudeCode(llm: unknown, hostname: string | undefined): void` (throws when `usesClaudeCode(llm)` and the trimmed, lower-cased hostname is set and not one of `127.0.0.1`, `localhost`, `::1`, `[::1]`).
  - `refusalOf(guard: () => void): ClaudeCodeDisabledError | undefined` (returns the guard's `ClaudeCodeDisabledError`, rethrows any other error).
- `packages/cli/src/claude-code-guards.ts`: `refused(guard: () => void): boolean` (on a refusal: `logError(message)`, `process.exitCode = 1`, returns `true`); `chatRefusedAt(dir: string): Promise<boolean>` (reads `<dir>/inkos.json`'s `llm` if the file exists and parses, else `undefined`, then `refused(() => refuseChatUnderClaudeCode(llm))`).
- Call sites, each the first statement of the action: `agent.ts` and `interact.ts`: `if (await chatRefusedAt(findProjectRoot())) return;` (in `interact` before the input is read); `tui.ts`: `if (await chatRefusedAt(process.cwd())) return;` (no `inkos.json` → no refusal, so first-run setup is unchanged); `daemon.ts` `upCommand`: `if (refused(refuseDaemon)) return;`. `downCommand` is unchanged.
- Studio: `POST /api/v1/agent`: first lines `const chatRefusal = refusalOf(() => refuseChatUnderClaudeCode((await loadRawConfig(root)).llm)); if (chatRefusal) return c.json({ error: { code: chatRefusal.code, message: chatRefusal.message } }, 409);` (the per-run service picker further down this handler is then never reached on a claude-code project, which is spec decision 11 Q2's "ignored"); `POST /api/v1/daemon/start`: the same with `refuseDaemon`; `startStudioServer`: `refuseRemoteStudioUnderClaudeCode(config.llm, options?.hostname);` right after `loadProjectConfig` (it throws, and `studio/src/api/index.ts` already prints "Failed to start studio" and exits 1).

Spec: "`POST /api/v1/daemon/start` and `POST /api/v1/agent` on a claude-code project return 409 with the disabled text, and the fake log gains no invocation."
- [x] Write `guards.ts` with its constants, error class and functions, and the core tests: each guard throws `ClaudeCodeDisabledError` with its code and text exactly when stated (`refuseChatUnderClaudeCode({ provider: "openai" })` and `(undefined)` do not throw; `refuseRemoteStudioUnderClaudeCode` with `undefined`, `""`, `"LOCALHOST"`, `"::1"` does not throw, with `"0.0.0.0"` and `"studio.example"` throws on a claude-code `llm` and not on an `openai` one); `refusalOf` returns `undefined` for a guard that passes and rethrows a plain `Error`; `CHAT_DISABLED_TEXT` and `DAEMON_DISABLED_TEXT` match the CLI gate's `NAMES_SKILL`.
- [x] Correct the two Studio gate zones toward the spec's "the disabled text" (freeze edit 3): replace `namesSkill: NAMES_SKILL.test(text)` by `disabledText: errorMessage(text) === DAEMON_DISABLED_TEXT` (agent test: `CHAT_DISABLED_TEXT`), expected `disabledText: true`, where `errorMessage(text)` is `JSON.parse(text)?.error?.message ?? null` inside a `try` (`null` on a parse error); the constants come from `@actalk/inkos-core`. Run the Studio gate file; both still XFAIL; record the new lines under Goal gate part 4.
- [x] Write the failing CLI tests (`claude-code-guards.test.ts`, in-process with `createProgram()` in a temp dir holding a claude-code `inkos.json`, `process.stderr.write` spied, `process.exitCode` reset after each): `interact` with no message refuses at once with `CHAT_DISABLED_TEXT` on stderr and `exitCode` 1, without reading stdin (review focus 3; `readInteractionInput` hook spy not called); `tui` refuses the same way and `launchTui` is not called; in a temp dir without `inkos.json`, `tui` still calls `launchTui`. Rewrite `daemon.test.ts`'s test as "up refuses for every provider": `upCommand.parseAsync(["node", "up", "--quiet"])` resolves, `logErrorMock` was called with `DAEMON_DISABLED_TEXT`, `writeFileMock` and the `Scheduler` constructor were not called, `process.exitCode` is 1.
- [x] Run the core, CLI and Studio tests; expect FAIL.
- [x] Implement the CLI helper, the four command lines and the three Studio edits. Add a Studio test (in `claude-code-guards.flow.test.ts`, its own `describe`, not a gate test): `startStudioServer(root, 0, { hostname: "0.0.0.0" })` on the claude-code project rejects with `REMOTE_STUDIO_DISABLED_TEXT`.
- [x] Run; expect PASS. Run `pnpm --filter @actalk/inkos test:flows` and the Studio gate file: `part4: inkos up refuses …`, `part4: inkos agent refuses …`, `part4: studio daemon start refuses` and `part4: studio agent refuses` XPASS. Graduate each by the table in `harness:build`, with these planted violations: remove the `refused(refuseDaemon)` line in `daemon.ts`; remove the guard line in `agent.ts`; remove the daemon-start refusal in `server.ts`; remove the agent refusal in `server.ts`.
- [x] `pnpm check`; commit `feat: refuse chat, daemon and remote Studio for claude-code projects`.

### Task 23: The billing-guard error names its code

**Depends on:** Task 18
**Rests on:** "`apiKeySource: "none"` in `system:init` means the subscription login …" (unchanged; this task only words the message)
**Files:** modify `packages/core/src/llm/claude-code/spawn.ts` (`notSubscription`); test `packages/core/src/__tests__/claude-code-spawn.test.ts`

**Interfaces:**
- Consumes: `notSubscription(source)`.
- Produces: its message starts with `"CLAUDE_CODE_NOT_SUBSCRIPTION: "` followed by the current text; the error's `code` is unchanged.

- [x] Write the failing test: the billing-guard run's rejection has `code: "CLAUDE_CODE_NOT_SUBSCRIPTION"` and `message` starting with `"CLAUDE_CODE_NOT_SUBSCRIPTION: claude reported apiKeySource \"ANTHROPIC_API_KEY\""`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-spawn.test.ts`; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. Run `pnpm --filter @actalk/inkos test:flows`: `part4: billing guard stops before the prompt` XPASSes; graduate it (planted violation: accept any `apiKeySource` in `handleEvent`; the test goes red).
- [x] `pnpm check`; commit `fix: name CLAUDE_CODE_NOT_SUBSCRIPTION in the billing-guard message`.

### Task 24: Doctor for claude-code projects

**Depends on:** Task 22
**Rests on:** none
**Files:** create `packages/core/src/llm/claude-code/check.ts`, modify `packages/core/src/index.ts`; create `packages/cli/src/commands/doctor-claude-code.ts`; modify `packages/cli/src/commands/doctor.ts` (provider line, "Global Config" and "LLM API Key" details, one push of the new checks); modify `packages/studio/src/api/server.ts` (`GET /api/v1/doctor`, :6378-6396); tests create `packages/core/src/__tests__/claude-code-check.test.ts`, modify `packages/cli/src/__tests__/claude-code.flow.test.ts` (new `describe`), create `packages/studio/src/__tests__/claude-code-doctor.flow.test.ts`

**Interfaces:**
- Consumes: `resolveClaudeBin()`, `claudeCodeOverrideWarnings`, `usesClaudeCode`.
- Produces:
  - `check.ts`: `interface ClaudeCodeCliCheck { readonly ok: boolean; readonly version?: string; readonly apiKeyInShell: boolean; readonly error?: string }`; `checkClaudeCodeCli(): Promise<ClaudeCodeCliCheck>` runs `[...bin.prefixArgs, "--version"]` with `execFile` (`shell: bin.shell`, timeout 10_000); `version` is stdout's first line, trimmed; `apiKeyInShell` is `Boolean(process.env.ANTHROPIC_API_KEY)`; on failure `ok: false` and `error: \`claude not found or not runnable: ${message}\``. Exported from `@actalk/inkos-core`.
  - `doctor-claude-code.ts`: `type DoctorCheck = { name: string; ok: boolean; detail: string }`; `readProjectLlm(root: string): Promise<Record<string, unknown> | undefined>` (`inkos.json`'s `llm`, `undefined` when missing or unparsable); `claudeCodeDoctorChecks(root: string): Promise<DoctorCheck[]>`: `[]` unless the project's `llm` uses claude-code; else `{ name: "Claude Code CLI", ok, detail: version ?? error }`, then, when `apiKeyInShell`, `{ name: "  Claude Code hint", ok: false, detail: "ANTHROPIC_API_KEY is set in this shell. InkOS removes it before starting claude, but other tools may bill it to an API account." }`, then one `{ name: "  Override", ok: false, detail: warning }` per `claudeCodeOverrideWarnings(inkos.json's modelOverrides)`.
  - `doctor.ts`: the first check pushed is `{ name: "LLM Provider", ok: true, detail: <inkos.json llm.provider> ?? "not set" }`; for a claude-code project "Global Config" is `{ ok: true, detail: "not needed (claude-code)" }` and "LLM API Key" has `detail: "not needed (claude-code)"`; `checks.push(...await claudeCodeDoctorChecks(root))` right after the "LLM API Key" check. The model-list fetch (`fetchDoctorModels`) already never runs on a claude-code project (`apiKey` is always `""`); it stays as it is and the test below proves it.
  - Studio `GET /api/v1/doctor`: for a claude-code project `checks.llmConnected = (await checkClaudeCodeCli()).ok` in place of `probeServiceCapabilities` (one conditional around the existing `withTimeout` call).

- [x] Write the failing tests. Core: with the fake on `PATH`, `checkClaudeCodeCli()` gives `{ ok: true, version: "0.0.0 (fake)", apiKeyInShell }` with `apiKeyInShell` following `ANTHROPIC_API_KEY`; with `PATH` set to an empty temp dir, `ok: false` and `error` containing `"claude"`. CLI (`describe("doctor on a claude-code project")`, own `setupGateProject` with one text entry; after init, add `modelOverrides.auditor = { model: "m", baseUrl: "https://api.anthropic.com/v1" }` to `inkos.json`; run `doctor` with `ANTHROPIC_API_KEY: "sk-should-not-leak"` in `extraEnv`): the first `[OK]`/`[!!]` line is `[OK] LLM Provider: claude-code`; stdout contains `[OK] Global Config: not needed (claude-code)`, `[OK] LLM API Key: not needed (claude-code)`, `[OK] Claude Code CLI: 0.0.0 (fake)`, `[!!]   Claude Code hint: ANTHROPIC_API_KEY is set`, `[!!]   Override: auditor: HTTP override without apiKeyEnv sends no key` and `[!!]   Override: auditor: HTTP override to the Anthropic API is billed to an API account`; `project.tripwireRequests()` is `[]`. Studio: `GET /api/v1/doctor` on a claude-code project with the fake on `PATH` returns `llmConnected: true` and the fake log gains no invocation.
- [x] Run the three; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. `part4: doctor is clean and pings once` still passes.
- [x] `pnpm check`; commit `feat: doctor checks the claude CLI on claude-code projects`.

### Task 25: The `inkos` Claude Code skill

**Depends on:** Task 22
**Rests on:** none
**Files:** create `packages/cli/assets/skills/inkos/SKILL.md` (text below), `.claude/skills/inkos/SKILL.md` (byte-identical copy), `packages/cli/src/claude-code-skill.ts`; modify `packages/cli/src/project-bootstrap.ts` (`initializeProjectDirectory`'s `Promise.all`), `packages/cli/package.json` (`files` gains `"assets"`), `packages/cli/src/__tests__/claude-code.flow.test.ts` (`BANS` only); test `packages/cli/src/__tests__/project-bootstrap.test.ts`

**Interfaces:**
- Consumes: `initializeProjectDirectory`; part 4's `part4: init installs the inkos skill`.
- Produces: `claude-code-skill.ts`: `INKOS_SKILL_SOURCE: URL` = `new URL("../assets/skills/inkos/SKILL.md", import.meta.url)` (right from both `src/` and `dist/`); `installInkosSkill(projectDir: string): Promise<boolean>` copies it to `<projectDir>/.claude/skills/inkos/SKILL.md` (creating folders) when that file does not exist, and returns whether it copied. `initializeProjectDirectory` adds `installInkosSkill(projectDir)` to its `Promise.all`, so `inkos init`, Studio's auto-init and bare `inkos` all install it.

Spec: "After `inkos init`, the project's `.claude/skills/inkos/SKILL.md` exists, has `name` and `description` frontmatter, and its body mentions `write next`, `auto`, the ban on `inkos up` and the ban on loops and schedules."
- [x] Tie `BANS` to the verb (freeze edit 3, toward "the ban"; the wave-1 review found that "Do not forget to run inkos up" passes today): `BANS(term) = new RegExp(\`\\b(never|do not|don't|must not)\\s+(run|start|launch|use|wrap|put|schedule)\\b[^.\\n]*${term}\`, "i")`. Run the gate; `part4: init installs the inkos skill` still XFAILs with its recorded line.
- [x] Write the failing tests in `project-bootstrap.test.ts`: an initialized project's `.claude/skills/inkos/SKILL.md` equals the asset byte for byte; a project dir whose `.claude/skills/inkos/SKILL.md` already holds `"mine"` keeps it after `ensureProjectDirectoryInitialized` (review focus 5); the repo's `.claude/skills/inkos/SKILL.md` equals the asset; `packages/cli/package.json`'s `files` includes `"assets"`.
- [x] Run `pnpm --filter @actalk/inkos exec vitest run src/__tests__/project-bootstrap.test.ts`; expect FAIL.
- [x] Write the asset (exactly the text below) and its repo copy; implement `installInkosSkill` and the bootstrap line; add `"assets"` to `files`.
- [x] Run; expect PASS. Run `pnpm --filter @actalk/inkos test:flows`: `part4: init installs the inkos skill` XPASSes; graduate it (planted violation: remove `installInkosSkill(projectDir)` from the `Promise.all`; the test goes red).
- [x] `pnpm check`; commit `feat: install the inkos Claude Code skill on init`.

The skill's text (`packages/cli/assets/skills/inkos/SKILL.md`):

````markdown
---
name: inkos
description: Run the InkOS novel engine from Claude Code. Use when the user asks to write, continue, review, revise, export or check a book or story in an InkOS project (a folder with inkos.json).
---

# InkOS from Claude Code

InkOS writes books through its own pipeline: planner, writer, state settlement and continuity review. Each step runs as one `claude -p` on the user's Claude subscription. Your job is to pick the `inkos` command, run it, and report what it saved.

## Setup

- `inkos` must be on PATH: `npm install -g @actalk/inkos`, or `pnpm link --global` in `packages/cli` of a checkout. `inkos --version` checks it.
- Run every command in the project folder, the one holding `inkos.json`.
- `inkos doctor` must show `LLM Provider: claude-code` and `Claude Code CLI` as `[OK]`.

## Which command

| The user asks for | Run |
| --- | --- |
| the next chapter of a book | `inkos write next <book-id>` |
| the next N chapters | `inkos write next <book-id> --count <N>` |
| all chapters up to chapter N | `inkos auto <book-id> <N>` |
| the next chapter, with guidance | `inkos write next <book-id> --context "<guidance>"` |
| a new book | `inkos book create --title "<title>" --genre <genre> --lang en` |
| a revision of a chapter | `inkos revise <book-id> <chapter> --mode <spot-fix, polish, rewrite, rework or anti-detect>` |
| the review notes | `inkos review <book-id>` |
| progress | `inkos status <book-id> --chapters` |
| a short story | `inkos short run --direction "<direction>" --lang en` |
| an export | `inkos export <book-id> --format epub` |
| token usage per chapter | `inkos analytics <book-id>` |

Leave out `<book-id>` when the project has one book. Add `--json` when you need to read the result yourself.

## Running

- `write next`, `auto`, `revise` and `short run` take minutes per chapter. Run them in the background, wait for them to finish, then report from what the command printed: chapter number, title, length and review observations. Read a chapter file under `works/<book-id>/source/chapters/` only when the user asks for the text.
- Every command that used Claude ends with a line starting `Claude Code usage:`. Pass it on to the user.
- If a command fails with `CLAUDE_CODE_USAGE_LIMIT`, stop and tell the user; do not retry. If it fails with `CLAUDE_CODE_NOT_SUBSCRIPTION`, tell the user to remove the API key it names; never work around it.
- Never claim a chapter was written unless the command's output says so.

## Never

- Never start `inkos up` or Studio's daemon. Unattended runs are not allowed on the subscription.
- Never wrap inkos commands in a loop, `/loop`, cron, a scheduled task or any other repeated invocation. One request from the user starts one command; for more chapters use `--count` or `auto`.
- Never use `inkos agent`, `inkos interact` or `inkos tui`. They are disabled for claude-code projects; you are the chat.
````

### Task 26: Studio's model page on a claude-code project

**Depends on:** Task 22
**Rests on:** none
**Files:** modify `packages/studio/src/api/server.ts` (`syncTopLevelLlmMirror` :1861 and its three callers :3542, :3595, :5770; `GET /api/v1/services/config` :3494 and `GET /api/v1/project/default-model` :5739 responses); create `packages/studio/src/pages/claude-code-provider.ts`; modify `packages/studio/src/components/ServiceConfigSourceCard.tsx`, `packages/studio/src/pages/service-detail-state.ts` (`saveServiceConfig`), `packages/studio/src/pages/ServiceDetailPage.tsx` (its save handler), `packages/studio/src/pages/ProjectSettings.tsx` (the default-model save, :325-331); tests create `packages/studio/src/api/claude-code-model-page.test.ts`, `packages/studio/src/pages/claude-code-provider.test.ts`, modify `packages/studio/src/pages/service-detail-state.test.ts`

**Interfaces:**
- Consumes: `usesClaudeCode`.
- Produces:
  - `syncTopLevelLlmMirror(llm: Record<string, unknown>, options: { readonly switchProvider?: boolean } = {}): void`, first line: `if (usesClaudeCode(llm) && !options.switchProvider) return;` (spec decision 11 Q2: `provider`, `model` and `baseUrl` stay; `services`, `service` and `defaultModel` are still saved by the callers). `PUT /api/v1/services/config` and `PUT /api/v1/project/default-model` read `switchProvider?: boolean` from the body and pass `{ switchProvider: body.switchProvider === true }`; `POST /api/v1/services/config/import-env` passes nothing.
  - Both GET responses gain `claudeCode: { model: string } | null` (the project file's `llm.model` when `usesClaudeCode(llm)`, else `null`).
  - `claude-code-provider.ts`: `claudeCodeLabel(model: string): string` = `` `Claude Code (model: ${model})` ``; `confirmLeavingClaudeCode(claudeCode: { model: string } | null, target: string, confirm: (message: string) => boolean, isZh: boolean): boolean | undefined` returns `undefined` when `claudeCode` is `null`, else `confirm(message)` with message (en) `` `This project runs on ${claudeCodeLabel(model)} with your subscription. Switch it to ${target}? Runs will then use that service's API key.` `` and a zh version of the same.
  - `saveServiceConfig(args)` gains `switchProvider?: boolean` and sends it in the `PUT /services/config` body when `true`.
  - UI: `ServiceConfigSourceCard` shows `claudeCodeLabel(payload.claudeCode.model)` as the active provider line when `claudeCode` is set; `ServiceDetailPage`'s save and `ProjectSettings`' default-model save call `confirmLeavingClaudeCode(…, window.confirm, isZh)` first: `false` → no request; `true` → the request carries `switchProvider: true`; `undefined` → as today.

- [x] Write the failing tests. Server (`createStudioServer` on a temp claude-code project): `PUT /api/v1/services/config` with `{ service: "openai", services: [{ service: "openai" }] }` leaves `inkos.json`'s `llm.provider` `"claude-code"`, `model` `"opus"`, `baseUrl` `""` and saves `service: "openai"`; the same with `switchProvider: true` sets `llm.provider` to what `syncTopLevelLlmMirror` gives for `openai` today (read it from an HTTP-project run of the same request in the test); `PUT /api/v1/project/default-model` with `{ defaultModel: "gpt-x" }` saves `llm.defaultModel: "gpt-x"` and leaves `llm.model` `"opus"`; both GETs return `claudeCode: { model: "opus" }`; on an `openai` project they return `claudeCode: null` and the PUTs behave as before. Pages: `claudeCodeLabel("opus")` is `"Claude Code (model: opus)"`; `confirmLeavingClaudeCode(null, …)` is `undefined` and never calls `confirm`; with `{ model: "opus" }` it returns `confirm`'s answer and the message names `Claude Code (model: opus)` and the target. `saveServiceConfig` with `switchProvider: true` sends it in the body; without it, the body has no `switchProvider`.
- [x] Run `pnpm --filter @actalk/inkos-studio exec vitest run src/api/claude-code-model-page.test.ts src/pages/claude-code-provider.test.ts src/pages/service-detail-state.test.ts`; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. `pnpm --filter @actalk/inkos-studio typecheck` passes.
- [x] `pnpm check`; commit `feat: Studio model page keeps a claude-code project unless you confirm a switch`. Wave 3 ends here: the build writes "Wave 3 result", with the full CLI and Studio gates green (parts 1-6b) and the operator's manual run (part 7, run sheet beside this plan) as the only open part.

## Wave 3 result

- **Names** (all exported from `@actalk/inkos-core` unless a path is given):
  - `llm/claude-code/usage-ledger.ts`: `ClaudeRunLedgerEntry { step; model; usage: ClaudeUsage; ok; apiError?; longestSilenceMs }`, `ClaudeModelUsage`, `ClaudeUsageSummary { steps; failedSteps; input; cacheCreation; cacheRead; output; byModel; byStep: Record<string, { runs; longestSilenceMs }> }`, `ClaudeUsageRecord`, `CLAUDE_CODE_USAGE_LOG`, `recordClaudeRun(entry)`, `bindClaudeRunRecorder()`, `takeProcessClaudeUsage()`, `runInClaudeUsageScope(fn, onDone)`, `claudeUsageRecord(summary, command, args, at?)`, `claudeUsageLine(summary)`, `appendClaudeUsageRecord(projectRoot, record)`.
  - `llm/claude-code/guards.ts`: `CHAT_DISABLED_TEXT`, `DAEMON_DISABLED_TEXT`, `REMOTE_STUDIO_DISABLED_TEXT`, `ClaudeCodeDisabledCode`, `ClaudeCodeDisabledError(code, message)`, `usesClaudeCode(llm)`, `refuseChatUnderClaudeCode(llm)`, `refuseDaemon()`, `refuseRemoteStudioUnderClaudeCode(llm, hostname)`, `refusalOf(guard)`.
  - `llm/claude-code/check.ts`: `ClaudeCodeCliCheck { ok; version?; apiKeyInShell; error? }`, `checkClaudeCodeCli()`.
  - CLI: `packages/cli/src/claude-code-usage.ts` `installClaudeUsageReport(program)`; `claude-code-guards.ts` `refused(guard)`, `chatRefusedAt(dir)`; `claude-code-skill.ts` `INKOS_SKILL_SOURCE`, `installInkosSkill(projectDir)`; `commands/doctor-claude-code.ts` `DoctorCheck`, `readProjectLlm(root)`, `claudeCodeDoctorChecks(root)`; asset `packages/cli/assets/skills/inkos/SKILL.md` (repo copy `.claude/skills/inkos/SKILL.md`).
  - Studio: `api/claude-code-usage.ts` `executeWithClaudeUsage(input)` (imported in `server.ts` as `executeExplicitCapabilityTool`); `api/claude-code-model-page.ts` `claudeCodeModelOf(llm)`; `pages/claude-code-provider.ts` `claudeCodeLabel(model)`, `confirmLeavingClaudeCode(claudeCode, target, confirm, isZh)`; `saveServiceConfig({ …, switchProvider? })`; `syncTopLevelLlmMirror(llm, { switchProvider? })` (module-local); GET `/api/v1/services/config` and `/api/v1/project/default-model` return `claudeCode: { model } | null`; PUTs take `switchProvider`.
  - Stored: `.inkos/claude-code-usage.jsonl`, one `ClaudeUsageRecord` per CLI command (`command` e.g. `"write next"`) or Studio action (`"studio longform.write_chapters"`).
- **Found:** Task 19's tests all held when written (no marker needed). In the gate's write run, the review step's two responses and the five invocations matched the planned script exactly. `pnpm check` after Task 25 caught a race in the new Studio Write next test (the fire-and-forget action wrote into the project after cleanup); the test now waits for the action's usage line.
- **Mechanisms:**
  - `spawn.ts`: `markActivity`, `recordRun`, `RunControl.record/lastLineAt/longestSilenceMs`; silence runs from spawn to the first line and from the last line to the close; a guard refusal or spawn error is recorded as a failed step with zero usage (the snapshot is marked failed when `guardError` is set). Needed so every run, failed ones included, is counted.
  - Studio `POST /api/v1/agent` reads `inkos.json` with `.catch(() => ({}))` before the refusal, so a project without it reaches the old handler as before.
  - `doctor-claude-code.ts` module-local `readProjectConfig` (also reads `modelOverrides`); `check.ts` turns a `resolveClaudeBin` throw into `ok: false`.
  - `ServiceDetailPage` save fetches `GET /services/config` for `claudeCode` first (the page had no such data); a failed fetch means no prompt and no `switchProvider`, so the server keeps claude-code. (found by the review: observable)
  - `ServiceDetailPage` uses `getAppLanguage() === "zh"` as `isZh`. (found by the review: internal)
  - `ProjectSettings`: the confirm's target is the typed service, else the typed model. (found by the review: observable)
  - `api/claude-code-model-page.ts` holds `claudeCodeModelOf` (moved out of `server.ts` by the review's fix, to keep `server.ts` to dispatch lines).
  - Three swallowing `catch` blocks carry comments (CONTRIBUTING rule). (found by the review: rule)
  - `daemon.test.ts`: the "removes the pid file when startup fails" test replaced by "up refuses for every provider" (as the plan says); its core mock spreads the real module.
  - CLI gate file: setup helpers `readUsageLog`, `UsageRecord`, `IndexEntry`, `firstTool`, `GATE_WRITE_SCRIPT`; Studio write test waits for the usage line before cleanup.
- **Fallout:** 0 files edited only to follow a moved name (`git diff --name-only 78db18f...HEAD`; every file is named by a task's Files line, is a mechanism above, or is the plan/record).
- **Open:**
  - Done after the wave: `--json` sends the usage line to stderr (Rulings, 2026-12-09).
  - Studio's `POST /api/v1/radar/scan` and `POST /api/v1/style/analyze` make claude-code runs outside a usage scope, so they are not logged (minor; wrap them in `runInClaudeUsageScope` or accept).
  - In a long-running Studio process, runs outside a scope accumulate in the process scope and are never drained (small entries; minor).
  - Gate zones call small non-throwing helpers (`errorMessage`, `.some`/`.every`), as the plan prescribed; the review would rather build `observed` before the zone (rejected for this build).

## Result

```
Result: done
Goal gate: green (parts 1-6b; part 7 is the operator's manual run); planted violation: fails as expected (parts 1-4 this session, re-run for 5, 6, 6b at the end)
Checks: pnpm check: passed (on c8ca306; the last code commit b7414fd only rewords a comment)
Fallbacks fired: none
Blocks: none
Deviations from the plan: Task 22 kept the Studio agent refusal safe on a missing inkos.json (.catch); claudeCodeModelOf lives in a new Studio module, not server.ts; Studio Write next test waits for the action to settle; pnpm check ran at the start, after Tasks 20 and 25 and at the end instead of after every task (targeted tests ran per task).
Review: ready, 1 re-review cycle; rejected findings: gate zones calling helpers (the plan prescribed these shapes and none can throw)
Needs the operator: the manual run on the operator's PC (Decide 1 answered 2026-12-09: stderr under --json, built).
```

## Later waves

None: wave 3 is the last. After it, gate part 7 is the operator's manual run.

## Blocks
