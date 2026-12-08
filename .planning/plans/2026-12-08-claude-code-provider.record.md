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
