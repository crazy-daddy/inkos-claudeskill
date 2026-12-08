# InkOS → Claude Code: initial assessment

_Date: 2026-12-08. Mapping done by two read-only research agents (core, and cli/studio/skills/docs). The key line numbers were spot-checked by hand. Paths are relative to the repo root unless noted._

## TL;DR

- InkOS makes **all** text-model calls itself, through three choke points in `packages/core/src`:
  1. `chatCompletion`, at `llm/provider.ts:1528`.
  2. `guardedPiStream` and `guardedPiNonStreaming`, at `agent/pi-stream.ts`.
  3. `new Agent(...)` from pi-agent-core. Only two files construct one: `agent/worker-agent.ts`, which runs the sub-agent workers, and `agent/agent-session.ts`, which runs the main chat coordinator.
- About **80 worker call sites** sit on top of those choke points. They are `BaseAgent.chat`, `submitStructured` and `submitSourcedReview`, or direct calls to `runWorkerAgent` and `runWorkerAgentTool`.
  - Almost all of them are **forced tool calls with TypeBox schemas plus host `validate()`**.
  - Free text is rare.
  - That is good news: the output contracts are already explicit and machine-checkable.
- Image generation is a separate raw-`fetch` path, `generateImageFromPrompt` in `pipeline/short-fiction-runner.ts`. It is used by short-fiction covers, `play/play-image.ts` and `interactive-film/node-image.ts`.
- The **skills** (`packages/core/skills/*/SKILL.md`, 21 of them) are already in AgentSkills format: `name` and `description` frontmatter, plus `references/`. They are pure craft guidance and could move to `.claude/skills/` almost verbatim.
- Everything that is state, persistence, validation, retrieval (SQLite FTS5, **no embeddings**), export and notifications makes no LLM calls. That is the bulk of core and can stay.
- **Recommended direction: invert control.** Claude Code becomes the model and the orchestrator. InkOS becomes a deterministic host that does two jobs:
  - It assembles context packets: the prompt, the skill guidance and the tool schema for each step.
  - It validates and persists what Claude submits, reusing the existing schemas and `validate()` callbacks.
- Swapping the transport to shell out to `claude -p` would still be an external CLI call per step, so it does not meet the goal.

---

## 1. Where the LLM calls are (needs rework)

### 1.1 Transport layer: `packages/core/src/llm/` and `agent/`

| File | What it is | Fate |
|---|---|---|
| `llm/provider.ts` (1.8k lines) | `createLLMClient` :358 and `chatCompletion` :1528. Retries, stream deadlines and context-window guards. Native fetch transports for OpenAI-compatible, Responses and Anthropic-compatible APIs. | Remove or stub. It is the root of all text calls. |
| `llm/long-form-completion.ts` | Continuation loop when the output limit is hit. | Remove. Claude Code handles length itself or writes in parts. |
| `llm/providers/*` | 44 endpoint presets, model cards, service resolver, `/models` probe, `verify.ts` (doctor ping). | Remove. |
| `llm/cover-providers.ts` | Image-provider presets (kkaiapi, openai, gemini). | Decision needed (see §5). |
| `llm/agent-trajectory.ts`, `secrets.ts` | Trace headers, API-key storage. | Remove or shrink. |
| `llm/api-format.ts`, `model-request-capabilities.ts`, `think-tag-stripper.ts`, `semantic-input.ts` | Pure helpers. | Mostly dead once the transport is gone. |
| `agent/pi-stream.ts` | `streamSimple` wrapper plus raw `/chat/completions` fallback. | Remove. |
| `agent/worker-agent.ts` | `runWorkerAgent` :255 (free text) and `runWorkerAgentTool` :323 (forced tool loop: `toolChoice: required`, maxTurns 3, 16 or 24, a nudge retry, host validate). | **This is the main seam** (see §4). |
| `agent/agent-session.ts` | `runAgentSession` :812, the main coordinator: `new Agent` with about 30 tools, plus `use_skill` and compaction calls (:655). | Redundant. Claude Code is the coordinator. Its **tools** are what we expose. |
| `agents/base.ts` | `BaseAgent.chat` :47, `submitStructured` :58, `submitSourcedReview` :91 (review loop with `record_review_observation` and others), `prepareWorkerMessages` :209. | Rework: keep the prompt and context assembly, drop the model call. |

