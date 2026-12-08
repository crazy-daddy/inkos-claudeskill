# InkOS on Claude Code skills: design

_Status: facts checked; first trace found the design too early (28 of 87 sentences, 32%); operator chose a spike; spike run on the operator's machine (`.planning/spikes/claude-p-mcp/RESULTS.md`); Design rewritten from it. Re-trace, boundary and counter-spec pending. Not approved._

## Goal (verbatim)

Original request (project topic, as typed, voice-transcribed):

> Rewards the project inkos which is an agentic novel writing engine so that it works with clot code, skills and not external cell i calls.

Request for this brainstorm (thread, 2026-12-08):

> Those sound like exactly the questions I would like to brainstorm with, well, the Harness brainstorm skill. So spawn a session with that, please.

The questions it refers to: MCP server vs CLI subcommands for the prepare/submit host; what happens to image generation; whether Studio, the daemon and upstream merges stay (see `.planning/initial-assessment.md`).

Asked: "Why do you want this? What would you notice day to day that's better once InkOS runs on Claude Code instead of its own API calls?"

> The main thing is actually just cost saving, because I don't want to use the extension for Pi that routes traffic not to the API but through the subscription, because that, as far as I understand it, is against Anthropic's terms of service. So I'd rather redesign this project slightly, or a bit more than slightly, to be able to utilize its amazing features without breaking either Claude's or Anthropic's terms of service, or paying a lot through the API usage.

Asked: "I'm treating 'Claude does the thinking interactively, and InkOS never holds a key or calls a model' as the bar. Does that match your intent?" (with three consequences: usage limits, unattended runs, images)

> So 1 usage limits, yes, in parts. I do have an ultra plan, so I would assume that usage is not extreme, but that would be something to monitor. And optimize if we realize that usage is very hard. If it's cheap, i.e. simple, to outsource things to a sub-agent, then sure, saving tokens or saving money is always welcome. For 2, I've read the terms of service again and had another agent check them precisely for this edge case. So using Claude -p is explicitly allowed with the subscription. The edge case is unattended because the terms of service explicitly allow the usage of the subscription for normal use. Now, a lot of attorneys could debate what normal means, but I would err on the side of caution and throw out the unattended part. So me starting something actively is perfectly fine. A daemon in the background running lots of things would not be fine. I would say me starting something and then a cascade happening in the background, so basically like spawn a planner, then a reviewer, then a build, is fine. Then number 3, that can actually go through Gemini, because I also have a pro subscription for Gemini, and as far as I know, Gemini is quite capable of generating images, albeit I'm not huge into images, so that is not an absolute must for now. Which somewhat narrows down your take, because you said Claude does the thinking interactively and IncoOS never holds a key or calls a model for Claude. It might hold keys and make calls for Gemini. As far as I know, calling anti-gravity via CLI is also perfectly allowed. But generating briefs would also, I guess, be fine. Again, I'm not huge into images, so yeah.

## After the build

- The operator runs any existing InkOS write command (`book create`, `write next`, `auto`, `revise`, `short run`, `translate run`, …) from a terminal or from a Claude Code session, and every text-model step runs through the `claude` CLI on the operator's own Claude subscription login. No Anthropic API key is read, held or sent by InkOS.
- Studio's write routes keep working the same way, because they share the pipeline.
- Per-step model choice stays in `modelOverrides`: a string picks the Claude model (`"auditor": "sonnet"`); an object with `baseUrl` sends that one agent to an HTTP provider (Gemini, local models). The 44 HTTP presets stay selectable as the default provider too.
- The operator can see what each chapter used: `tokenUsage` is filled from `claude -p`'s reported usage and `inkos status` prints it per chapter (today it does not).
- A Claude Code skill `inkos` lets the operator say "write the next chapter of X" in a Claude Code session; the session runs the CLI.
- **Stays impossible:** InkOS's own chat (`inkos agent`, `inkos interact`, `inkos tui`, Studio chat) and the background daemon (`inkos up`/`down`). They exit with a message pointing to the Claude Code skill. Image generation is unchanged (still its own image provider and key).

## Non-goals

