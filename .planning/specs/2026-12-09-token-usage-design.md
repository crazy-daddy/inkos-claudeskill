# Cut engine token usage per chapter — design

Status: APPROVED by the operator 2026-12-09 19:12 UTC (spec frozen at d4ad56c plus this status line). Next: harness:plan in a fresh session. Nothing is built until the operator approves this spec. Analysis it starts from: `.planning/analysis/2026-12-09-token-usage.md` (the operator's own measurement of chapters 2–11 of *The Architect's Ledger*).

## Goal (verbatim)

Original request (Operator, 2026-12-09 18:07 UTC):

> After the first 11 chapters: The quality is decent-good but the token usage is astronomical. I ran an analysis session on the agents files (attached) and would like to tackle them. They probably require a brainstorm first.

> The findings in code need verification - probably needs explore subagents to keep your context small :-)

Q: "What do you notice on your side … usage limits, or something else? Is there a target?" (2026-12-09 18:20 UTC):

> Why: between my projects the token limit gets tight. In addition I hate wastage (after all tokens equate to power draw and thus climate change etc).

> Regarding upstream: is it possible to decouple the changes a bit: one branch that might be sent upstream (changes that benefit everyone) and one that's just for me (the Claude -p side)

Q: "Does that match what you want: less real work per chapter, quality kept, in two branches?" (2026-12-09 18:22 UTC):

> The cache is also sth that's billed against my subscription - I believe it's roughly proportional to cost - so savings there are also benefitial, so especially the cheap changes (like TTL) should be taken

Q: "Go with A?" (2026-12-09 18:24 UTC):

> A

Q: round 1, Q1–Q8 (2026-12-09 18:28 UTC):

> I believe B is not even viable - shared cache between sessions is only  sth for the API.
> Agreed to your suggestions on the questions. You should have access to my folder