### 1.2 Worker call sites, by purpose

Legend: **S** = structured tool submit, **R** = sourced review loop, **T** = free text, **LF** = long-form text with continuation.

**Long-form novel pipeline**, orchestrated by `pipeline/runner.ts`:
- `agents/architect.ts`, book foundation. **S** ×4: outline, details, cast index, cast documents.
- `agents/planner.ts:142`, chapter memo. **S**.
- `agents/composer.ts:480`, context source selection after BM25 candidates. **S**.
- `agents/writer.ts`:
  - :156 chapter draft, **S**.
  - :359 runtime state delta via the settler tools (maxTurns 24). **S**. The result feeds `RuntimeStateDeltaSchema`.
- `agents/continuity.ts:82`, chapter review. **R**.
- `agents/reviser.ts`, edit ranges, replacements and the revised chapter. **S** ×3. Also `source-locator.ts`, **S** ×3.
- `agents/state-validator.ts`, **S** ×2.
- `agents/radar.ts:69`, market radar. **S**. Its input comes from plain web scraping in `radar-source.ts`.
- `agents/fanfic-canon-importer.ts`: **S** and **T**.
- `agents/style-guide.ts` and `import-context.ts`: **T**.
- `agents/chapter-length-request.ts` and `script-notation.ts`: small classifiers, **S**.

**Short fiction, scripts and storyboard:**
- `agents/short-fiction.ts`: about 14 **S** plus 2 **R** (outline, writer, reviewer, packaging, sales copy).
- `agents/script-storyboard.ts`: script (**T**, **LF**), storyboard and interactive-film package (**S**).
- `agents/short-drama.ts`: **LF** and **T**. It is used directly by the CLI `short drama-write`.
- `pipeline/short-fiction-runner.ts` and `script-storyboard-runner.ts` orchestrate these.
- `pipeline/short-cover-description.ts:81`: a vision call, **S**.

**Gatekeeping and request-understanding workers** in `agent/` (all **S**, mostly tied to the main chat loop):
- `request-delivery.ts`: intent to operations, plus edit verification.
- `archive-continuation.ts`, `author-quote-addresses.ts`, `chapter-production-scope.ts`, `creation-source-binding.ts` and `field-permission-review.ts`.
- `harness/structured-edit-permission.ts`.
- These classify **the user's request**. Under Claude Code that interpretation happens naturally in the conversation, so most of these can probably be dropped rather than ported. Confirm each one during planning.

**Harness artifact workers:**
- `harness/tools/artifact-methods.ts`: revise and review artifacts, **S** and **R**.
- `harness/tools/image-review.ts`: vision review, **S**.

**Other domains:**
- `play/play-agents.ts`: opening state, turn and scene. **S** ×3.
- `play/play-image.ts`: visual brief (**S**), then image generation.
- `translation/llm-model.ts`: translate and revise (**S**). `translation/review.ts`: reading (**S**) and review (**R**).
- `forecast/agent.ts`: narrative forecast, **S** plus a retry.
- `agents/semantic-context-compiler.ts`: context compression for play, **T**.
- `interactive-film/node-image.ts`: image generation only.

### 1.3 Who constructs the LLM client (outside core)

- `packages/cli/src/utils.ts`: `buildPipelineConfig` → `createLLMClient(config.llm)`. This is used by nearly every LLM command.
- `packages/cli/src/commands/doctor.ts`: connectivity ping.
- `packages/cli/src/tui/agent-input.ts`: TUI chat goes to `runAgentSession`.
- `packages/studio/src/api/server.ts` (6.8k lines): about 23 `executeExplicitCapabilityTool` calls, 19 `PipelineRunner` constructions, 7 `createLLMClient` calls and 3 `runAgentSession` calls.