- No rewrite of `pipeline/runner.ts` sequencing; no orchestration moved into skills (that was Approach C).
- No port of the chat coordinator `agent/agent-session.ts`; its code stays in place, unreached.
- No change to image generation (`llm/cover-providers.ts`, `generateImageFromPrompt`).
- No deletion of HTTP providers, no restructuring of `server.ts`, no Studio UI for picking `claude-code` (set it in `inkos.json` / `inkos config set`).
- No copying the 21 craft skills into `.claude/skills/`; InkOS keeps injecting them into step prompts.
- No unattended or scheduled runs of any kind.
- No usage optimisation beyond what falls out of one fresh `claude -p` per step; measure first.

**Failure even if every check passes:**
- A `claude-code` step ends up billed to an API account (an inherited `ANTHROPIC_API_KEY`, `--bare`, or a fallback to an HTTP provider).
- Anything starts a model call without the operator having started the command.
- The fake `claude` passes but a real `claude -p` cannot reach the MCP tools (the manual acceptance run is the guard).
- An upstream merge from `Narcooo/inkos` would touch the new code in more than a handful of lines in existing files.

## Constraints

- Upstream-mergeable (operator, Q5): new behaviour lives in new files; existing files get small, local edits (a branch, an enum value, a guard).
- Output contracts are the existing TypeBox tool schemas and their `validate()` callbacks; they must run unchanged on Claude's submissions.
- `claude -p` must use the subscription OAuth login: never pass `--bare` (it reads only `ANTHROPIC_API_KEY`), and strip `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL` from the child's environment.
- Tests: the repo's vitest unit and `*.flow.test.ts` suites (`pnpm test`, `pnpm test:flows`) must stay green, apart from tests of the disabled chat/daemon entry points, which are updated to assert the disabled message. No test may need a real `claude` login.
- No unattended run (operator, why-answer).

## Approaches

- **A. Claude Code as InkOS's model (picked).** A `claude-code` provider; each worker step is one `claude -p` with InkOS's own prompt, the submit and supporting tools served from InkOS over a local MCP server. Smallest diff, every feature and Studio keep working, upstream merges stay easy. Cost: a fresh process per step, InkOS's prompts drive. Operator: "A".
- **B. Claude Code as conductor, InkOS paused at each step behind an MCP server.** Rejected for now: more plumbing, CLI and Studio lose their write paths, a crash loses the paused pipeline. Can be added on top of A later.
- **C. Full inversion (skills sequence the pipeline, stateless prepare/submit).** Dropped: largest rewrite, furthest from upstream, buys nothing for cost or terms.
- `claude -p` was earlier rejected in the assessment as "still an external call"; the operator's why (cost, terms) and their reading that user-started `claude -p` cascades are allowed on the subscription reopened it.

## Design

