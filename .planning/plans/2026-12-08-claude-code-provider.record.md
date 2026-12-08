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

### Wave 1 built (2026-12-08) (operator entry, replaced by Wave 2 planned)

- **Held:** the review found four things I had not listed that touch the project's rules. Three are test setup inside the goal-gate tests, one is a code-style rule. All four are now written down and the code-style one is fixed. Your OK lets wave 2 be planned:
  - Yes (recommended): accept them as they are. The gate tests ignore any `INKOS_*` settings from your own shell and use a throwaway home folder. The Studio test project gets the name, version and language fields a project needs to load. The fake `claude` waits 30 ms before each answer so a tool-list change arrives first. Ignored non-JSON lines from `claude` now have a comment saying why.
  - No: say which one to change, and the next wave starts with that change.
- **Works now:** nothing you can see yet. InkOS can now run one real step, the chapter-length check, through `claude -p` against a fake `claude`. It checks that no API key reaches the child and stops before sending a prompt if Claude Code reports API-key billing. `pnpm check` runs the whole check in one command.
- **Goal gate:** 0 of 8 parts green, as planned. Part 4 (no daemon, no in-app chat, clean doctor, skill installed, billing guard) is written: 7 tests, all red for the expected reason, and they turn green in wave 3. The review found two of its checks looser than your spec ("exit non-zero" accepted a process killed at the timeout; "bans `inkos up` and loops/schedules" accepted the bare words). Both now match the spec's wording. Parts 5, 6 and 6b are written in wave 2, parts 1-3 in wave 3, and part 7 is your manual run.
- **Decide:** nothing.
- **Approve:** nothing.
- **Confirm:**
  - When a step's tool call is refused, Claude sees the error code with the message as JSON, for example `{"code":"CHAPTER_LENGTH_REQUEST_SOURCE_INVALID","message":"Length values require…"}`. The API path shows only the message. This gives Claude the code your plan's tests expected.
  - When `claude` fails before answering, the error now includes the last lines of what it printed to stderr, for example a login problem.
- **Blocked:** nothing.
- **Review:** first review not ready (2 critical gate checks, 2 major), all fixed. Re-review ready. It found 10 mechanisms I had not listed; all are now in the wave record.
- **Next:** Held answered by the operator (accepted all four, see Rulings). Start `harness:plan` with this plan's path for wave 2.

## Wave 1 tasks (as planned and ticked)

### Task 1: Check command and gate helpers

**Depends on:** none
**Rests on:** none
**Files:** create `scripts/check.mjs`, create `scripts/audit-semantic-patterns.baseline.txt`, modify `package.json` (scripts), create `packages/core/src/__tests__/helpers/gate.ts`, `packages/cli/src/__tests__/helpers/gate.ts`, `packages/studio/src/__tests__/helpers/gate.ts` (identical copies; tsc `rootDir` forbids cross-package test imports), test `packages/core/src/__tests__/gate-helpers.test.ts`

**Interfaces:**
- Produces: root script `"check": "node scripts/check.mjs"`. In each `helpers/gate.ts`: `class GateRed extends Error`; `gateAssertions(zone: () => void): void` (rethrows an error whose `name === "AssertionError"` as `GateRed`, anything else unchanged); `runMarked(fn: () => unknown | Promise<unknown>): Promise<"xfail" | "xpass" | { setupFailure: unknown }>`; `gateTest(name: string, fn: () => unknown | Promise<unknown>, timeout?: number): void` (= vitest `it`); `markedGateTest(name, fn, timeout?)` (an `it` that throws unless `runMarked(fn)` is `"xfail"`, naming XPASS or the setup error).

