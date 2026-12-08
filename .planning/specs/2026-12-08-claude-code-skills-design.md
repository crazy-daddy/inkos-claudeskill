# InkOS on Claude Code skills: design

_Status: written; facts checked (2026-12-08); trace, boundary and counter-spec pending. Not approved._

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

### Claude's calls (correctable)

**Config.** `LLMConfigSchema.provider` (`packages/core/src/models/project.ts:21`) gains `"claude-code"`; for it `baseUrl` is optional and `apiKey` is ignored (a `superRefine`). `AgentLLMOverrideSchema` is unchanged: a string override means `--model <string>`; an object override with `baseUrl` builds an HTTP client exactly as `PipelineRunner.resolveOverride` (`pipeline/runner.ts:386`) does today.

**Client.** `createLLMClient` (`llm/provider.ts:358`) returns, for `claude-code`, an `LLMClient` whose `provider` is `"claude-code"` (the union in `LLMClient`, `llm/provider.ts:321`, widens) and whose `_piModel` is a synthetic model with `contextWindow: 200_000`, so `workerModel` and context budgeting keep working. The bin path comes from env `INKOS_CLAUDE_BIN`, default `claude`.

**New file `packages/core/src/llm/claude-code/spawn.ts`.** `runClaudePrint(input: { model: string; systemPrompt: string; userContent: string | ContentBlock[]; mcpConfig?: object; allowedTools?: string[]; signal?: AbortSignal; onTextDelta?: (d: string) => void }): Promise<{ text: string; usage: LLMResponse["usage"] }>`. Spawns `claude -p --output-format stream-json --verbose --input-format stream-json --model <m> --system-prompt <s> --tools "" --strict-mcp-config [--mcp-config <json> --allowedTools <mcp tools>] --setting-sources "" --disable-slash-commands --no-session-persistence` with the stripped env, writes the user message (text and image blocks) as one stream-json line, forwards text deltas, reads `usage` from the final `result` event, kills the child on abort.

**Text path.** `chatCompletion` (`llm/provider.ts:1528`) branches on `client.provider === "claude-code"` to `runClaudePrint` without MCP. The branch sits after the `TextModelCall` is created (`provider.ts:1566`), so `model-call-*` evidence from `llm/text-call-evidence.ts` keeps firing. This covers every text call site (checked): `runWorkerAgent` (it reaches `chatCompletion` through `providerWorkerStream`, `agent/worker-agent.ts:181`), `completeLongForm` (its two callers, `agents/script-storyboard.ts:96` and `agents/short-drama.ts:56`, pass `BaseAgent.chat`), Studio's direct `runWorkerAgent` call (`server.ts:3112`), doctor's ping (`cli/src/commands/doctor.ts:287-293`) and Studio's connection ping (`server.ts:2443`). `temperature`, `maxTokens` and `thinkingBudget` are ignored for this provider.

**Structured path. New file `packages/core/src/agent/claude-code-worker.ts`.** `runClaudeCodeWorkerTool<T>(client, modelId, messages, resultTool: WorkerResultTool<T>, options): Promise<Static<T>>`. `runWorkerAgentTool` (`agent/worker-agent.ts:323`) calls it first thing when `client.provider === "claude-code"`. It:
1. Starts an in-process MCP server (`@modelcontextprotocol/sdk`, streamable HTTP on `127.0.0.1:0`, a random path token) that lists the result tool and `resultTool.supportingTools`, with their TypeBox schemas as JSON Schema.
2. Applies the same checks as today's loop, moved into shared helpers inside `worker-agent.ts` so both paths use one copy: `prepareArguments` (schema decode and `toolArgumentIssues`), `validate`, `WORKER_RESULT_READBACK_REQUIRED`, `WORKER_RESULT_ALREADY_FINALIZED`, `WORKER_FINAL_SUBMISSION_REQUIRED`. A failed check returns an MCP tool error with the same JSON text the Pi path returns, so Claude retries the way the model does today.
3. Builds the system prompt the way `runWorkerAgentTool` does (system messages plus "Finish by calling <tool> exactly once…"), joins non-system messages into the user turn, adds `inputImages` as image blocks.
4. Calls `runClaudePrint` with that MCP config and `allowedTools` set to the `mcp__inkos__*` names.
5. Enforces `resultTool.maxTurns` (default 3) the way the Pi path does (`worker-agent.ts:338`, :422-426): it counts **model responses of any kind**, read as `assistant` events from the stream-json output. On the last allowed response supporting tools answer `WORKER_FINAL_SUBMISSION_REQUIRED`; after it, the host aborts the child.
6. Resolves with the validated result once `claude` exits; if `claude` exits without a valid submission it throws with `code: lastValidationError?.code ?? 'WORKER_RESULT_MISSING'`, like the Pi path (`worker-agent.ts:458`, :485-486).
7. Reports usage through `options.onUsage`, which already feeds `tokenUsage`.