### Operator decisions
1. Approach A.
2. Chat front ends dropped: `inkos agent`, `inkos interact`, `inkos tui` and Studio's chat routes (the two `runAgentSession` calls in `packages/studio/src/api/server.ts`, about :5102 and :5280) refuse with a fixed message when the configured provider is `claude-code`. Code stays. (Q1)
3. HTTP providers stay; `claude-code` becomes the default for `inkos init`. (Q2)
4. Daemon (`inkos up`, `inkos down`, `packages/cli/src/commands/daemon.ts`, and Studio's `POST /api/v1/daemon/start` at `server.ts:4255`, which builds a `Scheduler`) refuses to start, for every provider, with a message that unattended runs are disabled. `auto` and `write next --count N` stay. (Q3)
5. Images untouched. (Q4)
6. Fork stays mergeable with upstream. (Q5)
7. One small Claude Code skill `inkos`; craft skills are not copied. (Q6)
8. Default model `opus`; per-step overrides through `modelOverrides`. (Q7)
9. Automated gate on a fake `claude`; one real acceptance run on the operator's machine. The operator's OAuth login never goes into a cloud session. (Q8)

10. After the first trace found the design too early (32% of traced sentences without a mechanism; 5% of cases in single-case kinds), the operator chose "Spike on your machine first". The spike's observed facts (Windows 11, Claude Code 2.1.326, sonnet, OAuth) are the baseline for the calls below.

### Facts from the spike that the design rests on
Source: `.planning/spikes/claude-p-mcp/RESULTS.md`.
- `claude -p` with a streamable-HTTP `--mcp-config` calls the host's tools. OAuth works with `ANTHROPIC_*` stripped (`apiKeySource=none`). Every flag used below was accepted.
- An MCP tool error leads to a retry in the same run.
- stdout prints one `assistant` event per content block, and blocks of one model response share `message.id`. A `tool_use` event is printed 4-15 ms **before** its MCP `tools/call` arrives. Tool calls within a response are executed one after another.
- `notifications/tools/list_changed` pushed on the client's GET SSE stream makes the client re-list tools and use the new schemas within the same run.
- Images work in the stream-json user message (`{type:"image",source:{type:"base64",media_type,data}}`) and in MCP tool results (`{type:"image",data,mimeType}`).
- With `CLAUDE_CODE_MAX_OUTPUT_TOKENS` set, hitting the cap ends the run with exit 1, `result.is_error=true` and `result.api_error="max_output_tokens"`. The CLI first continues on its own for a few responses.
- An `assistant` line in stream-json input is accepted but is not used as a prefill. A partial text placed in the user message ("continue exactly from …") is continued without repetition.
- `--system-prompt` is honoured. Fixed overhead is about 1.4k input tokens per call, cached.
- The client sends `server/discover` before `initialize` and `MCP-Protocol-Version: 2026-07-28`. The spike's hand-written server handled both.
- On Windows `claude` resolves to `claude.exe` on PATH.

### Claude's calls (correctable)

**Config.** `LLMConfigSchema.provider` (`packages/core/src/models/project.ts:21`) gains `"claude-code"`; `AgentLLMOverrideSchema.provider` (:80) does not. Five small edits make a claude-code config load:
- `isApiKeyOptionalForEndpoint` (`core/src/utils/llm-endpoint-auth.ts:4`) returns `true` for `provider === "claude-code"`. This clears the `MISSING_API_KEY` throw in `resolveEffectiveLLMConfig` (`utils/effective-llm-config.ts:112`).
- `resolveEffectiveLLMConfig` fills `baseUrl` with `https://claude-code.invalid/v1` for `claude-code` when none is set, the same way `fillNoopLLMDefaults` uses `example.invalid`. `baseUrl` stays a required string in the type, and the address is never contacted.
- In environment mode, `INKOS_LLM_PROVIDER` from a `.env` layer (`effective-llm-config.ts:280`) does not replace a project-file provider of `claude-code`, so a global `.env` left from HTTP use cannot silently switch a claude-code project back to API billing.
- `PipelineRunner.resolveOverride` (`pipeline/runner.ts:386`) treats an object override that has a `baseUrl` but no `provider`, while the base provider is `claude-code`, as provider `"custom"` (OpenAI-compatible), not as a claude-code client. A string override, or an object without `baseUrl`, becomes `--model <model>` on the claude-code client.
- `inkos init` (`cli/src/commands/init.ts`) writes `llm: { provider: "claude-code", model: "opus" }`.

**Client.** `createLLMClient` (`llm/provider.ts:358`) returns, for `claude-code`, an `LLMClient` with `provider: "claude-code"`. The union at `llm/provider.ts:321` widens. Its `_piModel` is synthetic, with `contextWindow: 200_000` and `maxTokens: 64_000`. `withLLMModel` (`provider.ts:351`) keeps these properties for claude-code clients whatever the model id, and only changes `id`/`name`. Without that, `"sonnet"` would fall back to the 128k unknown-model card.

**New directory `packages/core/src/llm/claude-code/`.** It holds code ported from the spike (`.planning/spikes/claude-p-mcp/spike.mjs`), which ran against the real CLI.
- `spawn.ts`. `resolveClaudeBin(): { command: string; prefixArgs: string[] }` reads env `INKOS_CLAUDE_BIN` (which may include arguments), else looks `claude` up on PATH; on Windows a `.exe` is spawned directly and a `.cmd` shim is resolved to its `.js` under node, as in the spike. `startClaude(input: ClaudeRunInput, events: ClaudeRunEvents): ClaudeRun`, where `ClaudeRun = { sendUser(blocks: ClaudeUserBlock[]): void; end(): void; kill(): void; done: Promise<ClaudeRunResult> }`. `runClaude(input, events?)` is the one-shot wrapper used by the text path: it starts the run, calls `end()` from `onResult`, and returns `done`.
  - `ClaudeRunInput = { model; systemPrompt; userContent: ClaudeUserBlock[]; mcpUrl?; allowedTools?; maxOutputTokens?; signal? }`, where `ClaudeUserBlock = {type:"text",text} | {type:"image",source:{type:"base64",media_type,data}}`.
  - `ClaudeRunEvents = { onAssistantBlock?(messageId: string, block: unknown, usage?: unknown): void; onResult?(result: ClaudeRunResult): void; onLine?(): void }`. `onLine` fires for every stdout line, and the text path feeds the stream deadline's `activity` with it. `onResult` fires on each `result` event while the child is still alive, so the caller can `sendUser` again or `end()`. `tool_use` blocks reach `onAssistantBlock` with their name as printed (`mcp__inkos__<tool>`).
  - `ClaudeRunResult = { text; usage: {input, cacheCreation, cacheRead, output}; isError; apiError?; exitCode; sessionId? }`. `usage` comes from the `result` event. If there is none (the child was killed), it is the sum of `message.usage` over distinct `message.id`s.
  - Argv: `-p --output-format stream-json --verbose --input-format stream-json --model <m> --system-prompt <s> --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence`. When `mcpUrl` is set, it adds `--mcp-config {"mcpServers":{"inkos":{"type":"http","url":<mcpUrl>}}} --allowedTools mcp__inkos__<name>,…`; the server key is always `inkos`. Never `--bare`. On Windows shell-quoting paths, the MCP config goes in a temp file, as in the spike.
  - The child runs with `cwd` set to a fresh temp directory, so no project `CLAUDE.md` is picked up. Its env is `process.env` without `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL`, plus `CLAUDE_CODE_MAX_OUTPUT_TOKENS` when `maxOutputTokens` is set.
  - The user message is written as one stream-json line and stdin is left open until the caller calls `end()` (the spike showed a run completes after stdin closes, so `end()` never cuts a response short). `kill()` and an abort signal kill the child.
- `mcp-server.ts`. `startToolServer(handlers: { listTools(): McpTool[]; callTool(name, args): Promise<McpCallResult> }): Promise<{ url; notifyToolsChanged(); close() }>`. It is the spike's hand-written Streamable HTTP server: `server/discover`, `initialize` (session id), `notifications/initialized`, `tools/list`, `tools/call`, `ping`, GET SSE for `notifications/tools/list_changed`, and DELETE. It listens on 127.0.0.1 with a random path token. `McpCallResult.content` carries text blocks and image blocks (`{type:"image",data,mimeType}`). No `@modelcontextprotocol/sdk` dependency.
- `messages.ts`. `toClaudePrompt(messages: LLMMessage[], images?: ImageContent[]): { systemPrompt; userContent }`. System messages are joined with blank lines into `systemPrompt`. All other messages are rendered in order into one text block: user messages as-is, and an assistant message wrapped as `<previous-assistant-output>…</previous-assistant-output>`. When the last non-system message before the final user message is an assistant message (the long-form continuation case, `llm/long-form-completion.ts:50-57`), the final user text gets the sentence "Continue exactly from the end of <previous-assistant-output>; do not repeat any of it." pi-ai `ImageContent` `{type:"image",mimeType,data}` maps to `{type:"image",source:{type:"base64",media_type:mimeType,data}}`.

**Text path.** In `chatCompletion` (`llm/provider.ts:1528`), the transport choice at :1607 becomes `client.provider === "claude-code" ? chatCompletionViaClaudeCode : (existing)`, inside the retry callback after `evidence.start()`. That way `model-call-started`, `model-call-completed` and the attempt events keep firing, and `assertWithinContextWindow` and the stream deadline still apply. `chatCompletionViaClaudeCode` lives in the new file `llm/claude-code/text-transport.ts` and takes the same parameters as the existing transports. It:
- builds the prompt with `toClaudePrompt` and runs `runClaude` with no MCP and `maxOutputTokens = resolved.maxTokens`;
- forwards text blocks to `onTextDelta` and `onStreamProgress`, and every line to the deadline's `activity`;
- calls `attemptEvidence.observeUsage` with the run's usage;
- returns `LLMResponse` with `usage.promptTokens = input + cacheCreation + cacheRead`.

When `apiError === "max_output_tokens"` it throws `new PartialResponseError(text, error, "output-limit")`, which `completeLongForm` (`llm/long-form-completion.ts:39-45`) already continues from. Any other `isError` throws an `LLMError` carrying `apiError`. `temperature` and `thinkingBudget` are ignored for this provider. `text-model-request-prepared` is not emitted on this path.

**Structured path. New file `packages/core/src/agent/claude-code-worker.ts`.** `runClaudeCodeWorkerTool<T>(client, modelId, messages, resultTool: WorkerResultTool<T>, options): Promise<Static<T>>`. `runWorkerAgentTool` (`agent/worker-agent.ts:323`) calls it after its `_piModel` check when `client.provider === "claude-code"`. The Pi loop in `worker-agent.ts` is not changed (upstream mergeability). The claude-code path ports its rules into its own state class, `WorkerToolSession`, in the same new file. Its state is `{ submitted?, modelTurns, lastSupportingTurn, finalTurn, collect, lastValidationError?, currentResponseId?, pendingToolUses: {messageId,name,args}[] }`, and the rules are the same as `worker-agent.ts:353-440`. It reuses `decodeStructuredFields` (`agent/structured-arguments.ts:5`), `toolArgumentIssues` (`agent/tool-arguments.ts:7`) and `createStreamMonitor` (`llm/provider.ts:259`).
1. **Response boundary.** `onAssistantBlock` with a `message.id` not seen before starts a new model response. It applies the same computation as the Pi `streamFn` (`worker-agent.ts:421-430`): `modelTurns++`, `pending`, `remaining`, `collect` and `finalTurn`. If `modelTurns > maxTurns` (default 3) and nothing is submitted, the child is aborted and the run ends as "attempts exhausted" (`worker-agent.ts:476-481`). After a valid submission, later responses are ignored.
2. **Matching a tool call to its response.** Each `tool_use` block is queued with its `message.id`. Each MCP `tools/call` (bare name) is matched to the oldest queued `tool_use` whose name, with the `mcp__inkos__` prefix stripped, is the same and whose arguments are deep-equal. If none is queued yet, the call waits up to 2 s for stdout; if still unmatched, it is counted in the latest response seen and a `worker-tool-call-unmatched` evidence event is recorded. The matched `message.id` gives the response number, which the readback rule needs: a submit in the same response as a supporting call gets `WORKER_RESULT_READBACK_REQUIRED` (`worker-agent.ts:382`).
3. **Tool list.** When supporting tools exist, the list is computed for the *next* response as soon as each tool call returns, then pushed with `notifyToolsChanged()` if it changed. On a final turn it is the result tool with `finalParameters()` if set; in collect mode it is only the pending supporting tool (`worker-agent.ts:433-434`); otherwise it is the result tool and all supporting tools. Each tool is listed with its TypeBox schema, which is JSON Schema. A call to a tool not in the current list gets an error result that names the allowed tools. Arguments are checked against the tool's current schema (for the result tool on a final turn, `finalParameters()`).
4. **Budget text.** The Pi path rewrites the system prompt every response, but `--system-prompt` is fixed at spawn. So the system prompt carries the static parts at spawn: system messages, "Finish by calling <tool> exactly once…", and, when supporting tools exist, the "Complete the task within the response budget…" sentence. Each tool result, success or error, ends with a text block holding the per-response parts Pi puts in the system prompt: the `workerBudget` JSON, plus the `requiredInputs` JSON in collect mode (`worker-agent.ts:435-439`).
5. **Results.** A supporting tool's `AgentToolResult.content` maps block by block to MCP content: text to text, and pi-ai image `{type:"image",data,mimeType}` to MCP image. A thrown error becomes `isError: true` with the error message as text, which is the JSON the existing tools throw. A valid result-tool call sets `submitted` and answers "Structured result received by the host." Calls after that get `WORKER_RESULT_ALREADY_FINALIZED`, and supporting calls on a final turn get `WORKER_FINAL_SUBMISSION_REQUIRED` (`worker-agent.ts:392-411`).
6. **Images.** `options.inputImages` go into the user message through `toClaudePrompt`.
7. **End of run.** `runClaudeCodeWorkerTool` uses `startClaude` and decides in `onResult`. If a valid result is submitted, or attempts are exhausted, or `apiError` is set, it calls `end()` at once. When the `result` event arrives without a submission, and attempts are not exhausted and `apiError` is unset, the host sends one more user line through `sendUser`: "You did not call <tool>. Call it now with the complete result." This matches `worker-agent.ts:491-494`. On the next `result` event it calls `end()`. If there is still no submission, the run then throws as the Pi path does:
   - `MODEL_OUTPUT_LIMIT` for `apiError === "max_output_tokens"`;
   - `WORKER_MODEL_ERROR` for any other `apiError`;
   - otherwise `code: lastValidationError?.code ?? 'WORKER_RESULT_MISSING'` (`worker-agent.ts:458`, :485-509).
8. **Usage.** The run's usage goes through `options.onUsage`, which already feeds `tokenUsage` (`agents/base.ts:75`), including when the child was killed.
9. **Evidence.** It records `worker-result-invalid` and `worker-arguments-decoded` as the Pi path does, and `model-stream-progress` through a `createStreamMonitor` fed by the assistant blocks. It does not record `model-request-prepared` or `model-call-*`, which come from `pi-stream.ts`. Tests that assert those stay on HTTP providers.

**Disabled entry points.** New file `packages/cli/src/claude-code-guard.ts` exports `refuseChatUnderClaudeCode(config)` and `refuseDaemon()`. Each throws a user error with a fixed text that names the `inkos` Claude Code skill. They are called at the top of `commands/agent.ts`, `commands/interact.ts`, `commands/tui.ts` and `commands/daemon.ts`. Studio has its own copy of the text in `packages/studio/src/api/claude-code-guard.ts`, used in its two chat routes and in `POST /api/v1/daemon/start` (HTTP 409).

**Doctor.** For `claude-code`, `commands/doctor.ts` reports the "Global Config" API-key check (:157-168) and the "LLM API Key" check (:188-201) as "not needed (claude-code)" instead of failing. It adds a "Claude Code CLI" check: `resolveClaudeBin()` plus `claude --version`, with a warning if `ANTHROPIC_API_KEY` is set in the shell. The connectivity ping builds one probe plan from the project `llmConfig` and calls `chatCompletion`, which reaches the text path. Studio's service-probe ping (`server.ts:2424-2443`) and `llm/providers/verify.ts` only handle HTTP services and are not changed.

**Status.** `cli/src/commands/status.ts` adds `tokenUsage.totalTokens` per chapter to its text and JSON output (:57-63, :80).

**Other clients.** `play/play-image.ts:262` builds its own client with `createLLMClient(llm)` and gets the claude-code client like everything else. As today, it bypasses `modelOverrides`. Every text and structured call site reaches the model only through `chatCompletion` or `runWorkerAgent*` (checked by the fact-check). That includes Studio's direct `runWorkerAgent` (`server.ts:3112`) and both `completeLongForm` callers.

**Skill.** New `.claude/skills/inkos/SKILL.md`, cut down from the root `skills/SKILL.md` to CLI use. It says which command fits which request, to run long commands in the background and report the persisted result, and never to start `inkos up`. The root `skills/SKILL.md` stays for upstream.

**Test double.** New `packages/core/src/__tests__/fixtures/fake-claude.mjs`, grown from the spike's `fake-claude.mjs` and matching the observed CLI behaviour. It:
- prints `system:init`;
- for each response, prints one `assistant` event per block under a new `message.id`, printing each `tool_use` block *before* sending its MCP `tools/call`;
- prints a `user` tool_result line after each call;
- ends with a `result` event carrying `usage` (1000 input, 200 output), `is_error` and `api_error`.

It reads stdin line by line, as the real CLI does with `--input-format stream-json`: it answers the first user line, prints `result`, then answers each further user line the same way, and exits only on stdin EOF (so a host that never calls `end()` hangs the test, which has a 30 s timeout). `tool_use` blocks are printed as `mcp__inkos__<tool>`. Its answers come from a script file named by env `FAKE_CLAUDE_SCRIPT`: a JSON list, per invocation, of responses, each a list of tool calls (or a text). It appends every invocation's argv, the names of the `ANTHROPIC_*` env keys it saw, and the MCP tool lists and results it received to the file named by `FAKE_CLAUDE_LOG`. Text mode, with no `--mcp-config`, prints the scripted text or a `max_output_tokens` error. Core tests and the CLI gate both use it.

### Kinds of case and counts (from the trace runs)
| Kind | Path | Count |
| --- | --- | --- |
| S: forced submit, no supporting tools | structured | ~55 |
| R1: `submitSourcedReview` (`pendingInputs` + `finalParameters`, maxTurns 16) | structured, tool list changes | 5 (continuity.ts:82, short-fiction.ts:840, :877, artifact-methods.ts:118, translation/review.ts:46) |
| R2: supporting tools, no `pendingInputs`/`finalParameters` | structured, budget text, readback | 10 (e.g. state-validator.ts:155, writer.ts:372, reviser.ts:233) |
| T: free text through `chatCompletion` | text | ~8 via `runWorkerAgent` + doctor ping |
| LF: long-form continuation | text, output-limit → continuation | 2 (short-drama.ts:56, script-storyboard.ts:96) |
| Vision | structured with images | 2. Only `short-cover-description.ts` is reachable under claude-code; `image-review.ts` runs only from the dropped chat path. |

## Goal gate

Parts 1 to 4 run against the built CLI (`packages/cli/dist/index.js`) in a temp project, in a new `packages/cli/src/__tests__/claude-code.flow.test.ts`. That file is added to the explicit file list of `test:flows` in `packages/cli/package.json`. Parts 5 and 6 are core flow tests in a new `packages/core/src/__tests__/claude-code.flow.test.ts`, which the core glob picks up.

All parts use the fake from "Test double", set as `INKOS_CLAUDE_BIN="node <path>/fake-claude.mjs"`, with a script per part. The parent test env sets `ANTHROPIC_API_KEY=sk-should-not-leak`.

1. **No key, Claude Code does the writing** (built here: the `claude-code` provider; runs through `inkos init` and `write next`, which exist today).
   - Given: `inkos init`, whose default provider is `claude-code`, and a book `gate` set up through core state helpers as `core/src/__tests__/longform-harness.flow.test.ts:82-87` does.
   - When: `inkos write next gate` runs.
   - Then: chapter 1's file exists under `works/gate/source/chapters/`. The chapter index has one entry with `tokenUsage.totalTokens` ≥ 1200. The fake log has ≥ 4 invocations, each with `--model opus` and `--tools ""`, none with `--bare`, and none that saw an `ANTHROPIC_*` key.
   - Planted violation: pass the parent env through unstripped. The leaked-key assertion fails.
2. **Validation still bites** (built here).
   - Given: the fake's script submits `submit_chapter_draft` with an empty title and prose first, then a valid draft in a second response.
   - When: `write next` runs.
   - Then: the fake log records an `isError` result containing `CHAPTER_DRAFT_EMPTY`, a second submission follows in the same invocation, and chapter 1 is persisted from the second one.
   - Planted violation: make the MCP handler skip `validate`. The empty draft is persisted and the test fails.
3. **Review steps keep their rules** (built here).
   - Given: in the same run, the continuity audit invocation's script records one observation with `record_review_observation` (source id `chapter-1`, a quote taken from the fixture draft). In the same response it calls `submit_chapter_review`, then submits again in a new response.
   - Then: the fake log shows the first submit refused with `WORKER_RESULT_READBACK_REQUIRED` and the second accepted. The observation appears in the chapter's persisted observations.
   - Planted violation: match MCP calls to responses by arrival order alone, ignoring `message.id`. The first submit is accepted and the test fails.
4. **No unattended or in-app chat, and doctor is clean** (exists today: `inkos up`, `inkos agent`, `inkos doctor`).
   - Given: the same project.
   - Then: `inkos up` and `inkos agent "hello"` each exit non-zero with stderr naming the `inkos` skill, and the fake log gains no invocation. `inkos doctor` reports no API-key failure and a passing ping, which adds one text-mode invocation.
   - Planted violation: remove the guard call in `daemon.ts`. The daemon starts or the log grows, and the test fails.
5. **Long-form continuation** (core; built here: `chatCompletionViaClaudeCode`; runs through `completeLongForm`, which exists today).
   - Given: a claude-code client and a fake script whose first text invocation ends with `api_error: "max_output_tokens"` after printing "PART-ONE", and whose second prints "PART-TWO".
   - When: `completeLongForm` runs with `BaseAgent.chat`-style `generate`.
   - Then: the result is "PART-ONE" + "PART-TWO". The second invocation's user text contains `<previous-assistant-output>PART-ONE</previous-assistant-output>` and the continue sentence, and carries `CLAUDE_CODE_MAX_OUTPUT_TOKENS`.
   - Planted violation: return the run's text without checking `apiError`. The result is "PART-ONE" alone and the test fails.
6. **Tool list follows the review state** (core; built here).
   - Given: a `submitSourcedReview` call with one `requiredChecks` question and maxTurns 4.
   - When: the fake records nothing on its first response.
   - Then: the fake log shows a `tools/list` after a `list_changed` push that lists only `record_review_observation` (collect mode). On the final turn, the result tool's schema has the recorded codes as an enum.
   - Planted violation: never call `notifyToolsChanged`. The test fails.
7. **Manual acceptance** (operator, own machine).
   - Given: logged in to Claude Code, with `ANTHROPIC_API_KEY` set to an invalid value in the shell.
   - When: `inkos write next <test book>` runs.
   - Then: a chapter is written, and `inkos status` shows its token usage. If the key leaked, the run fails at the first step with an auth error.

## Build step 0

None. The Pi loop is not refactored. The claude-code path has its own copy of the rules in a new file.

## Build step 1

The first demonstration is the smallest S case: the `chapter-length-request.ts` classifier (`submit_chapter_length_bounds`) through `runClaudeCodeWorkerTool` against the fake, as a core unit test. It is written before anything is wired into the CLI. Its fixture arguments go in that test's fake script.

Because `write next` mixes S with R1 and R2, the second demonstration is the smallest R1 case: the continuity audit (`agents/continuity.ts:82`), chapter 1, no prior findings, one `record_review_observation`. T and LF are demonstrated by gate part 5.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| A `list_changed` push lands before Claude's next model request, so the next response sees the new list | the manual run shows a call to a tool removed in the previous step | refuse it as designed and grant one extra response per list change; note it in the report |
| `tool_use` stdout always precedes its MCP call by < 2 s (spike: 4-15 ms) | a call waits 2 s with no match in the manual run | match by tool name and arguments regardless of order, waiting for the stdout event up to 10 s; no behaviour change |
| With stdin left open, the real CLI waits after a `result` event, and a second stream-json user line starts a new response in the same run | the re-prompt line gets no response, or the child exits after the first `result` | call `end()` right after the first line (as the spike did) and do the re-prompt as a fresh run on the same MCP server and tool session, with the original messages plus the re-prompt sentence; the fake changes to exit after `result` |
| Opus on the operator's plan behaves like sonnet did in the spike (events, MCP, images) | the manual run differs | stop |
| The spike's results on Windows also hold on Linux/macOS | a CI or user run on another OS fails at spawn | fix spawn resolution only; no behaviour change |
| Pipeline steps run sequentially enough that parallel `claude` processes don't trip login or rate limits | the manual run shows auth, lock or rate-limit errors | serialise claude-code steps with a process-wide queue of 1; note the slowdown |
| Doctor's probe-plan builder (`buildDoctorProbePlans`, doctor.ts:277-292) can be given a single plan from `llmConfig` for claude-code | it needs service metadata claude-code lacks | bypass it for claude-code and ping with one `createLLMClient(llmConfig)` client |
| Tests that assert `model-call-*`, `model-request-prepared` or `model-stream-progress` from the Pi path only build HTTP clients | a test fails only because the default provider changed | pin that test to its HTTP provider; never weaken its assertion |
| The 64k synthetic `maxTokens` and 200k context window fit Opus and Sonnet as served to the operator | `modelUsage.contextWindow` or `maxOutputTokens` in a manual run is lower | lower the synthetic values to what the run reports |