### 1.4 Non-LLM network calls, for awareness

These are not model calls. Decide whether to keep each one:
- `agents/detector.ts`: AI-text detection APIs (GPTZero, Originality).
- `utils/web-search.ts`: Tavily search, used by `agents/researcher.ts`. Claude Code's WebSearch could replace it.
- `agents/radar-source.ts`: scrapes fanqie and qidian rank pages.
- `notify/*`: Telegram, Feishu and WeCom pushes.

---

## 2. CLI commands

**Triggers LLM calls:**
- `book create`
- `write next`, `write rewrite`, `write sync`
- `auto`
- `revise`
- `import canon`, `import chapters`
- `fanfic init`, `fanfic refresh`
- `style import`
- `short run`, `short revise`, `short drama-write`
- `translate run`
- `forecast create`
- `radar scan`
- `agent`, `interact`
- `up` / `down` (daemon)
- `doctor`

The usual pattern is `new PipelineRunner(buildPipelineConfig())` → `executeExplicitCapabilityTool({binding, tool: create<X>Tool(pipeline)})`.

**Pure (keep as is):**
- `init`
- `config *`: it can mostly shrink once there are no providers.
- `book update`, `book list`, `book delete`, `book backup`, `book restore`
- `chapter sync`, `chapter delete`
- `status`, `review` (display only), `analytics`, `export`
- `work *`
- `forecast show`, `forecast select`
- `translate init`, `translate export` (inferred, not verified)
- `update`, `studio`, `tui`

The **TUI** (`packages/cli/src/tui/`) is a chat front end and is redundant under Claude Code.

## 3. What does not need touching

These are pure logic with no LLM calls:

- `models/`: Zod schemas. Only the `LLMConfigSchema` and `modelOverrides` parts become obsolete.
- `state/`: manager, reducer, projections, bootstrap and rule-based validator.
- `retrieval/`: SQLite FTS5 via `node:sqlite`.
- `materials/`: PDF and file ingest.
- `references/`
- `notify/`
- `interactive-film/`: graph schema, store, validation, evaluator, path analysis and HTML/ink export. The exception is `node-image.ts`.
- `pipeline/` persistence and recovery: `chapter-persistence`, `chapter-projection-replay`, `chapter-state-recovery`, `chapter-truth-validation`, `persisted-governed-plan`, `short-package-selection` and `short-production-state`.
- `harness/` infrastructure: work-store, profile and capability registries, contracts, receipts, `context-compiler`, artifact validation and revisions, source-sets, episode-store and permissions.
- `translation/`: epub, export, text, source, run-store, project and types.
- `forecast/`: store, render, schema and context-builder.
- `play/`: `play-db*`, reducer, store and presentation.
- `utils/`, except `proxy-fetch`, `web-search` and the LLM config resolvers (`effective-llm-config`, `config-loader`, `llm-env`, `llm-endpoint-auth`).
- `interaction/`: session stores and transcript. It imports pi-agent-core message **types**, which is a light coupling.
- The tool-schema files: `agents/*-tool.ts`, `review-*.ts`, `story-interval.ts`, `story-schedule.ts`, `*-scope.ts` and `interactive-film/tool-schemas.ts`. **These are the contracts to keep.**
- Studio's pure routes: truth files, chapters, revisions, story graph and player, exports and analytics. Note that they share one 6.8k-line `server.ts` with the LLM routes.

## 4. Where the rework seam is

**Option A: inversion of control (recommended).** Each worker step today has the same shape:

```
prepareWorkerMessages (system prompt + skill guidance + task + compiled context)
  → model is forced to call submit_<x>(schema)
  → host validate()
  → persist via state/
```

