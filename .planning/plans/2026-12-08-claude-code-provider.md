# Claude Code provider implementation plan

**Spec:** `.planning/specs/2026-12-08-claude-code-skills-design.md` (the builder reads both)
**Approach:** Add a `claude-code` LLM provider at the worker seam. Each structured step becomes one `claude -p` child that calls InkOS's own result and supporting tools over a hand-written local MCP server; each text step becomes one `claude -p` without MCP. `runner.ts` sequencing, the Pi loop and the HTTP providers stay as they are. The plan runs in three waves: wave 1 builds the plumbing and the smallest structured step (Build step 1), wave 2 the remaining step kinds and config loading, wave 3 the CLI, Studio and skill surfaces.

## For the operator

### Wave 2 built (2026-12-08)

- **Works now:** every kind of InkOS step runs through `claude -p` in the tests: review steps with their supporting tools, readback and changing tool lists; plain-text and long-form steps with continuation; retry once on overload, stop on a usage limit; silence, size and output-cap limits. A project set to `claude-code` loads with no key and ignores leftover API settings (`--model` still works), per-agent HTTP overrides beside it get their own key, and `inkos init` now makes a claude-code project on Opus with Sonnet for the composer. Nothing has run against a real `claude` yet; that is your manual run after wave 3.
- **Careful until wave 3:** don't run `inkos up` (or Studio's daemon start) on a claude-code project. It now starts and makes model calls unattended; wave 3's guard is what stops it.
- **Goal gate:** 4 of 7 parts green (5, 6, 6b, plus part 4's doctor test, which went green a wave early). Parts 1-3 and the rest of part 4 are wave 3; part 7 is your manual run. Parts 5, 6 and 6b match the spec's wording; 6b's test setup is as you accepted.
- **Decide:**
  1. Bare `opus`/`sonnet`/`haiku` model overrides on a project that runs on an HTTP provider are skipped (recommended). Without that, a project you switch from claude-code to an HTTP provider would send "sonnet" to that API and the composer step would fail. The catch: if you ever run a gateway that really serves models under those bare names, such an override is ignored silently. Yes keeps the skip; or say "warn" (doctor also prints a line) or "undo" (the override applies and you remove it yourself after a switch).
- **Approve:** nothing.
- **Confirm:**
  - Setting `INKOS_LLM_STREAM_IDLE_TIMEOUT_MS` in your shell overrides the claude-code silence limit (`claudeCodeIdleTimeoutMs`, 5 min), as it does for every provider.
  - `--api-format` and `--no-stream` do nothing on a claude-code project and print no warning (your ruling's warning names only `--service`, `--llm-base-url` and `--api-key-env`).
- **Blocked:** nothing.
- **Review:** ready after one fix (the Sonnet override above), re-review ready; of the 13 unlisted items it raised, 10 were ones the build had missed (all now recorded).
- **Next:** Decide and Confirm answered (see Rulings). Start `harness:plan` with this plan's path.

## Rulings

- 2026-12-08 19:46 UTC, operator: wave 1 Held answered "Yes, accept all four" (gate env isolation, Studio test project fields, fake 30 ms wait, commented ignored stdout lines). Wave 1 is done; wave 2 may be planned.
- 2026-12-08 20:08 UTC, operator: gate part 6b setup (audit to the HTTP stub; the "other step" is a chapter-length classifier run under the composer's agent context from a spy) accepted as planned.
- 2026-12-08 20:08 UTC, operator: CLI LLM flags on a claude-code project: `--model` applies; `--service`, `--llm-base-url` and `--api-key-env` are ignored with a warning (Task 16 as written).
- 2026-12-08 20:08 UTC, operator: wave-1 Confirm items confirmed: refused tool calls show Claude the error code as JSON; a failed `claude` run's error includes its stderr tail.
- 2026-12-08 20:08 UTC, operator: deviation accepted: a usage-limit result throws `CLAUDE_CODE_USAGE_LIMIT` on structured steps too (Task 15).
- 2026-12-08 21:38 UTC, operator, wave 2 entry: Decide 1 "keep it" (bare `opus`/`sonnet`/`haiku` overrides stay skipped on HTTP projects; the operator won't mix subscription and API). Confirm: env idle timeout precedence "OK"; `--api-format`/`--no-stream` ignored without a warning "not really an issue". Wave 2 is done; wave 3 may be planned.

## Goal gate

Every gate test uses the vitest helpers from Task 1 (`gateAssertions`, `gateTest`, `markedGateTest`, `GateRed`) and the fake from Task 2, reached through a temp directory first on `PATH`. The parent test env sets `ANTHROPIC_API_KEY=sk-should-not-leak`.

**Vitest form of the vocabulary.** The pytest marker `xfail(strict=True, raises=GateRed)` is `markedGateTest(name, fn)`: it passes only when `fn` throws `GateRed` (XFAIL), and fails on any other error (setup failure) or on no error (XPASS). Graduation replaces `markedGateTest` with `gateTest` and changes nothing else. A zone is `gateAssertions(() => { expect(observed).toEqual(expected); })` with one `expect`, comparing an object built in setup.

### Part 1: No key, Claude Code does the writing

- Spec wording: "chapter 1's file exists under `works/gate/source/chapters/`. The chapter index has one entry whose `tokenUsage.totalTokens` equals 1200 × the number of writer-draft invocations in the fake log (the chapter counts the writer step, as today). The fake log has ≥ 4 invocations, each with `--model opus` and `--tools ""`, none with `--bare`, and none that saw an `ANTHROPIC_*` key. The tripwire server received no request. `.inkos/claude-code-usage.jsonl` gained exactly one line whose `steps` equals the fake log's invocation count and whose `input + output` equals 1200 × that count, and stdout ends with the usage line."
- Runs through: built here: the `claude-code` provider wired into the CLI. Written by the first wave-3 task whose Produces holds the usage ledger and the CLI wiring.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, one gate test per sentence above (file exists; tokenUsage; invocation flags; tripwire; usage line).
- Fails today with: written in wave 3.
- Planted violation: pass the parent env through unstripped (the leaked-key test goes red); remove the Q1 early-return branch (the tripwire test goes red).
- Differs from the spec wording: no.

### Part 2: Validation still bites

- Spec wording: "the fake log records an `isError` result containing `CHAPTER_DRAFT_EMPTY`, a second submission follows in the same invocation, and chapter 1 is persisted from the second one."
- Runs through: built here (as part 1). Written by the same wave-3 task.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, three gate tests (error result; second submission same invocation; persisted from the second).
- Fails today with: written in wave 3.
- Planted violation: make the MCP handler skip `validate`.
- Differs from the spec wording: no.

### Part 3: Review steps keep their rules

- Spec wording: "the fake log shows the first submit refused with `WORKER_RESULT_READBACK_REQUIRED` and the second accepted. The observation appears in the chapter's persisted observations."
- Runs through: built here: `runClaudeCodeWorkerTool` with supporting tools (wave 2) and the CLI wiring (wave 3). Written by the same wave-3 task as part 1.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, two gate tests.
- Fails today with: written in wave 3.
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
- Planted violation: remove the guard call in `daemon.ts` (run at graduation in wave 3).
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
- Runs through: the finished build. Not code. The wave-3 plan writes the operator's run sheet.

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

1. Two supporting calls in one response, where the first records the last pending input: the second is gated by the list its own response was offered, not by the list pushed after the first. Test: Task 11.
2. A usage limit on a text step: `CLAUDE_CODE_USAGE_LIMIT` carrying the CLI's message, one invocation, no retry. Test: Task 14.
3. `overloaded_error` three times in a row on a text step: exactly two invocations, then `CLAUDE_CODE_ERROR`. Test: Task 14.
4. A claude-code project beside a leftover global `.env` holding `INKOS_LLM_PROVIDER=anthropic`, a base URL and a key, in each config mode (`configSource: "env"`, `"studio"` with a service entry, and consumer `studio`): it loads as claude-code with `apiKey: ""`. Test: Task 16.
5. A Windows `.cmd` shim fallback with a multi-line system prompt: refused with `CLAUDE_CODE_ERROR` naming the fix, instead of sending a prompt cut at the first newline. Test: Task 10.

## Tasks

Wave 1 (Tasks 1-8) is built; its tasks and result are in the record file `2026-12-08-claude-code-provider.record.md` beside this plan. Wave 2 starts at Task 9. Every task runs `pnpm check` before its commit (wave 1 skipped it after some tasks; do not).

Names from wave 1 that this wave consumes (exact, as built):
- Gate helpers `packages/{core,cli}/src/__tests__/helpers/gate.ts`: `class GateRed`; `gateAssertions(zone)`; `runMarked(fn)`; `gateTest(name, fn, timeout?)`; `markedGateTest(name, fn, timeout?)`.
- Fake helpers `packages/{core,cli,studio}/src/__tests__/helpers/fake-claude.ts` (identical copies; change all three together): `type FakeScriptEntry = { when?: { tool?: string; mode?: "text" | "tools" }; responses: Array<{ text?: string; toolCalls?: Array<{ name: string; args: unknown }> }>; apiError?: string; crash?: boolean }`; `type FakeInvocation = { index; argv: string[]; cwd?: string; anthropicKeys: string[]; useKeys: string[]; maxOutputTokens?: string; entryIndex?: number; stdinLines: unknown[]; toolLists: Array<Array<{ name; inputSchema }>>; listChangedPushes: number; calls: Array<{ name; args; isError: boolean; text: string; content?: unknown[]; response: number }>; results: Array<{ isError: boolean; apiError?: string }>; crashed: boolean }`; `installFakeClaude(dir, script): Promise<{ env; logPath; scriptPath }>`; `readFakeLog(logPath): FakeInvocation[]`; `argValue(argv, flag)`. Fixture `packages/core/src/__tests__/fixtures/fake-claude.mjs`; its response rule: one stdin user line is answered by script responses up to and including the first response without tool calls, or until the entry runs out, then a `result`; each `result` reports 1000 in / 200 out; the fake waits 30 ms before each MCP-mode response and re-lists tools first when a `list_changed` push arrived.
- `packages/core/src/llm/claude-code/spawn.ts`: `CLAUDE_MCP_SERVER_NAME`; `ClaudeUserBlock`; `ClaudeRunInput { model; systemPrompt; userContent; mcpUrl?; allowedTools?; maxOutputTokens?; signal? }`; `ClaudeRunEvents { onAssistantBlock?(messageId, block, usage?); onTextDelta?(delta); onResult?(result); onLine?() }`; `ClaudeUsage { input; cacheCreation; cacheRead; output }`; `ClaudeRunResult { text; usage; rawUsage?; isError; apiError?; exitCode: number | null; sessionId?; stderrTail? }`; `ClaudeRun { sendUser(blocks); end(); kill(); done }`; `ClaudeBin { command; prefixArgs; shell? }`; `bareToolName`; `resolveClaudeBin()`; `startClaude(input, events)`; `runClaude(input, events = {})`. Module-local: `claudeArgs`, `childEnv`, `spawnChild`, class `ClaudeStreamState` (`result(event, exitCode)`, `snapshot(exitCode, failed)`).
- `mcp-server.ts`: `McpTool { name; description; inputSchema }`, `McpContent` (`text` | `image {data, mimeType}`), `McpCallResult { content; isError? }`, `startToolServer(handlers): Promise<{ url; notifyToolsChanged(); close() }>`.
- `messages.ts`: `CONTINUE_SENTENCE`; `toClaudePrompt(messages, images = [])`.
- `constants.ts`: `CLAUDE_CODE_PROVIDER`, `CLAUDE_CODE_PLACEHOLDER_BASE_URL`, `CLAUDE_CODE_CONTEXT_WINDOW` (200_000), `CLAUDE_CODE_MAX_OUTPUT_TOKENS` (64_000). `client.ts`: `claudeCodePiModel(model)`, `createClaudeCodeClient(config)`, `withClaudeCodeModel(client, model)`.
- `provider.ts`: `LLMProviderRequestError(code, message, cause, status?)` (exported); `createLLMClient` and `withLLMModel` branch to `client.ts` on their first line.
- `agent/claude-code-worker.ts`: `runClaudeCodeWorkerTool(client, modelId, messages, resultTool, options = {})`; `class WorkerToolSession<T>` with fields `submitted?`, `hasSubmitted`, `modelTurns`, `lastSupportingTurn`, `finalTurn`, `collect`, `lastValidationError?`, `currentResponseId?`, `pendingToolUses`, `responseTurns: Map<string, number>`, `exhausted`, `results`, `reprompted`; methods `onAssistantBlock(messageId, block)`, `responseOf(name, args): Promise<number>`, `callTool(name, args)`, `listTools()`; constructor `(resultTool, maxTurns, onExhausted)`. Module-local `errorText` (JSON messages verbatim, else `{"code","message"}` JSON), `onRunResult`, `workerFailure`, `runChild`, `repromptText`, `toWorkerUsage`.

### Task 9: Goal gate parts 5, 6 and 6b

**Depends on:** none in this wave
**Rests on:** none
**Files:** create `packages/core/src/__tests__/claude-code.flow.test.ts`

**Interfaces:**
- Consumes: gate and fake helpers (above); `createLLMClient`, `runWorkerAgent`, `runWorkerAgentTool` (`agent/worker-agent.ts`), `completeLongForm` (`llm/long-form-completion.ts`), `PipelineRunner`, `ComposerAgent`, `resolveChapterLengthRequest`, `buildLengthSpec` (as Task 8's test imports them), the museum-book setup of `longform-harness.flow.test.ts:119-141`.
- Produces: in the file, module-local `claudeCodeClient(extra?: Record<string, unknown>): LLMClient` = `createLLMClient({ provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL, apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0, ...(extra ? { extra } : {}) })`, and `withFake(script: FakeScriptEntry[]): Promise<{ logPath: string; restore(): void }>` (installs the fake in a temp dir and sets its `env` on `process.env`; `restore` puts `process.env` back). Every gate test's setup catches the action's error into the observed object (`outcome = await action.then(v => v, e => ({ error: e.code ?? e.name }))`), so setup always completes.

Spec: "the result is "PART-ONE\nPART-TWO" (`mergeExactContinuation` inserts the newline). The second invocation's user text contains `<previous-assistant-output>PART-ONE</previous-assistant-output>` and the continue sentence, and carries `CLAUDE_CODE_MAX_OUTPUT_TOKENS`."
- [x] Shared setup `part5()`: script `[{ when: { mode: "text" }, responses: [{ text: "PART-ONE" }], apiError: "max_output_tokens" }, { when: { mode: "text" }, responses: [{ text: "PART-TWO" }] }]`; `outcome = completeLongForm({ language: "en", messages: [{ role: "system", content: "S" }, { role: "user", content: "Write it." }], generate: (messages) => runWorkerAgent(claudeCodeClient(), "opus", messages) })` (the `BaseAgent.chat` path); `second = readFakeLog(logPath)[1]`; `secondText` = the text of the first block of `second?.stdinLines[0]` (or `null`).
- [x] `markedGateTest("part5: continuation result is merged")`: zone `expect({ result: outcome.content ?? outcome }).toEqual({ result: "PART-ONE\nPART-TWO" })`.
- [x] `markedGateTest("part5: second invocation carries the previous output and the continue sentence")`: zone `expect({ previous: secondText?.includes("<previous-assistant-output>PART-ONE</previous-assistant-output>") ?? false, continues: secondText?.includes(CONTINUE_SENTENCE) ?? false }).toEqual({ previous: true, continues: true })`.
- [x] `markedGateTest("part5: second invocation carries CLAUDE_CODE_MAX_OUTPUT_TOKENS")`: zone `expect({ carries: second?.maxOutputTokens !== undefined }).toEqual({ carries: true })`.

Spec: "the fake log shows, after `lookup` returns, a `list_changed` push and a `tools/list` holding only `record_input` (collect mode, response 2); after `record_input` returns, a list holding only the result tool with `enum: ["Q1"]` (final turn, response 3); and the submission is accepted."
- [x] Shared setup `part6()`: a synthetic `WorkerResultTool` `submit_probe` with `parameters: Type.Object({ key: Type.String() })`, `validate` that throws `Object.assign(new Error("unrecorded"), { code: "PROBE_UNRECORDED" })` unless `key` is recorded, supporting tools `lookup` (`Type.Object({ q: Type.String() })`, returns `{ content: [{ type: "text", text: "evidence for Q1" }], details: {} }`) and `record_input` (`Type.Object({ key: Type.String() })`, adds `key` to a `Set` `recorded`, returns `{ content: [{ type: "text", text: "recorded" }], details: {} }`), `pendingInputs: () => ({ toolName: "record_input", keys: recorded.has("Q1") ? [] : ["Q1"] })`, `finalParameters: () => Type.Object({ key: Type.String({ enum: [...recorded] }) })`, `maxTurns: 4`. Script `[{ when: { tool: "submit_probe" }, responses: [{ toolCalls: [{ name: "lookup", args: { q: "Q1" } }] }, { toolCalls: [{ name: "record_input", args: { key: "Q1" } }] }, { toolCalls: [{ name: "submit_probe", args: { key: "Q1" } }] }] }]`. `outcome = runWorkerAgentTool(claudeCodeClient(), "opus", [{ role: "system", content: "S" }, { role: "user", content: "Probe." }], tool)`. `inv = readFakeLog(logPath)[0]`; `lists = inv?.toolLists.map(list => list.map(t => t.name)) ?? []`.
- [x] `markedGateTest("part6: collect mode lists only record_input after lookup")`: zone `expect({ pushed: (inv?.listChangedPushes ?? 0) >= 1, second: lists[1] ?? null }).toEqual({ pushed: true, second: ["record_input"] })`.
- [x] `markedGateTest("part6: final turn lists only the result tool with the recorded enum")`: `third = inv?.toolLists[2]`; zone `expect({ names: third?.map(t => t.name) ?? null, keyEnum: (third?.[0]?.inputSchema as any)?.properties?.key?.enum ?? null }).toEqual({ names: ["submit_probe"], keyEnum: ["Q1"] })`.
- [x] `markedGateTest("part6: submission is accepted")`: zone `expect({ outcome }).toEqual({ outcome: { key: "Q1" } })`.

Spec: "the stub receives one request with `Authorization: Bearer k1` and the other steps reach the fake."
- [x] Shared setup `part6b()`: book `museum` as `longform-harness.flow.test.ts:119-141` builds it (one chapter, `story/book_rules.md`), with an empty observations list (no prior findings). An HTTP stub on 127.0.0.1 that records each request's `authorization` header and answers every request, non-streaming, with `{ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "final", type: "function", function: { name: "submit_chapter_review", arguments: JSON.stringify({ summary: "Reviewed.", observationCodes: [] }) } }] } }] }`. `process.env.STUB_KEY = "k1"`. `vi.spyOn(ComposerAgent.prototype, "selectTaskContext").mockImplementation(async function (this: ComposerAgent) { await resolveChapterLengthRequest((this as unknown as { ctx: AgentContext }).ctx, { authorRequest: "Write chapter two in 8 to 12 words.", workTitle: "Inventory", chapterNumber: 2, fallback: buildLengthSpec(20, "en") }); return { chapter: 1, selectedContext: [] }; })`. Fake script `[{ when: { tool: "submit_chapter_length_bounds" }, responses: [{ toolCalls: [{ name: "submit_chapter_length_bounds", args: { target: 0, minimum: 8, maximum: 12, sourceQuote: "Write chapter two in 8 to 12 words." } }] }] }]`. `runner = new PipelineRunner({ projectRoot: root, client: claudeCodeClient(), model: "opus", defaultLLMConfig: <the client's LLMConfig with apiKey "">, modelOverrides: { auditor: { model: "stub", baseUrl: "http://127.0.0.1:<port>/v1", apiKeyEnv: "STUB_KEY", stream: false } } })`; `outcome = runner.reviewChapter("museum", 1)` (caught).
- [x] `markedGateTest("part6b: the audit step reaches the HTTP stub with the override key")`: zone `expect({ requests: stub.length, authorization: stub[0] ?? null }).toEqual({ requests: 1, authorization: "Bearer k1" })`.
- [x] `gateTest("part6b: the other steps reach the fake")` (unmarked; holds today): zone `expect({ composerStepOnFake: readFakeLog(logPath).some(i => argValue(i.argv, "--allowedTools") === "mcp__inkos__submit_chapter_length_bounds" && i.results.some(r => !r.isError)) }).toEqual({ composerStepOnFake: true })`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code.flow.test.ts`: the seven marked tests report XFAIL (pass), the unmarked one passes. Record each marked test's observed object under "Fails today with" in its gate part. A setup failure is repaired here until the test is red inside its zone.
- [x] Planted violation for the unmarked test: make `createLLMClient` skip its `claude-code` branch; the unmarked test fails; restore.
- [x] `pnpm check`; commit. Parts 5, 6 and 6b are frozen from here.

### Task 10: Spawn and fake additions

**Depends on:** none in this wave
**Rests on:** "The spike's results on Windows also hold on Linux/macOS"
**Files:** modify `packages/core/src/llm/claude-code/spawn.ts`, `packages/core/src/__tests__/fixtures/fake-claude.mjs`, the three `helpers/fake-claude.ts`; test `packages/core/src/__tests__/claude-code-spawn.test.ts`, `packages/core/src/__tests__/fake-claude.test.ts`

**Interfaces:**
- Consumes: `ClaudeRunResult`, `ClaudeStreamState`, `startClaude`, `spawnChild` (above).
- Produces: `ClaudeRunResult` gains `apiErrorStatus?: number` (from the last `result` event's `api_error_status` when a number) and `resultText?: string` (from its `result` field when a string). `export function assertShellSafeArgs(args: ReadonlyArray<string>): void` throws `LLMProviderRequestError` code `CLAUDE_CODE_ERROR` when any argument contains `\n` or `\r`; `startClaude` calls it before spawning when `bin.shell` is true, and `done` rejects with that error. `FakeScriptEntry` gains `apiErrorStatus?: number` (printed as `api_error_status`), `resultText?: string` (printed as the `result` field instead of the joined text), `hangMs?: number` (after `system:init` and the first stdin line, waits this long printing nothing before its first response), `stderr?: string` (written to stderr before the fake exits). An entry with `responses: []` prints no assistant event before its `result`.

- [x] Write the failing tests: in `fake-claude.test.ts`, an entry `{ responses: [], apiError: "api_error", apiErrorStatus: 529, resultText: "Overloaded", stderr: "boom" }` prints a `result` with `api_error_status: 529`, `result: "Overloaded"`, no `assistant` line, and writes `boom` to stderr; an entry `{ hangMs: 300, responses: [{ text: "x" }] }` prints nothing for at least 250 ms after `system:init`. In `claude-code-spawn.test.ts`, `runClaude` over the first entry resolves `{ isError: true, apiError: "api_error", apiErrorStatus: 529, resultText: "Overloaded", stderrTail: "boom" }` (`toMatchObject`); `assertShellSafeArgs(["-p", "a\nb"])` throws `{ code: "CLAUDE_CODE_ERROR" }` whose message names `claude.exe`; `assertShellSafeArgs(["-p", "a b"])` returns.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/fake-claude.test.ts src/__tests__/claude-code-spawn.test.ts`; expect FAIL.
- [x] Implement. The refusal message says that `claude` resolved to a `.cmd` shim InkOS cannot run without a shell, that a shell would cut a multi-line prompt, and to install Claude Code's native build (`claude.exe`) or put the npm package's `cli.js` shim in reach.
- [x] Run; expect PASS. `pnpm check`; commit.

### Task 11: Supporting tools, tool lists and list pushes

**Depends on:** Task 9
**Rests on:** "A `list_changed` push lands before Claude's next model request"; "`tool_use` stdout always precedes its MCP call by < 2 s"
**Files:** modify `packages/core/src/agent/claude-code-worker.ts`; test `packages/core/src/__tests__/claude-code-worker.flow.test.ts` (new `describe("supporting tools")`)

**Interfaces:**
- Consumes: `WorkerToolSession` and module-local functions (above); `notifyToolsChanged` from `startToolServer`; `AgentTool`/`AgentToolResult` (`@mariozechner/pi-agent-core`, as `worker-agent.ts` imports them).
- Produces, in `claude-code-worker.ts`:
  - `type TurnPlan = { readonly turn: number; readonly collect: boolean; readonly finalTurn: boolean; readonly pending?: { toolName: string; keys: readonly string[] } }`.
  - `WorkerToolSession.planFor(turn: number): TurnPlan`: the Pi `streamFn` computation (`worker-agent.ts:421-430`) for response `turn` with the current `pendingInputs()`: `remaining = maxTurns - turn`; `collect = turn > 1 && remaining > 0 && pending?.keys.length > 0 && remaining <= pending.keys.length + 1`; `finalTurn = remaining === 0 || (!collect && finalParameters !== undefined && turn > 1 && remaining === 1)`. `startResponse` uses it and stores the plan and its tool names in `turnPlans: Map<number, TurnPlan & { allowed: readonly string[] }>`.
  - `WorkerToolSession.listFor(turn: number): McpTool[]`: with no supporting tools, the result tool alone (today's list). With supporting tools: final turn → the result tool alone, with `jsonSchema(finalParameters())` when set; collect → only the supporting tool named `pending.toolName`; otherwise the result tool, then every supporting tool, in `supportingTools` order, each with `jsonSchema(tool.parameters)`.
  - `listTools()` returns `listFor(modelTurns + 1)` (the list the next response will be offered).
  - `WorkerToolSession` constructor gains a fourth parameter `onListChanged: () => void`. After every call's handler has produced its result, and before that result is returned to the MCP server, the session computes `listFor(turn + 1)` for the call's own `turn`; when its JSON differs from the last list it pushed or served, it records it and calls `onListChanged()`. `runChild` passes `() => server.notifyToolsChanged()`. Before the re-prompt line, `onRunResult` runs the same check for `modelTurns + 1`.
  - `answerCall` order: past-budget calls never answered (today); `hasSubmitted` → `WORKER_RESULT_ALREADY_FINALIZED` (today); a supporting tool on a response whose stored plan is a final turn → `lastValidationError = coded("The last response must submit <tool>.", "WORKER_FINAL_SUBMISSION_REQUIRED")` returned as an error result; a name outside that response's stored `allowed` → `{"code":"WORKER_TOOL_UNAVAILABLE","tool","allowedTools"}` (today's text, with the response's allowed names); the result tool → `submit` (today); a supporting tool → `prepareArguments(tool.parameters, tool.name, args)`, `await tool.execute("<messageId>:<n>", prepared)`, then `lastSupportingTurn = turn`, and its `content` mapped block by block (pi-ai `{type:"text",text}` → MCP text; pi-ai `{type:"image",data,mimeType}` → MCP image). A thrown error → `{ isError: true, content: [text errorText(error)] }`.
  - `--allowedTools` at spawn lists the result tool and every supporting tool (the permission list is fixed for the run; `listFor` decides what is offered).
  - The `CLAUDE_CODE_SUPPORTING_TOOLS_UNSUPPORTED` throw is removed.

- [x] Write the failing tests, each with a synthetic result tool built as in Task 9's `part6()` (vary `maxTurns`, `finalParameters`, `pendingInputs` per test) on the fake:
  - one response calling `lookup` then a second response submitting: `--allowedTools` is `mcp__inkos__submit_probe,mcp__inkos__lookup,mcp__inkos__record_input`; the first `toolLists` entry names `["submit_probe", "lookup", "record_input"]` with each tool's TypeBox schema as `inputSchema`; the result is accepted;
  - a supporting result with content `[{ type: "text", text: "T" }, { type: "image", data: "AAA", mimeType: "image/png" }]` reaches the fake with those two blocks first in `content`;
  - a supporting tool that throws `new Error(JSON.stringify({ code: "LOOKUP_EMPTY" }))`: the call is `isError` with text containing `LOOKUP_EMPTY`; schema-invalid supporting arguments: `isError` with `WORKER_SCHEMA_INVALID`;
  - review focus 1: `maxTurns: 4`, one pending key `Q1`; response 1 `lookup`; response 2 (collect mode) calls `record_input {key:"Q1"}` then `submit_probe {key:"Q1"}` in the same response: the submit is refused with `WORKER_TOOL_UNAVAILABLE` naming `allowedTools: ["record_input"]` (its own response's list), although the list pushed after `record_input` holds only the result tool; response 3 submits and is accepted;
  - a supporting call in a final-turn response (`maxTurns: 2`, no `finalParameters`, response 2 calls `lookup`): `isError` with `WORKER_FINAL_SUBMISSION_REQUIRED`;
  - no list push when the list does not change (`maxTurns: 6`, no `pendingInputs`, two `lookup` responses then a submit): `listChangedPushes: 0`;
  - Task 8's tests (no supporting tools) still pass unchanged.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-worker.flow.test.ts`; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. Run `src/__tests__/claude-code.flow.test.ts`: the three part-6 tests XPASS. Graduate them by the graduation table of `harness:build` (planted violation: never call `notifyToolsChanged`; the first two part-6 tests go red).
- [x] `pnpm check`; commit.

### Task 12: Budget text, readback and the minors of wave 1

**Depends on:** Task 11
**Rests on:** none
**Files:** modify `packages/core/src/agent/claude-code-worker.ts`; test `packages/core/src/__tests__/claude-code-worker.flow.test.ts`

**Interfaces:**
- Consumes: Task 11's `TurnPlan`, `planFor`, `turnPlans`.
- Produces: module-local `BUDGET_SENTENCE = "Complete the task within the response budget below. Batch independent supporting calls and leave a later response to read their results and submit the final tool. Do not claim incomplete work is complete."` and `COLLECT_INSTRUCTION = "Record the missing inputs using the supplied evidence. You may submit independent calls together. Do not invent evidence."` (the Pi texts, `worker-agent.ts:432-438`); `WorkerToolSession.budgetBlock(turn: number): string` = the parts joined with `"\n\n"`: `JSON.stringify({ requiredInputs: plan.pending, instruction: COLLECT_INSTRUCTION })` when `planFor(turn).collect`, then `JSON.stringify({ workerBudget: { response: turn, maxResponses: maxTurns, remainingResponses: maxTurns - turn, finalTool: resultTool.name } })`. Only when supporting tools exist: the spawn system prompt is `[...system messages, "Finish by calling …", BUDGET_SENTENCE, budgetBlock(1)].join("\n\n")`; every tool result (success or error) gets a last text block `budgetBlock(turn + 1)` for the call's own `turn`; the re-prompt line is two text blocks, `repromptText(...)` and `budgetBlock(modelTurns + 1)`. Without supporting tools nothing changes.

- [x] Write the failing tests:
  - with Task 9's `part6()` tool and script: `argValue(argv, "--system-prompt")` contains `BUDGET_SENTENCE` and ends with `{"workerBudget":{"response":1,"maxResponses":4,"remainingResponses":3,"finalTool":"submit_probe"}}`; the `lookup` call's last content block is the text `{"requiredInputs":{"toolName":"record_input","keys":["Q1"]},"instruction":"Record the missing inputs using the supplied evidence. You may submit independent calls together. Do not invent evidence."}\n\n{"workerBudget":{"response":2,"maxResponses":4,"remainingResponses":2,"finalTool":"submit_probe"}}`; the `record_input` call's last block is `{"workerBudget":{"response":3,"maxResponses":4,"remainingResponses":1,"finalTool":"submit_probe"}}`;
  - readback: the `part6()` tool with `maxTurns: 6`; response 1 `record_input {key:"Q1"}`; response 2 `lookup {q:"Q1"}` and `submit_probe {key:"Q1"}`; response 3 `submit_probe {key:"Q1"}`: the response-2 submit is `isError` with `WORKER_RESULT_READBACK_REQUIRED`, the response-3 submit is accepted;
  - re-prompt with supporting tools: a text-only response, then (second stdin line) a submit: stdin line 2 has two text blocks, the re-prompt sentence and `budgetBlock(2)`;
  - Task 8's chapter-length tests: the system prompt has no `workerBudget`;
  - wave-1 minor: two `submit_chapter_length_bounds` calls in one response with a `validate` that awaits 50 ms (wrap the real tool): the first is accepted, the second gets `WORKER_RESULT_ALREADY_FINALIZED`, the result is the first;
  - wave-1 minor: entry `{ crash: true, stderr: "login expired", responses: [{ text: "x" }] }` rejects with `WORKER_MODEL_ERROR` whose message contains `login expired`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-worker.flow.test.ts`; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. `pnpm check`; commit.

### Task 13: Second demonstration: the continuity audit through `claude -p`

**Depends on:** Task 12
**Rests on:** "`PipelineRunner` lets `LLMProviderRequestError` with a `CLAUDE_CODE_*` code propagate"
**Files:** test `packages/core/src/__tests__/claude-code-review.flow.test.ts`; production files only if the test shows a defect (fixed in `claude-code-worker.ts`)

**Interfaces:**
- Consumes: Task 9's `claudeCodeClient` pattern and museum-book setup; `PipelineRunner.reviewChapter`.
- Produces: nothing new. The wave 2 result lists every tool name `reviewChapter` sent to the fake, for the wave-3 scripts of gate parts 1-3.

- [x] Write the test: the museum book with no prior findings, `ComposerAgent.prototype.selectTaskContext` mocked to `{ chapter: 1, selectedContext: [] }` (as `longform-harness.flow.test.ts:129`), a `PipelineRunner` on `claudeCodeClient()`, fake script `[{ when: { tool: "submit_chapter_review" }, responses: [{ toolCalls: [{ name: "record_review_observation", args: { code: "COUNT", summary: "A pair lists three names.", category: "quality", assessment: "issue", sourceRefs: [{ sourceId: "chapter-1", startLine: 1, endLine: 1 }] } }, { name: "submit_chapter_review", args: { summary: "Reviewed.", observationCodes: ["COUNT"] } }] }, { toolCalls: [{ name: "submit_chapter_review", args: { summary: "Reviewed.", observationCodes: ["COUNT"] } }] }] }]`. Assert: `calls[0]` (`record_review_observation`) not `isError`; `calls[1]` `isError` with text containing `WORKER_RESULT_READBACK_REQUIRED`; `calls[2]` text `"Structured result received by the host."`; `review.observations` `toMatchObject([{ code: "COUNT", assessment: "issue" }])`; the chapter index's observations equal `review.observations`; `--model opus` on every invocation; `anthropicKeys: []`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-review.flow.test.ts`. If `reviewChapter` makes other model calls, add a `when.tool` script entry for each and name them in the wave result. Expect PASS; a failure that is not a script gap is a defect in Tasks 11-12: fix it there with a test in `claude-code-worker.flow.test.ts` first.
- [x] `pnpm check`; commit.

### Task 14: Text path

**Depends on:** Tasks 9, 10
**Rests on:** "`--include-partial-messages` prints `stream_event` text deltas"; "On an output cap, the CLI's own continuations append rather than restart"; "A subscription usage limit shows up as `api_error` `rate_limit_error` or status 429"
**Files:** create `packages/core/src/llm/claude-code/text-transport.ts`; modify `packages/core/src/llm/claude-code/constants.ts`, `packages/core/src/llm/claude-code/client.ts`, `packages/core/src/llm/provider.ts` (four dispatch lines in `chatCompletion` and `isRetryableLLMError`); test `packages/core/src/__tests__/claude-code-text.flow.test.ts`

**Interfaces:**
- Consumes: `runClaude`, `ClaudeRunResult` (with Task 10's `apiErrorStatus`, `resultText`); `toClaudePrompt`; `PartialResponseError`, `LLMProviderRequestError`, `createStreamMonitor`, `LLMResponse`, `OnStreamProgress` (`provider.ts`); `TextModelAttempt` (`llm/text-call-evidence.ts`).
- Produces:
  - `constants.ts`: `CLAUDE_CODE_DEFAULT_IDLE_TIMEOUT_MS = 300_000`.
  - `client.ts`: `createClaudeCodeClient` keeps `defaults.extra = config.extra ?? {}` (was `{}`); `claudeCodeIdleTimeoutMs(client: LLMClient): number` returns `client.defaults.extra.claudeCodeIdleTimeoutMs` when it is a positive finite number, else `CLAUDE_CODE_DEFAULT_IDLE_TIMEOUT_MS`.
  - `text-transport.ts`: `chatCompletionViaClaudeCode(client, model, messages, resolved, evidence, onStreamProgress?, onTextDelta?, signal?, traceHeaders?, onStreamActivity?): Promise<LLMResponse>` (the parameters of `chatCompletionViaPiAi`, `provider.ts:1669`); `type ClaudeCodeRequestError = LLMProviderRequestError & { readonly apiError?: string; readonly replayable: boolean }`; `isClaudeCodeRequestError(error: unknown): error is ClaudeCodeRequestError` (an `LLMProviderRequestError` whose code starts with `CLAUDE_CODE_`); `isReplayableClaudeCodeError(error: unknown): boolean` (`isClaudeCodeRequestError(error) && error.replayable`).
  - Behaviour of `chatCompletionViaClaudeCode`: `toClaudePrompt(messages)`; `runClaude({ model, systemPrompt, userContent, maxOutputTokens: resolved.maxTokens, signal }, { onTextDelta: d => { monitor.onChunk(d); onTextDelta?.(d) }, onLine: () => onStreamActivity?.() })` with `monitor = createStreamMonitor(onStreamProgress)` stopped in `finally`; `signal?.throwIfAborted()` after `done`; `evidence.observeUsage("anthropic", result.rawUsage)`; then: `apiError === "max_output_tokens"` → `throw new PartialResponseError(result.text, new Error("max_output_tokens"), "output-limit")`; `apiError === "rate_limit_error" || apiErrorStatus === 429` → `CLAUDE_CODE_USAGE_LIMIT` with message `"Claude Code usage limit reached: " + (resultText ?? apiError)` and `replayable: false`; any other `isError` → `CLAUDE_CODE_ERROR` with message naming `apiError`, `exitCode` and `stderrTail`, `replayable = apiError === "overloaded_error" || (apiErrorStatus >= 500 && apiErrorStatus < 600)`; else `{ content: result.text, usage: { promptTokens: input + cacheCreation + cacheRead, completionTokens: output, totalTokens: promptTokens + output } }`. `temperature`, `thinkingBudget`, `extra` and `traceHeaders` are ignored. No `text-model-request-prepared`.
  - `provider.ts` edits (dispatch lines only): (1) the transport choice at `:1607` becomes `client.provider === "claude-code" ? chatCompletionViaClaudeCode : shouldUseNativeCustomTransport(client) ? … : …`; (2) the deadline default `idleTimeoutMs` is `client.provider === "claude-code" ? claudeCodeIdleTimeoutMs(client) : DEFAULT_PIPELINE_STREAM_IDLE_TIMEOUT_MS`; (3) `canReplay` for claude-code clients is `error => !publishedText && isReplayableClaudeCodeError(error) && claudeCodeReplays++ === 0` (a counter local to the call: retried once at most, and a capped run is never replayed because `PartialResponseError` is not replayable); (4) the first line of `isRetryableLLMError` is `if (isClaudeCodeRequestError(error)) return isReplayableClaudeCodeError(error);`. The spec names `isTransientLLMTransportError` for the branch; it goes in its caller `isRetryableLLMError`, because `isTransientLLMHttpError` would otherwise match the words "overloaded" and "rate limit" in the message.

- [x] Write the failing tests in `claude-code-text.flow.test.ts`, calling `chatCompletion(claudeCodeClient(extra), "opus", [{ role: "system", content: "S" }, { role: "user", content: "写下一章" }], options)` on the fake inside `withExecutionEvidence`:
  - happy path `{ responses: [{ text: "hi" }] }`: content `"hi"`; usage `{ promptTokens: 1000, completionTokens: 200, totalTokens: 1200 }`; one invocation without `--mcp-config`, `maxOutputTokens: "64000"`, `--system-prompt S`; `onTextDelta` received `"hi"`; events include `model-call-started`, `model-attempt-completed` and `model-call-completed`, and no `text-model-request-prepared`;
  - review focus 3: three entries `{ responses: [], apiError: "overloaded_error" }`: rejects `{ code: "CLAUDE_CODE_ERROR" }` after exactly 2 invocations; one overloaded entry then `{ responses: [{ text: "ok" }] }`: resolves `"ok"` after 2; `{ responses: [], apiError: "api_error", apiErrorStatus: 500 }` then `"ok"`: 2 invocations; `{ responses: [], apiError: "invalid_request_error" }`: 1 invocation;
  - review focus 2: `{ responses: [], apiError: "rate_limit_error", resultText: "You've hit your limit · resets 5pm" }`: rejects `{ code: "CLAUDE_CODE_USAGE_LIMIT" }`, message contains `resets 5pm`, 1 invocation; `{ responses: [], apiError: "api_error", apiErrorStatus: 429 }`: `CLAUDE_CODE_USAGE_LIMIT`, 1 invocation;
  - output cap `{ responses: [{ text: "PART" }], apiError: "max_output_tokens" }` with an `onTextDelta` consumer and without one: rejects with a `PartialResponseError` whose `reason` is `"output-limit"` and `partialContent` is `"PART"`, 1 invocation in both cases;
  - crash `{ crash: true, stderr: "login expired", responses: [{ text: "x" }] }`: `CLAUDE_CODE_ERROR` with `login expired` in the message, 1 invocation;
  - idle: `claudeCodeClient({ claudeCodeIdleTimeoutMs: 200 })` and `{ hangMs: 3000, responses: [{ text: "late" }] }`: rejects within 2 s with message `LLM stream produced no new event for 200ms`; the default is 300_000 (`claudeCodeIdleTimeoutMs(claudeCodeClient())`);
  - billing guard with `FAKE_CLAUDE_API_KEY_SOURCE=ANTHROPIC_API_KEY`: `CLAUDE_CODE_NOT_SUBSCRIPTION`, 1 invocation, 0 stdin lines.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-text.flow.test.ts`; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. Run `src/__tests__/claude-code.flow.test.ts`: the three part-5 tests XPASS; graduate them (planted violation: return the run's text without checking `apiError`; the result test goes red).
- [x] `pnpm check`; commit.

### Task 15: Limits on the structured path

**Depends on:** Tasks 12, 14
**Rests on:** "The 64k synthetic `maxTokens` and 200k context window fit Opus and Sonnet"; "A subscription usage limit shows up as `api_error` `rate_limit_error` or status 429"
**Files:** modify `packages/core/src/agent/claude-code-worker.ts`; test `packages/core/src/__tests__/claude-code-worker.flow.test.ts`

**Interfaces:**
- Consumes: `claudeCodeIdleTimeoutMs` (Task 14); `createStreamActivityDeadline`, `assertWithinContextWindow`, `estimateTextTokens`, `ESTIMATED_IMAGE_TOKENS`, `LLMProviderRequestError` (`provider.ts`); `CLAUDE_CODE_MAX_OUTPUT_TOKENS`.
- Produces, in `claude-code-worker.ts`:
  - Before spawning, `assertWithinContextWindow({ piModel: client._piModel!, model: modelId, estimatedInputTokens: estimateTextTokens(systemPrompt) + estimateTextTokens(<user text block>) + ESTIMATED_IMAGE_TOKENS × <image count>, reservedOutputTokens: options.maxTokens ?? client.defaults.maxTokens })`.
  - Idle kill: each run gets `createStreamActivityDeadline(options.signal, { firstEventTimeoutMs: 300_000, idleTimeoutMs: claudeCodeIdleTimeoutMs(client) })`; its `signal` is the run's `ClaudeRunInput.signal`; `activity()` is called from `onLine` and at the start and end of every tool call; on timeout the step rejects with `Object.assign(new Error(timeout.message, { cause: timeout }), { code: "MODEL_STREAM_INACTIVITY", resultTool, attempts })`.
  - Output cap (spec decision 11, Q4): when a run ends with `apiError === "max_output_tokens"` and nothing submitted, and `options.recoverOutputLimit` is true, the step runs once more on a fresh `WorkerToolSession` and tool server with `maxOutputTokens = Math.min(2 * (options.maxTokens ?? CLAUDE_CODE_MAX_OUTPUT_TOKENS), CLAUDE_CODE_MAX_OUTPUT_TOKENS)`, as a second attempt of the same `TextModelCall`; on success `onUsage` gets the sum of both runs. `requireToolAfterTruncation` is ignored.
  - Usage limit (deviation, see "For the operator"): `workerFailure` maps `apiError === "rate_limit_error" || apiErrorStatus === 429` to `new LLMProviderRequestError("CLAUDE_CODE_USAGE_LIMIT", "Claude Code usage limit reached: " + (resultText ?? apiError), undefined)` before the `WORKER_MODEL_ERROR` branch.

- [x] Write the failing tests (chapter-length tool unless said):
  - a user message of `"汉".repeat(140_000)` rejects with `ContextWindowExceededError` and the fake log has 0 invocations;
  - `claudeCodeClient({ claudeCodeIdleTimeoutMs: 200 })` with `{ hangMs: 3000, responses: [...] }` rejects with `{ code: "MODEL_STREAM_INACTIVITY" }` within 2 s; a supporting tool whose `execute` waits 150 ms, called in three successive responses, with the same 200 ms limit, is not killed;
  - `recoverOutputLimit: true, maxTokens: 500`, entries `{ responses: [{ text: "x" }], apiError: "max_output_tokens" }` then a valid submit: accepted; invocation 2 has `maxOutputTokens: "1000"`; `onUsage` gets `{ promptTokens: 2000, completionTokens: 400, totalTokens: 2400 }`; without `recoverOutputLimit` the same script rejects `{ code: "MODEL_OUTPUT_LIMIT" }` after 1 invocation; with `recoverOutputLimit` and two capped entries it rejects `MODEL_OUTPUT_LIMIT` after 2;
  - `{ responses: [], apiError: "rate_limit_error", resultText: "limit" }` rejects `{ code: "CLAUDE_CODE_USAGE_LIMIT" }` and no re-prompt line was sent.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-worker.flow.test.ts`; expect FAIL.
- [x] Implement. Keep every function under 50 lines and the file under 800.
- [x] Run; expect PASS. `pnpm check`; commit.

### Task 16: Loading a claude-code project, and HTTP overrides beside it

**Depends on:** Tasks 9, 14
**Rests on:** none
**Files:** modify `packages/core/src/utils/effective-llm-config.ts` (one early-return branch at the top of `resolveEffectiveLLMConfig`), `packages/core/src/utils/llm-endpoint-auth.ts:5`, `packages/core/src/pipeline/runner.ts:399` (one line), create `packages/core/src/llm/claude-code/project-config.ts`, `packages/core/src/llm/claude-code/overrides.ts`, modify `packages/core/src/index.ts` (exports); test `packages/core/src/__tests__/claude-code-config.test.ts`

**Interfaces:**
- Consumes: `resolveEffectiveLLMConfig`, `ResolveEffectiveLLMConfigInput`, `EffectiveLLMConfigResult`, `ProjectConfigSchema`, `LLMEnvLayers`; `CLAUDE_CODE_PLACEHOLDER_BASE_URL`; `AgentLLMOverride`.
- Produces:
  - `project-config.ts`: `resolveClaudeCodeProjectConfig(config: Record<string, unknown>, input: ResolveEffectiveLLMConfigInput): EffectiveLLMConfigResult`. It keeps the project file's `llm` as it is and sets `provider: "claude-code"`, `apiKey: ""`, `baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL` when the file's is empty or missing, and `model: input.cli?.model ?? <file model>` (operator ruling 2026-12-08 20:08). It reads no env layer, no service entry and no Studio secret. When `input.cli` sets `service`, `baseUrl` or `apiKeyEnv`, `diagnostics.warnings` gets `"claude-code project: --service, --llm-base-url and --api-key-env are ignored."`. Diagnostics: `configMode` as `resolveConfigMode` gives it, every source `"project"` (`modelSource: "cli"` when `cli.model` was used). Result parsed through `ProjectConfigSchema`.
  - `resolveEffectiveLLMConfig`: after `readProjectConfig`, `if ((config.llm as { provider?: unknown } | undefined)?.provider === "claude-code") return resolveClaudeCodeProjectConfig(config, input);`.
  - `isApiKeyOptionalForEndpoint` returns `true` first when `params.provider === "claude-code"`.
  - `runner.ts:399`: `const provider = override.provider ?? (base?.provider === "claude-code" ? "custom" : base?.provider) ?? "custom";`.
  - `overrides.ts`: `claudeCodeOverrideWarnings(modelOverrides: Record<string, string | AgentLLMOverride> | undefined): string[]`: one line per object override with a `baseUrl` and no `apiKeyEnv` (`"<agent>: HTTP override without apiKeyEnv sends no key"`), and one per override whose `baseUrl` host is `api.anthropic.com` (`"<agent>: HTTP override to the Anthropic API is billed to an API account"`). Exported from `index.ts` with `resolveClaudeCodeProjectConfig`; wave 3's doctor prints it.

- [x] Write the failing tests: a temp project whose `inkos.json` has `llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true, extra: { claudeCodeIdleTimeoutMs: 600000 } }` and env layers `global: { INKOS_LLM_PROVIDER: "anthropic", INKOS_LLM_BASE_URL: "http://127.0.0.1:9/v1", INKOS_LLM_API_KEY: "sk-x", INKOS_LLM_MODEL: "gpt-x", INKOS_LLM_SERVICE: "openai" }`, `process: { INKOS_LLM_PROVIDER: "openai" }`:
  - review focus 4, for consumer `cli` with `configSource: "env"`, for `configSource: "studio"` with `services: [{ service: "openai" }]`, and for consumer `studio`: `llm` `toMatchObject({ provider: "claude-code", model: "opus", baseUrl: "https://claude-code.invalid/v1", apiKey: "", extra: { claudeCodeIdleTimeoutMs: 600000 } })`; no `MISSING_API_KEY`;
  - `cli: { model: "sonnet" }` gives `model: "sonnet"`; `cli: { service: "openai", baseUrl: "http://x/v1", apiKeyEnv: "K" }` leaves provider, baseUrl and apiKey as above and adds the warning;
  - an `inkos.json` with `provider: "openai"` behaves as today (one existing `effective-llm-config` test still passes unchanged);
  - `isApiKeyOptionalForEndpoint({ provider: "claude-code" })` is `true`;
  - `claudeCodeOverrideWarnings({ auditor: { model: "m", baseUrl: "https://api.anthropic.com/v1" }, writer: "sonnet", planner: { model: "g", baseUrl: "http://127.0.0.1:1/v1", apiKeyEnv: "G" } })` returns two lines for `auditor` and none for the others.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-config.test.ts`; expect FAIL.
- [x] Implement.
- [x] Run; expect PASS. Run `src/__tests__/claude-code.flow.test.ts`: the marked part-6b test XPASSes; graduate it (planted violation: `resolveOverride` inherits `claude-code`; the test goes red). The unmarked part-6b test still passes.
- [x] `pnpm check`; commit.

### Task 17: New projects default to claude-code

**Depends on:** Task 16
**Rests on:** "Tests that assert `model-call-*`, `model-request-prepared` or `model-stream-progress` from the Pi path only build HTTP clients"
**Files:** modify `packages/cli/src/project-bootstrap.ts:62-85` (`buildProjectConfig`), `packages/cli/src/commands/init.ts:37-44`, `packages/cli/src/__tests__/project-bootstrap.test.ts:29-32`, `packages/cli/src/__tests__/tui-command.test.ts:43-45, :80`; test `packages/cli/src/__tests__/project-bootstrap.test.ts`

**Interfaces:**
- Consumes: Task 16's loading (a new project must load with no key).
- Produces: `buildProjectConfig` writes `llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true }` and `modelOverrides: CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES`, a new exported constant in `project-bootstrap.ts` of type `Record<string, string>` holding at least `{ composer: "sonnet" }`.

- [x] Find the agent names for the Sonnet defaults (spec decision 12): list every agent name passed to `agentCtxFor`/`agentCtx` in `pipeline/runner.ts` and the other `PipelineRunner`-free callers, with the steps each runs (its `runWorkerAgentTool`/`submitStructured`/`chat` calls). Add an agent name only when every step under it is a classifier or selector (kind S that picks, classifies or selects; no writing, planning, review or state step). Write the table into the wave 2 result under "Sonnet defaults".
- [x] Write the failing tests: a bootstrapped project's `inkos.json` has `llm.provider: "claude-code"`, `llm.model: "opus"`, `llm.configSource: "env"`, `llm.baseUrl: ""`, and `modelOverrides` equal to `CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES` with `composer: "sonnet"`; `resolveEffectiveLLMConfig({ consumer: "cli", projectRoot, envLayers: { global: {}, project: {}, process: {} } })` on it resolves with `apiKey: ""`. Update the pinned expectations in `project-bootstrap.test.ts:29-32` and `tui-command.test.ts:43-45, :80` to these values (`configSource` `"env"`, `model` `"opus"`).
- [x] Run `pnpm --filter @actalk/inkos exec vitest run src/__tests__/project-bootstrap.test.ts src/__tests__/tui-command.test.ts`; expect FAIL.
- [x] Implement. `init.ts` prints, for a claude-code project, "Uses Claude Code (`claude` on PATH, your subscription login). No API key needed." in place of the API-key lines.
- [x] Run; expect PASS.
- [x] Run the CLI part-4 gate (`pnpm --filter @actalk/inkos test:flows`). Each part-4 test either still XFAILs (its observed object may differ from the recorded line; record the new one) or XPASSes. For an XPASS, apply the graduation table of `harness:build`, with these planted violations: billing guard: accept any `apiKeySource` in `handleEvent` (`spawn.ts`); any other part-4 test: the one named under Goal gate part 4.
- [x] Any other existing test that fails only because the default provider changed is pinned to its HTTP provider (fallback row), never weakened; list them in the wave result.
- [x] `pnpm check`; commit. Wave 2 ends here: the build writes "Wave 2 result".

## Wave 2 result

Built 2026-12-08 on branch `claude/project-thread-i7aarn` (base `88f0c84`, from `claude/project-thread-c6axjz`). Commits: Task 9 `e0e8357`, Task 10 `c8cabe5`, Tasks 11-13 `e133934`, Task 14 `3d1ed5a`, Task 15 `2f4ea99`, Task 16 `ee3dacb`, Task 17 `a7e0fc3`.

### Names

- `spawn.ts`: `ClaudeRunResult` gains `apiErrorStatus?: number` and `resultText?: string` (from the last `result` event). `export function assertShellSafeArgs(args: ReadonlyArray<string>): void` (throws `LLMProviderRequestError` `CLAUDE_CODE_ERROR`); `startClaude` calls it when `bin.shell` and returns a run whose `done` rejects (module-local `refusedRun(error): ClaudeRun`).
- Fake (`fixtures/fake-claude.mjs`, the three `helpers/fake-claude.ts`): `FakeScriptEntry` gains `apiErrorStatus?: number`, `resultText?: string`, `hangMs?: number`, `stderr?: string`. `responses: []` prints no assistant event.
- `agent/claude-code-worker.ts`:
  - `export type TurnPlan = { readonly turn: number; readonly collect: boolean; readonly finalTurn: boolean; readonly pending?: { toolName: string; keys: readonly string[] } }`.
  - `class WorkerToolSession<T>`: constructor `(resultTool, maxTurns, onExhausted: () => void, onListChanged: () => void = () => undefined)`; new public members `turnPlans: Map<number, TurnPlan & { allowed: readonly string[] }>`, `planFor(turn): TurnPlan`, `listFor(turn): McpTool[]`, `budgetBlock(turn): string`, `get hasSupportingTools(): boolean`, `permittedTools(): string[]` (result tool, then supporting tools; used for `--allowedTools`), `checkListChanged(turn): void`; `listTools()` now returns `listFor(modelTurns + 1)`. Existing members unchanged.
  - `runClaudeCodeWorkerTool(client, modelId, messages, resultTool, options: WorkerAgentOptions & { inputImages? } = {}): Promise<Static<T>>` (signature unchanged). Module-local: `BUDGET_SENTENCE`, `COLLECT_INSTRUCTION`, `FIRST_EVENT_TIMEOUT_MS` (300_000), `toMcpContent`, `workerPrompt`, `assertPromptFits`, `runChild(setup, prompt, hooks, run)`, `runAttempt(setup, hooks, maxOutputTokens)`, `sumUsage`, `failureFacts`, `type RunHooks = { kill; notify; activity }`, `WorkerRunSetup` (now with `client`).
- `llm/claude-code/text-transport.ts` (new): `chatCompletionViaClaudeCode(client, model, messages, resolved, evidence, onStreamProgress?, onTextDelta?, signal?, traceHeaders?, onStreamActivity?): Promise<LLMResponse>`; `type ClaudeCodeRequestError = LLMProviderRequestError & { readonly apiError?: string; readonly replayable: boolean }`; `isClaudeCodeRequestError(error): error is ClaudeCodeRequestError`; `isReplayableClaudeCodeError(error): boolean`; `isClaudeCodeUsageLimit(result: ClaudeRunResult): boolean`; `claudeCodeUsageLimitError(result: ClaudeRunResult): ClaudeCodeRequestError` (message `` `Claude Code usage limit reached: ${result.resultText ?? result.apiError ?? "limit"}` ``). Error codes: `CLAUDE_CODE_ERROR`, `CLAUDE_CODE_USAGE_LIMIT`; capped runs throw `PartialResponseError(text, …, "output-limit")`.
- `constants.ts`: `CLAUDE_CODE_DEFAULT_IDLE_TIMEOUT_MS = 300_000`. `client.ts`: `claudeCodeIdleTimeoutMs(client: LLMClient): number`; `createClaudeCodeClient` keeps `defaults.extra = config.extra ?? {}`.
- `provider.ts`: the four dispatch edits of Task 14 (transport choice, claude-code idle default, `canReplay` with a per-call `claudeCodeReplays` counter, first line of `isRetryableLLMError`).
- `llm/claude-code/project-config.ts` (new): `resolveClaudeCodeProjectConfig(config: Record<string, unknown>, input: ResolveEffectiveLLMConfigInput): EffectiveLLMConfigResult`; `CLAUDE_CODE_IGNORED_FLAGS_WARNING = "claude-code project: --service, --llm-base-url and --api-key-env are ignored."`. Called from the first line after `readProjectConfig` in `resolveEffectiveLLMConfig`.
- `llm/claude-code/overrides.ts` (new): `claudeCodeOverrideWarnings(modelOverrides: Record<string, string | AgentLLMOverride> | undefined): string[]`; `isStaleClaudeCodeAlias(override: unknown, clientProvider: string): boolean` (review fix: true for a string override `opus`/`sonnet`/`haiku` while the client is not claude-code), used on the first line of `PipelineRunner.resolveOverride`. `claudeCodeOverrideWarnings` and `resolveClaudeCodeProjectConfig` are exported from `packages/core/src/index.ts`; `isStaleClaudeCodeAlias` is not.
- `isApiKeyOptionalForEndpoint` returns `true` for `provider: "claude-code"`. `PipelineRunner.resolveOverride`: an object override with `baseUrl` and no `provider` on a claude-code base becomes provider `"custom"`.
- CLI: `export const CLAUDE_CODE_DEFAULT_MODEL_OVERRIDES: Record<string, string> = { composer: "sonnet" }` in `packages/cli/src/project-bootstrap.ts`; `buildProjectConfig` writes `llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true }` and `modelOverrides: { composer: "sonnet" }`. `commands/init.ts`: module-local `isClaudeCodeProject(projectDir)`.
- Tests: `packages/core/src/__tests__/claude-code.flow.test.ts` (parts 5, 6, 6b, all graduated), `claude-code-text.flow.test.ts`, `claude-code-review.flow.test.ts`, `claude-code-config.test.ts`; new `describe` blocks in `claude-code-worker.flow.test.ts` ("supporting tools", "budget text and readback", "limits") with a `probeTool(options)` helper.

### Found

- **`inkos up` makes a model call on a claude-code project until wave 3's guard lands** (affects the wave-3 guards stub). With Task 16 a claude-code project loads, and with Task 17 it is the default, so the daemon now starts and calls the fake once before the gate's 20 s timeout stops it (`newInvocations: 1`). Studio's daemon start now answers 200. Nothing in this wave starts it on its own, but running `inkos up` on a new project before wave 3 would run unattended steps on the subscription.
- **Sonnet defaults** (affects nothing further; spec decision 12): agent names passed to `agentCtxFor` in `runner.ts` and their steps:

  | Agent name | Steps under it | Sonnet? |
  | --- | --- | --- |
  | `composer` | `submit_selected_sources` (task context, memory, outline and reference selection: selectors) and `SemanticContextCompilerAgent` (free-text compression of lower-priority context) | yes, named by the operator's decision 12; the compiler step is not a classifier and goes to Sonnet with it |
  | `writer` | chapter drafting, `writer.ts:373` review step, and the chapter-length classifier (`runner.ts:293` runs `resolveChapterLengthRequest` under `writer`) | no |
  | `auditor` | continuity audit (R1) | no |
  | `reviser` | revisions | no |
  | `state-validator` / `stateValidator` | state validation (both spellings are used, `runner.ts:1069` vs `:1493`, `:1604`) | no |
  | `architect`, `planner`, `radar`, `fanfic-canon-importer` | foundation/planning, chapter planning, market analysis, canon import | no |

  The chapter-length classifier stays on Opus because it shares the `writer` name; moving it would need a name of its own in `runner.ts`.
- **Tool names `reviewChapter` sends** (wave-3 scripts of gate parts 1-3): one invocation, under `auditor`, `--allowedTools mcp__inkos__submit_chapter_review,mcp__inkos__record_review_observation,mcp__inkos__calculate_review_values,mcp__inkos__measure_review_quote,mcp__inkos__calculate_story_interval`; no other model call on a one-chapter book with no prior findings (composer mocked). The tool names `write next` sends were not exercised in this wave (see Open).
- **Every tool result of a step with supporting tools ends with the budget block** (affects wave-3 gate scripts): the fake log's `text` for such a call is the handler's text, a blank line, then the budget JSON. Task 13 asserts `"Structured result received by the host."` with `stringContaining`, not equality.
- **Part 6 graduation needed a second planted violation**: with `notifyToolsChanged` disabled, `part6: submission is accepted` still passes, because calls are gated by their own response's stored plan. Restoring the supporting-tools refusal made it XFAIL.
- **Part 4 `doctor is clean and pings once` graduated in Task 17**, a wave earlier than planned (affects the wave-3 part-4 stub: one fewer test to graduate). Its planted violation was removing the claude-code transport branch (Task 14); the daemon guard named for part 4 does not reach it.
- **Env timeouts beat `claudeCodeIdleTimeoutMs`** (found by the review): `createStreamActivityDeadline` reads `INKOS_LLM_STREAM_IDLE_TIMEOUT_MS` and `INKOS_LLM_FIRST_EVENT_TIMEOUT_MS` before its arguments, so on both claude-code paths those variables, when set, replace the claude-code limit. Left as it is (same precedence as every other provider).
- **`--api-format` and `--no-stream` are ignored on a claude-code project with no warning** (found by the review); the ruling's warning names only `--service`, `--llm-base-url` and `--api-key-env`.
- **Tool-call activity is not separately testable on the fake**: a `tool_use` line before and a `tool_result` line after every call already count as stdout activity, so the start/end `activity()` calls duplicate them; a call longer than the idle limit is killed either way. The "counts tool calls as activity" test shows only that calls shorter than the limit are not killed.
- Fallback rows fired: none.

### Mechanisms

- `refusedRun(error)` in `spawn.ts`: `startClaude` returns a `ClaudeRun`, so the shell-shim refusal has to surface through a run whose `done` rejects (with a swallowed early rejection so it is not reported unhandled before the caller awaits it).
- `WorkerToolSession.permittedTools()`, `checkListChanged(turn)`, `hasSupportingTools`, private `matchCall` (returns the matched `message.id` for the `"<messageId>:<n>"` tool-call id) and `runSupporting`, and module-local `toMcpContent`: the plan named the behaviour; these are the functions it needed.
- `isClaudeCodeUsageLimit` and `claudeCodeUsageLimitError` exported from `text-transport.ts`: Task 15's structured usage-limit mapping reuses them, so both paths give one message.
- `workerPrompt`, `assertPromptFits`, `runAttempt`, `sumUsage`, `failureFacts` in the worker: splitting `runClaudeCodeWorkerTool` to keep each function under 50 lines once the idle kill and the output-cap re-run went in. `WorkerRunSetup` gained `client`; `runChild`'s signature changed to take the prompt, hooks and run options.
- When the context-window check refuses a structured step, the step's `TextModelCall` finishes as an error with no attempt (the check runs before the first attempt, so no process is spawned).
- `configModeOf` in `project-config.ts`: a copy of `resolveConfigMode`'s rule, which is module-local in `effective-llm-config.ts`; copied rather than exported, so the existing file gets only the one branch.
- `CLAUDE_CODE_IGNORED_FLAGS_WARNING` exported constant; `ANTHROPIC_API_HOSTS` in `overrides.ts` holds only `api.anthropic.com`.
- `isClaudeCodeProject(projectDir)` in `init.ts`: init reads back the file it just wrote to pick the message.
- Fake: `writeStderr()` (stderr is written on the crash exit and on shutdown) and a `hung` flag (the hang applies once, before the first response).
- `isStaleClaudeCodeAlias` and its call in `resolveOverride` (review fix, major): every new project gets `{ composer: "sonnet" }`; after the operator switches the project to an HTTP provider, `"sonnet"` would have been sent as the model id to the HTTP API and the composer step would fail. A string override `opus`, `sonnet` or `haiku` is now skipped unless the client is claude-code (no HTTP API takes those bare ids).
- Found by the review, internal: the usage-limit message falls back to `"limit"`; `matchCall` uses `currentResponseId ?? "unmatched"` as the id prefix of an unmatched call; `callCount` numbers tool-call ids across the session; `workerFailure` returns `Error` (was `WorkerError`); the fake prints `api_error_status` only on error results; the fake test's `Child` gained `stderr`; the worker test's `client()` gained an optional `extra`; `init.ts` has second import lines from `node:fs/promises` and `node:path`.
- Found by the re-review, observable: a string override of exactly `opus`, `sonnet` or `haiku` on a non-claude-code client is skipped without a warning, including one set on purpose for a gateway that defines those names (put to the operator under Decide).
- Found by the review, observable: env timeout precedence and the silently ignored `--api-format`/`--no-stream` (see Found).
- Changed assertion: Task 13's `calls[2]` text check is `stringContaining`, because of the budget block (see Found).
- Process: `pnpm check` ran in a separate git worktree (`/tmp/wt`) so test files written for the next task could not leak into a running check. Task 10 was committed before its check finished (it was then green); Tasks 11-13 share one commit, because Task 12 edits the same functions as Task 11.

### Fallout

0 existing files were edited only to follow a moved or renamed name. `git diff --name-only 88f0c84...HEAD` lists every file the wave touched.

### Open

- The tool names `write next` sends to the fake are not known yet; wave 3's part 1-3 scripts need them (run `write next` on the fake with an exhausted script and read the `exhausted` log lines, which list the offered tools).
- `inkos up` on a claude-code project runs a model call until the wave-3 guard (Found).
- All assumption rows tied to the manual run stay unverified (no real `claude` in the cloud).
- Review minors not fixed: review focus 5 is tested only through `assertShellSafeArgs` (the `.cmd` shell path cannot be reached on Linux, where `resolveClaudeBin` never returns a shell bin); the CLI doctor gate test shares its two text entries with the earlier `inkos up` test, which now makes a model call (wave 3's daemon guard removes the cause); commits in this wave do not use CONTRIBUTING's `<type>: <description>` subjects (as in wave 1; from the review fix on they do).

## Later waves

| Wave | Scope | Depends on | Written when this is known |
| --- | --- | --- | --- |
| 3 | CLI and Studio: `guards.ts` and its calls (agent, interact, tui, up; Studio agent and daemon routes with 409; non-loopback host refusal), doctor (`check.ts`, skipped model fetch, key checks, `claudeCodeOverrideWarnings`), usage ledger (`usage-ledger.ts`, per-command line and JSONL, Studio per request), Studio model page and service picker for claude-code projects, `inkos` skill asset and copy-on-init, `assets` in the CLI package `files`; gate parts 1-3 first; the rest of part 4 graduates, with its zones corrected toward "the disabled text" by comparing against `CHAT_DISABLED_TEXT`/`DAEMON_DISABLED_TEXT`, and `BANS` tied to the verb; the operator's manual-run sheet (part 7) | waves 1 and 2 | the wave-2 result: the tool names `write next` and `reviewChapter` send to the fake, the Sonnet defaults table, and which part-4 tests graduated in Task 17 |

## Blocks
