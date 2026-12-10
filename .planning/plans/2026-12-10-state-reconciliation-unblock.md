# State reconciliation unblock implementation plan

**Spec:** `.planning/specs/2026-12-10-state-reconciliation-review-cycle-design.md` (the builder reads both). This plan covers the spec's **wave 1 (lean unblock) only**; the spec's waves 2–3 get their own plan after the operator's chapter 18–22 measurement.
**Approach:** When the state validator still disputes a chapter's records after the lean correction and the full retry, apply the last projection anyway and save each disputed record as a `STATE_RECORD_DISPUTED` observation on the chapter, so `write next` is never blocked. All new logic lives in a new `packages/core/src/pipeline/state-flags.ts`; existing files get call sites only. No prompt, tool schema or model call changes.

Naming: "spec wave 1" is the spec's unblock. This plan builds it in two **build waves**: build wave 1 (gate + Build step 1, Tasks 1–5, built; now in the record `2026-12-10-state-reconciliation-unblock.record.md`) and build wave 2 (Tasks 6–12, below, the last).


## For the operator

### Wave 2 built (2026-12-10), the last build wave

- **Works now:** on the cc branch, `write next`, `--count`, `auto`, `revise` and `write sync` no longer stop at a chapter whose records the validator keeps disputing: the records are applied, each disputed one is flagged, and stderr prints `Chapter <n>: <k> story record(s) disputed by the validator; records applied. See: inkos review <book> · clear after fixing: inkos review <book> --resolve <n>` (exit 0; `--json` carries `stateFlags`). `inkos review <book>` lists flags with the record (subject / predicate / from chapter). `inkos review <book> --resolve <n>` clears them after your hand fix and accepts your edits to the story files. A chapter still saved "pending" makes `write next` say exactly which `inkos write sync <book> <n>` to run. A usage limit or an abort during any state check now stops the run instead of saving the chapter. One model key, `state-validator`, covers every validator call (`inkos config set-model state-validator …`; the old `stateValidator` key still works).
- **Goal gate:** 8 of 8 parts green on both branches, no marker left. Part 6 checks "prints `2`" as the line `Chapter 4: removed 2 state flag(s).`. One gap: part 5's fixture test (runs only with the fixture set) is red on the cc branch, as it already was before this wave, see Decide 1.
- **Decide:**
  1. Part 5's fixture check on cc compares against counts recorded on the engine branch; cc's planner prompt is shorter (your planner-brief dedup), 114060 instead of 153609 chars, both before and after this wave. Recommended: record cc's own counts in a cc-only file, so the fixture check means "unchanged by this wave" on both branches. Or: leave it and run the cc fixture check knowing planner differs.
  2. A disputed revise of an **older** chapter (not the latest) also prints the "records applied" warning, though live state is not touched until `write sync`. Recommended: for that case print "Run: inkos write sync <book> <n>" instead (small CLI wording change, next round). Or: keep the current text.
- **Approve:** nothing.
- **Confirm:**
  - `write sync` results name the flagged chapters in a list `flaggedChapters` (present only when one is flagged), because one sync can replay several chapters. Planned as always present; made optional to leave an existing replay test untouched.
  - A test-stub fix: the gate's fake reviewer cited the chapter under the wrong source name, so the "flags survive sync's review" check could never have passed. Fixed in the stub; no assertion changed.
- **Blocked:** nothing.
- **Review:** ready after one re-review. No code problem; two record gaps (now written in the plan) and four small CLI notes (one fixed, the rest under Open). The review checked 4 unnamed mechanisms; 1 (the test-stub fix) it found that the build had not listed.
- **Next:** measure chapters 18–22 on the cc branch (all-Opus); merge the usage-line fix branch into cc first if you want it in the run. Spec waves 2–3 get planned after the measurement, after answering Decide.

## Rulings

- 2026-12-10 08:41 UTC, operator: "yes to your recs" (build wave 2, Decide 1 and 2). Done: cc keeps its own part 5 fixture counts in `fixtures/state-flags-fixture-chars.cc.json` (planner 114060; cc 21562d3, `pnpm check` green with the fixture); an older chapter's flagged revise prints `… saved as flags, not applied yet. Run: inkos write sync <book> <n>` (engine 4947526, merged into cc 215e05f).

- 2026-12-10 07:29 UTC, operator (build wave 1, Decide 1): "Yes, keep the text check". Part 1's cited-lines check compares the stored text of cited line 1; the wave is no longer held (wave 1 done).
- 2026-12-10 06:33 UTC, operator: plan (build wave 1, Tasks 1-5, and the `stateFlagsFrom` language deviation) "approved." Build wave 1 may start.

## Goal gate

Status after build wave 1: parts 1, 2, 5 green; 3, 4, 7, 8 (revise) marked and red in their zones; 6 not yet written. Build wave 2 graduates 3 (Task 6; cc claim Task 12), 4a (Task 7), 4b (Task 8), 6 (Task 9), 8 (Task 10), 7 (Task 12). Line numbers below are as written at build wave 1; `runner.ts:1069` is now `:1072`, `:1454` `:1457`, `:1565` `:1567`.

Spec wave 1, frozen at approval. Every gate test uses the vitest helpers in `packages/core/src/__tests__/helpers/gate.ts` (`gateAssertions`, `gateTest`, `markedGateTest`, `GateRed`): `markedGateTest` is the marker, `gateTest` an unmarked or graduated test. Each zone holds one `expect(...)` on a plain object built in setup. A setup that runs an action expected to throw today catches the error into a value (`{ error: code-or-message | null }`), so "today throws" is red inside the zone, never a setup failure.

Engine gate file: `packages/core/src/__tests__/state-flags-gate.flow.test.ts` (Tasks 1–3). cc gate: `packages/core/src/__tests__/state-flags-cc-gate.flow.test.ts` and a new `describe` in `packages/cli/src/__tests__/claude-code.flow.test.ts` (Task 4).

### Part 1: Unresolved new chapter is applied and flagged