(Reply given: cross-session reuse does work on the subscription. The operator's own logs show a byte-identical projector rerun reading from cache. B is out because of its redesign cost.)

Q16–Q18 (when quality is judged; scope; what "might go upstream" means) (2026-12-09 19:08 UTC):

> Q18 - you should be able to branch from my master 21bc2d2a9cde9cdbb31a40b970cd96229d35cf71 (that's current upstream state) and work from there, no?
> Q16 - "quality" is very subjective, agreed. I'd judge it by merging the PRs and continuing the writing - if I see a markable drop in quality I'll report back. A true A/B test is moot - the results are too divergent
> Q17 - accept

## After the build

- A chapter costs clearly less: in a write plus one revise, the projector, validator, auditor and reviser prompts no longer carry expired facts, unchanged validator records, duplicate blocks or per-fact wrapper text. A re-projection after a revise, and the reconciliation retry, run as a lean correction pass instead of a full projection.
- On `claude -p`: cache writes go on the five-minute tier, and a worker stops once its final submit is accepted.
- The `inkos` skill gathers revision requests into one `inkos revise` per chapter.
- The engine changes sit on their own branch, made only of engine commits, so they could be offered upstream. The `claude -p` changes sit on a second branch on top of it.
- Still impossible: one cache shared across roles (approach B), and fewer roles per chapter. Prompt size still grows with the number of active facts and chapter summaries.

## Non-goals

- No change to which roles run, their order, or the models they use.
- No change to how facts are stored: expired facts stay in `current_state.json` with their `validUntilChapter`. Only what goes into prompts changes.
- No shared system prompt or tool set across roles (approach B).
- No offering anything upstream. That is the operator's decision after the build.
- No change to the HTTP providers' transport.
- **Failure even if every check passes:** chapters read worse, or the state drifts, for example a closed fact reappears as current or a revise that changes a fact is not reflected in state. The operator judges this on real chapters.

## Constraints

- Keep the fork mergeable with upstream Narcooo/inkos (standing rule). Engine changes go in the upstream-candidate branch and must not import anything from `llm/claude-code/` or `agent/claude-code-worker.ts`.
- The repository is **public**. The operator's book (`book-snapshot.tgz`) must not be committed. It lives in the project files at `/mnt/project-files/token-usage/book-snapshot.tgz`. Tests that need it read its path from `INKOS_TOKEN_FIXTURE` and are skipped when it is unset. The size gate must also run once with it set.
- Tests use the fake `claude` binary. The operator's OAuth login never goes into cloud sessions. Real runs are the operator's, on their machine.
- `pnpm check` (scripts/check.mjs) is the project check. Run it in a separate git worktree.
- Prompt building has no provider branch today (it splits at transport, `agent/worker-agent.ts:335`). The engine changes apply to every provider, so they must hold for HTTP providers too.

## Approaches

- **A, measured layers (picked by the operator):** trim the engine prompts and narrow re-projection (upstream branch), plus cheap `claude -p` settings and skill guidance (own branch). It touches 6–8 files and grows more valuable with chapter count.
- **B, shared cross-role cache:** one system prompt and tool set for every role. It has the largest saving on paper but needs a rewrite of every agent prompt, an end to the mid-run tool swap, the largest upstream divergence and a quality risk. Rejected.
- **C, settings only:** TTL, end on submit and skill guidance. It has no quality risk, but the expired-fact bloat keeps growing about 7K characters per chapter. Rejected.

## Design

### Analysis findings and where each is handled

The numbers are the analysis's items (`.planning/analysis/2026-12-09-token-usage.md`), checked against the code in this brainstorm.

| # | Finding | Code check | Handled by |
|---|---|---|---|
| 1 | Expired facts sent to every role | confirmed: `composer.ts:744`, `writer.ts:355` | E1 |
| 2 | Projector gets the state twice | confirmed: Selected Context plus baseline JSON | E1 (both shrink), E3 |
| 3 | Validator gets unchanged records | confirmed: `state-validator.ts:118-128` | E2 |
| 4 | Per-fact boilerplate | confirmed: `composer.ts:782`, renderer | E3 |
| minor | Doubled control block, whole `volume_map`, doubled `author_intent` | not yet; checked on the fixture at build | E4 |
| 5 | One-hour cache tier | confirmed: default is 1h on subscription, and the env var exists (spike) | C1 |
| 6 | Retries never hit the cache | confirmed by spike: one text block defeats prefix reuse | C3 (second reviser call); E5 makes retries lean instead |
| 7 | Roles can't share a cache | confirmed | dropped (approach B) |
| 8 | Every revise triggers a full rerun | partly: no engine loop; each `inkos revise` re-projects fully (`runner.ts:1071`), and there is one reconciliation retry | E5, C4 |
| 9 | Projector output is half of all output | confirmed: `settler-tool.ts:71`, `recorded-inputs.ts:17` | E6 |
| 10 | Extra request after the final submit | confirmed: `claude-code-worker.ts:248` | C2 |

Trace (2026-12-09): 3 of 13 sentences had no fit (23%), and 2 of 9 cases sit in single-case kinds. The operator chose "go on" at 18:45 UTC. The three findings are worked in below.

### Branches (operator: Q18, 19:08 UTC)
- `claude/token-usage-engine` is made from upstream state `21bc2d2a9cde9cdbb31a40b970cd96229d35cf71` and holds only engine commits (E1–E6), so it could be offered upstream as it is. Between 21bc2d2 and the fork's `origin/master` (5b2523c), the touched engine files differ by only 8 lines (`agent/worker-agent.ts`, `agents/composer.ts`, `pipeline/runner.ts`).
- Engine-branch tests can't use the fork's fake `claude` (`__tests__/fixtures/fake-claude.mjs`), which upstream lacks. They capture prompts with stub clients, in the style of the existing `__tests__/state-authority-recovery.test.ts`.
- `claude/token-usage-cc` is made from `origin/master` with the engine branch merged in. It holds the `claude -p` and skill commits.
- The PRs go to the fork's `master` in that order: the engine branch first (it merges in like an upstream update), then the cc branch.
- **Scope (operator: Q17):** accepted at its real size: about 13 engine files, 3 claude-code files, 2 skill copies, `agg.py` and the tests listed below.

### E1. Expired facts out of prompts (operator: Q1)
- New exported predicate `isActiveFact(fact: CurrentStateFact, chapter: number): boolean` in `state/state-projections.ts`. It replaces the three copies of the active test (`state-projections.ts:94`, `state-reducer.ts:155-157`, `state-validator.ts:121`).
- New pure function `promptFacts(facts: ReadonlyArray<CurrentStateFact>, chapter: number): Array<{ fact: CurrentStateFact; index: number }>` (`CurrentStateFact`: `models/runtime-state.ts:67`). `index` is the fact's position in the full stored list, and the result keeps stored order in `state/state-projections.ts`, next to the existing active filter at line 94. It keeps:
  - every fact where `isActiveFact` is true;
  - for each subject+predicate key with no active fact, only the expired fact with the highest `validUntilChapter`.
- Callers:
  - `selectCurrentStateEntries`, `agents/composer.ts:744`, builds its selector candidates from `promptFacts(snapshot.currentState.facts, plan.intent.chapter)` instead of all facts.
  - `settle`, `agents/writer.ts:355`, serialises `currentState` with `facts: promptFacts(...)` in the `## Settlement baseline` JSON.
  - Nothing else changes: the reducer (`state/state-reducer.ts`) still applies deltas to the full stored state.
- Measured on the operator's book after chapter 11: 63 active facts and 92 expired. 90 of the expired have an active fact with the same key, so 2 expired facts remain.
- **Candidate source ids:** `selectCurrentStateEntries` builds `runtime/current_state#<index+1>-…` from `promptFacts`' `index` instead of the `.map` index (`composer.ts:754-755`), so ids keep today's numbering.
- **Budget:** the complete-mode budget check (`composer.ts:302-306, 370-386`) sees fewer candidates and may switch a chapter from semantic to complete mode. That is today's rule applied to a smaller list, and is allowed. Its estimate drops the `reason` text for current-state entries, as E3 no longer renders it.
- **Both composer modes:** in complete mode every candidate is kept (`composer.ts:378-380`); in semantic mode the LLM selector picks from the candidates (`composer.ts:360, 767-780`). `promptFacts` only narrows what either mode sees; whether a kept closed-key fact reaches the writer is the selector's call in semantic mode, as it is today for every fact.

### E2. Validator gets changed records only (operator: Q2)
- In `validateProjection`, `agents/state-validator.ts:116`, targets keep their ids (`fact-<index>`, `hook-<index>`) but are split three ways:
  - **Changed or new targets:** `before` is missing or not deep-equal to `after`. They go in full, as today.
  - **Unchanged active facts:** they go in a new `unchangedActive` array of `{id, subject, predicate, object}`. The system prompt gets one added sentence: "unchangedActive lists current facts the projection did not change; a correction may target one of them by id when the chapter changes it."
  - **Unchanged expired facts and unchanged hooks:** dropped from the prompt.
- `record` (line 132) still accepts any id in the full `targets` list, so a correction to an unchanged fact still works.

### E3. Wrapper text (my call)
- For entries whose source starts `runtime/current_state#`, `renderNarrativeSelectedContext` (`utils/narrative-control.ts:39-58`) drops:
  - the `reason` line;
  - the `{"source":…,"protection":…}` line, keeping the source id once in the heading.
- The same renderer feeds the planner (`planner-prompts.ts:22`), the reviser (`reviser.ts:89`) and the auditor (`continuity.ts:46-50`, which numbers it as source `governed-context`). They all get the shorter text, and line numbers shift within a run only.
- `protection` is still carried on the entry object for the context compiler. The rendered text is the only change.
- The compiler reads `fragment.protection`, not the rendered text (`harness/context-compiler.ts:112-113`, `agents/semantic-context-compiler.ts:20`).

### E4. Duplicates (operator: Q4)
Each is verified on the fixture before it's cut. A duplicate that turns out not to be one is left as it is and noted.
- The chapter control instruction appears in both `## Chapter Control Inputs` and Context 1 of the projector prompt. Keep one.
- `story/outline/volume_map.md` is included whole. Include only the current volume's section, where the file has volume headings. Otherwise leave it.
- `author_intent.md` may be included twice in the writer prompt. If so, keep one.

### E5. Lean correction pass (operator: Q3)
A new function `settleCorrection` in a new file `agents/settler-correction.ts`, keeping `writer.ts` (664 lines) under the 800-line rule in CONTRIBUTING.md:58. `WriterAgent.settleCorrectionState(params)` is a thin public method that wraps it, with the same return type as `settleChapterState`. Its input is `settle`'s params plus `previous: RuntimeStateDelta` (this chapter's earlier projected delta) and `trigger: { kind: "revision"; changedPassages: string } | { kind: "validation"; feedback: string }`.
- **Prompt:**
  - the settler system prompt;
  - the chapter body;
  - the E1 baseline;
  - `## Previous projection of this chapter`, which lists the earlier delta's operations as pre-issued receipts;
  - then either `## Changed passages` (old and new text of each changed range) or `## Reconciliation observations`.
- **Left out:** Selected Context and the chapter control block.
- **Pre-issued receipts:** `createSettlementTools` (`agents/settler-tool.ts:60`) gains an optional `preissued: Changes` argument. Each call builds its own `RecordedInputs` (`settler-tool.ts:61`), so other tools' numbering is unaffected. It records each earlier operation in `RecordedInputs` before the model starts, so receipts 1..n are the earlier operations. The model keeps them by id in `submit_runtime_state_delta.changeIds`, drops wrong ones by leaving them out, and records only new ones. Output shrinks to the corrections.
- **Where it runs:**
  - **Revise path** (`pipeline/runner.ts:1071`): when the revised text differs from the stored text in changed ranges covering at most 30% of the chapter's characters (operator: Q10). The earlier delta is the difference between the snapshot at this chapter and at chapter−1, built with the existing snapshot loaders. On the fixture, `snapshots/11` has 20 facts with `validFromChapter` 11, and hooks go from 25 to 26. Rules for turning the snapshot difference into `previous`:
    - each fact with `validFromChapter` = chapter becomes an upsert;
    - each fact active at chapter−1 and closed at chapter−1 in this snapshot becomes an expire, unless an upsert of the same subject+predicate exists, which closes it anyway (`state-reducer.ts:179-182`);
    - each hook that differs from the baseline becomes a hook upsert, and each new hook a candidate (Q13).
    - Repeated revises of one chapter each diff against the stored state at that time. Larger rewrites, and the `rewrite`/`rework` modes, use today's full `settleChapterState`.
  - **Reconciliation retry** (`pipeline/chapter-state-recovery.ts:61`): always uses the correction pass, with `trigger.kind = "validation"` and `previous` set to the failed projection's delta.
- **Fallback (operator: Q11, Q12, 18:52 UTC):**
  - The validator checks the correction result in full, as today.
  - One full `settleChapterState` runs (with the reconciliation feedback when the trigger was validation) only when:
    - the correction result fails validation; or
    - the correction call fails with a structured-output error. These are the codes both worker paths share (`agent/worker-agent.ts:370-502`, `agent/claude-code-worker.ts:221-355`): `WORKER_SCHEMA_INVALID`, `WORKER_DOMAIN_INVALID`, `WORKER_RESULT_READBACK_REQUIRED`, `WORKER_FINAL_SUBMISSION_REQUIRED`, `WORKER_RESULT_MISSING` and `MODEL_OUTPUT_LIMIT`, plus the settler's domain codes `STATE_CHANGE_RECEIPT_UNKNOWN`, `STATE_FACT_ID_UNKNOWN` and `STATE_HOOK_ID_UNKNOWN`. HTTP providers therefore fall back the same way.
  - Every other error propagates unchanged: `CLAUDE_CODE_USAGE_LIMIT`, `CLAUDE_CODE_NOT_SUBSCRIPTION`, `AbortError`, `MODEL_STREAM_INACTIVITY` and any error not in that list. This follows CONTRIBUTING.md:59 (errors surface), and the catch carries a comment naming the codes it handles.
  - **Bound per reconciliation:** the first full projection, then one correction pass, then one full fallback, so at most three settles (today: two). If the fallback still fails validation, the result is `unresolved`, exactly as today (`chapter-state-recovery.ts:107-122`).
  - **Revise path:** one correction pass, then on failure one full settle followed by today's validation and single retry. The retry is itself the correction-pass sequence above, with no second correction pass, so at most four settles.
- **Hooks in pre-issued receipts (operator: Q13):**
  - Earlier operations on hooks that exist in the baseline are pre-issued as they are.
  - Hooks the earlier projection created (absent from the baseline, e.g. the fixture's hook 26) are pre-issued as `propose_new_hook` candidates `{type, expectedPayoff, notes}` taken from the hook record, never as upserts of an unknown id. This keeps `existingHook` (`settler-tool.ts:62-67`) and the hook arbiter (`utils/hook-arbiter.ts:34-46`) unchanged.
  - When `allowNewHooks` is false, they are not pre-issued.
- **Missing snapshot (operator: Q14):** if `snapshots/<chapter>` is missing or incomplete (the loader at `state/runtime-state-store.ts:81-107` throws), the revise path uses today's full `settleChapterState`.
- **Diff of changed ranges:** `ReviseOutput` (`agents/reviser.ts:252`) gains an optional `changedRanges` from the `editableRanges` already computed at `reviser.ts:222`. When missing, the runner uses the existing `changedSourceRegion(before, after, Infinity)` (`utils/source-text.ts:31`), which gives one contiguous region.
- **Plumbing:**
  - `SettlementRetryParams` (`pipeline/chapter-state-recovery.ts:16`) gains `failedDelta: RuntimeStateDelta`.
  - Its `writer` type, and the one at `chapter-truth-validation.ts:18`, widen to `Pick<WriterAgent, "settleChapterState" | "settleCorrectionState">`.
  - All three callers of `reconcileChapterStateAfterReview` pass the failed output's `runtimeStateDelta`: write at `chapter-truth-validation.ts:76`, revise at `runner.ts:1097`, and replay/resync at `runner.ts:1624`. Replay gets the correction pass too.
  - Runner growth goes into small helpers in `pipeline/chapter-state-recovery.ts`, not inline in `runner.ts`.

### E6. Smaller projector output (operator: Q9 yes; receipts my call)
- **Expire by id (operator: Q9).**
  - In the `## Settlement baseline` JSON (`agents/writer.ts:355`), each fact is serialised as `{ id: "f<index+1>", ...fact }` from `promptFacts`' `index`, so ids are stable under E1's filtering. `settle` passes the same `promptFacts` result to `createSettlementTools` as `baselineFacts`.
  - `expire_chapter_fact` (`agents/settler-tool.ts:71`) takes `{factId: string}` instead of `StateFactSelectorToolSchema`. `createSettlementTools` gains a `baselineFacts` argument to map the id to the stored `{subject, predicate, object}`. It then pushes that selector into `changes.factOps.expire`, exactly as today, so `RuntimeStateDelta` and the reducer don't change.
  - An unknown id is refused with code `STATE_FACT_ID_UNKNOWN`, like `existingHook` does for hooks.
- **No redundant expire (my call, from the code):** the reducer already closes the active fact with the same subject+predicate when a new value is recorded (`state/state-reducer.ts:179-182`). The `expire_chapter_fact` description and the settler system prompt (`agents/settler-prompts.ts`) say so: "Recording a new value for the same subject and predicate closes the old one; expire only facts that end with no replacement."
- **Receipts (my call):** the tool receipt at `agent/recorded-inputs.ts:17` returns `{changeId, operation, label}`, where label is subject/predicate, fact id or hookId, instead of echoing the full input. Every caller of `RecordedInputs.tool` gets this. Each tool passes its label function, and the default is the operation name only.

### C1. Five-minute cache tier (operator: Q5, and the operator's cache-billing note)
- `childEnv` (`llm/claude-code/spawn.ts:122`; also used by `checkSubscriptionLogin` at :269, which is harmless) sets `CLAUDE_CODE_PROMPT_CACHE_TTL=5m` unless the parent env already sets `CLAUDE_CODE_PROMPT_CACHE_TTL`, `FORCE_PROMPT_CACHING_5M` or `ENABLE_PROMPT_CACHING_1H`.
- Needs Claude Code ≥ v2.1.242 ([docs](https://code.claude.com/docs/en/prompt-caching.md#choose-the-ttl-yourself)). The operator has 2.1.340, and the spike confirmed 5-minute billing.

### C2. End on submit (operator: Q5)
- When the final tool is accepted, the worker ends the child process after the tool result is sent, so `claude` makes no closing request. This happens at the `hasSubmitted = true` branch (`agent/claude-code-worker.ts:238`), via the run's existing kill hook (line 429).
- The run's usage is the sum of the `assistant` usage per message id (`ClaudeStreamState.snapshot`, `spawn.ts:229-231`; the map at `spawn.ts:206` keeps one entry per `message.id`, so repeated lines don't double-count), because a killed run emits no `result` line. `rawUsage` today comes only from the result event (`spawn.ts:216-217, 235`) and feeds `attempt.observeUsage` (`claude-code-worker.ts:500`). A run ended after submit builds `rawUsage` from the summed assistant usage, including the `cache_creation` tier breakdown, so the trajectory keeps cache-tier data.
- A kill after submit is not an error, and the ledger records the step as done.

### C3. Cache layout (operator: Q6; spike done 2026-12-09)

**Spike** (operator's machine, Claude Code 2.1.340, haiku, about 48.6k-token stable text; results copied to `.planning/spikes/cache-layout/RESULTS.md`):

| Test | Second run's cache read | Result |
|---|---|---|
| Stable text as `--system-prompt-file` | read 47.8k | hit |
| Stable text at the start of the same user text block | none | miss |
| Tail appended inside the same block | none | miss |
| Tail sent as a separate content block | read 48.0k, wrote 678 | hit |
| `CLAUDE_CODE_PROMPT_CACHE_TTL=5m` | writes billed as `ephemeral_5m`, reads still hit | works |
| Default (no TTL setting) | writes always on `ephemeral_1h` | — |

**Change (claude-code branch only):**
- `toClaudePrompt` (`llm/claude-code/messages.ts:23`) renders each non-system message as its own text block instead of joining them into one. The second reviser call (`reviser.ts:228`, the first prompt plus one appended user message) then reads the first call's prompt from cache.
- The continue sentence stays appended to the last block.
- The system prompt goes through `--system-prompt-file`, written into the run's existing scratch dir beside the MCP config (`spawn.ts:441-452`, removed at close), instead of `--system-prompt` (`spawn.ts:111`). This keeps long system prompts off the Windows command line. Byte-identical system prompts were cached in the spike.
- `assertPromptFits` (`agent/claude-code-worker.ts:392-401`) counts every text block, not only the first.
- `assertShellSafeArgs` (`spawn.ts:133-141`) stays as it is (operator: Q15). With the system prompt in a file, nothing multi-line is left on the command line, so it refuses fewer runs.
- **Not done:** sharing a cache between the full projection and the lean correction pass. Claude Code places one breakpoint at the end of the last block, so a shared leading block is only reused if it ends a request. Moving the chapter body and baseline into the system prompt for that would change the engine's prompt shape for every provider, and the lean pass is already small.

### C4. Skill guidance (operator: Q7)
`.claude/skills/inkos/SKILL.md` and the CLI's copy of the skill asset (kept in sync, see commit f0e9822) gain two rules:
- gather every change the user wants for a chapter into one `inkos revise` call, with the instruction text;
- after a revise, report the audit notes and ask before another revise for minor notes.

## Goal gate

Fixture: `/mnt/project-files/token-usage/book-snapshot.tgz`, the operator's book after chapter 11. "Today" means the branch's own base (21bc2d2 for engine parts, 5b2523c for claude-code parts) on the same fixture.

1. **Prompt sizes (exists today: the prompt builders plus the fake `claude` binary capturing the prompt):**
   - **Given** the fixture with chapter 11 as the chapter being settled, and the baseline at chapter 10.
   - **When** the projector, validator, writer and auditor prompts for chapter 11 are built.
   - **Then:**

     | Role | Prompt characters, at most |
     |---|---|
     | projector | 60% of today's |
     | validator | 40% of today's |
     | writer | 80% of today's |
     | auditor | 80% of today's |
     | reviser (both calls) | 80% of today's |
     | planner | reported, no limit |

   - **Planted violation:** revert `promptFacts` to return all facts. The projector part fails.
   - **E4:** each duplicate E4 removes occurs exactly once in its prompt. A duplicate E4 kept as "not one" is listed in the build report with what was found.
   - **Evidence:** with `INKOS_TOKEN_FIXTURE` set, the builder runs gates 1–3 and pastes each role's before/after character counts into the build report. Skipped runs don't count. The fixture is in this project's files, which every cloud session of the project can read.
2. **No stale facts (exists today):**
   - **Inputs:** the chapter-10 baseline (`snapshots/10`) has 135 facts: 58 active and 77 expired. Of the expired, 75 share a key with an active fact and 2 are on closed keys.
   - **Matching:** a fact is identified by subject + predicate + `validFromChapter`, read from the baseline JSON objects and the candidates' excerpt fields, not by free-text search.
   - **Projector baseline JSON and the composer's current-state candidate list** (the selector's input, captured by a test selector):
     - none of the 75 appears;
     - the 2 closed-key facts do appear (Tessaly / core-side bank query, and Scavenger crew / dawn plan (per Wren), both `validUntilChapter` 9).
   - **Writer prompt:** none of the 75 appears.
   - **Validator prompt,** on the proposed chapter-11 state:
     - none of the 77 facts already expired in the chapter-10 baseline appears;
     - facts closed by chapter 11 itself are changed targets (`validUntilChapter` null → 10) and do appear, as E2 intends.
   - **Planted violation:** drop the closed-key rule. The "do appear" check fails.
3. **Lean pass (built here: `settleCorrection`):**
   - **Given** a revise of chapter 11 that changes one paragraph.
   - **When** state is settled.
   - **Then:**
     - the projector prompt has no Selected Context and is at most 35% of the full projection prompt;
     - when the fake validator rejects the lean result, one full projection runs.
   - **Also:**
     - a typical one-paragraph revise reports its settle count (expected: 1 when the lean pass validates) and total projector prompt characters, against today's (1 full settle);
     - when the lean call fails with `WORKER_SCHEMA_INVALID`, one full projection runs; with `CLAUDE_CODE_USAGE_LIMIT`, the error propagates and no further settle runs;
     - state correctness: when the fake model keeps every pre-issued receipt and adds none, the resulting state equals the stored chapter state, so every earlier expire still closes its fact. When it records one changed fact, only that fact differs.
   - **Planted violation:** always call `settleChapterState`. The size check fails.
4. **`claude -p` settings (exists today: `childEnv` in `llm/claude-code/spawn.ts:122`, exported for the test, and the fake `claude` at `__tests__/fixtures/fake-claude.mjs`):**
   - The child env has `CLAUDE_CODE_PROMPT_CACHE_TTL=5m`, unless the parent env sets it. One case per override: with `CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, `FORCE_PROMPT_CACHING_5M=1` or `ENABLE_PROMPT_CACHING_1H=1` in the parent, the child env doesn't get the 5m value from InkOS.
   - After an accepted final submit, the fake `claude` is ended before a second request, and the step is recorded as done. Its usage equals the per-message-id sum of the fake's assistant usage.
   - The two skill copies (`.claude/skills/inkos/SKILL.md`, `packages/cli/assets/skills/inkos/SKILL.md`) are byte-identical, and both carry the two C4 rules.
6. **Engine branch stays engine-only (exists today: git):** `git diff --name-only 21bc2d2...claude/token-usage-engine` lists no path under `packages/core/src/llm/claude-code/`, `packages/core/src/agent/claude-code-worker.ts`, `.claude/skills/` or `packages/cli/assets/skills/`. No engine file it touched imports from those paths. Planted violation: put the C1 commit on the engine branch.
5. **Operator's real run (manual, on their machine, after both PRs merge; operator: Q16):**
   - Chapter 12 written plus one revise costs at most 60% of chapter 11 (write plus one revise: 3/3/2/2 projector/validator/auditor/reviser sessions in the analysis), measured by `agg.py`. The new tier weights are applied to both chapters.
   - It also reports unweighted tokens processed per chapter (uncached input + cache write + output) for both chapters. Target: at most 70% of chapter 11's.
   - Cache tiers and reads per role are listed, and so are runs that made a request after their submit (expected: none).
   - `agg.py` currently weights every cache write at 2×. The build updates the project-files copy (`/mnt/project-files/token-usage/analysis-scripts/agg.py`) to weight writes by tier from `usage.cache_creation`: 5-minute at 1.25× and one-hour at 2×.
   - Quality: the operator keeps writing after the merge and reports any marked drop. No A/B comparison, because runs diverge too much to compare (operator: Q16).

## Tests whose expectations change

The builder updates these. The behaviour change is intended, and none may be skipped.
- `__tests__/state-authority-recovery.test.ts:43-53, 65-69` and `__tests__/longform-harness.flow.test.ts:324`: mocks gain `settleCorrectionState`, and the retry now calls it. `state-authority-recovery.test.ts:47` reads `unchangedActive` for unchanged facts.
- `__tests__/claude-code-messages.test.ts:16-31` and `__tests__/claude-code.flow.test.ts:80-98`: one block per message; the continue sentence sits in the last block.
- `__tests__/claude-code-spawn.test.ts:44-48`, `claude-code-text.flow.test.ts:60` and `claude-code-worker.flow.test.ts:67, 336, 372`: read the system prompt from `--system-prompt-file`. The fake `claude` reads the file.
- `__tests__/claude-code-worker.flow.test.ts:134-140`: no second submit after the kill. The `WORKER_RESULT_ALREADY_FINALIZED` branch (`claude-code-worker.ts:267-269`) stays as a guard.
- `claude-code-worker.flow.test.ts:86, 437` and `packages/cli/src/__tests__/claude-code.flow.test.ts:326-333, 392-406`: usage pinned from the fake's `result` line. Runs ended after submit report the summed assistant usage.

## Build step 0

None.

## Build step 1

- **Demonstration:** E1 on the fixture. Print the projector baseline size today and after `promptFacts`.
- **Kinds of case for E5:**
  - revise with small changed ranges (the commonest);
  - revise with a large rewrite (falls through to the full projection);
  - reconciliation retry after write.
- **Second demonstration:** the smallest reconciliation retry.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| The engine branch merges into the fork's `master` without conflicts | the merge into the cc branch conflicts | resolve in the cc branch's merge commit, keeping the engine branch upstream-shaped, and note it |
| Assistant `message.usage` lines carry the `cache_creation` tier breakdown | the trajectory's rawUsage for a killed run has no tier object | record totals only for killed runs and note it; the ledger is unaffected |
| The lean pass usually validates | the operator's run shows fallbacks on more than half of lean passes | report it; the spec's bounds still hold, and the operator decides on a follow-up |
| `editableRanges` match the real text difference | `changedSourceRegion` on the same texts covers more than the ranges | use the larger of the two for the 30% rule |
| The semantic selector behaves the same with fewer candidates | gate 2's writer check fails in semantic mode | stop |
| Five minutes beats one hour for this workflow (analysis: one cross-session cache hit in 144 sessions) | the operator's run shows many cache misses on reruns 5–60 minutes apart | report it; the operator can set `CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, which C1 respects |
