# State reconciliation unblock implementation plan

**Spec:** `.planning/specs/2026-12-10-state-reconciliation-review-cycle-design.md` (the builder reads both). This plan covers the spec's **wave 1 (lean unblock) only**; the spec's waves 2–3 get their own plan after the operator's chapter 18–22 measurement.
**Approach:** When the state validator still disputes a chapter's records after the lean correction and the full retry, apply the last projection anyway and save each disputed record as a `STATE_RECORD_DISPUTED` observation on the chapter, so `write next` is never blocked. All new logic lives in a new `packages/core/src/pipeline/state-flags.ts`; existing files get call sites only. No prompt, tool schema or model call changes.

Naming: "spec wave 1" is the spec's unblock. This plan builds it in two **build waves**: build wave 1 (gate + Build step 1, written below) and build wave 2 (every other case, a stub below, planned in a fresh session after build wave 1 stops).

## For the operator

### Wave 1 built (2026-12-10)

- **Held:** answered 2026-12-10 07:29 UTC (Decide 1: yes); the wave is done.
- **Works now:** nothing you can run on your book yet. On the engine, a new chapter whose records stay disputed is now saved with its records applied and each disputed record flagged on the chapter, and the next chapter writes. Revise, `write sync`, the block message, `review --resolve` and the CLI warnings come in build wave 2.
- **Goal gate:** 3 of 8 parts green (1, 2, 5). Parts 3, 4, 6, 7, 8 close in build wave 2. Written here: parts 1–5, 7, 8 as tests, each matching the spec's wording; part 5 checks that the settler and validator get byte-identical messages, 6 calls, and unchanged prompt sizes on your fixture.
- **Decide:**
  1. Accept the changed check in part 1 (recommended). The plan said the saved flag keeps the cited line numbers (1–1); saved observations only ever store the cited text, so that check could never pass. I check the text of line 1 instead, just as strict. Yes: the test stays as built. No: the part is rewritten in build wave 2 to read the line numbers from somewhere else, which needs a format change the spec rules out.
- **Approve:** nothing.
- **Confirm:**
  - A test stub answers the one extra call a revise makes (the chapter length bounds) with a fixed answer (plan row 4 fired on revise only).
  - Not yet safe on your book: if Claude Code hits its usage limit, or you abort, while the validator re-checks a corrected projection, this build saves the chapter applied with a "not validated" flag instead of stopping. Build wave 2 fixes this first (it was already its job for the first check). Don't run this branch on your book until build wave 2 is done.
