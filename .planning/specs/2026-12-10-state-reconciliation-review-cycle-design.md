# State reconciliation and review-cycle fixes: design

_Status: **APPROVED** by the operator 2026-12-10 06:19 UTC ("approved"). Gate wording frozen. Next: harness:plan for wave 1 only; waves 2–3 are planned after the operator's chapter 18–22 measurement._

Research input: `.planning/research/2026-12-09-book-run-findings/` (state reconciliation draft spec and review-cycle handoff). Builds on the token-usage branches `claude/token-usage-engine` (a32b40c) and `claude/token-usage-cc` (6866266).

## Goal (verbatim)

Original request (operator, 2026-12-10 04:58 UTC):

> The test cannot happen because of the issues described in claude/project-thread-ci9cjr   -    so while I dislike mixing changes, I think it's needed... create a brainstorm thread with those two research specs as input and the knowledge over the two branches and their function

Asked "what would tell you this worked? Just the chapter 12+ run getting through, or also fewer review rounds and lower cost?" (operator, 2026-12-10 05:05 UTC):

> Ideally first a lean "unblock", so the cost savings of the other spec can be estimated. 
> Afterwards a more thorough "rework" with the findings in here to help further the savings and enable --effort to finetune individual roles. 
> So ideally a >2 wave spec with a clean stop after a lean unblock happened

Asked "for the comparison, run 18+ on the baseline's all-Opus setup, or keep the new mix?" (operator, 2026-12-10 05:21 UTC):

> I guess best run them on all opus again first - 2 chapters is too small a comparison-set

Asked Q9 "what blocks" (operator, 2026-12-10 05:21 UTC), answered with the latest block, paraphrased here because the book is private: chapter 17 was refused because chapter 16's records were never applied; the final check rejected the whole projection over two new details (a distance in a hook's note off by a few strides; the order of two clothing items in a record); neither earlier complaint came back; "Each attempt regenerates all the records, and any one slip rejects the lot."

## After the build

**After wave 1 (clean stop).** The operator can run `inkos write next`, `auto`, `--count`, `revise` and `write sync` on their book past any chapter whose records the validator keeps disputing. The chapter's records are applied anyway; each disputed record is flagged with the chapter, the record, the validator's reason and the cited lines. `inkos review <book>` and `inkos status --chapters` show the flags; the operator fixes the records by hand (an accepted one-off) and clears them with `inkos review <book> --resolve <n>`. The one chapter already blocked (16) is cleared by one `inkos write sync`, which the block error now names exactly. Token use per call is unchanged, so the operator's all-Opus chapters 18+ measure the token-usage branches' savings against chapters 1–14.

**After waves 2–3.** Only blocking corrections (Q9 line) trigger a repair; notes are saved and passed to the next settlement. A repair amends the rejected projection by record identity, and its validation reads only what it touched. The settler sweeps facts the chapter touches. `write sync --brief` reaches the settler. Re-reviews after a revise carry the earlier findings and look at the changed region; findings follow written criteria. Each role can have its own model and effort.

**Still impossible.** No automatic sync or unattended runs. The validator never writes canon. Flagged records are not fixed by the engine in wave 1: the operator fixes them by hand or re-syncs.

## Non-goals