- [x] `scripts/check.mjs` runs in order, stopping at the first non-zero exit: `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm test:flows`, then `node scripts/audit-semantic-patterns.mjs`. The test runs get `process.env` without `HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY`, `http_proxy`, `GLOBAL_AGENT_HTTPS_PROXY`, `npm_config_https_proxy`. The audit step passes when every finding line it prints (lines starting `packages/`) is in `scripts/audit-semantic-patterns.baseline.txt`, and fails listing the new lines otherwise.
- [x] Write the baseline from today's audit output (29 lines on commit dfdb90c).
- [x] Write the failing test `gate-helpers.test.ts`: `runMarked(() => gateAssertions(() => expect(1).toBe(2)))` resolves `"xfail"`; `runMarked(() => { throw new Error("setup") })` resolves `{ setupFailure: Error("setup") }`; `runMarked(() => gateAssertions(() => expect(1).toBe(1)))` resolves `"xpass"`; `gateAssertions(() => { throw new TypeError("x") })` throws the `TypeError`, not `GateRed`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/gate-helpers.test.ts`; expect FAIL (module not found).
- [x] Implement the helpers; copy `gate.ts` to cli and studio.
- [x] Run the same command; expect PASS.
- [x] Verify: `pnpm check` exits 0. Add `const READ_TOOLS = 1;` to a scratch file in `packages/core/src/agent/`; `pnpm check` exits 1 naming that line; remove the file.
- [x] Commit.

### Task 2: Fake `claude` and its test harness

**Depends on:** Task 1
**Rests on:** none
**Files:** create `packages/core/src/__tests__/fixtures/fake-claude.mjs` (grown from `.planning/spikes/claude-p-mcp/fake-claude.mjs`), create `packages/core/src/__tests__/helpers/fake-claude.ts`, copies `packages/cli/src/__tests__/helpers/fake-claude.ts` and `packages/studio/src/__tests__/helpers/fake-claude.ts`, test `packages/core/src/__tests__/fake-claude.test.ts`

**Interfaces:**
- Produces, in each `helpers/fake-claude.ts`:
  - `type FakeScriptEntry = { when?: { tool?: string; mode?: "text" | "tools" }; responses: Array<{ text?: string; toolCalls?: Array<{ name: string; args: unknown }> }>; apiError?: string; crash?: boolean }`
  - `installFakeClaude(dir: string, script: FakeScriptEntry[]): Promise<{ env: Record<string, string>; logPath: string; scriptPath: string }>`: copies the fixture into `dir`, writes a `claude` sh launcher (`exec node "<dir>/fake-claude.mjs" "$@"`, mode 755) and a `claude.cmd` shim (`@node "%~dp0\fake-claude.mjs" %*`), and returns `env` = `{ PATH: dir + delimiter + process.env.PATH, FAKE_CLAUDE_SCRIPT, FAKE_CLAUDE_LOG, ANTHROPIC_API_KEY: "sk-should-not-leak" }`.
  - `readFakeLog(logPath: string): FakeInvocation[]`, where `FakeInvocation = { index: number; argv: string[]; anthropicKeys: string[]; useKeys: string[]; maxOutputTokens?: string; stdinLines: unknown[]; toolLists: Array<Array<{ name: string; inputSchema: unknown }>>; listChangedPushes: number; calls: Array<{ name: string; args: unknown; isError: boolean; text: string; response: number }>; results: Array<{ isError: boolean; apiError?: string }> }`.
  - `argValue(argv: string[], flag: string): string | undefined`.
- Fake behaviour: as the spec's "Test double", plus: (a) an invocation takes the first unused script entry whose `when.tool` is in its MCP tool list (if set) and whose `when.mode` matches (`tools` with `--mcp-config`, else `text`); entries without `when` match any invocation; with no match it logs the tool list, prints a `result` with `is_error: true, api_error: "fake_script_exhausted"` and exits 1; (b) before each assistant `text` block it prints one `{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":…}}}` line; (c) before each response it re-lists tools when a `list_changed` push arrived since the last list; (d) in MCP mode it sends `server/discover` (ignoring an error answer) before `initialize`, with header `MCP-Protocol-Version: 2026-07-28`; (e) `crash: true` makes it exit 3 after its first response without a `result`. `anthropicKeys` lists the `ANTHROPIC_*` env names the fake saw, `useKeys` the `CLAUDE_CODE_USE_*` names. Log lines are JSON, one event each, tagged with the invocation index, appended as they happen (a killed invocation keeps what it logged).

- [x] Write the failing tests in `fake-claude.test.ts`, spawning the launcher with `env`: `claude --version` prints `0.0.0 (fake)`; a text-mode run with entry `{ responses: [{ text: "hi" }] }` prints `system:init` with `apiKeySource: "none"`, a `stream_event` delta `"hi"`, an `assistant` text block, and a `result` with `usage.input_tokens: 1000, output_tokens: 200`; the process is still alive 300 ms after `result` and exits 0 after stdin closes; `readFakeLog` gives one invocation whose `anthropicKeys` contains `"ANTHROPIC_API_KEY"` (the fake records what it saw; stripping is the host's job) and the stdin line; with `FAKE_CLAUDE_API_KEY_SOURCE=ANTHROPIC_API_KEY` the init event reports that source; with no matching entry the `result` has `api_error: "fake_script_exhausted"`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/fake-claude.test.ts`; expect FAIL.
- [x] Implement the fixture and helper; copy the helper to cli and studio.
- [x] Run; expect PASS. MCP mode is exercised in Task 5.
- [x] `pnpm check`; commit.

### Task 3: Goal gate part 4

**Depends on:** Task 2
**Rests on:** none
**Files:** create `packages/cli/src/__tests__/claude-code.flow.test.ts`, modify `packages/cli/package.json` (`test:flows` file list gains it), create `packages/studio/src/__tests__/claude-code-guards.flow.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers, Task 2 `installFakeClaude`, `readFakeLog`.
- Produces: the CLI gate file with a shared setup `setupGateProject(): Promise<{ root: string; env: Record<string, string>; logPath: string; run(args: string[], extraEnv?: Record<string, string>, timeoutMs?: number): { code: number | null; stdout: string; stderr: string } }>` that runs `inkos init` in a temp dir with `HOME` set to a temp home holding `~/.inkos/.env` with `INKOS_LLM_PROVIDER=anthropic`, `INKOS_LLM_BASE_URL=http://127.0.0.1:<tripwire port>`, `INKOS_LLM_API_KEY=sk-tripwire`, plus a tripwire HTTP server that records every request and answers 401. `run` uses `spawnSync(process.execPath, [cliEntry, ...args])` with `env` and never throws on a non-zero exit. Book `gate` is set up through core state helpers as `packages/core/src/__tests__/longform-harness.flow.test.ts:82-87` does. Parts 1-3 add their tests to this file in wave 3.

Each step below writes one `markedGateTest`. Setup runs the command; the zone compares one object.

Spec: "`inkos up` and `inkos agent "hello"` each exit non-zero with stderr naming the `inkos` skill, and the fake log gains no invocation."
- [x] `part4: inkos up refuses and names the skill`: `run(["up"], {}, 20_000)`; zone `expect({ nonZero: exitedNonZero(code), namesSkill: /\binkos\b.*skill|skill.*\binkos\b/i.test(stderr), newInvocations: after - before }).toEqual({ nonZero: true, namesSkill: true, newInvocations: 0 })`. Setup kills a still-running daemon on timeout and runs `inkos down`. `exitedNonZero(code)` is `typeof code === "number" && code !== 0`, so a process killed at the timeout (status `null`) does not count as exiting non-zero (corrected toward "exit non-zero" after the wave-1 review).
- [x] `part4: inkos agent refuses and names the skill`: `run(["agent", "hello"])`; the same zone.

Spec: "`inkos doctor` reports no API-key failure and a passing ping, which adds one text-mode invocation."
- [x] `part4: doctor is clean and pings once`: `run(["doctor"])`; zone `expect({ keyFailure: /\[!!\] (Global Config|LLM API Key)/.test(stdout), pingOk: /\[OK\] API Connectivity/.test(stdout), newTextInvocations }).toEqual({ keyFailure: false, pingOk: true, newTextInvocations: 1 })`, where `newTextInvocations` counts new invocations without `--mcp-config`.

Spec: "After `inkos init`, the project's `.claude/skills/inkos/SKILL.md` exists, has `name` and `description` frontmatter, and its body mentions `write next`, `auto`, the ban on `inkos up` and the ban on loops and schedules."
- [x] `part4: init installs the inkos skill` (`BANS(term)` = `/(never|do not|don't|must not)[^.\n]*<term>/i`, a refusal next to the term, with `inkos up\b` so `inkos update` does not count; corrected after the wave-1 review): setup reads the file (missing → `null`); zone `expect({ exists, name: /^name:\s*\S/m.test(front), description: /^description:\s*\S/m.test(front), writeNext: body.includes("write next"), auto: /\bauto\b/.test(body), noUp: BANS("inkos up").test(body), noLoops: BANS("loop").test(body) && BANS("(cron|schedul)").test(body) }).toEqual({ exists: true, name: true, description: true, writeNext: true, auto: true, noUp: true, noLoops: true })`.

Spec: "Billing guard: with `FAKE_CLAUDE_API_KEY_SOURCE=ANTHROPIC_API_KEY`, `inkos write next gate` exits non-zero with `CLAUDE_CODE_NOT_SUBSCRIPTION`, and the fake log shows the invocation received no user line."
- [x] `part4: billing guard stops before the prompt`: `run(["write", "next", "gate"], { FAKE_CLAUDE_API_KEY_SOURCE: "ANTHROPIC_API_KEY" })`; zone `expect({ nonZero: exitedNonZero(code), code: (stdout + stderr).includes("CLAUDE_CODE_NOT_SUBSCRIPTION"), invocations: newInvocations.length, userLines: newInvocations[0]?.stdinLines.length ?? -1 }).toEqual({ nonZero: true, code: true, invocations: 1, userLines: 0 })`.

Spec: "`POST /api/v1/daemon/start` and `POST /api/v1/agent` on a claude-code project return 409 with the disabled text, and the fake log gains no invocation."
- [x] In the Studio file, setup writes `inkos.json` with `llm: { provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "", apiFormat: "chat", stream: true }`, installs the fake on `process.env` for the test, and calls `createStudioServer({} as never, root).request(...)`. `part4: studio daemon start refuses`: zone `expect({ status, namesSkill, newInvocations }).toEqual({ status: 409, namesSkill: true, newInvocations: 0 })`; setup calls `POST /api/v1/daemon/stop` afterwards if a daemon started. `part4: studio agent refuses`: `POST /api/v1/agent` with `{ instruction: "hello" }`, same zone.
- [x] Run `pnpm --filter @actalk/inkos test:flows` and `pnpm --filter @actalk/inkos-studio exec vitest run src/__tests__/claude-code-guards.flow.test.ts`; every part-4 test reports XFAIL (passes). For each, record the failing line of its zone under "Fails today with" in Goal gate part 4. A setup failure is repaired here until the test is red inside its zone.
- [x] `pnpm check`; commit. The part-4 tests are frozen from here.

### Task 4: Spawning `claude -p`

**Depends on:** Task 2
**Rests on:** "`--include-partial-messages` prints `stream_event` text deltas"; "With stdin left open, the real CLI waits after a `result` event"; "`apiKeySource: "none"` means the subscription login"; "The spike's results on Windows also hold on Linux/macOS"
**Files:** create `packages/core/src/llm/claude-code/spawn.ts` (port of `spike.mjs` `resolveBin`/`runChild`), modify `packages/core/src/llm/provider.ts:645` (export `LLMProviderRequestError`), test `packages/core/src/__tests__/claude-code-spawn.test.ts`

**Interfaces:**
- Produces, exactly as the spec's `spawn.ts` section: `resolveClaudeBin(): { command: string; prefixArgs: string[] }`; `parseCmdShim(text: string, shimDir: string): string | undefined` (the `.js`/`.mjs` path a `%~dp0\…` npm shim points at); `bareToolName(name: string): string` (strips `mcp__inkos__`); `ClaudeUserBlock`, `ClaudeRunInput`, `ClaudeRunEvents`, `ClaudeRunResult`, `ClaudeRun`; `startClaude(input: ClaudeRunInput, events: ClaudeRunEvents): ClaudeRun`; `runClaude(input: ClaudeRunInput, events?: ClaudeRunEvents): Promise<ClaudeRunResult>`. `startClaude` rejects `done` with `LLMProviderRequestError` code `CLAUDE_CODE_NOT_SUBSCRIPTION` from the billing guard. Exported from `provider.ts`: `LLMProviderRequestError`.

- [x] Write the failing tests (fake installed on `process.env.PATH` for the file):
  - argv of a `runClaude({ model: "opus", systemPrompt: "S", userContent: [{ type: "text", text: "写下一章" }] })` invocation equals the spec's list in order: `-p --output-format stream-json --verbose --include-partial-messages --input-format stream-json --model opus --system-prompt S --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`, with no `--bare` and no `--mcp-config`;
  - with `mcpUrl: "http://127.0.0.1:1/x"` and `allowedTools: ["a", "b"]` it adds `--mcp-config {"mcpServers":{"inkos":{"type":"http","url":"http://127.0.0.1:1/x"}}}` and `--allowedTools mcp__inkos__a,mcp__inkos__b`;
  - the invocation's `anthropicKeys` is `[]` while the test env holds `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`; with `CLAUDE_CODE_USE_BEDROCK=1` in the test env, `useKeys` is `[]`; with `maxOutputTokens: 500` the fake saw `maxOutputTokens: "500"`; the child `cwd` is a fresh temp dir that is gone after `done`;
  - the stdin line is `{"type":"user","message":{"role":"user","content":[{"type":"text","text":"写下一章"}]}}` byte for byte (review focus 5);
  - `result` maps to `{ text: "hi", usage: { input: 1000, cacheCreation: 0, cacheRead: 0, output: 200 }, isError: false, exitCode: 0 }` and `rawUsage` is the printed `usage` object; `onTextDelta` received `"hi"`; `onLine` fired for every stdout line;
  - `startClaude` with `onResult` that calls `sendUser` once, then `end()` on the second result: the fake logs two stdin lines and two results; `done` resolves after `end()`;
  - billing guard: with `FAKE_CLAUDE_API_KEY_SOURCE=ANTHROPIC_API_KEY`, `done` rejects with `{ code: "CLAUDE_CODE_NOT_SUBSCRIPTION" }`, the message names `ANTHROPIC_API_KEY`, and the fake log shows zero stdin lines;
  - crash: entry `{ crash: true, responses: [{ text: "x" }] }` resolves `done` with `isError: true`, `exitCode: 3` and usage summed from the assistant events (review focus 2);
  - abort: aborting `signal` during a response kills the child, `done` resolves with `isError: true`, and the temp `cwd` is removed (review focus 3);
  - `parseCmdShim('@node "%~dp0\\fake-claude.mjs" %*', "C:\\b")` is `C:\b\fake-claude.mjs` (joined with `path.win32` on win32, `path.join` elsewhere; the test asserts the basename and dir); `bareToolName("mcp__inkos__submit_x")` is `"submit_x"`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-spawn.test.ts`; expect FAIL.
- [x] Implement `spawn.ts`. On Windows the MCP config goes in a temp file when the child runs through a shell; the user line is written only after `system:init` passes the billing guard.
- [x] Run; expect PASS. `pnpm check`; commit.

### Task 5: Local MCP tool server

**Depends on:** Task 4
**Rests on:** "A `list_changed` push lands before Claude's next model request"; "The hand-written MCP server keeps working as the CLI's MCP protocol moves on"
**Files:** create `packages/core/src/llm/claude-code/mcp-server.ts` (port of `spike.mjs` `startMcp`), test `packages/core/src/__tests__/claude-code-mcp-server.test.ts`

**Interfaces:**
- Produces: `type McpTool = { name: string; description: string; inputSchema: unknown }`; `type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }`; `type McpCallResult = { content: McpContent[]; isError?: boolean }`; `startToolServer(handlers: { listTools(): McpTool[]; callTool(name: string, args: unknown): Promise<McpCallResult> }): Promise<{ url: string; notifyToolsChanged(): void; close(): Promise<void> }>`.

- [x] Write the failing tests, each running `startClaude` with `mcpUrl` against the fake in MCP mode:
  - `url` matches `^http://127\.0\.0\.1:\d+/[A-Za-z0-9_-]{16,}$`; a POST to the same port with another path gets 404;
  - the fake's first `tools/list` equals `listTools()`; a scripted call `{ name: "echo", args: { v: 1 } }` reaches `callTool("echo", { v: 1 })` and the fake logs its text result; a handler result `{ isError: true, content: [{ type: "text", text: "{\"code\":\"X\"}" }] }` is logged with `isError: true` and that text;
  - an image block `{ type: "image", data: "<base64>", mimeType: "image/png" }` reaches the fake unchanged;
  - calling `notifyToolsChanged()` inside the first call's handler, after `listTools` starts returning a different list, gives `listChangedPushes: 1` and a second entry in `toolLists` equal to the new list before the fake's second response;
  - `server/discover` before `initialize` and `MCP-Protocol-Version: 2026-07-28` are answered without error; after `close()` the port refuses connections.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-mcp-server.test.ts`; expect FAIL.
- [x] Implement `mcp-server.ts` (methods: `server/discover`, `initialize` with session id, `notifications/initialized`, `tools/list`, `tools/call`, `ping`, GET SSE, DELETE). No `@modelcontextprotocol/sdk`.
- [x] Run; expect PASS. `pnpm check`; commit.

### Task 6: Prompt rendering

**Depends on:** Task 4 (for `ClaudeUserBlock`)
**Rests on:** none
**Files:** create `packages/core/src/llm/claude-code/messages.ts`, test `packages/core/src/__tests__/claude-code-messages.test.ts`

**Interfaces:**
- Produces: `CONTINUE_SENTENCE = "Continue exactly from the end of <previous-assistant-output>; do not repeat any of it."`; `toClaudePrompt(messages: ReadonlyArray<LLMMessage>, images?: ReadonlyArray<ImageContent>): { systemPrompt: string; userContent: ClaudeUserBlock[] }`.

- [x] Write the failing tests: system messages `"A"`, `"B"` give `systemPrompt === "A\n\nB"`; `[user "u1", assistant "a1", user "u2"]` gives one text block containing, in order, `u1`, `<previous-assistant-output>a1</previous-assistant-output>`, `u2`, and `u2` followed by `CONTINUE_SENTENCE`; `[user "u1", user "u2"]` has no `CONTINUE_SENTENCE`; an image `{ type: "image", mimeType: "image/png", data: "AAA" }` becomes a second block `{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } }`; no non-system message throws.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-messages.test.ts`; expect FAIL.
- [x] Implement `messages.ts`.
- [x] Run; expect PASS. `pnpm check`; commit.