- **Blocked:** nothing.
- **Review:** held (2 cycles). It checked 13 mechanisms and found 3 I had not listed; both its majors were handled (one fixed, one moved into build wave 2's scope above).
- **Next:** start `harness:plan` with this plan's path for build wave 2.

## Rulings

- 2026-12-10 07:29 UTC, operator (build wave 1, Decide 1): "Yes, keep the text check". Part 1's cited-lines check compares the stored text of cited line 1; the wave is no longer held (wave 1 done).
- 2026-12-10 06:33 UTC, operator: plan (build wave 1, Tasks 1-5, and the `stateFlagsFrom` language deviation) "approved." Build wave 1 may start.

## Goal gate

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
- Runs through: built here: `inkos review --resolve`, written test-first by the build-wave-2 task that adds the option.
- Differs from the spec wording: no.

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
- Keep green: `state-authority-recovery.test.ts`, `chapter-state-recovery.test.ts`, `longform-harness.flow.test.ts` (its `~317-363` "validator error → not applied" test changes only in build wave 2), `projection-replay.flow.test.ts`, token-usage gate parts 1–3.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Applying a rejected projection breaks no invariant checked later (its snapshot was already built by the reducer inside the settle, `writer.ts:~346`) | a later chapter's settle fails on a flagged record (part 2's chapter 5 setup fails) | stop |
| The operator's book has chapter 16 saved with `pendingStateProjection` | the block error after spec wave 1 names another chapter | follow the error's chapter; no behaviour change |
| A record flagged in chapter n is not disputed again in each later chapter | the same record identity is flagged in two consecutive chapters of the operator's run | the measurement reports those chapters' retries separately; no behaviour change |
| (new, Task 1) `writeNextChapter` on the synthetic book makes model calls only for the chapter memo, draft, settle, review and validation (as cc's `GATE_WRITE_SCRIPT` shows for the same pipeline) | the stub receives a request offering none of the five submit tools | the stub answers that tool with a fixed minimal valid result and the test lists it; no gate change |

Rows "`DEFAULT_REVISE_MODE` exists" (holds, `runner.ts:22, 922`) and "`--effort` is honoured" belong to spec wave 3 and are not used here.

## Review focus

1. A correction on `hook-N`: the flag's scope is that hook's `hookId` (test in Task 5).
2. A correction on `missing-state-fact` / `missing-hook`, or an unresolved validation with no observations at all: one flag with `scope: "chapter"` (test in Task 5).
3. A validation with corrections plus a `state-projection-review` observation: corrections become flags, the review observation is saved once, unchanged, and no raw `state-reconciliation:*` or `state-validation` observation is saved (test in Task 5).
4. A validator error on the lean correction's validation (`validateRetry` returns `validatorFailed`): the lean output is applied and flagged `state-validation-unavailable`, no full settle runs (test in Task 5).
5. A reconciled chapter (second validation clean): no flags, `stateFlags` absent from the result, observations as today (test in Task 5).

## Tasks

The checks exist (engine: the four pnpm scripts; cc: `pnpm check`), so there is no check task.

### Task 1: Gate harness, parts 1, 2 and 5

**Depends on:** none
**Rests on:** row 4 (new)
**Branch:** `claude/token-usage-engine`
**Files:** create `packages/core/src/__tests__/helpers/state-flag-book.ts`, `packages/core/src/__tests__/state-flags-gate.flow.test.ts`, `packages/core/src/__tests__/fixtures/state-flags-golden.json`, `packages/core/src/__tests__/fixtures/state-flags-fixture-chars.json`

**Interfaces:**
- Consumes: `PipelineRunner` (`pipeline/runner.ts`), `createLLMClient` (`llm/provider.js`), `StateManager`, `createWorkManifest`/`saveWorkManifest`, `createInitialRuntimeState`, `buildRuntimeStateArtifactsFromSnapshot`, `runtimeProjectionWrites`, `commitAtomicFileSet`, `savePersistedPlan`, `captureRolePrompts`/`promptChars`/`openTokenFixture` (`helpers/token-fixture.ts`). Book setup pattern: `longform-harness.flow.test.ts:42-56` and `projection-replay.flow.test.ts:18-42`.
- Produces (in `helpers/state-flag-book.ts`):
  - `interface StubRequest { readonly kind: "memo" | "draft" | "settle" | "review" | "validation" | "other"; readonly model: string; readonly messages: ReadonlyArray<{ role: string; content: unknown }>; readonly newCall: boolean }` — `kind` from the submit tool the request offers (`submit_chapter_memo`, `submit_chapter_draft`, `submit_runtime_state_delta`, `submit_chapter_review`, `submit_state_validation`); `newCall` is true when the request has no `assistant` message.
  - `interface ModelStub { readonly baseUrl: string; readonly requests: StubRequest[]; settleFacts(subjects: string[]): void; disputeValidations(count: number): void; reviewObservation(code: string | null): void; close(): Promise<void> }`
  - `startModelStub(): Promise<ModelStub>` — an OpenAI-chat HTTP stub on 127.0.0.1 (non-streaming, like `longform-harness.flow.test.ts:96-103` and `state-validator.test.ts:140-153`). Per call: memo and draft return fixed synthetic text; each settle call (first settle, correction or full settle) takes the next subject from `settleFacts` (default `"ledger"`) and proposes exactly one fact `{subject, predicate: "state", object: "set"}` and nothing else, so the proposed snapshot's `fact-0` is that fact; each of the next `count` validation calls records one `record_state_correction` on `fact-0` with reason `Gate reason <k>: the record contradicts line 1.` (k = 1, 2, … across the stub's life) citing `chapter` lines 1–1, then submits that receipt; later validations submit no corrections; review submits one `observation` with the given code citing line 1, or none when `null` (default `null`).
  - `const BOOK_ID = "tide"`; `seedBookAtChapter3(root: string, options?: { pendingChapter4?: boolean }): Promise<{ bookDir: string; state: StateManager }>` — a synthetic English book with chapters 1–3 saved, live state and snapshots 0–3 applied, **zero facts and zero hooks**, and persisted plans for chapters 4–6 (so no planner call). `pendingChapter4` is Task 3's.
  - `gateRunner(root: string, stub: ModelStub, modelOverrides?: Record<string, { model: string }>): PipelineRunner`
  - `stateFlags(entry: ChapterMeta | undefined, code?: string): Observation[]` — the entry's observations with code `STATE_RECORD_DISPUTED` (or `code`).

Steps:

- [x] Write the harness. Run one `writeNextChapter(BOOK_ID)` with no disputes; it must save chapter 4 with `lastAppliedChapter` 4. If a request of kind `other` arrives, apply row 4.
- [x] Write part 1 (scenario: `settleFacts(["lamp", "door", "bell"])`, `disputeValidations(3)`, then `result = await writeNextChapter`; read the index entry 4 and the live snapshot). Spec: "the chapter index entry for 4 has no `pendingStateProjection`; the runtime manifest's `lastAppliedChapter` is 4; the entry has exactly one `STATE_RECORD_DISPUTED` observation whose `scope` names the subject, predicate and `validFromChapter` of `fact-0` in the full retry's proposed snapshot, with the validator's reason and cited lines; the run's result carries `stateFlags` of length 1."
  - `markedGateTest("part1: no pendingStateProjection")`: `expect({ pending: entry4?.pendingStateProjection ?? null }).toEqual({ pending: null })`
  - `markedGateTest("part1: lastAppliedChapter is 4")`: `expect({ lastApplied: live.manifest.lastAppliedChapter }).toEqual({ lastApplied: 4 })`
  - `markedGateTest("part1: one flag names the full retry's fact-0")`: `expect(stateFlags(entry4).map(f => ({ scope: f.scope, summary: f.summary, cited: f.sourceRefs?.filter(r => r.sourceId === "chapter").map(r => [r.startLine, r.endLine]) }))).toEqual([{ scope: "bell / state / from chapter 4", summary: "Gate reason 3: the record contradicts line 1.", cited: [[1, 1]] }])`
  - `markedGateTest("part1: result carries stateFlags")`: `expect({ flags: (result as { stateFlags?: unknown[] }).stateFlags?.length ?? 0 }).toEqual({ flags: 1 })`