Under Claude Code, that becomes three pieces:
1. `inkos step prepare <step> …`, a CLI command or MCP tool. It emits the same messages and the JSON schema, or writes them to a packet file.
2. **Claude Code** does the thinking, guided by a skill that carries the craft method from the existing SKILL.md.
3. `inkos step submit <step> <json>` runs the existing `validate()` and persistence. Validation errors are returned to Claude so it can retry, which mirrors the current tool-error retry loop.

The multi-turn supporting tools (`record_review_observation`, `record_state_correction`, `calculate_review_values` and others) become further `inkos` subcommands or MCP tools. Pipeline sequencing currently lives in `pipeline/runner.ts`. Under this option it moves into orchestration skills, for example `/inkos-write-chapter`: plan → compose → write → settle → audit.

An **MCP server** exposing the host tools is probably cleaner than many CLI subcommands, because schemas and validation errors round-trip natively. Both work, and this is the main architecture decision for the next step.

**Option B: transport swap.** Replace `chatCompletion` and the worker stream with a call to `claude -p` or the Agent SDK. It is the smallest diff, but it is still an external process per call, so it misses the goal. It is listed only for comparison.

## 5. Coupling and open questions

1. **Exact output formats.** Every submission must match its TypeBox schema and pass `validate()`. Examples: source quotes must resolve, length bounds, hook ids, and every review question answered. The test fixtures in `core/src/__tests__/tool-call-fixtures.ts`, and the fake OpenAI server in the flow tests, show the real payloads. That makes them good acceptance fixtures for the rework.
2. **Context budgets.** `prepareWorkerMessages` and `compileContext` size the context to `client._piModel.contextWindow`. A fixed Claude budget has to replace that.
3. **Token accounting.** `tokenUsage` on chapters and `utils/analytics.ts` would read zero, or be dropped.
4. **Evidence and tracing.** `recordExecutionEvidence` "model-call-*" events and `.inkos/harness.sqlite` episodes need a decision: keep them as step-level events or drop them. Tests may assert on them (not verified).
5. **Images** (covers, play illustrations, film nodes). Claude Code cannot generate images. Options:
   - (a) keep the external image API as the one allowed external call;
   - (b) produce only prompts and briefs;
   - (c) drop the feature.
   Vision *review* (`image-review.ts`, cover description) is fine, because Claude Code can read images.
6. **Main chat loop and gatekeeper workers** (`agent-session.ts`, `request-delivery.ts` and the others). Claude Code replaces them. Their capability tools (`agent-tools.ts`, `harness/tools/*`) are the inventory of what to expose.
7. **Studio.** It is worth keeping as a read/browse/export viewer, with its LLM routes removed or disabled. That means separating them out of `server.ts`. It is low priority.
8. **Daemon and `auto`** (scheduled unattended writing). This has no direct equivalent without an external call. Drop it, or replace it with scheduled Claude Code runs.
9. **Upstream.** The repo is a fork of `Narcooo/inkos`. Decide whether to keep merging upstream, which favours a thin adapter layer, or to diverge freely.

## 6. Size of the job (rough)

| Area | Effort |
|---|---|
| Host "prepare/submit" layer over the existing workers (about 80 call sites, but they share `BaseAgent`, so it is mostly generic) | Medium |
| Orchestration skills replacing `pipeline/runner.ts` sequencing (long-form first, then short fiction, translation, play, film) | Medium–large; can be done profile by profile |
| Port the 21 craft skills into `.claude/skills/` (adjust descriptions, swap internal agent and tool names for Claude Code steps) | Small |
| Delete the transport and providers, prune config, fix tests (about 17 test files touch the transport) | Small–medium |
| Studio clean-up | Optional |

**Suggested first slice:** long-form `write next` end to end. It covers planner → composer → writer → settler → continuity audit, and it exercises every pattern: **S**, **R**, supporting tools and state persistence.