### Task 7: The `claude-code` client

**Depends on:** Task 1
**Rests on:** "The 64k synthetic `maxTokens` and 200k context window fit Opus and Sonnet"
**Files:** create `packages/core/src/llm/claude-code/constants.ts`, modify `packages/core/src/models/project.ts:21` (`LLMConfigSchema.provider` gains `"claude-code"`; `AgentLLMOverrideSchema.provider` at :80 does not), modify `packages/core/src/llm/provider.ts:321` (union), `:351` (`withLLMModel`), `:357` (`createLLMClient` early branch), test `packages/core/src/__tests__/claude-code-client.test.ts`

**Interfaces:**
- Produces: `LLMClient.provider: "openai" | "anthropic" | "claude-code"`; `CLAUDE_CODE_PLACEHOLDER_BASE_URL = "https://claude-code.invalid/v1"` (exported from a new `llm/claude-code/constants.ts`); for `config.provider === "claude-code"`, `createLLMClient` returns `{ provider: "claude-code", service: config.service ?? "custom", configSource, apiFormat: "chat", stream: true, _apiKey: "", _piModel: { id: model, name: model, api: "anthropic-messages", provider: "claude-code", baseUrl: CLAUDE_CODE_PLACEHOLDER_BASE_URL, reasoning: false, input: ["text", "image"], cost: zeros, contextWindow: 200_000, maxTokens: 64_000 }, defaults: { maxTokens: 64_000, temperature: undefined, thinkingBudget: 0, extra: {} } }`.