- Wave 1 changes no prompt, no tool schema seen by a model, and no number of model calls per chapter on the paths it touches (it changes what happens after a chapter's last call). The one intended rise: a sync replay or a `--count`/`auto` run that today stops at an unresolved chapter now goes on to the remaining chapters, each with today's calls.
- No change to what a fact or hook is, or to the storage format of state files. New fields are optional.
- No loosening of "the prose is the evidence".
- No automatic sync on `write next`; no daemon.
- The validator does not propose replacement records (Q12, "for now").
- No restructuring of runner.ts beyond the lines named here.
- A revise of an older chapter does not rewrite live state (today's rule); it still waits for `write sync`.
- Legacy markdown-mode validation is not changed.

**Failure even if every check passes:** wave 1 shifts token use per chapter (muddies the measurement); a flag cannot be traced to one exact record; a chapter still blocks `write next` after one `write sync`; the operator's book text, names or plot appear in a commit, fixture or PR.

## Constraints

- Upstream-mergeable (claude-code spec rule): new behaviour in new files, small local edits to existing ones.
- Branches: engine work on `claude/token-usage-engine` (based on upstream Narcooo/inkos 21bc2d2, upstream-worthy only); cc work on `claude/token-usage-cc`, which receives the engine branch by merge, never cherry-pick. Master (5b2523c) gets both at the end.
- Checks: engine = `pnpm build && pnpm typecheck && pnpm test && pnpm test:flows` (upstream has no `pnpm check`); cc = `pnpm check`. Fixture gates need `INKOS_TOKEN_FIXTURE` and proxy vars unset.
- No test needs a real `claude` login; tests use stub agents / the fake `claude` binary.
- Repo is public: no book content anywhere. Fixture: `/mnt/project-files/token-usage/book-snapshot.tgz` (book after chapter 11), outside the repo.
- Existing coverage to keep green (except `longform-harness.flow.test.ts:~317-363`, whose "validator error → not applied" expectation changes by design, Design 1): `state-authority-recovery.test.ts`, `chapter-state-recovery.test.ts`, `longform-harness.flow.test.ts`, `projection-replay.flow.test.ts`, token-usage gate parts 1–3.

## Approaches

Shared by all: wave 1 is a lean unblock that changes token usage as little as possible, so the token-usage branches' savings can be measured on the operator's chapter 12+ run; clean stop after wave 1. Wave 2 = state rework (severity, identity-keyed corrections, stale-fact sweep, `sync --brief`). Wave 3 = review cycle, `--effort`, override keys, output caps. The approaches differ in what wave 1 does when the lean correction and the full retry both fail (today: records discarded, chapter marked `pendingStateProjection`, `write next` refuses).

- **A. Apply and flag.** Apply the last validated projection; save the validator's open corrections with the chapter as flagged records; warn with the chapter number and the sync command. No extra model calls, no prompt changes. Suspect records enter canon, flagged.
- **B. Apply all but the disputed records.** Cleaner canon, but needs record identity that only wave 2 provides (corrections name `fact-N` positions).
- **C. Message only.** Keep the block; better message and non-zero exit. The run still stops, and `sync` repeats the same flow.

**Operator picked A** (2026-12-10 05:07 UTC): "A - when the suspect canon facts are cleanly flagged it should be possible to rewrite them "by hand" to get everything clean again. While I want to avoid "hand edits" outside the engine, here it's an acceptable one-off"

Branch placement: wave 1 and wave 2 are engine fixes on `claude/token-usage-engine`, merged into `claude/token-usage-cc` (merge, never cherry-pick). Wave 3: `--effort`, claude-code output caps and skill text are cc-only; the rest is engine.

## Design

### Wave 1: lean unblock (engine branch)

Operator answers (2026-12-10 05:12–05:16 UTC):

- **W1-Q1 (yes):** every path that today ends with the chapter's records discarded (new chapter save, revise, `write sync`) applies the last validated projection instead and flags the validator's open corrections. A validator error (`unavailableStateValidation`) also applies the projection, with the whole chapter flagged "not validated". Usage limits and aborts still surface and stop the run.
- **W1-Q2:** flags are stored with the chapter, record identity resolved at save time from the exact target list the validator saw (subject, predicate, validFromChapter for facts; hookId for hooks); a correction about a missing record is a chapter-level note. Operator asked whether a similar command exists: it does (`inkos review [book]` shows persisted chapter observations; `inkos status --chapters` too). Flags are observations, so both commands show them (Design 2, 6).
- **W1-Q3 (yes):** exit code 0 after a flagged save; warning on stderr; flags in `--json` output.
- **W1-Q4 (yes):** the "still needs state reconciliation" error names the chapter and the exact `inkos write sync <book> <n>` command; one sync then clears the block (flagged if needed).
- **W1-Q5 (yes):** one override key for the state validator on all three paths, matching the other override keys' naming, listed by `inkos config show-models`.
- **W1-Q6 (yes):** clean stop: wave 1 ends when its gate is green and both branches are merged; the operator then runs further chapters (chapter 16 is saved with its records pending; chapter 17 was refused) and compares with `agg.py`; wave 2 planning waits for those numbers.
- **W1-Q7 (yes):** `inkos review <book> --resolve <chapter>` removes that chapter's state-flag observations; a clean re-sync also clears them.
- **W1-Q8 (operator):** "12-14 was same as 1-11, 15+16 got tweaked models (fable for review, sonnet for reviser)". So no chapter has run on the token-usage branches yet; the measurement after wave 1 is the first. Chapters 15+ used a different model mix, so the comparison must hold the model config fixed or name the difference.

How it is carried out (my calls unless marked):

1. **Apply instead of discard.** In `pipeline/chapter-truth-validation.ts`, the two calls to `preserveCanonicalRuntimeState` (validator error on the first validation, line ~61; unresolved retry, line ~98) are replaced by a new `applyFlaggedProjection(output, validation, language)` in a new file `pipeline/state-flags.ts`. It returns the output unchanged (`runtimeStateApplied: true`, the proposed `runtimeStateSnapshot`) plus `stateFlags: Observation[]`. The output applied is always the last one produced, flagged from its own validation: after an unresolved reconciliation, the full retry's output (or the lean correction's, when its validation errored and recovery returned it, `chapter-state-recovery.ts:~94`); after a validator error, the output whose validation errored, flagged `state-validation-unavailable`. The signature is `applyFlaggedProjection(output: WriteChapterOutput, validation: ValidationResult, language)`; an errored validation arrives as today's `unavailableStateValidation(error)` result, whose existing observation (code `state-validation-unavailable`, `chapter-state-recovery.ts:~207`) is the chapter-level "not validated" flag; no new code. `runner.ts:~1080` (revise of the **latest** chapter) does the same instead of `preserveCanonicalRuntimeState`. A revise of an older chapter keeps today's behaviour (`runner.ts:~1139-1180`: live state is not rewound, the chapter is marked pending with `STATE_PROJECTION_SOURCE_CHANGED`); its disputed records are still saved as flags on that chapter, and the next `write sync` applies them. Validator errors on the first validation of a revise (`validateRevision`, `chapter-state-recovery.ts:~390`, no catch today) and of a sync replay (`runner.ts:~1582`) are caught there too, unless they are stop errors (1a), and the output whose validation errored is applied with `state-validation-unavailable`. On the lean revise path the catch sits in `leanRevisionSettle`, which then applies the lean output flagged and does **not** fall through to `fullRevisionSettle` (no extra calls). In the sync replay (`runner.ts:~1588`), `recovery.kind !== "reconciled"` no longer throws: it applies `recovery.output` and returns its flags. Channel: the `project` callback of `replayChapterProjections` (`chapter-projection-replay.ts:~55`) may return `RuntimeStateProjection & { stateFlags?: Observation[] }`; the replay collects them per chapter, and when it rebuilds the index (`~90-97`) it first drops the old state-flag codes for each replayed chapter (Design 6), then appends that chapter's new flags. The merge lives in a helper `mergeStateFlags(meta, flags)` in `state-flags.ts`, so `replayChapterProjections` grows by a call only.
1b. **Size rule.** `runner.ts` is past CONTRIBUTING's 800-line limit already; wave 1 adds only dispatch lines to it (calls into `state-flags.ts`), as the 2026-12-08 plan required. `preserveCanonicalRuntimeState` has no other caller; its behaviour is asserted indirectly by `longform-harness.flow.test.ts:~317-363` (validator throws → `stateApplied: false`), whose expectation changes by design to applied with one `state-validation-unavailable` flag. It stays in place (smaller upstream diff) but no pipeline path calls it.
1a. **Which errors stop (new behaviour).** Today every validator error on the write path is caught (`chapter-truth-validation.ts:57`, `chapter-state-recovery.ts` `validateRetry`) and the chapter is saved pending, usage limits and aborts included; only the revise and sync paths' first validation rethrow. Wave 1 adds `isStateValidationStopError(error: unknown): boolean` in `state-flags.ts`: an abort (the existing `isAbortLike` test, `agent/agent-session.ts:~800`, exported for this) or a code in the exported `STATE_VALIDATION_STOP_CODES` set rethrows on every path (a separate set from `CORRECTION_FALLBACK_CODES`, which decides lean-vs-full fallback, not stop-vs-apply); every other validator error applies and flags `state-validation-unavailable`. The runner also calls its existing `throwIfOperationAborted()` (`runner.ts:265`, throws the signal's reason when the operation signal is aborted) before persisting a flagged save, so an abort that surfaced as another error still stops. On the engine branch the set holds no provider codes; the cc branch adds `CLAUDE_CODE_USAGE_LIMIT` to it (a one-line cc edit). This makes the operator's Q1 answer ("usage limits and aborts still surface") true; today a usage limit during validation silently saves a pending chapter, which may account for some of the profiled blocks.
2. **Flags.** `stateFlagsFrom(validation, proposed: RuntimeStateSnapshot)` in `state-flags.ts` turns each validator correction observation (code `state-reconciliation:<targetId>`) into an observation with code `STATE_RECORD_DISPUTED`, `category: "execution"`, `assessment: "issue"`, no `targetHash`, `scope` = the record identity resolved from `proposed` (`fact-N` → `proposed.currentState.facts[N]` → `subject / predicate / from chapter validFromChapter`; `hook-N` → `proposed.hooks.hooks[N].hookId`), `summary` = the validator's reason, `sourceRefs` = the cited lines as today. `missing-state-fact` / `missing-hook` targets and the "unresolved" observation become `STATE_RECORD_DISPUTED` with `scope: "chapter"`. A validator error keeps today's single `state-validation-unavailable` observation as its flag. `state-projection-review` observations (not corrections) stay as they are. Because flags are `execution` observations with no `targetHash`, the two places that feed chapter observations into later prompts skip them: review prior findings (`runner.ts:~873-877`) and revise input (`runner.ts:~969`), so no flag text reaches a later model call. `artifact-methods.ts:~75` reports a chapter with any `issue` as `needs_revision`, exactly as it does today for the raw `state-reconciliation:*` observations the flags replace.
2a. **Which output is applied (my call).** The last one produced, not the least-disputed: the validator's corrections on different attempts name different lists, so their counts are not comparable, and the last attempt is the one the reconciliation feedback shaped.
3. **Saved with the chapter.** The flags replace every raw state observation the save would have appended (`state-reconciliation:*`, the `state-validation` "unresolved" observation, `runner.ts:~1096-1100` and `~1486-1488`; `state-projection-review` stays) — i.e. the raw `state-reconciliation:*` observations (each correction's first `sourceRef` is already `projection:<targetId>` with the target record as JSON, `state-validator.ts:~173`; the identity is taken from the same list: `projectionTargets` in `state-validator.ts` is exported and `stateFlagsFrom` calls it rather than re-indexing) in the chapter index entry's `observations` (runner.ts:~1485 already appends the validation's observations; the revise path at ~1139 and the sync replay write the index too). `pendingStateProjection` is no longer set by these paths, so `firstPendingChapterProjection` finds no gap.
4. **Warnings and exit code.** `write next`, `write rewrite`, `auto`, `revise` and `write sync` print to stderr after a flagged save: `Chapter <n>: <k> story record(s) disputed by the validator; records applied. See: inkos review <book> · clear after fixing: inkos review <book> --resolve <n>`. Exit code 0. `--json` output carries `stateFlags` per chapter. Channel: the pipeline result type (`ChapterPipelineResult`, runner.ts:~148) gains optional `stateFlags: Observation[]`; the write tool copies it into each chapter entry next to `pendingStateProjection` (`harness/tools/longform-production.ts:~239-246`); the revise and resync tools do the same in their results; `packages/cli/src/commands/write.ts` (next, sync), `revise.ts` and `auto.ts` read it from `action.data` and print the warning. For `write sync` the result's chapter entries carry the flags collected by the replay (today its `review.observations` is always `[]`, runner.ts:~1602).
5. **Block error.** `STATE_PROJECTION_GAP` message at `writeNextChapter` (`runner.ts:~1359`) and the revise guard (`runner.ts:~1006`, "The revision depends on a chapter with unreconciled state.") becomes `Chapter <gap> was saved without its story records. Run: inkos write sync <book> <gap>` (the error's `recovery` object stays for agent callers). The reducer and replay-checkpoint throw sites (`state-reducer.ts:~39`, `chapter-projection-replay.ts:~77`) keep their messages. Chapters already saved with `pendingStateProjection` (operator's chapter 16) keep blocking until one sync, which now applies and flags.
6. **Resolve.** `inkos review <book> --resolve <n>` (packages/cli/src/commands/review.ts) removes observations with code `STATE_RECORD_DISPUTED` or `state-validation-unavailable` from chapter n's index entry, keeps all others, prints how many were removed (`--json`: `{"chapter": n, "removed": k}`, per CONTRIBUTING's CLI rule). The listing of `inkos review` (which today prints only `code: summary`) also prints an observation's `scope` when it has one. A sync that validates clean also removes them: `replayChapterProjections`' observation filter (`chapter-projection-replay.ts:~93`) also drops `STATE_RECORD_DISPUTED` and `state-validation-unavailable` for the replayed chapters.
7. **One validator key.** `runner.ts:1070` uses `"state-validator"` like lines 1455 and 1566 (kebab-case like `fanfic-canon-importer`). `KNOWN_AGENTS` in `packages/cli/src/commands/config.ts:163` gains `"state-validator"`, so `inkos config set-model state-validator …` is accepted and `show-models` lists it (its default list is built from the same array, `config.ts:~289`).

### Wave 2: state rework (engine branch; planned only after the operator's measurement)

- **Severity (Q9, yes, illustrated by the chapter 16 block).** `record_state_correction` gains optional `severity: "blocking" | "note"` (default `blocking` for back-compat). The validator prompt states the line: blocking = a wrong number in a resource ledger; wrong ownership or location of something the plot depends on; a wrong statement of what a character knows; a wrong hook status. Everything else (e.g. a distance off by a few strides in a note, the order of two clothing items) is a note. `consistent` = no blocking correction (`state-validator.ts:~196`). Notes are saved as chapter observations under the existing non-correcting code `state-projection-review` (`state-validator.ts:~193`) and given to the next chapter's settlement as known loose ends. The same line defines "issue" in wave 3's review criteria.
- **Fallback stays A (Q10, OK).** When the repair still has blocking corrections, apply and flag as in wave 1.
- **Identity-keyed corrections (Q13, yes).** Correction targets carry the record identity (subject, predicate, validFromChapter; hookId); positional ids remain only as display ids within one validation.
- **Scoped re-validation (Q13, yes).** After a repair, the validator reads only records the repair touched (changed, added, expired) plus each original correction for a settled/not-settled answer. Records it already passed are not re-opened.
- **Stale-fact sweep (Q11, yes).** The host lists active facts whose subject appears in the chapter text; the settler prompt and `state-projection.md` ask to keep, expire or replace each before submitting. No forced per-fact answer.
- **`write sync --brief` reaches the settler (Q13, yes).** `_resyncChapterArtifactsLocked` passes the brief into the settle input as operator guidance.

### Wave 3: review cycle and model tuning

- **Re-review (Q14, yes; engine).** After a revise, the re-review gets the previous review's `issue` findings as `requiredChecks` (`agents/continuity.ts:~78`) and its `observation` findings as "already seen, not blocking". New findings are limited to the changed region plus anything that depends on it; whole-chapter scope only when the caller asks (`continuity.ts:~85`). The original chapter memo stays the contract; the revise brief is passed separately.
- **Finding criteria (Q14, yes; engine).** Review tool description and the review skill define `issue` (contradicts an established fact, the chapter's own text, a book rule or the memo, and a reader would notice) vs `observation`; optional `repairScope` (Q20, below); only `issue` triggers revision; passed checks collapse to one summary line.
- **Effort (Q15, yes; cc).** Separate from `llm.thinkingBudget`, which the claude-code client sets to 0 (`llm/claude-code/client.ts:~38`) because `claude -p` has no budget flag. Optional `effort` on `AgentLLMOverrideSchema` (`models/project.ts:~80`) and the base `llm` config, threaded through `resolveOverride` (`runner.ts:~387`) to `claudeArgs` in `llm/claude-code/spawn.ts` as `--effort <level>`; ignored with a warning on HTTP providers. `AgentLLMOverrideSchema` is strict with `model` required; `model` becomes optional when `effort` is set, and its readers (`runner.ts:~397, ~407, ~433`, `config show-models` at `config.ts:~282`) fall back to the base model. First task: check on the operator's machine that `--effort` takes effect under `-p --setting-sources ""`: one fixed prompt run at `--effort low` and `--effort high`, compared on the output tokens in the usage line; it takes effect when high is at least 1.5× low. If not, the effort part is dropped (operator agreed). Every override key accepts `effort`: `writer`, `settler`, `auditor`, `reviser`, `reviser-selection`, `state-validator`, `planner`, `architect`, `radar`, `chapter-analyzer`.
- **Override keys (Q15, yes; engine).** `settler` key for settlement and correction calls, falling back to `writer`; `reviser-selection` key for `submit_chapter_edit_ranges`, falling back to `reviser`. Both listed by `show-models`.
- **Output caps (Q15, yes; cc).** On the claude-code provider only, raise the auditor cap (`continuity.ts:~96`, today `min(4096, …)`) and the validator caps (`state-validator.ts`, 8192) to 16384; planner stays at 32768.
- **Small items (Q16, yes to all).** Spot-fix ranges include every line that states or depends on the changed fact (`reviser.ts:~205`, engine); skip `story/current_focus.md` while it equals the shipped template (engine); a count-and-story-clock line in the long-writing skill (engine); revise-brief guidance in the bundled `inkos` skill (cc).

## Goal gate

### Wave 1 (frozen at approval)

Trace settled 2026-12-10: 8 of 34 design sentences had no mechanism (over the 1-in-5 "too early" line); worked in under the recommended option "go on, cut two kinds" (older-chapter revise keeps today's behaviour; legacy mode out); the operator chose it 05:36 UTC.

Parts 1–5 and 8 run through what exists today: `PipelineRunner.writeNextChapter` / `reviseDraft` / `write sync` on a small synthetic book with stub agents, in a new flow test modelled on `projection-replay.flow.test.ts` (which already saves a pending chapter and asserts the GAP throw). No existing test drives `writeNextChapter` through a stubbed reconciliation sequence, so this harness is the first gate code written. Part 6 runs through the CLI command `inkos review`, whose `--resolve` option is built here. Part 7 runs on the cc branch through `claude-code.flow.test.ts` (fake `claude`), the only CLI harness that runs `write next` and captures stderr; the engine branch has none.

1. **Unresolved new chapter is applied and flagged.** Given a book at chapter 3 and stub agents where the first settle, the lean correction and the full retry each propose a different `fact-0` (distinct subjects), and each validation returns one correction on `fact-0` of its proposed list, when `writeNextChapter` saves chapter 4, then: the chapter index entry for 4 has no `pendingStateProjection`; the runtime manifest's `lastAppliedChapter` is 4; the entry has exactly one `STATE_RECORD_DISPUTED` observation whose `scope` names the subject, predicate and `validFromChapter` of `fact-0` in the full retry's proposed snapshot, with the validator's reason and cited lines; the run's result carries `stateFlags` of length 1. Planted violation: today's code (sets `pendingStateProjection`, `lastAppliedChapter` 3).
2. **The next chapter starts.** Continuing part 1, `writeNextChapter` for chapter 5 does not throw `STATE_PROJECTION_GAP` and saves chapter 5, and no message sent to any role for chapter 5 contains the text `STATE_RECORD_DISPUTED` or the flag's reason. A `--count 2` run (the runner's multi-chapter loop) from chapter 3 saves chapters 4 and 5 with chapter 4 flagged. Planted: today throws.
3. **Validator error.** Given the validator throws a `WORKER_SCHEMA_INVALID` error on the first validation, chapter 4 is applied (`lastAppliedChapter` 4) with one `state-validation-unavailable` observation. An abort during validation throws on the write path; on cc, a `CLAUDE_CODE_USAGE_LIMIT` error from the validator throws. Planted: today both are caught and the chapter is saved pending.
4. **Revise and sync.** (a) A revise of chapter 4 whose lean and full settles both stay unresolved applies the revised projection and flags it. (b) A book whose chapter 4 entry is in today's on-disk shape for a discarded projection (`pendingStateProjection` plus the raw `state-reconciliation:*` and `state-validation` observations today's code writes): `writeNextChapter` throws with message containing `Chapter 4` and `inkos write sync <book> 4`; then `write sync` with validations that stay unresolved applies chapter 4 with flags, the old raw observations are gone, the new flags survive the review that sync runs afterwards (Q17), and `writeNextChapter` then saves chapter 5. Planted: today's sync throws "could not be reconciled".
5. **No token change.** In part 1's scenario the stub records every message sent to the settler and validator. Before the build, the test captures today's messages for that scenario as golden text (synthetic book, no operator content) and asserts the wave 1 run sends byte-identical messages, 6 calls (first settle, validation, lean correction, validation, full settle, validation). Token-usage gate parts 1–3 on the fixture keep their character counts unchanged. Planted: adding any text to a settler or validator prompt breaks the golden comparison.
6. **Resolve (built here).** Given chapter 4 has one `STATE_RECORD_DISPUTED`, one `state-validation-unavailable` and one auditor observation, `inkos review <book> --resolve 4` exits 0, prints `2`, and leaves only the auditor observation; `inkos review <book>` before it lists both state flags with the record's scope. Planted: `--resolve` removing all observations fails it.
7. **CLI warning.** (cc branch.) The fake-claude flow tests for `write next` and `write sync` with a flagged save each print on stderr a line containing `Chapter 4`, `disputed` and `inkos review` and exit 0; `write next --json` carries `stateFlags` of length 1 for chapter 4. Planted: today stderr has no such line (stdout already has `Chapter 4: <title>`, so the assertion is on stderr and `disputed`).
8. **One validator key.** With `modelOverrides["state-validator"] = {model: "x"}`, the validator on the write, sync and revise paths is created with model `x`. Planted: revise path uses `stateValidator`.

### Wave 2 (wording frozen; code written when wave 2 is planned)

1. Given a first validation with a blocking correction on record A, the repair fixes A, and the second validation raises only a note on record B: the chapter is applied with no `STATE_RECORD_DISPUTED`, one `state-projection-review` observation naming B, and B's note appears in chapter n+1's settle prompt. Planted: severity ignored → repair loop.
2. Given a projection whose only correction is a note, no repair call is made (settle calls = 1). Planted: notes treated as blocking.
3. A correction keyed to a record's identity still resolves after the proposed list is reordered. Planted: positional ids.
4. After a repair that changed one record, the second validation's prompt contains that record and the original corrections, and none of the records the first validation passed unchanged.
5. The settler prompt for a chapter whose text names a subject with 3 active facts lists those 3 facts with the keep/expire/replace instruction; it lists no fact whose subject the chapter does not name.
6. `inkos write sync <book> <n> --brief "X"`: the settler prompt contains `X`.
7. After a repair of one record, every record the first validation did not correct is byte-identical in the applied snapshot.

### Wave 3 (wording frozen; code written when wave 3 is planned)

1. After a revise, the re-review's prompt carries the previous `issue` findings as required checks and the `observation` findings as already seen, carries the original memo goal (not the revise brief), and has no whole-chapter instruction unless the caller asked. Planted: today's hash filter (no prior findings).
2. Planted knock-on case: a revise that fixes finding F but contradicts a line outside the changed region that depends on F; the re-review receives that dependent line in its scope.
3. The review tool schema accepts `repairScope`; its description contains the issue/observation criteria; only `issue` findings start a revise; `inkos revise` with no `--mode` on a chapter whose open issues are all `local` runs spot-fix, and rework when one is `structural`; `pnpm check`'s semantic audit passes with the `repairScope` entry removed.
4. With `modelOverrides.auditor = {effort: "high"}` on claude-code, the fake `claude` receives `--effort high` for the auditor and no `--effort` for the writer; on an HTTP project the same config warns and sends nothing extra. (Dropped with the effort part if the first task finds `--effort` ineffective.)
5. With `modelOverrides.settler = {model: "s"}` the settle and correction calls use `s`, the writer does not; without it they use the writer's. Same for `reviser-selection`.
6. On claude-code the auditor and validator calls carry `maxTokens` 16384; on HTTP they are unchanged.
7. Small items: a template-equal `current_focus.md` is absent from context; the spot-fix instruction contains the dependent-lines sentence; the long-writing skill and bundled skill contain the new sections.

**Acceptance on the real book (operator, not a test).** After wave 1: see "Measurement" below. After waves 2–3: fewer than 1 in 5 projections with a blocking correction, notes counted separately (baseline 24 of 49 corrected); the validator labels slips like the two in the operator's chapter 16 example as notes; reviews per chapter below 2.5 and revision rounds below 1.4; settler + validator + reviewer tokens per chapter below the wave 1 run's (fresh baseline from that run).

## Measurement (after wave 1; operator, 06:12 UTC)

- **Q22 (yes):** compare per role, per call (one settle, one validation, one write, one review, …) between chapters 1–14 and the wave 1 window; syncs, retries and re-disputes are reported separately. Operator: "while the sync/retry/redispute are probably the largest lever overall the individual tweaks SHOULD show up on that split. The chapter size is relatively fixed in inkos, so that shouldn't add much fluctuation. There will likely be a slight "upward trend" by growing book-context as chapters progress. But that's for the analysis to try and work out then"
- **Q23 (ok):** before the run, `inkos config show-models` shows Opus for every role including `state-validator`; sync chapter 16 and write 17 first, both outside the window; window = at least 5 chapters (18–22); flagged records are fixed by hand only after the window.

## Research coverage

| Research finding | Where |
| --- | --- |
| State 1: repair instead of restart | engine branch (lean correction pass, done); wave 2: identity keys, scoped re-validation |
| State 2: severity | wave 2 (Q9, Q21) |
| State 3: stale-fact sweep | half done on engine (prompt line); wave 2 sweep (Q11) |
| State 4: tell the operator; `sync --brief` | wave 1 (Q3, Q4); `--brief` wave 2 (Q13) |
| State 5: no full re-projection after a local edit | engine branch (lean revise ≤30%, done) |
| State 6: one validator key | wave 1 (Q5, Q19) |
| State 7: smaller validator input | engine branch (done) |
| State B: when the repair fails | wave 1 apply-and-flag (A), kept in wave 2 (Q10) |
| State C/D/E | C prompt-only (Q11); D exit 0 (Q3); E no (Q12) |
| Review 1: carry prior findings, scope, memo | wave 3 (Q14) |
| Review 2: issue criteria, repairScope, passed-check summary | wave 3 (Q14, Q20) |
| Review 3: per-agent effort | wave 3 (Q15) |
| Review 4: settler and range-selection keys | wave 3 (Q15) |
| Review 5: output caps | wave 3, claude-code only (Q15) |
| Review 6: spot-fix reach, focus template, count/clock line, revise-brief skill text | wave 3 (Q16) |

## Build step 0

None.

## Build step 1

Demonstration: wave 1 gate part 1 (new chapter save, retry unresolved, one fact correction). Kinds of case for wave 1, with counts from the profiled run where known (9 unresolved saves across 6 chapters, split unknown): (a) new chapter, reconciliation unresolved — commonest, the demonstration; (b) validator error on the first validation (write, revise, sync) or on a retry's validation — count unknown; (c) revise path unresolved — count unknown; (d) sync replay unresolved — at least 1 (operator's chapter 16); Legacy markdown-mode validation is out of scope: all three paths pass both snapshots, so it is unreachable (`state-validator.ts:~66`). Revise of an older chapter keeps today's behaviour (Design 1). Second demonstration: (d), the smallest sync of one pending chapter (gate part 4b), since it is the path the operator needs first.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Applying a rejected projection breaks no invariant checked later (its snapshot was already built by the reducer inside the settle, `writer.ts:~346`, so the reducer's own checks passed) | a later chapter's settle fails on a flagged record | stop |
| The operator's book has chapter 16 saved with `pendingStateProjection` (from the operator's report, not checked against `chapters/index.json`) | the block error after wave 1 names another chapter | follow the error's chapter; no behaviour change |
| A revise without `--mode` has a default the host can replace (`DEFAULT_REVISE_MODE`, `runner.ts:~923`) | callers always pass a mode | the CLI's `revise` command picks the mode from the open issues before calling; no behaviour change |
| A record flagged in chapter n is not disputed again in each later chapter | the same record identity is flagged in two consecutive chapters of the operator's run | the measurement reports those chapters' retries separately; no behaviour change |
| `--effort` is honoured under `-p --setting-sources ""` | wave 3's first check shows no change in thinking/effort | drop the effort part (operator agreed) |