- Spec wording: "Given a book at chapter 3 and stub agents where the first settle, the lean correction and the full retry each propose a different `fact-0` (distinct subjects), and each validation returns one correction on `fact-0` of its proposed list, when `writeNextChapter` saves chapter 4, then: the chapter index entry for 4 has no `pendingStateProjection`; the runtime manifest's `lastAppliedChapter` is 4; the entry has exactly one `STATE_RECORD_DISPUTED` observation whose `scope` names the subject, predicate and `validFromChapter` of `fact-0` in the full retry's proposed snapshot, with the validator's reason and cited lines; the run's result carries `stateFlags` of length 1."
- Runs through: exists today (`PipelineRunner.writeNextChapter` on the Task 1 harness). Written by Task 1.
- Test: four marked gate tests `part1: …` (assertions in Task 1).
- Fails today with (Task 1; graduated by Task 5):
  - `part1: no pendingStateProjection`: `expected { pending: { …(4) } } to deeply equal { pending: null }`
  - `part1: lastAppliedChapter is 4`: `expected { lastApplied: 3 } to deeply equal { lastApplied: 4 }`
  - `part1: one flag names the full retry's fact-0`: `expected [] to deeply equal [ { …(3) } ]`
  - `part1: result carries stateFlags`: `expected { flags: +0 } to deeply equal { flags: 1 }`
- Planted violation: today's code (sets `pendingStateProjection`, `lastAppliedChapter` 3).
- Differs from the spec wording: no.

### Part 2: The next chapter starts

- Spec wording: "Continuing part 1, `writeNextChapter` for chapter 5 does not throw `STATE_PROJECTION_GAP` and saves chapter 5, and no message sent to any role for chapter 5 contains the text `STATE_RECORD_DISPUTED` or the flag's reason. A `--count 2` run (the runner's multi-chapter loop) from chapter 3 saves chapters 4 and 5 with chapter 4 flagged."
- Runs through: exists today (`writeNextChapter`, `writeChapters`). Written by Task 1.
- Test: three marked gate tests `part2: …`.
- Fails today with (Task 1; graduated by Task 5):
  - `part2: chapter 5 is saved`: `expected { error: 'STATE_PROJECTION_GAP', …(1) } to deeply equal { error: null, saved: true }`
  - `part2: no flag text reaches chapter 5's calls`: `expected { sent: false, leaking: +0 } to deeply equal { sent: true, leaking: +0 }`
  - `part2: a count-2 run saves 4 and 5, 4 flagged`: `expected { saved: [ 1, 2, 3, 4 ], flagged4: +0 } to deeply equal { saved: [ 1, 2, 3, 4, 5 ], …(1) }`
- Planted violation: today throws `STATE_PROJECTION_GAP`.
- Differs from the spec wording: no.

### Part 3: Validator error

- Spec wording: "Given the validator throws a `WORKER_SCHEMA_INVALID` error on the first validation, chapter 4 is applied (`lastAppliedChapter` 4) with one `state-validation-unavailable` observation. An abort during validation throws on the write path; on cc, a `CLAUDE_CODE_USAGE_LIMIT` error from the validator throws."
- Runs through: exists today. Engine claims written by Task 2; the cc claim by Task 4.
- Test: `part3: schema error applies with one unavailable flag`, `part3: abort during validation throws` (engine); `part3 cc: usage limit from the validator throws` (cc).
- Fails today with (Tasks 2 and 4):
  - `part3: schema error applies with one unavailable flag`: `expected { lastApplied: 3, unavailable: 1 } to deeply equal { lastApplied: 4, unavailable: 1 }`
  - `part3: abort during validation throws`: `expected { rejected: false } to deeply equal { rejected: true }`
  - `part3 cc: usage limit from the validator throws`: `expected { code: null } to deeply equal { code: 'CLAUDE_CODE_USAGE_LIMIT' }`
- Planted violation: today both are caught and the chapter is saved pending.
- Differs from the spec wording: no.

### Part 4: Revise and sync

- Spec wording: "(a) A revise of chapter 4 whose lean and full settles both stay unresolved applies the revised projection and flags it. (b) A book whose chapter 4 entry is in today's on-disk shape for a discarded projection (`pendingStateProjection` plus the raw `state-reconciliation:*` and `state-validation` observations today's code writes): `writeNextChapter` throws with message containing `Chapter 4` and `inkos write sync <book> 4`; then `write sync` with validations that stay unresolved applies chapter 4 with flags, the old raw observations are gone, the new flags survive the review that sync runs afterwards (Q17), and `writeNextChapter` then saves chapter 5."
- Runs through: exists today (`reviseDraft`, `resyncChapterStateAndAudit`, which is what `inkos write sync` calls). Written by Task 3.
- Test: two `part4a: …` and five `part4b: …` marked gate tests.
- Fails today with (Task 3):
  - `part4a: the revised projection is applied`: `expected { Object (error, pending, ...) } to deeply equal { error: null, pending: null, …(1) }`
  - `part4a: the revise is flagged`: `expected [] to deeply equal [ 'rope / state / from chapter 4' ]`
  - `part4b: the block names the chapter and the sync command`: `expected { chapter: false, command: false } to deeply equal { chapter: true, command: true }`
  - `part4b: sync applies chapter 4 with flags`: `expected { …(3) } to deeply equal { error: null, lastApplied: 4, …(1) }`
  - `part4b: the old raw observations are gone`: `expected [ 'state-reconciliation:fact-0', …(1) ] to deeply equal []`
  - `part4b: flags survive sync's review`: `expected { flagged: false, reviewed: false } to deeply equal { flagged: true, reviewed: true }`
  - `part4b: chapter 5 is saved after the sync`: `expected { error: 'STATE_PROJECTION_GAP', …(1) } to deeply equal { error: null, saved: true }`
- Planted violation: today's sync throws "could not be reconciled".
- Differs from the spec wording: no.

### Part 5: No token change

- Spec wording: "In part 1's scenario the stub records every message sent to the settler and validator. Before the build, the test captures today's messages for that scenario as golden text (synthetic book, no operator content) and asserts the wave 1 run sends byte-identical messages, 6 calls (first settle, validation, lean correction, validation, full settle, validation). Token-usage gate parts 1–3 on the fixture keep their character counts unchanged."
- Runs through: exists today. Written by Task 1.
- Test: `part5: settler and validator messages match the golden` and `part5: six settle and validation calls` (unmarked: they hold today); `part5: fixture prompt chars unchanged` (unmarked, runs only with `INKOS_TOKEN_FIXTURE`, like the token-usage gates).
- Fails today with: holds today (recorded by Task 1; golden 36 messages over 6 calls, fixture chars projector 165990, validator 77551, writer 138599, auditor 174642, reviser 126335 + 139546, planner 153609). Both message tests and the fixture test went red on each planted word (settler, validator).
- Planted violation: append one word to the settler's system prompt (`agents/settler-prompts.ts`) or the validator's (`agents/state-validator.ts:175`); the golden test and the fixture test go red.
- Differs from the spec wording: no.