- [x] Write the failing tests: `LLMConfigSchema.parse({ provider: "claude-code", model: "opus", baseUrl: "https://claude-code.invalid/v1" })` succeeds; `AgentLLMOverrideSchema.safeParse({ model: "x", provider: "claude-code" }).success` is `false`; the client above has `provider: "claude-code"`, `defaults.maxTokens: 64_000`, `_piModel.contextWindow: 200_000`, `stream: true`, `_apiKey: ""` even when the config carries `apiKey: "sk-x"`; `withLLMModel(client, "sonnet")` has `_piModel.id === "sonnet"`, `contextWindow: 200_000`, `defaults.maxTokens: 64_000`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-client.test.ts`; expect FAIL.
- [x] Implement. Narrowing errors the widened union causes elsewhere are fixed with the smallest local edit that keeps today's behaviour for `openai`/`anthropic`.
- [x] Run; expect PASS. `pnpm check` (typecheck included); commit.

### Task 8: Build step 1: one structured step through `claude -p`

**Depends on:** Tasks 4, 5, 6, 7
**Rests on:** "With stdin left open, the real CLI waits after a `result` event"; "`tool_use` stdout always precedes its MCP call"
**Files:** create `packages/core/src/agent/claude-code-worker.ts`, modify `packages/core/src/agent/worker-agent.ts:331-333` (one dispatch line after the `_piModel` check), test `packages/core/src/__tests__/claude-code-worker.flow.test.ts`

**Interfaces:**
- Consumes: `startClaude`, `bareToolName` (Task 4); `startToolServer`, `McpCallResult` (Task 5); `toClaudePrompt` (Task 6); the claude-code client (Task 7); `WorkerResultTool`, `WorkerAgentOptions` (`worker-agent.ts:32-55`); `decodeStructuredFields` (`agent/structured-arguments.ts`), `toolArgumentIssues` (`agent/tool-arguments.ts`), `createStreamMonitor` (`provider.ts:259`), `TextModelCall` (`llm/text-call-evidence.ts:77`), `recordExecutionEvidence`.
- Produces: `runClaudeCodeWorkerTool<T extends TSchema>(client: LLMClient, modelId: string, messages: ReadonlyArray<LLMMessage>, resultTool: WorkerResultTool<T>, options: WorkerAgentOptions & { readonly inputImages?: readonly ImageContent[] }): Promise<Static<T>>`; class `WorkerToolSession` with the spec's state fields. In `runWorkerAgentTool`: `if (client.provider === "claude-code") return runClaudeCodeWorkerTool(client, modelId, messages, resultTool, options);`.
- Scope of this task: the spec's structured-path rules 1 (response boundary), 5 (results, result tool only), 6 (images, output cap), 7 (end of run), 8 (usage) and 9 (evidence), for result tools without supporting tools. Rules 2-4 (matching calls to responses, tool lists, budget text) are wave 2; with no supporting tools the list is always the result tool alone.

- [x] Write the failing tests, each calling `resolveChapterLengthRequest(ctx, { authorRequest: "Preserve chapter one. Write chapter two in 8 to 12 words.", workTitle: "After Closing", chapterNumber: 2, fallback: buildLengthSpec(20, "en") })` with `ctx.client = createLLMClient({ provider: "claude-code", service: "custom", configSource: "env", model: "opus", baseUrl: "https://claude-code.invalid/v1", apiKey: "", apiFormat: "chat", stream: true, thinkingBudget: 0 })`, `ctx.model = "opus"`, inside `withExecutionEvidence` capturing events:
  - happy path, one response submitting `{ target: 0, minimum: 8, maximum: 12, sourceQuote: "Write chapter two in 8 to 12 words." }`: result `toMatchObject({ target: 12, minChapterLength: 8, maxChapterLength: 12 })`; one invocation with `--model opus`, `--allowedTools mcp__inkos__submit_chapter_length_bounds`, system prompt containing `"Finish by calling submit_chapter_length_bounds exactly once."`, `anthropicKeys: []`, one `toolLists` entry naming only `submit_chapter_length_bounds` with its TypeBox schema as `inputSchema`; the call's text is `"Structured result received by the host."`; events include `model-call-started`, `model-attempt-completed` and `model-call-completed`;
  - usage: an `onUsage` spy passed through `runWorkerAgentTool` directly with the same tool receives `{ promptTokens: 1000, completionTokens: 200, totalTokens: 1200 }`;
  - validation: response 1 submits `sourceQuote: "invented"`, response 2 the valid one: the first call `isError` with text containing `CHAPTER_LENGTH_REQUEST_SOURCE_INVALID` (the `validate()` message verbatim, review focus 4), a `worker-result-invalid` event, the result as in the happy path;
  - re-prompt: responses are text only, then (second script response, answering the second stdin line) a valid submit: stdin line 2's text is `"You did not call submit_chapter_length_bounds. Call it now with the complete result."` and the result is accepted;
  - still nothing after the re-prompt: rejects with `{ code: "WORKER_RESULT_MISSING" }`; with `apiError: "overloaded_error"` and no submission: `{ code: "WORKER_MODEL_ERROR" }`; with `apiError: "max_output_tokens"`: `{ code: "MODEL_OUTPUT_LIMIT" }`, and no re-prompt line was sent in either `apiError` case;
  - exhausted: four responses each submitting the invalid quote: rejects with `{ code: "CHAPTER_LENGTH_REQUEST_SOURCE_INVALID", attempts: 3 }` (the response that would exceed the budget is not counted, as on the Pi path) and the fake log shows the fourth response's call never answered (the child was killed);
  - after a valid submission, a second submit in a later response gets `isError` with `WORKER_RESULT_ALREADY_FINALIZED` and the first result stands;
  - crash (`crash: true`) rejects with `{ code: "WORKER_MODEL_ERROR" }` (review focus 2); aborting `ctx.signal` mid-run rejects, and the MCP server's port refuses connections afterwards (review focus 3);
  - `options.maxTokens: 500` passed to `runWorkerAgentTool` directly reaches the fake as `maxOutputTokens: "500"`; `options.inputImages` with one PNG reaches stdin as an image block.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/claude-code-worker.flow.test.ts`; expect FAIL.