Boundary walk settled 2026-12-10. Operator's answers (06:00–06:02 UTC):

- **Q17 (yes):** reviews keep state flags. `reviewChapter` (`runner.ts:~900-909`, also reached by `review_chapter` and Studio's review route) replaces only the review's own observations and keeps `STATE_RECORD_DISPUTED` / `state-validation-unavailable` entries, via a helper `keepStateFlags(previous, next)` in `state-flags.ts`. Without this, `write sync`'s follow-up review would erase the flags the replay just wrote.
- **Q18 (yes):** `inkos review <book> --resolve <n>` takes the book lock (`acquireBookLock`, `state/manager.ts:~129`; fails with a "book busy" message while a write holds it) and registers its index write plus any changed state files of that chapter through `syncWorkSourceArtifacts` (`harness/source-sync.ts:~69`), so hand edits do not raise `ARTIFACT_REVISION_CONFLICT` on the next run. `--resolve` is the operator's "done fixing" step.
- **Q19 (yes, "mainly important for upstream"):** `resolveOverride` reads `state-validator` and falls back to a stored `stateValidator` key.
- **Q20 (operator):** "that feels like "working around the audit", no? I feel we have a clear reason to "break" that audit, so better to kill that audit check then to work around it". Background: upstream removed `repairScope` in 6f56074 (2026-08-30, "unify action results and review observations") when the old review-issue shape became the generic observation; no design reason was recorded, and `review-matrix.md:32` still asks for repair scope. Decision: wave 3 adds optional `repairScope: "local" | "structural" | "unknown"` to the review tool schema and the observation, and removes the `["repairScope", …]` entry from `scripts/audit-semantic-patterns.mjs` (with the baseline unchanged), stating the reason in the commit and any upstream PR. My call, so the field is not "unused" again: it has a reader — `inkos revise` without `--mode` picks spot-fix when every open `issue` is `local` and rework when any is `structural`; `inkos review` prints it; the bundled skill's revise-brief guidance uses it.
- **Q21 (yes, keep):** severity on `record_state_correction` stays despite the audit's "unused host-owned observation severity" entries: it is a model-submitted field on the correction tool, not on observations, and it is read (it decides `consistent`). The audit tokens do not match; the reason goes in the commit.

Checked and true (facts-check, 2026-12-10): an unresolved retry's output carries the proposed snapshot with `runtimeStateApplied: true` and saves like a reconciled one (`writer.ts:346-350, 667-673`); `fact-N` indexes the proposed facts (`projectionTargets`); hand edits survive `write next` (only `write sync` replays, from the target chapter through the latest); upstream 21bc2d2 has the same three call sites.