### Part 6: Resolve (built here)

- Spec wording: "Given chapter 4 has one `STATE_RECORD_DISPUTED`, one `state-validation-unavailable` and one auditor observation, `inkos review <book> --resolve 4` exits 0, prints `2`, and leaves only the auditor observation; `inkos review <book>` before it lists both state flags with the record's scope. Planted: `--resolve` removing all observations fails it."
- Runs through: built here: `inkos review --resolve`, written test-first by Task 9 (`packages/cli/src/__tests__/state-flags-resolve-gate.flow.test.ts`, three tests).
- Fails today with (Task 9):
  - `part6: --resolve exits 0 and prints 2`: `expected { code: 1, printed: false } to deeply equal { code: +0, printed: true }`
  - `part6: only the auditor observation is left`: `expected [ 'STATE_RECORD_DISPUTED', …(2) ] to deeply equal [ 'continuity' ]`
  - `part6: the listing shows both flags with the record's scope`: `expected { disputed: false, unavailable: true } to deeply equal { disputed: true, unavailable: true }`
- Planted violation: `--resolve` removing every observation of the chapter.
- Differs from the spec wording: "prints `2`" is checked as the plain output line `Chapter 4: removed 2 state flag(s).`

### Part 7: CLI warning (cc branch)

- Spec wording: "The fake-claude flow tests for `write next` and `write sync` with a flagged save each print on stderr a line containing `Chapter 4`, `disputed` and `inkos review` and exit 0; `write next --json` carries `stateFlags` of length 1 for chapter 4."
- Runs through: exists today on `claude/token-usage-cc` (`claude-code.flow.test.ts` drives the built CLI with the fake `claude`). Written by Task 4.
- Test: `part7: write next warns on stderr`, `part7: write sync warns on stderr`, `part7: write next --json carries stateFlags`.
- Fails today with (Task 4):
  - `part7: write next warns on stderr`: `expected { code: +0, warned: false } to deeply equal { code: +0, warned: true }`
  - `part7: write sync warns on stderr`: `expected { code: 1, warned: false } to deeply equal { code: +0, warned: true }`
  - `part7: write next --json carries stateFlags`: `expected { flags: +0 } to deeply equal { flags: 1 }`
- Planted violation: today stderr has no such line (stdout already has `Chapter 4: <title>`, so the assertion is on stderr and `disputed`).
- Differs from the spec wording: no.

### Part 8: One validator key