**Evidence.** `recordExecutionEvidence` calls in the shared helpers keep firing (`worker-result-invalid`, `worker-arguments-decoded`). On the text path `model-call-*` evidence still fires (see Text path). On the structured path the Pi stream's `model-call-*` events (`pi-stream.ts`) are not emitted for `claude-code`; tests asserting them are scoped to HTTP providers.

**Disabled entry points.** New file `packages/cli/src/claude-code-guard.ts` exports `refuseChatUnderClaudeCode(config)` and `refuseDaemon()`, each throwing a user error with a fixed text that names the `inkos` Claude Code skill. Called at the top of `commands/agent.ts`, `commands/interact.ts`, `commands/tui.ts`, `commands/daemon.ts`, and in Studio's two chat routes and its `POST /api/v1/daemon/start` route (HTTP 409 with the same text; Studio gets its own copy of the text in `packages/studio/src/api/claude-code-guard.ts` so it does not import from the CLI).

**Doctor.** `commands/doctor.ts` for `claude-code`: checks `claude --version`, warns if `ANTHROPIC_API_KEY` is set (it is stripped, but the operator should know), then the existing ping (`doctor.ts:287-293`, already a `chatCompletion` call, so the text-path branch covers it).

**Status.** `cli/src/commands/status.ts` adds `tokenUsage.totalTokens` per chapter to its text and JSON output (:57-63, :80); it reads `chapters/index.json`, which already holds it (`ChapterMetaSchema`, `core/src/models/chapter.ts:19`).

**Other clients.** `play/play-image.ts:262` builds its own client with `createLLMClient(llm)`; under `claude-code` it gets the claude-code client like everything else (it bypasses `modelOverrides`, as today).

**Init.** `inkos init` writes `llm: { provider: "claude-code", model: "opus" }`.

**Skill.** New `.claude/skills/inkos/SKILL.md` (from the root `skills/SKILL.md`, cut to CLI use): which command fits which request, run long commands in the background and report the persisted result, never start `inkos up`. The root `skills/SKILL.md` stays for upstream.

### Kinds of case and counts (approximate, from `.planning/initial-assessment.md` §1.2)
| Kind | Path | Count |
| --- | --- | --- |
| S: forced submit, no supporting tools | structured | ~55 |
| R / supporting tools: sourced review (`record_review_observation`, `calculate_review_values`, …) or settler tools | structured + MCP supporting tools | ~8 |
| T: free text | text | ~6 |
| LF: long-form text with continuation | text, repeated | 2 |
| Vision input (`inputImages`) | structured with image blocks | 2 (`harness/tools/image-review.ts`, `pipeline/short-cover-description.ts`) |

## Goal gate

All parts run against the built CLI (`packages/cli/dist/index.js`) in a temp project, in a new `packages/cli/src/__tests__/claude-code.flow.test.ts`, added to the explicit file list of `test:flows` in `packages/cli/package.json` (that script names files, it has no glob). The fake is `packages/cli/src/__tests__/fixtures/fake-claude.mjs`, a node script set as `INKOS_CLAUDE_BIN`: it parses the flags, connects to the MCP server from `--mcp-config` (if any), lists the tools, submits fixture arguments per tool name from a new table `packages/cli/src/__tests__/fixtures/fake-claude-fixtures.mjs` (built here: `core/src/__tests__/tool-call-fixtures.ts` holds no arguments, only wrappers; existing flow tests write arguments inline, e.g. `longform-harness.flow.test.ts:95-97`, which the table copies from), prints stream-json with a fixed usage of 1000 input / 200 output tokens, and appends each invocation's argv and the names of `ANTHROPIC_*` env keys it saw to a log file. The parent test env sets `ANTHROPIC_API_KEY=sk-should-not-leak`.

