# State reconciliation unblock: record

Entries replaced in the plan's "For the operator" section, as they were.

## Replaced 2026-12-10 (build wave 1 end)

### Plan written (2026-12-10)

- **This plan builds:** spec wave 1 in two build waves. Build wave 1: the frozen gate as tests (all red where the behaviour is new), then the commonest case: a new chapter whose records stay disputed is saved with its records applied and flagged, and the next chapter writes. Build wave 2 (planned after build wave 1 stops): validator errors and stop errors, revise, `write sync`, the block message, `review --resolve`, the one validator key, CLI warnings, cc merge.
- **Goal gate:** 8 parts; no part differs from the spec's wording. Part 5's fixture clause is checked against char counts recorded before the build (fixture-only, like the token-usage gates).
- **Deviations:**
  - `stateFlagsFrom(validation, proposed)` gets an optional third `language` (default: the snapshot's own language), so the chapter-level flag text follows the book language. The spec's two-argument call still works; goal check: no prompt or call changes.
- **Assumptions checked:** 1 of 5 held (`DEFAULT_REVISE_MODE` exists, `runner.ts:922`; that row is wave 3). Rows 1, 2 and 4 need your book or a real run; they carry over. Every code location the spec cites matched the engine branch at a32b40c.
- **Questions:** none.
- **Next:** start `harness:build` with this plan's path.


## Build wave 1 final report (2026-12-10)

```
Result: wave 1 held
Goal gate: parts 1, 2, 5 green; 3, 4, 7, 8 (revise) marked and red in their zones (part 6 built in build wave 2); planted violation (preserveCanonicalRuntimeState at the unresolved branch): fails as expected
Checks: engine build+typecheck+test+test:flows: passed (b1c89da); cc pnpm check: passed (67e66fe; 1e39228 only moves the part 7 --json run into its own describe, part 7 re-run green)
Fallbacks fired: row 4 (revise path's submit_chapter_length_bounds): stub answers it, listed in OTHER_ANSWERS
Blocks: none
Deviations from the plan: part 1 cited-lines check compares the stored quote (Decide 1); Task 4 merged the local engine branch (same commits as origin after push)
Review: held, 2 cycles; rejected findings: none (2 minors dropped: frozen part 3 assertion, test-helper function length)
Needs the operator: Decide 1 (accept the part 1 quote check: yes/no)
```

## Replaced 2026-12-10 (build wave 2 planned)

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

## Build wave 1 tasks and result, as built (moved from the plan 2026-12-10)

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

### Wave 1 result

Build wave 1 built 2026-12-10 (thread "Build state reconciliation unblock round 1"). Result: **wave 1 held**, released by the operator's ruling 2026-12-10 07:29 UTC (Decide 1: yes), so wave 1 done. Engine `claude/token-usage-engine` a32b40c..b1c89da; cc `claude/token-usage-cc` 6866266..1e39228 (three merges of the engine branch: 1f3efbd after Task 3, a09bfe6 after Task 5, 67e66fe after the review fix). Engine check green at e73b2c5; `pnpm check` green at 6fc2e7e, a09bfe6 and 67e66fe (re-review).

#### Names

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

#### Found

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

#### Mechanisms

- Part 1 `one flag names the full retry's fact-0`: the plan's assertion read `r.startLine, r.endLine`, which stored refs never have; corrected while writing it (Task 2 commit) to compare the stored quote of the cited line (`cited: [CHAPTER_LINE_1]`). Same strictness, towards the spec's "cited lines".
- `StubRequest.tool` (the submit tool offered or answered): lets a test name the `other` request row 4 asks to list.
- Stub `OTHER_ANSWERS` for `submit_selected_sources`, `submit_chapter_length_bounds`, `submit_edit_location`, `submit_chapter_range_replacements` (row 4).
- Golden comparison replaces the temp root with `<ROOT>` (no message holds it today; kept as a guard).
- Seed: chapter files carry today's `# Chapter N: Title` heading; book config `minChapterLength: 1`, `maxChapterLength: 400`, `targetChapters: 8`; the pending seed writes a chapter-4 snapshot of the chapter-3 state (today's save writes one).
- Part 7: `sfProject` sets the cc gate book's `targetChapters` to 8.
- Unit tests cover Review focus 2–5 and the hook case of 1 directly on `stateFlagsFrom`/`savedStateObservations`/`validateChapterTruthPersistence`; Review focus 5 also has one plain (non-gate) `it` in the gate file's part 8 describe: a clean chapter's result has no `stateFlags` key (b1c89da, review finding).
- Part 7: the `--json` run sits in its own describe; a non-zero exit or unparsable output is a setup failure (9a07338, 1e39228, review findings).
- The seed accepts its sources with `syncWorkSourceArtifacts({ accept: true })` (found by the review, fixture setup).

#### Fallout

0 existing files edited only to follow a moved name (`git diff --name-only a32b40c..e73b2c5`).

#### Open

- Held: the part 1 assertion change (Mechanisms, first item) is a change to a frozen gate assertion; review labelled it critical. It needs the operator's answer (Decide 1). No other block.
- Deferred major: stop errors in `validateRetry` (Found), owned by stub (b).
- Gate parts 1, 2 and 5 green; 3, 4, 7 and 8 (revise) marked, red in their zones; part 6 is built in build wave 2.

## Replaced 2026-12-10 (build wave 2 end)

### Wave 2 planned (2026-12-10)

- **This wave builds:** the rest of the unblock. First the safety fix: a usage limit or an abort during any state check stops the run instead of saving the chapter "not validated". Then a validator error saves the chapter applied and flagged; `revise` and `write sync` apply and flag like `write next`; the "still needs reconciliation" error names the chapter and the exact `inkos write sync` command; `inkos review <book> --resolve <n>` clears flags after your hand fix; one `state-validator` model key on all paths; a stderr warning (and `stateFlags` in `--json`) after every flagged save. Ends with the engine branch merged into the cc branch and both checks green.
- **Left after it:** nothing: this is the last build wave of the unblock. After it, the cc branch is safe for your chapters 18–22 measurement.
- **Changed since the last entry:**
  - Your ruling (text check in part 1) is in Rulings.
  - You fixed chapter 16 by hand and chapter 17 ran clean, so the block message and the sync unblock won't show on your book now; they stay for future cases.
- **Goal gate:** this wave turns the 5 remaining parts green (3, 4, 6, 7, 8) and writes part 6, the only one not yet code. Part 6, "prints `2`": checked as the plain output line `Chapter 4: removed 2 state flag(s).` (`--json` gives `{"chapter": 4, "removed": 2}`). No other part differs from the spec's wording.
- **Deviations:**
  - The spec exports `isAbortLike` from `agent-session.ts`. Importing that large module into the pipeline would make an import cycle, so the 3-line check moves to a new `utils/abort.ts` that `agent-session.ts` imports. The stop check (`isStateValidationStopError`) sits in its own small file for the same reason. Behaviour is the same; goal check: aborts and usage limits still stop on every path.
  - The `write sync` result gets a list `flaggedChapters` (chapter number plus its flags) because one sync can replay several chapters. `--json` still carries `stateFlags` per chapter, as the spec asks.
- **Questions:** none.
- **Next:** start `harness:build` with this plan's path.