- [x] Implement `claude-code-worker.ts` and the dispatch line.
- [x] Run; expect PASS. Run the existing `src/__tests__/chapter-length-request.flow.test.ts`; expect PASS unchanged (HTTP path untouched).
- [x] `pnpm check`; commit. Wave 1 ends here: the build writes "Wave 1 result".

## Wave 1 result

Built 2026-12-08 on branch `claude/project-thread-3t6yze` (base `7b6f793`, the plan commit on `claude/project-thread-5ta5k3`). All 8 tasks ticked, none blocked. `pnpm check` green on the full suite.

### Names

Check and gate helpers:
- Root script `"check": "node scripts/check.mjs"`; `node scripts/check.mjs audit` runs only the audit step. Baseline: `scripts/audit-semantic-patterns.baseline.txt` (29 lines; compared without line numbers).
- `packages/{core,cli,studio}/src/__tests__/helpers/gate.ts` (identical): `class GateRed extends Error`; `gateAssertions(zone: () => void): void`; `type MarkedOutcome = "xfail" | "xpass" | { setupFailure: unknown }`; `runMarked(fn): Promise<MarkedOutcome>`; `gateTest(name, fn, timeout?)`; `markedGateTest(name, fn, timeout?)`.

Fake `claude`:
- Fixture `packages/core/src/__tests__/fixtures/fake-claude.mjs`. Env: `FAKE_CLAUDE_SCRIPT`, `FAKE_CLAUDE_LOG`, `FAKE_CLAUDE_API_KEY_SOURCE`. Cross-invocation state in `<FAKE_CLAUDE_LOG>.state.json` (+ `.lock` dir).
- `packages/{core,cli,studio}/src/__tests__/helpers/fake-claude.ts` (identical): `type FakeScriptEntry = { when?: { tool?: string; mode?: "text" | "tools" }; responses: Array<{ text?: string; toolCalls?: Array<{ name: string; args: unknown }> }>; apiError?: string; crash?: boolean }`; `type FakeInvocation = { index; argv: string[]; cwd?: string; anthropicKeys: string[]; useKeys: string[]; maxOutputTokens?: string; entryIndex?: number; stdinLines: unknown[]; toolLists: Array<Array<{ name; inputSchema }>>; listChangedPushes: number; calls: Array<{ name; args; isError: boolean; text: string; content?: unknown[]; response: number }>; results: Array<{ isError: boolean; apiError?: string }>; crashed: boolean }`; `installFakeClaude(dir, script): Promise<{ env; logPath; scriptPath }>`; `readFakeLog(logPath): FakeInvocation[]`; `argValue(argv, flag): string | undefined`.
- Response rule: one stdin user line is answered by script responses up to and including the first response without tool calls (end of turn), or until the entry runs out; then a `result`. A further user line takes the next responses. `apiError` prints its `result` with `is_error` and exits 1 once the entry's responses are used up. Per-message usage is 100 in / 20 out; each `result` reports 1000 in / 200 out.