- [x] Write part 5's message tests over the same run. Spec: "the stub records every message sent to the settler and validator … asserts the wave 1 run sends byte-identical messages, 6 calls (first settle, validation, lean correction, validation, full settle, validation)".
  - `gateTest("part5: six settle and validation calls")`: `expect(chapter4Requests.filter(r => r.newCall && (r.kind === "settle" || r.kind === "validation")).map(r => r.kind)).toEqual(["settle", "validation", "settle", "validation", "settle", "validation"])`
  - `gateTest("part5: settler and validator messages match the golden")`: `expect(chapter4Requests.filter(r => r.kind === "settle" || r.kind === "validation").map(r => r.messages)).toEqual(golden)`. Record the golden once with `STATE_FLAGS_RECORD_GOLDEN=1` (the test writes `fixtures/state-flags-golden.json` and fails, so a recording run never passes). If a message carries a run-varying value (temp path, timestamp, generated id), replace it with a fixed token before both recording and comparing, and list each replacement in a comment.
  - `gateTest("part5: fixture prompt chars unchanged")` in a `describe.skipIf(!TOKEN_FIXTURE)`: `expect(charsPerRole(await captureRolePrompts(fx))).toEqual(recorded)`, where `charsPerRole` maps projector, validator, writer, auditor, reviser[0], reviser[1] and planner to `promptChars`. Record `fixtures/state-flags-fixture-chars.json` the same way (`STATE_FLAGS_RECORD_GOLDEN=1`); it holds numbers only.
  - Verify both message tests and the fixture test go red on the planted violation (one word appended to the settler system prompt; once more on the validator's), then revert.
- [x] Write part 2 (continue part 1's book: `reviewObservation(null)`, `settleFacts(["kite"])`, no disputes, `e5 = await writeNextChapter(BOOK_ID)` caught into a value; a second book for the count run: `disputeValidations(3)` then `writeChapters(BOOK_ID, 2)` caught). Spec: "`writeNextChapter` for chapter 5 does not throw `STATE_PROJECTION_GAP` and saves chapter 5, and no message sent to any role for chapter 5 contains the text `STATE_RECORD_DISPUTED` or the flag's reason. A `--count 2` run … from chapter 3 saves chapters 4 and 5 with chapter 4 flagged."
  - `markedGateTest("part2: chapter 5 is saved")`: `expect({ error: e5Error, saved: index.some(c => c.number === 5) }).toEqual({ error: null, saved: true })`
  - `markedGateTest("part2: no flag text reaches chapter 5's calls")`: `expect({ sent: chapter5Requests.length > 0, leaking: chapter5Requests.filter(r => JSON.stringify(r.messages).includes("STATE_RECORD_DISPUTED") || JSON.stringify(r.messages).includes("Gate reason 3")).length }).toEqual({ sent: true, leaking: 0 })`
  - `markedGateTest("part2: a count-2 run saves 4 and 5, 4 flagged")`: `expect({ saved: index2.map(c => c.number), flagged4: stateFlags(index2.find(c => c.number === 4)).length }).toEqual({ saved: [1, 2, 3, 4, 5], flagged4: 1 })`
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-flags-gate.flow.test.ts`; expect every `part1`/`part2` test XFAIL (red inside its zone) and every `part5` test PASS. Write each marked test's failing line under "Fails today with" in this plan.
- [x] Run the engine check; expect PASS. Commit (`test(core): state-flags goal gate parts 1, 2, 5`).

### Task 2: Gate parts 3 (engine) and 8

**Depends on:** Task 1
**Rests on:** none
**Branch:** `claude/token-usage-engine`
**Files:** modify `packages/core/src/__tests__/state-flags-gate.flow.test.ts`

**Interfaces:**
- Consumes: Task 1's harness; `PipelineRunner.runWithAgentContext({ signal }, task)` (`runner.ts:232`); `StateValidatorAgent.prototype.validate` (spy, first call only); `ReviserAgent.prototype.reviseChapter` (spy; returns the chapter with its last line changed and `changedRanges` for that line, as `longform-harness.flow.test.ts:84-127` does).
- Produces: nothing.

Steps:

- [x] Write part 3 engine. Spec: "Given the validator throws a `WORKER_SCHEMA_INVALID` error on the first validation, chapter 4 is applied (`lastAppliedChapter` 4) with one `state-validation-unavailable` observation. An abort during validation throws on the write path".
  - Setup A: spy `validate` once, rejecting with an `Error` carrying `code: "WORKER_SCHEMA_INVALID"`; run `writeNextChapter`. `markedGateTest("part3: schema error applies with one unavailable flag")`: `expect({ lastApplied, unavailable: stateFlags(entry4, "state-validation-unavailable").length }).toEqual({ lastApplied: 4, unavailable: 1 })`
  - Setup B: an `AbortController`; spy `validate` once to call `controller.abort()` and reject with `controller.signal.reason`; run `runner.runWithAgentContext({ signal: controller.signal }, () => runner.writeNextChapter(BOOK_ID))` caught. `markedGateTest("part3: abort during validation throws")`: `expect({ rejected: outcome.rejected }).toEqual({ rejected: true })`. If it already rejects today, write it unmarked with "holds today" and check it on the planted violation (remove the abort rethrow).
- [x] Write part 8 with `gateRunner(root, stub, { "state-validator": { model: "validator-x" } })`; each test asserts the `model` of that path's validation requests. Spec: "the validator on the write, sync and revise paths is created with model `x`."
  - `gateTest("part8: write path")` (one clean `writeNextChapter`): `expect([...new Set(validationModels)]).toEqual(["validator-x"])`
  - `gateTest("part8: sync path")` (`resyncChapterStateAndAudit(BOOK_ID, 3)`): same assertion.
  - `markedGateTest("part8: revise path")` (`reviseDraft(BOOK_ID, 4, "spot-fix", "Change the last line.")` after a clean chapter 4, wrapped like `longform-harness.flow.test.ts:116`): same assertion.
  - Verify the two unmarked tests on their planted violations (`runner.ts:1454` / `:1565` → `"stateValidator"`), then revert.
- [x] Run the gate file; expect the part 3 tests and `part8: revise path` XFAIL, the two other part 8 tests PASS. Write "Fails today with" lines. Run the engine check; commit (`test(core): state-flags goal gate parts 3, 8`).

### Task 3: Gate part 4

**Depends on:** Task 1
**Rests on:** none
**Branch:** `claude/token-usage-engine`
**Files:** modify `packages/core/src/__tests__/helpers/state-flag-book.ts` (the `pendingChapter4` seed), `packages/core/src/__tests__/state-flags-gate.flow.test.ts`

**Interfaces:**
- Consumes: Task 1's harness; `reviseDraft`, `resyncChapterStateAndAudit` (`runner.ts:1289`).
- Produces: `seedBookAtChapter3(root, { pendingChapter4: true })` — chapters 1–4 saved; live state and snapshots at chapter 3; chapter 4's index entry has `pendingStateProjection: { status: "degraded", missingStages: ["state-projection"], lastAppliedChapter: 3, code: "STATE_PROJECTION_UNRESOLVED" }` and observations `[{ code: "state-reconciliation:fact-0", category: "execution", assessment: "issue", summary: "Old dispute.", evidence: [], sourceRefs: [<projection ref>, <chapter line 1>] }, unresolvedStateObservation("en")]`.

Steps:

- [x] Write the seed. Check it once against today's real output: run Task 1's part 1 scenario on today's code and compare the chapter-4 files and index entry shape (keys, not values) with the seed's; note the result in the commit message.
- [x] Write part 4a (clean chapter 4 first; then `settleFacts(["oar", "sail", "mast", "rope"])`, `disputeValidations(4)`, spied reviser as in Task 2, `reviseDraft(BOOK_ID, 4, "spot-fix", "Change the last line.")` caught). Spec: "A revise of chapter 4 whose lean and full settles both stay unresolved applies the revised projection and flags it."
  - `markedGateTest("part4a: the revised projection is applied")`: `expect({ error, pending: entry4?.pendingStateProjection ?? null, rope: live.currentState.facts.some(f => f.subject === "rope") }).toEqual({ error: null, pending: null, rope: true })`
  - `markedGateTest("part4a: the revise is flagged")`: `expect(stateFlags(entry4).map(f => f.scope)).toEqual(["rope / state / from chapter 4"])`
  - If the stub's settle order differs (the revise makes fewer than four settles), fix the setup so the **last** settle proposes `rope`; the assertions stay.
- [x] Write part 4b on `seedBookAtChapter3(root, { pendingChapter4: true })`: catch `writeNextChapter` (e1); `disputeValidations(3)`, `settleFacts(["lamp", "door", "bell"])`, `reviewObservation("continuity")`, catch `resyncChapterStateAndAudit(BOOK_ID, 4)` (eSync); read entry 4 and live; `reviewObservation(null)`, `settleFacts(["kite"])`, catch `writeNextChapter` (e5). Spec: "`writeNextChapter` throws with message containing `Chapter 4` and `inkos write sync <book> 4`; then `write sync` with validations that stay unresolved applies chapter 4 with flags, the old raw observations are gone, the new flags survive the review that sync runs afterwards (Q17), and `writeNextChapter` then saves chapter 5."
  - `markedGateTest("part4b: the block names the chapter and the sync command")`: `expect({ chapter: e1Message.includes("Chapter 4"), command: e1Message.includes("inkos write sync tide 4") }).toEqual({ chapter: true, command: true })`
  - `markedGateTest("part4b: sync applies chapter 4 with flags")`: `expect({ error: eSync, lastApplied: live.manifest.lastAppliedChapter, flagged: stateFlags(entry4).length > 0 }).toEqual({ error: null, lastApplied: 4, flagged: true })`
  - `markedGateTest("part4b: the old raw observations are gone")`: `expect(entry4.observations.filter(o => o.code.startsWith("state-reconciliation:") || o.code === "state-validation").map(o => o.code)).toEqual([])`
  - `markedGateTest("part4b: flags survive sync's review")`: `expect({ flagged: stateFlags(entry4).length > 0, reviewed: entry4.observations.some(o => o.code === "continuity") }).toEqual({ flagged: true, reviewed: true })`
  - `markedGateTest("part4b: chapter 5 is saved after the sync")`: `expect({ error: e5, saved: index.some(c => c.number === 5) }).toEqual({ error: null, saved: true })`
- [x] Run the gate file; expect every part 4 test XFAIL (part4b's "old raw observations" test is red because today's sync throws and leaves them). Write "Fails today with" lines. Run the engine check; commit (`test(core): state-flags goal gate part 4`).

### Task 4: cc gate, parts 3 (cc) and 7

**Depends on:** Tasks 1–3
**Rests on:** none
**Branch:** `claude/token-usage-cc`
**Files:** merge `claude/token-usage-engine` into `claude/token-usage-cc`; create `packages/core/src/__tests__/state-flags-cc-gate.flow.test.ts`; modify `packages/cli/src/__tests__/claude-code.flow.test.ts`

**Interfaces:**
- Consumes: Task 1's harness (after the merge); `setupGateProject`, `GATE_WRITE_SCRIPT`, `FakeScriptEntry`, `readFakeLog` in `claude-code.flow.test.ts`; fake-claude script entries are consumed once each, in order, matched by `when.tool` (`fixtures/fake-claude.mjs:175-184`).
- Produces: nothing.

Steps:

- [x] `git merge --no-ff origin/claude/token-usage-engine` on the cc branch; run `pnpm check`; expect PASS (the new marked tests XFAIL).
- [x] Write part 3 cc. Spec: "on cc, a `CLAUDE_CODE_USAGE_LIMIT` error from the validator throws." Setup: Task 1's harness, spy `validate` once rejecting with `code: "CLAUDE_CODE_USAGE_LIMIT"`, catch `writeNextChapter`. `markedGateTest("part3 cc: usage limit from the validator throws")`: `expect({ code: outcome.errorCode }).toEqual({ code: "CLAUDE_CODE_USAGE_LIMIT" })`
- [x] Write part 7 as `describe("state-flags gate, part 7: CLI warning")` in `claude-code.flow.test.ts`. Project A: script = three clean chapter runs, then chapter 4 with every validation recording one correction on `fact-0` (first settle, lean correction, full settle: three validations), then a `write sync` run of chapter 4 with the same three disputing validations and one review; run `write next gate --count 3`, then `next4 = run(["write", "next", "gate"])`, then `sync4 = run(["write", "sync", "gate", "4"])`. Project B: three clean chapters, then a disputed chapter 4 with `run(["write", "next", "gate", "--json"])`. Spec: "The fake-claude flow tests for `write next` and `write sync` with a flagged save each print on stderr a line containing `Chapter 4`, `disputed` and `inkos review` and exit 0; `write next --json` carries `stateFlags` of length 1 for chapter 4."
  - `const warned = (r: RunResult) => r.stderr.split("\n").some(l => l.includes("Chapter 4") && l.includes("disputed") && l.includes("inkos review"))`
  - `markedGateTest("part7: write next warns on stderr")`: `expect({ code: next4.code, warned: warned(next4) }).toEqual({ code: 0, warned: true })`
  - `markedGateTest("part7: write sync warns on stderr")`: `expect({ code: sync4.code, warned: warned(sync4) }).toEqual({ code: 0, warned: true })`
  - `markedGateTest("part7: write next --json carries stateFlags")`: `expect({ flags: (JSON.parse(jsonRun.stdout) as Array<{ chapterNumber: number; stateFlags?: unknown[] }>).find(c => c.chapterNumber === 4)?.stateFlags?.length ?? 0 }).toEqual({ flags: 1 })`
  - A clean seed chapter whose script entries do not match the pipeline's calls is a setup failure: fix the script, not the assertions.
- [x] Run `pnpm check` on cc; expect PASS with the three part 7 tests and part 3 cc XFAIL. Write "Fails today with" lines. Commit (`test(cli): state-flags goal gate part 7`, `test(core): state-flags goal gate part 3 cc`).

### Task 5: Build step 1: apply and flag an unresolved new chapter

**Depends on:** Tasks 1–4
**Rests on:** row 1
**Branch:** `claude/token-usage-engine`, then merged into `claude/token-usage-cc`
**Files:** create `packages/core/src/pipeline/state-flags.ts`, test `packages/core/src/__tests__/state-flags.test.ts`; modify `packages/core/src/agents/state-validator.ts:14` (export `projectionTargets`), `packages/core/src/pipeline/chapter-truth-validation.ts:39-42, 96-105`, `packages/core/src/pipeline/runner.ts:146-156, 1476-1497, 1529-1531`

**Interfaces:**
- Consumes: `ValidationResult`, `projectionTargets(previous, proposed)` (`state-validator.ts:14`, exported here), `unresolvedStateObservation(language)` (`chapter-state-recovery.ts:215`), `Observation` (`models/observation.ts`), `RuntimeStateSnapshot`, `WriteChapterOutput`, `LengthLanguage`.
- Produces (in `pipeline/state-flags.ts`; build wave 2 consumes these):
  - `export const STATE_RECORD_DISPUTED = "STATE_RECORD_DISPUTED"`
  - `export const STATE_FLAG_CODES: ReadonlySet<string>` = `{STATE_RECORD_DISPUTED, "state-validation-unavailable"}`
  - `export function stateFlagsFrom(validation: ValidationResult, proposed: RuntimeStateSnapshot, language: LengthLanguage = proposed.manifest.language): Observation[]`
  - `export function applyFlaggedProjection(output: WriteChapterOutput, validation: ValidationResult, language: LengthLanguage): { readonly output: WriteChapterOutput; readonly stateFlags: Observation[] }`
  - `export function savedStateObservations(validation: ValidationResult, stateFlags: ReadonlyArray<Observation>, language: LengthLanguage): Observation[]`
  - `validateChapterTruthPersistence(...)` returns `{ validation; persistenceOutput; stateFlags: Observation[] }` (`[]` when nothing is flagged)
  - `ChapterPipelineResult.stateFlags?: ReadonlyArray<Observation>` (present only when non-empty)

Values the spec pins:
- `stateFlagsFrom`: each observation with code `state-reconciliation:<targetId>` becomes `{ code: STATE_RECORD_DISPUTED, category: "execution", assessment: "issue", scope, summary: <its summary>, evidence: [], sourceRefs: <its sourceRefs, unchanged> }` with no `targetHash`. `scope`: for `fact-N`, `` `${f.subject} / ${f.predicate} / from chapter ${f.validFromChapter}` `` of `projectionTargets(proposed, proposed)`'s target `fact-N`; for `hook-N`, that target's `hookId`; for `missing-state-fact`, `missing-hook` or an unknown id, `"chapter"`. A `state-validation-unavailable` observation is kept as it is. `state-projection-review` is not a flag. When the validation is unresolved (`!consistent || reconciliationRequired`) and this yields no flag, return one `{ code: STATE_RECORD_DISPUTED, category: "execution", assessment: "issue", scope: "chapter", summary: unresolvedStateObservation(language).summary, evidence: [] }`. A consistent validation returns `[]`.
- `applyFlaggedProjection`: returns `output` unchanged (it already carries `runtimeStateApplied: true` and the proposed snapshot) and `stateFlagsFrom(validation, output.runtimeStateSnapshot, language)`.
- `savedStateObservations`: with flags, `validation.observations` minus codes starting `state-reconciliation:`, `state-validation` and `state-validation-unavailable`, followed by `stateFlags`; without flags, today's list (`validation.observations`, or `[unresolvedStateObservation(language)]` when it is empty).
- `chapter-truth-validation.ts:96-98`: an unresolved recovery is applied with `applyFlaggedProjection(recovery.output, recovery.validation, params.language)` instead of `preserveCanonicalRuntimeState`. The validator-error site at `:57-63` stays as today in this build wave (build wave 2).
- `runner.ts:1476-1488`: the observations appended to `auditResult` become `savedStateObservations(truthValidation.validation, truthValidation.stateFlags, pipelineLang)`; the result at `:1529` adds `stateFlags` when non-empty. `pendingStateProjection` needs no edit: the applied output has `runtimeStateApplied: true`.

Steps:

- [x] Write the failing unit tests in `state-flags.test.ts` (Review focus 1–5):
  - `stateFlagsFrom` on corrections `fact-1` and `hook-0` of a snapshot with facts `[A, B]` and hooks `[H]`: `expect(flags.map(f => [f.code, f.scope])).toEqual([["STATE_RECORD_DISPUTED", `${B.subject} / ${B.predicate} / from chapter ${B.validFromChapter}`], ["STATE_RECORD_DISPUTED", H.hookId]])`, and each flag's `sourceRefs` equals its correction's.
  - a `missing-state-fact` correction → `scope: "chapter"`; an unresolved validation with `observations: []` → one flag, `scope: "chapter"`, summary `"State reconciliation remains unresolved after recalculation."` (en).
  - `savedStateObservations` on corrections + one `state-projection-review` → `[review, ...flags]`, no `state-reconciliation:*`/`state-validation` codes.
  - `validateChapterTruthPersistence` with the lean correction's validation throwing (spied `validate`: first resolves with one correction, second rejects with `WORKER_SCHEMA_INVALID`): `persistenceOutput` is the correction's output with `runtimeStateApplied: true`, `stateFlags.map(f => f.code)` is `["state-validation-unavailable"]`, `settleChapterState` not called.
  - a reconciled run → `stateFlags: []` and observations as today.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-flags.test.ts`; expect FAIL (module not found).
- [x] Implement `state-flags.ts`, the export in `state-validator.ts`, the `chapter-truth-validation.ts` and `runner.ts` call sites.
- [x] Run the unit tests; expect PASS. Run the gate file: parts 1 and 2 now XPASS; graduate them (`markedGateTest` → `gateTest`, nothing else). Run each graduated test against its planted violation (restore `preserveCanonicalRuntimeState` at `:98`) and see it red, then revert. Part 5 still passes (no golden change). Parts 3, 4 and 8 (revise) stay XFAIL.
- [x] Run the engine check; expect PASS. Commit (`feat(core): apply and flag an unresolved chapter projection`).
- [x] Merge `claude/token-usage-engine` into `claude/token-usage-cc`; run `pnpm check`; expect PASS (part 7 and part 3 cc still XFAIL). Push both branches.

## Wave 1 result

Build wave 1 built 2026-12-10 (thread "Build state reconciliation unblock round 1"). Result: **wave 1 held**, released by the operator's ruling 2026-12-10 07:29 UTC (Decide 1: yes), so wave 1 done. Engine `claude/token-usage-engine` a32b40c..b1c89da; cc `claude/token-usage-cc` 6866266..1e39228 (three merges of the engine branch: 1f3efbd after Task 3, a09bfe6 after Task 5, 67e66fe after the review fix). Engine check green at e73b2c5; `pnpm check` green at 6fc2e7e, a09bfe6 and 67e66fe (re-review).

### Names

- `packages/core/src/pipeline/state-flags.ts` (engine):
  - `export const STATE_RECORD_DISPUTED = "STATE_RECORD_DISPUTED"`
  - `export const STATE_FLAG_CODES: ReadonlySet<string>` = `{"STATE_RECORD_DISPUTED", "state-validation-unavailable"}` (no reader yet; wave 2's replay filter and `--resolve` use it)
  - `export function stateFlagsFrom(validation: ValidationResult, proposed: RuntimeStateSnapshot, language: LengthLanguage = proposed.manifest.language): Observation[]` — `[]` for a consistent validation; a kept `state-validation-unavailable` observation is returned as it is (its `assessment` stays `"unavailable"`, `scope` `"state-projection"`).
  - `export function applyFlaggedProjection(output: WriteChapterOutput, validation: ValidationResult, language: LengthLanguage): { readonly output: WriteChapterOutput; readonly stateFlags: Observation[] }`
  - `export function savedStateObservations(validation: ValidationResult, stateFlags: ReadonlyArray<Observation>, language: LengthLanguage): Observation[]`
- `agents/state-validator.ts`: `export function projectionTargets(previous: ProjectionStates, proposed: ProjectionStates)` (was module-private; `ProjectionStates` stays private, = `Pick<RuntimeStateSnapshot, "currentState" | "hooks">`).
- `pipeline/chapter-truth-validation.ts`: `validateChapterTruthPersistence(...)` returns `{ validation; persistenceOutput; stateFlags: Observation[] }`; the validator-error site (first validation) still calls `preserveCanonicalRuntimeState` and returns `stateFlags: []`.
- `pipeline/runner.ts`: `ChapterPipelineResult.stateFlags?: ReadonlyArray<Observation>` (set by `_executeNextChapterLocked` only when non-empty); the write path appends `savedStateObservations(...)` instead of the raw list.
- Test helpers (engine, `packages/core/src/__tests__/helpers/state-flag-book.ts`): `StubKind`, `StubRequest { kind; model; messages; newCall; tool }`, `ModelStub { baseUrl; requests; settleFacts(subjects); disputeValidations(count); reviewObservation(code | null); close() }`, `startModelStub()`, `STUB_CHAPTER` (4 lines, blank-line separated), `BOOK_ID = "tide"`, `seedBookAtChapter3(root, { pendingChapter4? })`, `gateRunner(root, stub, modelOverrides?)`, `stateFlags(entry, code?)`.
- Gate files: `__tests__/state-flags-gate.flow.test.ts` (engine; local helpers `caught`, `reviseLastLine(root, runner, chapter)`, `codedError`), `__tests__/state-flags-cc-gate.flow.test.ts` (cc), `describe("state-flags gate, part 7: CLI warning")` in `packages/cli/src/__tests__/claude-code.flow.test.ts` (cc; script builders `sfSettle(subject | null, keep = 1)`, `sfValidation(dispute)`, `sfCleanChapter()`, `sfDisputedChapter()`, `sfDisputedSync()`, `sfProject(script)`). Golden: `__tests__/fixtures/state-flags-golden.json` (36 messages); fixture chars: `__tests__/fixtures/state-flags-fixture-chars.json` (keys `projector, validator, writer, auditor, reviser0, reviser1, planner`). Unit tests: `__tests__/state-flags.test.ts`.

### Found

- Stored observations keep `sourceRefs` as `{ sourceId, quote }` only (`models/observation.ts:14`): the validator's cited lines are saved as the text of those lines. Part 1's cited-lines check compares line 1's text (see Mechanisms). Affects the stub row "`inkos review --resolve`/listing" (prints scope; nothing reads line numbers).
- The revise path makes one call outside the five kinds, `submit_chapter_length_bounds` (plan row 4 fired on revise only; the stub answers it). A disputed revise makes 4 settles and 4 validations today (lean revise settle, correction, full, …): affects stub (c).
- `writeChapters(book, 2)` today stops after the pending chapter 4 with `STATE_PROJECTION_GAP`; now it writes chapter 5 (part 2 count test).
- Today's sync of a disputed chapter fails with `State recovery stopped at chapter 4: Error: The chapter projection could not be reconciled.` and exits 1 in the CLI (part 4b, part 7): stub (d).
- **Stop errors in the retry validations (wave review, major, deferred to stub (b)).** `validateRetry` (`chapter-state-recovery.ts:~146`) catches every validator error into `unavailableStateValidation`. Since Task 5 routes that result through `applyFlaggedProjection`, an abort or `CLAUDE_CODE_USAGE_LIMIT` during the lean correction's or the full retry's validation now saves the chapter applied, flagged `state-validation-unavailable`, and the run goes on (before: saved pending). Stub (b) must apply `isStateValidationStopError` inside `validateRetry` too, with a test where the **second** `validate` call rejects with an abort and with `CLAUDE_CODE_USAGE_LIMIT` (gate part 3 spies only the first call). Until build wave 2 ends, the cc branch is not for the operator's book.
- Part 3's abort test accepts any rejection (frozen assertion); stub (b)'s setup may record whether the error is the signal's reason, without changing the assertion.
- Q17: part 4b only sees flags survive the review sync runs; stub (d)'s `keepStateFlags` task should add a unit test that reviews a chapter carrying a flag.
- `startModelStub` and `seedBookAtChapter3` are over CONTRIBUTING's 50-line function size (test fixtures; dropped by the review as minor).
- The cc gate book (`setupGateBook`) has `targetChapters: 1`; part 7 raises it to 8 before writing 4 chapters.
- Today's save of part 1's scenario has no extra `state-validation` observation (the validation has observations); the pending seed carries one anyway, as Task 3 specifies.

### Mechanisms

- Part 1 `one flag names the full retry's fact-0`: the plan's assertion read `r.startLine, r.endLine`, which stored refs never have; corrected while writing it (Task 2 commit) to compare the stored quote of the cited line (`cited: [CHAPTER_LINE_1]`). Same strictness, towards the spec's "cited lines".
- `StubRequest.tool` (the submit tool offered or answered): lets a test name the `other` request row 4 asks to list.
- Stub `OTHER_ANSWERS` for `submit_selected_sources`, `submit_chapter_length_bounds`, `submit_edit_location`, `submit_chapter_range_replacements` (row 4).
- Golden comparison replaces the temp root with `<ROOT>` (no message holds it today; kept as a guard).
- Seed: chapter files carry today's `# Chapter N: Title` heading; book config `minChapterLength: 1`, `maxChapterLength: 400`, `targetChapters: 8`; the pending seed writes a chapter-4 snapshot of the chapter-3 state (today's save writes one).
- Part 7: `sfProject` sets the cc gate book's `targetChapters` to 8.
- Unit tests cover Review focus 2–5 and the hook case of 1 directly on `stateFlagsFrom`/`savedStateObservations`/`validateChapterTruthPersistence`; Review focus 5 also has one plain (non-gate) `it` in the gate file's part 8 describe: a clean chapter's result has no `stateFlags` key (b1c89da, review finding).
- Part 7: the `--json` run sits in its own describe; a non-zero exit or unparsable output is a setup failure (9a07338, 1e39228, review findings).
- The seed accepts its sources with `syncWorkSourceArtifacts({ accept: true })` (found by the review, fixture setup).

### Fallout

0 existing files edited only to follow a moved name (`git diff --name-only a32b40c..e73b2c5`).

### Open

- Held: the part 1 assertion change (Mechanisms, first item) is a change to a frozen gate assertion; review labelled it critical. It needs the operator's answer (Decide 1). No other block.
- Deferred major: stop errors in `validateRetry` (Found), owned by stub (b).
- Gate parts 1, 2 and 5 green; 3, 4, 7 and 8 (revise) marked, red in their zones; part 6 is built in build wave 2.

## Later waves

| Wave | Scope | Depends on | Written when this is known |
| --- | --- | --- | --- |
| 2 | The other cases of spec wave 1, each a repeat of Task 5's recipe or independent of it: (b) stop errors (`isStateValidationStopError`, `STATE_VALIDATION_STOP_CODES`, export `isAbortLike`, `throwIfOperationAborted()` before a flagged save; also inside `validateRetry`, with a test where the second validation rejects with an abort and with `CLAUDE_CODE_USAGE_LIMIT`: wave 1 result, Found) and the validator-error site `chapter-truth-validation.ts:57-63` → apply with `state-validation-unavailable` (part 3, engine; `longform-harness.flow.test.ts:~317-363` expectation changes); (c) revise: latest chapter applied and flagged, older chapter flags saved with today's pending mark, `validateRevision` catch, lean catch without fall-through (part 4a); (d) sync replay: `project` returns `stateFlags`, `mergeStateFlags`, first-validation catch, replay filter drops `STATE_FLAG_CODES` (part 4b); block message (Design 5); `keepStateFlags` in `reviewChapter` (Q17); one validator key + `KNOWN_AGENTS` + `stateValidator` fallback (part 8); `inkos review --resolve` with lock, source sync, scope listing (part 6, built here, cli gate helper copy); CLI warnings and `--json` `stateFlags` in write next/rewrite, auto, revise, sync and the three tools (part 7); cc: `CLAUDE_CODE_USAGE_LIMIT` added to the stop set (part 3 cc); final merge engine → cc and both checks | Task 5's `state-flags.ts` exports and the `stateFlags` result channel | Task 5 built and its wave reviewed: the recipe held on the new-chapter path, and the names above exist |

## Blocks

(empty)