- Spec wording: "With `modelOverrides["state-validator"] = {model: "x"}`, the validator on the write, sync and revise paths is created with model `x`. Planted: revise path uses `stateValidator`."
- Runs through: exists today. Written by Task 2.
- Test: `part8: write path`, `part8: sync path` (hold today, unmarked), `part8: revise path` (marked).
- Fails today with (Task 2): `part8: revise path`: `expected [ 'fixture' ] to deeply equal [ 'validator-x' ]`. `part8: write path` and `part8: sync path` hold today; each goes red on its planted `"stateValidator"` key.
- Planted violation: `runner.ts:1069` uses `"stateValidator"` (today's revise path); for the two unmarked tests, change `runner.ts:1454` / `:1565` to `"stateValidator"` and see each go red.
- Differs from the spec wording: no.

## Global constraints

- Engine work on `claude/token-usage-engine` (based on upstream Narcooo/inkos 21bc2d2, upstream-worthy only). cc work on `claude/token-usage-cc`, which receives the engine branch **by merge, never cherry-pick**. Nothing goes to master in this plan.
- Upstream-mergeable: new behaviour in new files, small local edits to existing ones. `runner.ts` (2228 lines, past CONTRIBUTING's 800) gets dispatch lines only.
- Checks: engine = `pnpm build && pnpm typecheck && pnpm test && pnpm test:flows`; cc = `pnpm check`. Unset `HTTP_PROXY`, `HTTPS_PROXY`, `http_proxy`, `https_proxy` (the stubs listen on 127.0.0.1). Fixture gates need `INKOS_TOKEN_FIXTURE=/mnt/project-files/token-usage/book-snapshot.tgz`.
- No prompt, no model-visible tool schema and no number of model calls per chapter changes in spec wave 1.
- No test needs a real `claude` login. Tests use the HTTP model stub (engine) or the fake `claude` (cc).
- The repo is public: no book content in any commit, fixture, golden file or message. Golden files hold only the synthetic book of Task 1.
- Commits: conventional `<type>(<scope>): <description>` (CONTRIBUTING.md), one logical change each.
- Keep green: `state-authority-recovery.test.ts`, `chapter-state-recovery.test.ts`, `longform-harness.flow.test.ts` (its `317-364` "validator error → not applied" test changes in Task 6, by design), `projection-replay.flow.test.ts`, token-usage gate parts 1–3.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Applying a rejected projection breaks no invariant checked later (its snapshot was already built by the reducer inside the settle, `writer.ts:~346`) | a later chapter's settle fails on a flagged record | stop. Held in build wave 1: part 2 saves chapter 5 after a flagged chapter 4. |
| The operator's book has chapter 16 saved with `pendingStateProjection` | the block error after spec wave 1 names another chapter | follow the error's chapter; no behaviour change. Operator fixed chapter 16 by hand and ran 17 clean (2026-12-10), so the row no longer bites. |
| A record flagged in chapter n is not disputed again in each later chapter | the same record identity is flagged in two consecutive chapters of the operator's run | the measurement reports those chapters' retries separately; no behaviour change |
| (Task 1) `writeNextChapter` on the synthetic book makes model calls only for the chapter memo, draft, settle, review and validation | the stub receives a request offering none of the five submit tools | the stub answers it from `OTHER_ANSWERS` and the test lists it; no gate change. Fired on revise only (`submit_chapter_length_bounds`, plus the reviser's own tools). |
| (new, Task 9) A test process holding a book's `.write.lock` makes the CLI's `acquireBookLock` fail with `BOOK_BUSY` (the lock file names a live pid) | the lock test's CLI run exits 0 | write the lock test's setup with a child process that holds the lock; no behaviour change |

Rows "`DEFAULT_REVISE_MODE` exists" and "`--effort` is honoured" belong to spec wave 3.

## Review focus

1. An abort or a stop code on the **second or third** validation of a reconciliation (`validateRetry`): the run throws and nothing of chapter 4 is saved (Task 6 tests).
2. A validator error on the lean revise validation: the lean output is applied, flagged `state-validation-unavailable`, and no full settle runs (Task 7 test).
3. A disputed revise of an **older** chapter: the chapter keeps today's pending mark (`STATE_PROJECTION_SOURCE_CHANGED`), carries the flags, and live state is not rewound (Task 7 test).
4. A clean re-sync of a flagged chapter removes its flags; a later `inkos review` of a flagged chapter keeps them (Task 8 tests).
5. `--resolve` while another process holds the book lock: non-zero exit with the busy message and the index unchanged (Task 9 test).

## Tasks

Build wave 1 (Tasks 1–5) is in the record. Its names that this wave uses are copied into each task's "Consumes".

Every engine task: branch `claude/token-usage-engine`, gate file `packages/core/src/__tests__/state-flags-gate.flow.test.ts` (local helpers `caught`, `entry`, `reviseLastLine(root, runner, chapter)`, `codedError(code)`, `tempRoot()`), harness `packages/core/src/__tests__/helpers/state-flag-book.ts` (`startModelStub`, `ModelStub { requests; settleFacts; disputeValidations; reviewObservation; close }`, `BOOK_ID = "tide"`, `seedBookAtChapter3(root, { pendingChapter4? })`, `gateRunner(root, stub, modelOverrides?)`, `stateFlags(entry, code?)`), unit tests `packages/core/src/__tests__/state-flags.test.ts`. Gate file: `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-flags-gate.flow.test.ts`. **Graduation** = `markedGateTest` → `gateTest`, nothing else; then run the part's planted violation, see each graduated test red, revert.

### Task 6: Stop errors stop; a validator error applies and flags

**Depends on:** none (build wave 1)
**Rests on:** none
**Files:** create `packages/core/src/utils/abort.ts`, `packages/core/src/pipeline/state-validation-stop.ts`; modify `packages/core/src/agent/agent-session.ts:800-803`, `packages/core/src/pipeline/chapter-truth-validation.ts:46-63`, `packages/core/src/pipeline/chapter-state-recovery.ts` (`validateRetry` catch, ~146), `packages/core/src/pipeline/runner.ts:~1497` (before `persistChapterArtifacts`), `packages/core/src/__tests__/longform-harness.flow.test.ts:317-364`; tests in the gate file and `state-flags.test.ts`

**Interfaces:**
- Consumes: `applyFlaggedProjection(output, validation, language)` (`state-flags.ts`); `unavailableStateValidation(error)` (`chapter-state-recovery.ts`); `validateChapterTruthPersistence(...)` → `{ validation; persistenceOutput; stateFlags }`; `PipelineRunner.throwIfOperationAborted()` (`runner.ts:267`).
- Produces:
  - `utils/abort.ts`: `export function isAbortLike(error: unknown): boolean` (body moved unchanged from `agent-session.ts:800`, which now imports it).
  - `pipeline/state-validation-stop.ts`: `export const STATE_VALIDATION_STOP_CODES: ReadonlySet<string>` (empty on the engine branch; Task 12 adds `CLAUDE_CODE_USAGE_LIMIT` on cc) and `export function isStateValidationStopError(error: unknown): boolean` = `isAbortLike(error)` or the error's string `code` is in the set. It imports nothing from `pipeline/`.

Steps:

- [x] Write the failing unit tests in `state-flags.test.ts`, each over `validateChapterTruthPersistence` with stub writer/validator objects as the existing tests there do:
  - first `validate` rejects `codedError("WORKER_SCHEMA_INVALID")`: `expect({ applied: r.persistenceOutput.runtimeStateApplied, flags: r.stateFlags.map(f => f.code) }).toEqual({ applied: true, flags: ["state-validation-unavailable"] })`
  - first `validate` rejects `new DOMException("stop", "AbortError")`: the call rejects with that same error.
  - first `validate` resolves with one correction, second rejects with the abort: rejects with it; `settleChapterState` not called.
  - first and second resolve with one correction each, third (full retry's) rejects with the abort: rejects with it.
  - `isStateValidationStopError`: true for the `DOMException` abort, false for `codedError("WORKER_SCHEMA_INVALID")` and for `"text"`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-flags.test.ts`; expect the new tests FAIL (module not found, then the asserts).
- [x] Implement: the two new files and the `agent-session.ts` import; in `chapter-truth-validation.ts` the first-validation catch rethrows when `isStateValidationStopError(error)`, else returns `applyFlaggedProjection(persistenceOutput, unavailableStateValidation(error), params.language)` with that validation (no reconciliation). `preserveCanonicalRuntimeState` stays exported with no pipeline caller (spec 1b). In `validateRetry` the catch rethrows stop errors before building the unavailable result. In `_executeNextChapterLocked`, call `this.throwIfOperationAborted()` right before `persistChapterArtifacts` when `truthValidation.stateFlags.length > 0`.
- [x] Change `longform-harness.flow.test.ts`' "keeps the chapter persistable when state review is unavailable" expectation (by design, spec 1b): `stateApplied: true`, and add `flags: result.stateFlags.map(f => f.code)` expected `["state-validation-unavailable"]`. Rename it "applies and flags the chapter when state review is unavailable".
- [x] Run the unit tests; expect PASS. Run the gate file: `part3: schema error applies with one unavailable flag` and `part3: abort during validation throws` XPASS; graduate both. Planted: put `preserveCanonicalRuntimeState` back at the first-validation catch (schema test red); drop the stop rethrow there (abort test red). Revert.
- [x] Add a plain `it("part3: the abort surfaces as the signal's reason")` in the part 3 describe: record in setup B whether the rejection `=== controller.signal.reason`; `expect(isReason).toBe(true)`. The frozen part 3 assertion is unchanged.
- [x] Engine check; expect PASS. Commit (`fix(core): usage limits and aborts during state validation stop the run`).

### Task 7: Revise applies and flags

**Depends on:** Task 6
**Rests on:** row 4 (revise's extra tools)
**Files:** modify `packages/core/src/pipeline/chapter-state-recovery.ts` (`leanRevisionSettle`, `fullRevisionSettle`, `validateRevision`), `packages/core/src/pipeline/runner.ts:178-188` (`ReviseResult`), `:1082`, `:1096-1103`, `:~1205` (revise return), `packages/core/src/harness/tools/longform-production.ts:~313` (revise tool data); tests in the gate file and `state-flags.test.ts`

**Interfaces:**
- Consumes: `isStateValidationStopError` (Task 6); `applyFlaggedProjection`, `savedStateObservations(validation, stateFlags, language)` (`state-flags.ts`); `settleRevisedChapter(params): Promise<RevisionSettleResult>` (`chapter-state-recovery.ts`; `RevisionSettleResult.recovery?: "reconciled" | "unresolved"`).
- Produces:
  - `validateRevision(params, output): Promise<{ readonly validation: ValidationResult; readonly validatorFailed: boolean }>` (module-private): a stop error rethrows; any other error gives `{ validation: unavailableStateValidation(error), validatorFailed: true }`.
  - `leanRevisionSettle`: `validatorFailed` → returns `{ output, validation, recovery: "unresolved" }` (no fall-through to `fullRevisionSettle`). `fullRevisionSettle`: `validatorFailed` on its first validation → the same return, no reconciliation.
  - `ReviseResult.stateFlags?: ReadonlyArray<Observation>` (present only when non-empty); the revise tool's data adds `stateFlags` when present.

Steps:

- [x] Write the failing unit tests in `state-flags.test.ts` over `settleRevisedChapter` (chapter 3 of `seedBookAtChapter3`, whose snapshots 2 and 3 exist; `mode: "spot-fix"` and a one-line change so the lean path runs): lean `validate` rejects `codedError("WORKER_SCHEMA_INVALID")` → `expect({ recovery: r.recovery, code: r.validation.observations[0]?.code, fullSettles: settleChapterState.mock.calls.length }).toEqual({ recovery: "unresolved", code: "state-validation-unavailable", fullSettles: 0 })`; lean `validate` rejects the abort → rejects with it.
- [x] Run them; expect FAIL.
- [x] Implement the three functions. In `reviseDraft`: replace `:1082` with `const { output: settledRevision, stateFlags } = settled.recovery === "unresolved" ? applyFlaggedProjection(settled.output, settled.validation, language) : { output: settled.output, stateFlags: [] as Observation[] };`; the state part of `postRevisionObservations` becomes `settled.recovery === "unresolved" ? savedStateObservations(stateValidation, stateFlags, language) : <today's expression>`; `if (stateFlags.length > 0) this.throwIfOperationAborted();` before the save; the return adds `...(stateFlags.length > 0 ? { stateFlags } : {})`. `pendingStateProjection` needs no edit (applied output → none on the latest chapter; an older chapter keeps `STATE_PROJECTION_SOURCE_CHANGED`).
- [x] Run the unit tests; expect PASS. Gate file: `part4a: the revised projection is applied` and `part4a: the revise is flagged` XPASS; graduate. Planted: restore `preserveCanonicalRuntimeState` at `:1082`; both red. Revert.
- [x] Add a plain `it("an older chapter's disputed revise keeps its pending mark and carries flags")` (new describe): seed, one clean `writeNextChapter` (chapter 4), then `disputeValidations(4)` and `reviseLastLine(root, runner, 3)`: `expect({ code: entry3.pendingStateProjection?.code, flagged: stateFlags(entry3).length > 0, lastApplied: live.manifest.lastAppliedChapter }).toEqual({ code: "STATE_PROJECTION_SOURCE_CHANGED", flagged: true, lastApplied: 4 })`.
- [x] Engine check; commit (`feat(core): apply and flag an unresolved revise`).

### Task 8: Sync applies and flags; block message; reviews keep flags

**Depends on:** Task 6
**Rests on:** none
**Files:** modify `packages/core/src/pipeline/state-flags.ts`, `packages/core/src/pipeline/chapter-projection-replay.ts:55-110`, `packages/core/src/pipeline/runner.ts:~163` (`RebuiltChapterState`), `:1008` and `:1360` (gap errors), `:~905` (review save), `:1580-1594` (sync `project` callback), `packages/core/src/agent/agent-tools.ts:~3120` (resync tool data); tests in the gate file and `state-flags.test.ts`

**Interfaces:**
- Consumes: `STATE_FLAG_CODES`, `applyFlaggedProjection` (`state-flags.ts`); `isStateValidationStopError` (Task 6); `unavailableStateValidation`, `reconcileChapterStateAfterReview`.
- Produces (in `state-flags.ts`):
  - `export function mergeStateFlags(meta: ChapterMeta, flags: ReadonlyArray<Observation>): ChapterMeta` — `observations` = the old ones without `STATE_FLAG_CODES`, then `flags`.
  - `export function keepStateFlags(previous: ReadonlyArray<Observation>, next: ReadonlyArray<Observation>): Observation[]` — `next` without `STATE_FLAG_CODES`, then `previous`'s `STATE_FLAG_CODES` entries.
  - `export function stateGapMessage(bookId: string, chapter: number): string` = `` `Chapter ${chapter} was saved without its story records. Run: inkos write sync ${bookId} ${chapter}` ``.
  - `replayChapterProjections`: `project` may return `RuntimeStateProjection & { readonly stateFlags?: ReadonlyArray<Observation> }`; result adds `flaggedChapters: ReadonlyArray<{ readonly chapterNumber: number; readonly stateFlags: ReadonlyArray<Observation> }>` (non-empty entries only; `[]` on the reuse path). Its index filter also drops `STATE_FLAG_CODES` and `"state-validation"`, then applies `mergeStateFlags` per replayed chapter.
  - `RebuiltChapterState.flaggedChapters` (same type, via the receipt spread); the resync tool's data adds `flaggedChapters` when non-empty.

Steps:

- [x] Write the failing unit tests for `mergeStateFlags` (old flag replaced, other observations kept in order), `keepStateFlags` (a review's new list plus the old flags; an old non-flag observation dropped) and `stateGapMessage("tide", 4)` (exact string). Run; expect FAIL; implement; PASS.
- [x] Sync: in the `project` callback (`runner.ts:~1580`) catch the first `validate`: stop error rethrows, else `validation = unavailableStateValidation(error)` and `({ output, stateFlags } = applyFlaggedProjection(output, validation, book.language))` with no reconciliation. An unresolved validation reconciles as today; a non-reconciled recovery becomes `applyFlaggedProjection(recovery.output, recovery.validation, book.language)` instead of the throw. Return the projection plus `stateFlags` when non-empty. Replay: collect, filter, merge, return as above.
- [x] Gap errors at `:1008` and `:1360`: `new Error(stateGapMessage(bookId, gap))` / `(…, earlierGap)`; codes and `recovery` unchanged. Review save (`:~905`): `observations: keepStateFlags(entry.observations, result.observations)`.
- [x] Gate file: the five `part4b:` tests XPASS; graduate. Planted: old gap message (block test red); restore the sync throw (sync, survive, chapter-5 tests red); drop `"state-validation"` from the replay filter (old-raw test red); remove `keepStateFlags` (survive test red). Revert each.
- [x] Add plain tests in a new describe: (a) part 1's scenario, then `reviewObservation("continuity")` and `reviewChapter(BOOK_ID, 4)`: `expect({ flags: stateFlags(e4).length, continuity: e4.observations.some(o => o.code === "continuity") }).toEqual({ flags: 1, continuity: true })`; (b) part 1's scenario, then `resyncChapterStateAndAudit(BOOK_ID, 4)` with no disputes: `expect({ flags: stateFlags(e4).length + stateFlags(e4, "state-validation-unavailable").length, lastApplied }).toEqual({ flags: 0, lastApplied: 4 })`; (c) a sync where the first validation rejects `codedError("WORKER_SCHEMA_INVALID")` applies with one `state-validation-unavailable` flag.
- [x] Engine check (keep `projection-replay.flow.test.ts` green); commit (`feat(core): write sync applies and flags; gap error names the sync command`).

### Task 9: `inkos review --resolve` (gate part 6, built here)

**Depends on:** Task 8 (`STATE_FLAG_CODES`)
**Rests on:** row 5 (new)
**Files:** create `packages/core/src/pipeline/state-flag-resolve.ts`, `packages/core/src/__tests__/state-flag-resolve.test.ts`, `packages/cli/src/__tests__/helpers/gate.ts` (byte-identical copy of core's `__tests__/helpers/gate.ts`; the cc branch already has the same file, so the merge is clean), `packages/cli/src/__tests__/state-flags-resolve-gate.flow.test.ts`; modify `packages/core/src/index.ts` (export), `packages/cli/src/commands/review.ts`

**Interfaces:**
- Consumes: `STATE_FLAG_CODES`; `StateManager` (`acquireBookLock`, `loadChapterIndex`, `saveChapterIndex`); `syncWorkSourceArtifacts`, `captureWorkSourceState` (`harness/source-sync.ts`); CLI pattern of `cli.flow.test.ts` (`run` via `node dist/index.js`, `HOME` = temp dir, `INKOS_*` stripped).
- Produces: `export async function resolveStateFlags(projectRoot: string, bookId: string, chapterNumber: number): Promise<number>` — under the book lock: removes `STATE_FLAG_CODES` observations from that chapter's index entry, saves the index when any were removed, then `syncWorkSourceArtifacts({ projectRoot, workId: bookId, accept: true, acceptPaths: ["source/chapters/index.json", ...keys of captureWorkSourceState(projectRoot, bookId, p => p.startsWith("source/story/"))] })` so hand edits are accepted; returns the count. Missing chapter: throws with code `CHAPTER_NOT_FOUND`. `review.ts`: option `--resolve <chapter>` (needs a book id) prints `Chapter <n>: removed <k> state flag(s).`, or `{"chapter": n, "removed": k}` with `--json`; the listing prints `  <code>: <summary> (<scope>)` when the observation has a `scope`.

Steps:

- [x] Write gate part 6 first. Setup: `run(["init"])`; seed with core exports (`saveWorkManifest(createWorkManifest({ id: "tide", … }))`, `StateManager.saveBookConfig`, `saveChapterIndex` with chapter 4 holding a `STATE_RECORD_DISPUTED` flag with `scope: "lamp / state / from chapter 4"`, a `state-validation-unavailable` flag and a `continuity` observation, `syncWorkSourceArtifacts({ accept: true })`); `listing = run(["review", "tide"])`, `resolved = run(["review", "tide", "--resolve", "4"])` (capture code, stdout; a non-zero exit is a value, not a throw), then the index. Spec: "`inkos review <book> --resolve 4` exits 0, prints `2`, and leaves only the auditor observation; `inkos review <book>` before it lists both state flags with the record's scope."
  - `markedGateTest("part6: --resolve exits 0 and prints 2")`: `expect({ code: resolved.code, printed: resolved.stdout.includes("Chapter 4: removed 2 state flag(s).") }).toEqual({ code: 0, printed: true })`
  - `markedGateTest("part6: only the auditor observation is left")`: `expect(entry4.observations.map(o => o.code)).toEqual(["continuity"])`
  - `markedGateTest("part6: the listing shows both flags with the record's scope")`: `expect({ disputed: lines.some(l => l.includes("STATE_RECORD_DISPUTED") && l.includes("lamp / state / from chapter 4")), unavailable: lines.some(l => l.includes("state-validation-unavailable")) }).toEqual({ disputed: true, unavailable: true })`
- [x] Build the CLI and run `pnpm --filter @actalk/inkos exec vitest run src/__tests__/state-flags-resolve-gate.flow.test.ts`; expect all three XFAIL (unknown option; scope not printed). Write "Fails today with" lines under part 6.
- [x] Write `state-flag-resolve.test.ts`: on `seedBookAtChapter3`, put two flags and one `continuity` on chapter 3, append a line to `story/current_state.md`; `resolveStateFlags` returns 2; the work manifest's current revision for `source/story/current_state.md` has the file's sha256 checksum. Run; FAIL; implement `state-flag-resolve.ts` and the export; PASS.
- [x] Implement `review.ts`. Rebuild; the three part 6 tests XPASS; graduate. Planted: `--resolve` removing every observation (the "only the auditor" test red). Revert.
- [x] Add a plain `it("--resolve fails while the book is busy")`: hold `acquireBookLock("tide")` in the test process, run `--resolve 4`: `expect({ code, unchanged }).toEqual({ code: 1, unchanged: true })`; release. Row 5 if it exits 0.
- [x] Engine check; commit (`feat(cli): review --resolve clears a chapter's state flags`).

### Task 10: One validator key

**Depends on:** Task 7 (same lines of `reviseDraft`)
**Rests on:** none
**Files:** modify `packages/core/src/pipeline/runner.ts:1072`, `:389-393` (`resolveOverride`), `packages/cli/src/commands/config.ts:163`; create `packages/cli/src/__tests__/state-validator-key.flow.test.ts`; tests in the gate file

**Interfaces:**
- Consumes: `PipelineConfig.modelOverrides`; `gateRunner(root, stub, modelOverrides)`.
- Produces: `resolveOverride("state-validator")` reads `modelOverrides["state-validator"]`, else `modelOverrides["stateValidator"]`, else the base model. `KNOWN_AGENTS` gains `"state-validator"`.

Steps:

- [x] Write plain tests in the part 8 describe: with only `{ stateValidator: { model: "legacy-x" } }` the write path's validation requests use `legacy-x`; with both keys, `state-validator` wins. Write the CLI test: `run(["init"])`, `run(["config", "set-model", "state-validator", "vx"])` exits 0, `run(["config", "show-models", "--json"])`'s `overrides["state-validator"]` is `"vx"` (a bare model is stored as a string, `config.ts:~215`). Run; expect FAIL.
- [x] Implement the three edits. Run; PASS. Gate: `part8: revise path` XPASS; graduate. Planted: `:1072` back to `"stateValidator"` with the gate's `state-validator` override (red). Revert.
- [x] Engine check; commit (`fix(core): one state-validator model key on every path`).

### Task 11: CLI warnings and `stateFlags` in results

**Depends on:** Tasks 7, 8
**Rests on:** none
**Files:** create `packages/cli/src/state-flag-warning.ts`, `packages/cli/src/__tests__/state-flag-warning.test.ts`; modify `packages/core/src/harness/tools/longform-production.ts:~239-246` (write tool chapter entries), `packages/cli/src/commands/write.ts` (next, rewrite, sync), `revise.ts`, `auto.ts`

**Interfaces:**
- Consumes: `ChapterPipelineResult.stateFlags`; `ReviseResult.stateFlags` and the revise tool's `stateFlags` (Task 7); the resync tool's `flaggedChapters` (Task 8).
- Produces:
  - `export function stateFlagWarning(bookId: string, chapterNumber: number, count: number): string` = `` `Chapter ${chapterNumber}: ${count} story record(s) disputed by the validator; records applied. See: inkos review ${bookId} · clear after fixing: inkos review ${bookId} --resolve ${chapterNumber}` `` (spec Design 4, exact).
  - `export function warnStateFlags(bookId: string, chapters: ReadonlyArray<{ readonly chapterNumber: number; readonly stateFlags?: ReadonlyArray<unknown> }>): void` — one `process.stderr.write(line + "\n")` per chapter with a non-empty `stateFlags`; nothing else.
  - Write tool chapter entries add `...(result.stateFlags ? { stateFlags: result.stateFlags } : {})`.

Steps:

- [x] Write `state-flag-warning.test.ts`: `stateFlagWarning("tide", 4, 1)` equals the exact string; `warnStateFlags("tide", [{ chapterNumber: 3 }, { chapterNumber: 4, stateFlags: [{}] }])` writes exactly one line, the chapter 4 one (spy `process.stderr.write`). Run; FAIL; implement; PASS.
- [x] Add the write tool field and call `warnStateFlags` after each command's result, in text and `--json` mode alike (stderr does not touch the JSON on stdout): write next and auto with `results`, rewrite with `[result]`, revise with `[{ chapterNumber, stateFlags }]`, sync with `result.flaggedChapters ?? []`. Exit codes unchanged (0).
- [x] Engine check; commit (`feat(cli): warn on stderr after a flagged save`).

### Task 12: cc branch: usage limit stops, parts 3 cc and 7 green

**Depends on:** Tasks 6–11
**Rests on:** none
**Branch:** `claude/token-usage-cc`
**Files:** merge `claude/token-usage-engine`; modify `packages/core/src/pipeline/state-validation-stop.ts` (cc only), `packages/core/src/__tests__/state-flags-cc-gate.flow.test.ts`, `packages/cli/src/__tests__/claude-code.flow.test.ts` (graduation only)

**Interfaces:**
- Consumes: `STATE_VALIDATION_STOP_CODES` (Task 6); cc gate test `part3 cc: usage limit from the validator throws`; part 7 tests in `describe("state-flags gate, part 7: CLI warning")` (script builders `sfCleanChapter`, `sfDisputedChapter`, `sfDisputedSync`, `sfProject`).
- Produces: on cc, `STATE_VALIDATION_STOP_CODES` = `{"CLAUDE_CODE_USAGE_LIMIT"}`.

Steps:

- [x] `git merge --no-ff origin/claude/token-usage-engine`; `pnpm check`; expect it to fail only on the XPASS of the part 7 tests (the warnings now print) and nothing else. Graduate the three part 7 tests. Planted: remove the `warnStateFlags` call in `write.ts` next and sync (stderr tests red) and the write tool's `stateFlags` field (`--json` test red). Revert.
- [x] Add `"CLAUDE_CODE_USAGE_LIMIT"` to the set (one-line cc edit). Add a plain `it("a usage limit on the lean correction's validation throws")` in the cc gate file: spy `validate` so the first call resolves with one correction and the second rejects with `code: "CLAUDE_CODE_USAGE_LIMIT"`; `writeNextChapter` rejects with that code and chapter 4 is not in the index.
- [x] `part3 cc: usage limit from the validator throws` XPASS; graduate. Planted: empty the set again (red). Revert.
- [x] `pnpm check`; expect PASS with no marked gate test left on either branch (`grep -rn markedGateTest packages/*/src/__tests__/*.ts` finds only the helper definitions). Commit (`feat(cc): a Claude Code usage limit during state validation stops the run`).
- [x] Push both branches. Write the wave result; every gate part (1–8) green.

## Wave 2 result

Engine `claude/token-usage-engine` 284a216..b09aaae; cc `claude/token-usage-cc` merges a6b3cd3, 21f3282 and commit 2ea9c97. Checks: engine build+typecheck+test+test:flows green at 661d2e6 with `INKOS_TOKEN_FIXTURE` (only the CLI message fix b09aaae came after; its gate file re-run green); cc `pnpm check` green at 2ea9c97 without the fixture.

**Names**
- `packages/core/src/utils/abort.ts`: `isAbortLike(error: unknown): boolean` (moved from agent-session.ts).
- `packages/core/src/pipeline/state-validation-stop.ts`: `STATE_VALIDATION_STOP_CODES: ReadonlySet<string>` (empty on engine; `{"CLAUDE_CODE_USAGE_LIMIT"}` on cc), `isStateValidationStopError(error: unknown): boolean`.
- `packages/core/src/pipeline/state-flags.ts` adds `mergeStateFlags(meta: ChapterMeta, flags: ReadonlyArray<Observation>): ChapterMeta`, `keepStateFlags(previous: ReadonlyArray<Observation>, next: ReadonlyArray<Observation>): Observation[]`, `stateGapMessage(bookId: string, chapter: number): string`.
- `packages/core/src/pipeline/chapter-projection-replay.ts`: `export interface FlaggedChapter { readonly chapterNumber: number; readonly stateFlags: ReadonlyArray<Observation> }`; `project` may return `RuntimeStateProjection & { readonly stateFlags?: ReadonlyArray<Observation> }`; result `{ rebuiltChapters; reusedChapters; flaggedChapters?: FlaggedChapter[] }` (present only when non-empty, absent on the reuse path).
- `runner.ts`: `RebuiltChapterState.flaggedChapters?: ReadonlyArray<FlaggedChapter>`; `ReviseResult.stateFlags?: ReadonlyArray<Observation>`; `resolveOverride("state-validator")` falls back to `modelOverrides["stateValidator"]`.
- `chapter-state-recovery.ts` (private): `validateRevision(params, output): Promise<{ validation; validatorFailed }>`, `validateRevisionOnce(params, output)`.
- `packages/core/src/pipeline/state-flag-resolve.ts`: `resolveStateFlags(projectRoot: string, bookId: string, chapterNumber: number): Promise<number>` (exported from core index; throws `CHAPTER_NOT_FOUND`, `BOOK_BUSY` from the lock).
- `packages/cli/src/state-flag-warning.ts`: `stateFlagWarning(bookId: string, chapterNumber: number, count: number): string`, `warnStateFlags(bookId, chapters: ReadonlyArray<{ chapterNumber; stateFlags?: ReadonlyArray<unknown> }>): void`.
- Tool data: write tool chapter entries and revise tool data add `stateFlags` when present; resync tool data adds `flaggedChapters` when present. CLI: `inkos review <book> --resolve <n>` (`--json`: `{"chapter": n, "removed": k}`); listing prints `  <code>: <summary> (<scope>)`; `KNOWN_AGENTS` has `state-validator`.
- Tests: `packages/cli/src/__tests__/helpers/gate.ts` (copy of core's), `state-flags-resolve-gate.flow.test.ts`, `state-validator-key.flow.test.ts`, `state-flag-warning.test.ts`; core `state-flag-resolve.test.ts`.

**Graduations** (marker removed only after the planted violation made the test red in its zone)
- Task 6: `part3: schema error applies with one unavailable flag` (planted: `preserveCanonicalRuntimeState` back at the first-validation catch); `part3: abort during validation throws` (planted: the plan's "drop the stop rethrow" alone does NOT reach it, because the new `throwIfOperationAborted()` before a flagged save also stops it; red only with both taken away).
- Task 7: both `part4a` tests (planted: `preserveCanonicalRuntimeState` at the revise apply line).
- Task 8: five `part4b` tests (planted: today's sync throw makes 4 of 5 red; old gap message makes the block test red). The plan's extra planted "drop `state-validation` from the replay filter" does not reach `part4b: the old raw observations are gone`: sync's review afterwards rewrites the target chapter's observations anyway. The filter still matters for replayed chapters before the target.
- Task 9: three `part6` tests (planted: `--resolve` removing every observation turns the resolve and "only auditor" tests red; dropping the scope print turns the listing test red).
- Task 10: `part8: revise path` (planted: `"stateValidator"` key on the revise path).
- Task 12 (cc): three `part7` tests (planted: no `warnStateFlags` in write next/sync, no `stateFlags` in the write tool); `part3 cc` (planted: empty stop set).

**Found**
- Part 5's fixture test (`state-flags-fixture-chars.json`) holds engine-branch counts; on cc the planner prompt is 114060 chars (153609 on engine), red with the fixture before and after this wave (cc base 1e39228 checked). Operator Decide 1.
- `claude-code-usage-ledger.test.ts` "a killed silent run…" is timing-sensitive (243 < 250 ms once under load in a fixture run); passes alone.

**Mechanisms**
- Gate setup repair (found by the review as unlisted, labelled rule): `helpers/state-flag-book.ts` stub review cites `chapter-<n>` (the auditor's source id) instead of `chapter`; with `chapter` every recorded review observation was rejected (`REVIEW_SOURCE_RANGE_INVALID`), so build wave 1's recorded red for `part4b: flags survive sync's review` (`reviewed: false`) was partly a setup failure. No assertion or case changed; input wider.
- `flaggedChapters` optional instead of always present (keeps `projection-replay.flow.test.ts`'s exact-shape assertion untouched).
- `FlaggedChapter` interface (names the plan's inline type).
- Warn log "State validation error for revised chapter <n>: …" on a revise validator error.
- Plain tests added beyond the plan's list: Task 6 unit tests over the first, lean and full validations; `the old stateValidator key still works alone, and state-validator wins over it`; the cc lean-correction usage-limit test.
- `review --resolve` failure prints "Failed to resolve state flags: …" (review minor, b09aaae).

**Fallout:** 1 file edited only to follow a moved name (`agent/agent-session.ts`, import of `isAbortLike`); `git diff --name-only b1c89da...b09aaae` lists all touched files.

**Open**
- Older-chapter revise prints "records applied" though live state waits for `write sync` (operator Decide 2).
- `config show-models` lists `state-validator` as default when only the legacy `stateValidator` key is set, though runs use the legacy model.
- `status --chapters` prints a flag's code and summary but not its scope (only `review` prints the record).

## Result

Result: done
Goal gate: green on both branches (no marker left); planted violation: fails as expected for every graduated test (see Graduations). Exception: part 5's fixture test on cc, red before and after this wave because its stored counts come from the engine branch (Decide 1).
Checks: engine `pnpm build && pnpm typecheck && pnpm test && pnpm test:flows`: passed (661d2e6, fixture set); cc `pnpm check`: passed (2ea9c97, no fixture).
Fallbacks fired: row 5 (busy lock) held as assumed; none fired.
Blocks: none
Deviations from the plan: `flaggedChapters` optional (keeps an existing test unchanged); part 3 abort planted violation needs both stops removed.
Review: ready after 1 re-review cycle (majors were record gaps, now written; one CLI minor fixed in b09aaae); rejected findings: none. Remaining minors (Open): stub falls back to `chapter` silently when no `chapter-<n>` id is found; older-chapter revise warning; show-models legacy key; status --chapters scope.
Needs the operator: Decide 1 (cc fixture counts), Decide 2 (older-chapter revise warning wording).

## Later waves

None: build wave 2 is the last wave of spec wave 1. Spec waves 2–3 get their own plan after the operator's chapter 18–22 measurement.

## Blocks

(empty)