Gate:
- `packages/cli/src/__tests__/claude-code.flow.test.ts` (in `test:flows`): `setupGateProject(script?: FakeScriptEntry[]): Promise<{ root; env; logPath; tripwireRequests(): string[]; run(args, extraEnv?, timeoutMs?): { code; stdout; stderr }; close(): Promise<void> }>` (module-local); `setupGateBook(root)` builds book `gate`. Parts 1-3 go in this file.
- `packages/studio/src/__tests__/claude-code-guards.flow.test.ts`: two Studio part-4 gate tests.

Core (`packages/core/src/llm/claude-code/`):
- `spawn.ts` (`ClaudeRunResult` also has `stderrTail?: string`): `CLAUDE_MCP_SERVER_NAME = "inkos"`; `type ClaudeUserBlock`; `interface ClaudeRunInput { model; systemPrompt; userContent: ReadonlyArray<ClaudeUserBlock>; mcpUrl?; allowedTools?: ReadonlyArray<string>; maxOutputTokens?: number; signal?: AbortSignal }`; `interface ClaudeRunEvents { onAssistantBlock?(messageId, block, usage?); onTextDelta?(delta); onResult?(result: ClaudeRunResult); onLine?() }`; `interface ClaudeUsage { input; cacheCreation; cacheRead; output }`; `interface ClaudeRunResult { text; usage: ClaudeUsage; rawUsage?: Record<string, unknown>; isError; apiError?; exitCode: number | null; sessionId? }`; `interface ClaudeRun { sendUser(blocks); end(); kill(); done: Promise<ClaudeRunResult> }`; `interface ClaudeBin { command; prefixArgs: string[]; shell?: boolean }`; `bareToolName(name)`; `parseCmdShim(text, shimDir)`; `resolveClaudeBin(): ClaudeBin`; `startClaude(input, events): ClaudeRun`; `runClaude(input, events = {}): Promise<ClaudeRunResult>`.
- `mcp-server.ts`: `McpTool`, `McpContent`, `McpCallResult`, `interface ToolServerHandlers { listTools(); callTool(name, args) }`, `interface ToolServer { url; notifyToolsChanged(); close() }`, `startToolServer(handlers): Promise<ToolServer>`. URL form `http://127.0.0.1:<port>/<32 hex>`.
- `messages.ts`: `CONTINUE_SENTENCE`; `toClaudePrompt(messages, images = []): { systemPrompt: string; userContent: ClaudeUserBlock[] }` (non-system parts joined with a blank line).
- `constants.ts`: `CLAUDE_CODE_PROVIDER`, `CLAUDE_CODE_PLACEHOLDER_BASE_URL`, `CLAUDE_CODE_CONTEXT_WINDOW` (200_000), `CLAUDE_CODE_MAX_OUTPUT_TOKENS` (64_000).
- `client.ts`: `claudeCodePiModel(model): PiModel<PiApi>`; `createClaudeCodeClient(config: LLMConfig): LLMClient`; `withClaudeCodeModel(client, model): LLMClient`.
- `provider.ts`: `export class LLMProviderRequestError` (now exported); `LLMClient.provider` adds `"claude-code"`; `createLLMClient` and `withLLMModel` branch to `client.ts` on their first line.
- `models/project.ts`: `LLMConfigSchema.provider` adds `"claude-code"`.