1. **No key, Claude Code does the writing (built here: `claude-code` provider; runs through `inkos init`, `book create`, `write next`, which exist today).** Given `inkos init` (default provider `claude-code`) and a book `gate` set up through core state helpers the way `core/src/__tests__/longform-harness.flow.test.ts:82-87` does (no `book create`, so the fixture table only needs the write-next chain), when `inkos write next gate` runs, then chapter 1's file exists under `works/gate/…/chapters/`, the chapter index has one entry whose `tokenUsage.totalTokens` is ≥ 1200, the fake log has ≥ 4 invocations each carrying `--model opus` and `--tools ""` and none carrying `--bare`, and no invocation saw any `ANTHROPIC_*` key. *Planted violation:* pass the parent env through unstripped; the test fails on the leaked key.
2. **Validation still bites (built here).** Given the fake is told (env `FAKE_CLAUDE_INVALID_FIRST=submit_chapter_draft`, or whatever the writer's result tool is called) to submit an empty draft first, when `write next` runs, then the fake log records the MCP tool error text containing `WORKER_SCHEMA_INVALID` or the domain error, a second submission follows in the same invocation, and chapter 1 is persisted from the second one. *Planted violation:* have the MCP handler accept arguments without `validate`; the test fails because the empty draft gets persisted.
3. **Supporting tools reach Claude (built here).** In the same run, the continuity audit invocation lists `record_review_observation` among its MCP tools and the fake's recorded observation appears in the chapter's persisted observations. *Planted violation:* list only the result tool; the test fails.
4. **No unattended or in-app chat (exists today: `inkos up`, `inkos agent`).** Given the same project, `inkos up` and `inkos agent "hello"` each exit non-zero with stderr containing `inkos` skill text, and the fake log gains no invocation. *Planted violation:* remove the guard call in `daemon.ts`; the test fails (daemon starts or the log grows).
5. **Manual acceptance (operator, own machine).** With the operator logged in to Claude Code and `ANTHROPIC_API_KEY` set to an invalid value in the shell, `inkos write next <test book>` writes a chapter; `inkos status` shows its token usage. If the key leaked, the run fails at the first step with an auth error.

## Build step 0

None. The shared-helper move inside `agent/worker-agent.ts` (step 2 of the structured path) is part of the build, behaviour-preserving, inside a file the change touches anyway.

## Build step 1

Demonstration on the smallest S case: `chapter-length-request.ts`'s classifier through `runClaudeCodeWorkerTool` against the fake `claude`, in a core unit test, before the provider is wired into the CLI. Because `write next` (the gate) mixes S, R and supporting tools, the second demonstration is the smallest R case: the continuity audit (`agents/continuity.ts:82`) with one `record_review_observation` call. T is covered by `doctor`'s ping through `chatCompletion`.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| `claude -p` with `--mcp-config` pointing at a streamable-HTTP server on 127.0.0.1 can call its tools when they are named in `--allowedTools` | the manual acceptance run shows Claude answering in prose and never calling `mcp__inkos__*` | try a stdio MCP shim script that forwards to the host's HTTP port; if that also fails, stop |
| `--tools ""`, `--setting-sources ""` (help documents only `user,project,local`, not what `""` does), `--disable-slash-commands`, `--no-session-persistence`, `--input-format stream-json` behave as the CLI help says (checked against Claude Code 2.1.339 help text only) | the fake can't detect it, the manual run errors on a flag | drop the failing flag except `--tools ""` and the env stripping; note it in the report |
| `stream-json` input accepts base64 image blocks in the user message | vision steps fail in the manual run | write images to a temp dir and allow only the `Read` tool scoped to it; if not possible, mark the two vision steps unsupported under `claude-code` with a clear error |
| Pipeline steps don't run so many in parallel that `claude` processes collide on the login | the manual run shows auth or lock errors under parallel steps | serialise `claude-code` steps with a process-wide queue of 1; note the slowdown |
| `@modelcontextprotocol/sdk` (in the lockfile as a transitive dependency) works under the repo's Node 22 | install or import fails | use the minimal JSON-RPC over HTTP by hand for `tools/list` and `tools/call`; no behaviour change |
| Tests that assert `model-call-*` evidence or Pi transport behaviour only build HTTP clients | a test fails only because the default provider changed | pin that test to its HTTP provider; never weaken its assertion |