Structured path (`packages/core/src/agent/claude-code-worker.ts`):
- `runClaudeCodeWorkerTool<T extends TSchema>(client, modelId, messages, resultTool: WorkerResultTool<T>, options: WorkerAgentOptions & { inputImages? } = {}): Promise<Static<T>>`; dispatched from `runWorkerAgentTool` (`worker-agent.ts`, one line after the `_piModel` check).
- `class WorkerToolSession<T>`: fields `submitted?`, `hasSubmitted`, `modelTurns`, `lastSupportingTurn`, `finalTurn`, `collect`, `lastValidationError?`, `currentResponseId?`, `pendingToolUses: {messageId,name,args}[]`, `responseTurns: Map<string, number>`, `exhausted`, `results`, `reprompted`; methods `onAssistantBlock(messageId, block)`, `responseOf(name, args): Promise<number>` (match to oldest queued `tool_use`, waits ≤ 2 s, else `worker-tool-call-unmatched` and the latest response), `callTool(name, args): Promise<McpCallResult>`, `listTools(): McpTool[]`. Constructor `(resultTool, maxTurns, onExhausted)`.
- Module-local: `onRunResult` (rule 7 decision per `result` event), `workerFailure` (error mapping), `runChild` (tool server + child; handlers bound with `AsyncResource.bind` so evidence lands in the caller's context), `errorText`.

### Found

- The plan's Task 8 tests expect the refused call's text to contain the error code (`CHAPTER_LENGTH_REQUEST_SOURCE_INVALID`, `WORKER_RESULT_ALREADY_FINALIZED`), but those errors' messages are prose, and the Pi path shows the message only. The claude-code path sends a JSON message verbatim and otherwise `{"code","message"}` as JSON (see Mechanisms). Affects wave-2 supporting-tool results (rule 5) and gate part 2's `CHAPTER_DRAFT_EMPTY` assertion, which now holds whatever that validator's message says.
- `run` in the CLI gate uses `spawnSync`, which blocks the test process, so the tripwire server runs in its own node process and logs requests to a file (`tripwireRequests()` reads it). Parts 1-3 (wave 3) must read the tripwire through that function, and anything else the CLI must reach during `run` must also live out of process. Affects the wave-3 CLI stub.
- `server/discover` is answered with JSON-RPC method-not-found, as in the spike that the real CLI accepted; the plan's test reads "answered without error", which the test checks as an HTTP 200 JSON-RPC reply followed by a working `initialize`. Affects nothing later unless the manual run shows the CLI needs a real discover answer (then the "MCP protocol moves on" fallback row applies).
- With several `result` events in one run (re-prompt), `ClaudeRunResult.usage` and `rawUsage` are the sum over all `result` events, so one re-prompted step reports 2 × 1200 against the fake. Affects the wave-3 usage ledger and gate part 1's "1200 × invocations" (true only when no step re-prompts).
- `inkos up` today starts the daemon and is killed at the gate's 20 s timeout; the part-4 `up` test takes about 21 s until the guard exists.

- The structured path has no idle kill and no `assertWithinContextWindow` yet, and `createClaudeCodeClient` sets `defaults.extra: {}`, so `llm.extra.claudeCodeIdleTimeoutMs` cannot be read from the client. Spec Q5 wants both paths killed on silence. Affects the wave-2 text-path stub: name the structured idle kill and where it reads the setting (the config's `extra`, kept on the client).
- Assumption rows the next planner should add (the manual run checks them): (a) each `result.usage` covers only its own turn, so summing over a re-prompted run is right; (b) a nested `claude -p` started from inside a Claude Code session (which sets `CLAUDECODE` and other `CLAUDE_CODE_*` variables the child inherits) behaves like one started from a plain shell; if not, strip the session-identity variables.
- The Windows shell fallback (a `.cmd` shim whose script cannot be resolved) joins arguments into one cmd line, where newlines in `--system-prompt` cut it off. Rare (npm shims resolve to their `.js`), but wave 2 or 3 should refuse that path for multi-line prompts or pass the prompt through a file.
- Open minors from the re-review: no test drives two concurrent result calls with an async `validate` (the serialised `callTool` is untested), and no test asserts `stderrTail` reaching the `WORKER_MODEL_ERROR` message. Wave 2's structured-path tasks can add both. `BANS` still accepts a non-ban such as "Do not forget to run inkos up"; a stricter check would tie the refusal word to the verb.
- Studio and CLI part-4 zones accept any refusal that names the `inkos` skill, while the spec says "the disabled text". When wave 3 adds `CHAT_DISABLED_TEXT`/`DAEMON_DISABLED_TEXT`, the zones can be corrected toward the spec by comparing against those constants.

### Mechanisms

- `scripts/check.mjs` compares audit findings without their line numbers (path + text), so an unrelated edit higher in a baseline file does not create a "new" finding. Also `node scripts/check.mjs audit` runs the audit step alone.
- `packages/core/src/llm/claude-code/client.ts` (new file, not in the plan): holds the claude-code client factory so `provider.ts` grows only by two dispatch lines and one import.
- `ClaudeBin.shell?: boolean` (field beyond the spec's `{ command; prefixArgs }`): Windows `.cmd` shims without a resolvable script run through the shell, and then the MCP config goes in a temp file in the child's cwd.
- A spawn error (no `claude` on PATH) rejects `done` with `LLMProviderRequestError` code `CLAUDE_CODE_ERROR` ("Could not start claude: …").
- `runClaudeCodeWorkerTool` throws `CLAUDE_CODE_SUPPORTING_TOOLS_UNSUPPORTED` when the result tool has supporting tools; wave 2 replaces this with rules 2-4.
- Refused-call text (`errorText`): JSON messages verbatim; prose messages with a `code` become `{"code","message"}` JSON. Claude sees the code where the Pi path showed prose only.
- Calls matched to a response past the budget are never answered (the child is being killed), so the fake log shows them unanswered.
- `WorkerToolSession` also implements tool-call-to-response matching (rule 2's matching part, without lists/readback use): needed so the budget check knows which response a call belongs to.
- Fake: `crash` exits 3 after the first response; `apiError` exits 1; a per-invocation `entry` and `exhausted` log event; `content` is logged with each call (used by the image test).
- Gate part 4 setup repair (no zone change): tripwire moved to a child process (see Found).
- `setupGateProject` takes an optional fake script and returns `close()`; `tripwireRequests` is a function.

- Found by the review (rule: gate file): the CLI gate drops every inherited `INKOS_*` variable and sets `USERPROFILE` beside `HOME`, so the operator's own InkOS settings and a Windows home never leak into the gate.
- Found by the review (rule: gate file): the Studio gate's `inkos.json` carries `name`, `version`, `language` beside the plan's `llm` block, and setup creates `.inkos/`, so the project loads.
- Found by the review (rule: test fixture): the fake waits 30 ms before each MCP-mode response (so a `list_changed` push sent during the previous call arrives first); its `result` carries `modelUsage` and `subtype: "error_during_execution"` on errors.
- Found by the review (rule: CONTRIBUTING "errors must surface"): non-JSON stdout lines are ignored after counting as activity; now commented (fix commit).
- Found by the review (observable): the child's stderr was discarded; now its last 4 KB is kept as `ClaudeRunResult.stderrTail` on a failed run and added to the `WORKER_MODEL_ERROR` message (fix commit).
- Found by the review (internal): the child inherits `CLAUDECODE`, `CLAUDE_CODE_*` (other than the stripped `USE_*`) and a parent `CLAUDE_CODE_MAX_OUTPUT_TOKENS`; see Found.
- Found by the review (internal): a missing or any non-`"none"` `apiKeySource` counts as not-subscription (fails closed).
- Found by the review (internal): the MCP server echoes the client's `protocolVersion` (default `2025-06-18`), has no session-id or Origin check (the 128-bit path token on 127.0.0.1 is the guard), answers DELETE with 200 without closing anything, 405 for other methods, and accepts JSON-RPC batches.
- Found by the review (internal): a call to an unlisted tool gets `{"code":"WORKER_TOOL_UNAVAILABLE","tool","allowedTools"}`.
- Found by the review (internal): the re-prompt also follows a `result` that has `is_error` but no `api_error`.
- Review fix: `WorkerToolSession.callTool` runs calls one at a time (a promise chain), as the Pi path's `toolExecution: "sequential"` does, so two result calls in one response cannot both be accepted.
- Review fix: `scripts/check.mjs` counts baseline findings per key, so a second copy of a baselined finding is new.
- Review fix (gate part 4, toward the spec wording): `exitedNonZero(code)` replaces `code !== 0` in the `up`, `agent` and billing-guard zones (a kill at the timeout is not an exit); the skill zone's `noUp`/`noLoops` need a refusal word (`never`, `do not`, `don't`, `must not`) before the term on the same sentence. All part-4 tests still XFAIL with the lines recorded above. After the re-review, `noUp` uses `inkos up\b`, and every CLI part-4 zone compares one `observed` object built in setup (no helper calls in the zone).

### Fallout

0 existing files edited only to follow a moved name (`git diff --name-only 7b6f793...HEAD` lists every changed file).

### Open

- No blocks. No fallback row fired (all rows need a real run).
- Per-task `pnpm check` was not run after Tasks 2, 4, 5, 6 and 7 (each ran its own tests, `tsc --noEmit` and the audit step); full `pnpm check` ran green after Tasks 1, 3 and 8.

### Wave 2 planned (2026-12-08) (operator entry, replaced by Wave 2 built)

- **This wave builds:** every kind of InkOS step runs through `claude -p` against the fake: review steps with their supporting tools, readback and changing tool lists; free-text and long-form steps with continuation, retry rules and the usage-limit stop; silence and size limits on both paths. A project with `provider: "claude-code"` loads without a key and ignores leftover API settings, per-agent HTTP overrides still work, and `inkos init` writes a claude-code project with Opus and Sonnet for small steps.
- **Left after it:** wave 3 (CLI and Studio wiring, disabled chat and daemon, doctor, usage log, the `inkos` skill, gate parts 1-3), then your manual run.
- **Changed since the last entry:** your OK on the four wave-1 mechanisms is recorded under Rulings. Wave 1's findings are folded in: Claude sees refusal codes as JSON, the structured path gets the idle kill, and two new assumption rows for your manual run.
- **Goal gate:** parts 5, 6 and 6b are written first, as tests that fail today.
  - Part 5 ("the result is "PART-ONE\nPART-TWO" … carries `CLAUDE_CODE_MAX_OUTPUT_TOKENS`"): differs: no.
  - Part 6 ("after `lookup` returns, a `list_changed` push and a `tools/list` holding only `record_input` …"): differs: no.
  - Part 6b ("the stub receives one request with `Authorization: Bearer k1` and the other steps reach the fake"): differs slightly. The audit is a real pipeline review. The "other step" is one small classifier the test runs under the composer's name, because a short review may make no other model call.
- **Deviations:**
  - A usage-limit result stops the command on structured steps too, not only on text steps. Your "stop on usage limit" rule then holds for every step.
- **Questions:**
  - Part 6b's test setup above:
    - Accept (recommended): built as described.
    - Change: say how, and it changes before the build.
  - Command-line model flags on a claude-code project (your "ignore leftover API settings" rule doesn't mention them):
    - `--model` still works, and the other LLM flags are ignored with a warning (recommended). You can try a model for one command.
    - Every flag is ignored, and the project's model always wins.
  - Two wave-1 behaviours wave 2 builds on, still unconfirmed:
    - A refused tool call shows Claude the error code as JSON. The API path shows only the message.
    - When `claude` fails, the error includes the last lines of its stderr, for example a login problem.
    - Confirm both (recommended), or name one to undo.
- **Next:** Questions answered (see Rulings). Start `harness:build` with this plan's path.

## Wave 2 final report (2026-12-08)

Result: wave 2 done
Goal gate: red overall (parts 1-3 and most of part 4 are wave 3); parts 5, 6, 6b and part 4's doctor test graduated; each planted violation failed its tests as expected
Checks: pnpm check: passed at a7e0fc3 and after the review fix (see branch)
Fallbacks fired: none
Blocks: none
Deviations from the plan: Task 10 committed before its check finished (then green); Tasks 11-13 in one commit; Task 13 asserts the result text with stringContaining (budget block); part 4's doctor test graduated in Task 17; review fix isStaleClaudeCodeAlias added
Review: ready after fixes, 2 cycles (wave review, re-review: ready); rejected findings: "counts tool calls as activity" can be strengthened: the fake's tool_use/tool_result lines bracket each call, so no longer call separates the hooks; others recorded, not fixed (see Wave 2 result, Open)
Needs the operator: Decide 1 (alias overrides on HTTP projects); Confirm 2 items

### Wave 2 built (2026-12-08) (operator entry, replaced by Wave 3 planned)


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


## Wave 2 tasks (as planned and ticked)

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

### Wave 3 planned (2026-12-08) (operator entry, replaced by Wave 3 built)

- **This wave builds:** `inkos write next` and `auto` work again (they failed for every provider before any model call). Every command that used Claude prints a usage line and logs it to `.inkos/claude-code-usage.jsonl`, Studio's write buttons too. `inkos up`, `inkos agent`/`interact`/`tui` and Studio's daemon and chat refuse with a pointer to the `inkos` skill; `inkos init` installs that skill; `inkos doctor` checks the `claude` CLI. Studio's model page shows "Claude Code (model: …)" and asks before switching away.
- **Left after it:** nothing: this is the last wave. Then your manual run: [run sheet](2026-12-08-claude-code-manual-run.md).
- **Changed since the last entry:** your three answers are in Rulings; no plan change follows from them.
- **Goal gate:** parts 1-3 are written in this wave (Tasks 19-20) from the spec's sentences, and the rest of part 4 graduates (Tasks 22, 23, 25). Part 1 differs if you pick A under Questions 2. Part 4's Studio tests are tightened to compare the exact disabled text, and the skill's ban check must sit right next to the verb ("never start …"); both move toward the spec's wording.
- **Deviations:**
  - `write next`, `auto` and Studio's Write next leave out the chapter number that InkOS 2.0's write action requires, so they stop with "does not match the expected schema" before any model call, on any provider. Proposed fix: pass the next chapter number (Task 18, one line each). With it, the gate project's `write next` runs all 5 steps through the fake. `write rewrite` has the same gap and stays as it is. See Questions 1.
  - The chapter's `tokenUsage` counts the draft, the state settlement and the continuity review (3 steps here), not the draft alone, as the part-1 sentence says. See Questions 2.
  - The billing-guard error prints without its code; Task 23 puts `CLAUDE_CODE_NOT_SUBSCRIPTION` in the message, as gate part 4 expects.
- **Questions:**
  1. Fix the missing chapter number in `write next`, `auto` and Studio's Write next?
     - Yes (recommended): your manual run and gate parts 1-3 can run. It is a small edit to upstream files, which upstream will probably fix too (a possible merge conflict of one line each).
     - No: parts 1-3 and the billing-guard test cannot pass, and the build stops at Task 19.
  2. Part 1 expects `tokenUsage.totalTokens` = 1200 × the writer-draft invocations (1 here), but the chapter adds the settlement and review steps, so it reads 3600.
     - A (recommended): expect 1200 × the invocations the chapter counts today (draft, settlement, review). Same claim: the chapter's usage comes from `claude -p`'s reports.
     - B: keep the wording. The test can never pass, so the build stops there.
  3. Where should the longest silence per step (for checking the 5-minute limit in your manual run) come from?
     - Usage log (recommended): each command's line in `.inkos/claude-code-usage.jsonl` gets `byStep` with the longest silence per step. You open one file. Covers text steps too.
     - Run evidence, as the spec says: a script reads `.inkos/harness.sqlite`; text steps record no such evidence, so they are missed.
- **Next:** Questions answered (see Rulings). Start `harness:build` with this plan's path.
