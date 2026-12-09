# Token usage cut implementation plan

**Spec:** `.planning/specs/2026-12-09-token-usage-design.md` (approved, frozen at 57540c7; the builder reads both)
**Approach:** Two branches. `claude/token-usage-engine` starts at upstream state 21bc2d2 and holds only engine commits (E1–E6); `claude/token-usage-cc` starts at `origin/master` (5b2523c), merges the engine branch in, and holds the `claude -p` and skill commits (C1–C4). Wave 1 (built; its tasks and result are in `records/`-style file `2026-12-09-token-usage.record.md` beside this plan) set up both branches, the gate parts that run on today's code, and E1. Wave 2, the last, builds E2–E6 with gate part 3 on the engine branch, merges it into the cc branch, then builds C1–C4 and the `agg.py` chapter comparison.

## For the operator

### Wave 2 built (2026-12-09)

- **Works now:** every cut in the spec is built. On the engine branch: the validator sees only changed records, shorter context headings, the duplicate memo and other volumes cut, expire-by-id with short receipts, and small revises and reconciliation retries settle through a lean correction pass. On your book a one-paragraph revise now settles once with a projector prompt at 0.30 of today's. On the cc branch: 5-minute cache, the child is ended before it can make a closing request after its final submit, one cache-friendly block per message with the system prompt from a file, and the two skill rules. `agg.py --window` compares chapters and flags runs with a request after their accepted submit.
- **Goal gate:** parts 1-4 and 6 green except one test (part 5 is your run). Prompt sizes against today: projector 0.63 (limit 0.65), writer 0.70, auditor 0.73, reviser 0.70, planner 0.54; validator 0.408 against its 0.40 limit (below).
- **Decide (answered 22:09 UTC: raise to 0.41, see Rulings):**
  1. Validator size (0.408, limit 0.40). Recommend: accept a 0.41 limit; it is 1,570 characters over on your book and its JSON is already compact. Other option: plan one more cut, e.g. shorter `unchangedActive` entries (subject and id only), which needs a spec change.
- **Confirm (answered 22:08 UTC: accepted, see Rulings):**
  - The run now ends before the final submit's reply is written, not after it is sent as the spec words it. The review showed the real CLI fires its next request right after it reads a reply, so killing after the reply let that request out. The goal (no closing request, step counted as done) holds; the child just never sees the "accepted" text.
  - Because of that, the test fake can no longer log the reply to an accepted submit. Tests from the earlier provider plan now prove acceptance on the host side (persisted chapter or review, resolved bounds) plus the sent call: provider gate parts 2, 3 and 6b and the review flow test. 6b is not in the spec's list of changed tests.
  - The lean-pass fallback checks compare the settle order (lean, then full). The plan's "one full settle" check passed on today's code, so it could not catch anything.
- **Approve:** nothing.
- **Blocked:** nothing beyond Decide 1.
- **Review:** final review "not ready" (two critical: the kill race, now fixed; your items above), two re-review cycles, verdict ready. it found 2 mechanisms I had not listed, both internal.
- **Next:** your answer on Decide 1 and the Confirm items, then your real run (part 5): write chapter 12 on the cc branch and compare with `agg.py --window ch11=…,… --window ch12=…,…`. Branches: `claude/token-usage-engine` (upstream-ready), `claude/token-usage-cc` (pushed, no PRs opened).

## Rulings

- 2026-12-09 22:09 UTC, operator, wave 2 Decide 1: "Not worth another spec - accepting the raise." The validator limit is 41% of today's; the gate test graduated (engine a32b40c, merged into cc 6866266; pnpm check passed).
- 2026-12-09 22:08 UTC, operator, wave 2 Confirm: "Accepted deviation - makes sense". C2 ends the child before the accepted submit's reply is written; the provider-gate tests (parts 2, 3, 6b, review flow) prove acceptance host-side plus the sent call; part 3 fallback checks compare the settle order.
- 2026-12-09 20:39 UTC, operator, wave 2 Question 2: "Today's full projector prompt" (2A). Part 3's size test uses `LEAN_LIMIT = 0.35` and `LEAN_BASIS = TODAY_CHARS.projector` (265239).
- 2026-12-09 20:38 UTC, operator, wave 2 Question 1: "Relax the limit to 65%" (1B). Only the spec's cuts are built; Task 8 sets the projector factor to 0.65. Current-state entries stay in the projector's Selected Context.
- 2026-12-09 20:09 UTC, operator, wave 1 Held: "yes". The unlisted setup guards and the two stricter gate checks (validator reads id-only lists; E4 a counts every memo section) stand as built.
- 2026-12-09 20:09 UTC, operator, wave 1 Decide 1: "no". Part 1 keeps counting message text only, not tool descriptions; `TODAY_CHARS` stays as measured.
- 2026-12-09 19:20 UTC, operator: plan read and approved ("read - and good"). The coordinator passes the branch permissions (`claude/token-usage-engine`, `claude/token-usage-cc`) to the build session.


## Goal gate

Every gate test uses the vitest helpers in `packages/core/src/__tests__/helpers/gate.ts` (`gateAssertions`, `gateTest`, `markedGateTest`, `GateRed`; cli has an identical copy). **Vitest form of the vocabulary:** the marker `xfail(strict=True, raises=GateRed)` is `markedGateTest(name, fn)`, which passes only when `fn` throws `GateRed`. Graduation replaces `markedGateTest` with `gateTest` and changes nothing else. A zone is `gateAssertions(() => { expect(observed).toEqual(expected); })` with one `expect`, comparing values built in setup.

**Fixture parts (1–3)** sit inside `describe.skipIf(!process.env.INKOS_TOKEN_FIXTURE)`. This skip is the spec's rule (Constraints) and the only skip allowed. With the variable set, a missing or unreadable fixture is a setup failure.

### Part 1: Prompt sizes

- Spec wording: "**Given** the fixture with chapter 11 as the chapter being settled, and the baseline at chapter 10. **When** the projector, validator, writer and auditor prompts for chapter 11 are built. **Then:** projector at most 60% of today's; validator 40%; writer 80%; auditor 80%; reviser (both calls) 80%; planner reported, no limit." / "**E4:** each duplicate E4 removes occurs exactly once in its prompt. A duplicate E4 kept as "not one" is listed in the build report with what was found."
- Runs through: exists today: `captureRolePrompts` (Task 2) driving the real agents against an HTTP stub that records requests.
- Test: `packages/core/src/__tests__/token-usage-gate.flow.test.ts`, one marked gate test per limited role: `part1: projector prompt within 60% of today`, `part1: validator prompt within 40% of today`, `part1: writer prompt within 80% of today`, `part1: auditor prompt within 80% of today`, `part1: reviser prompts within 80% of today`. Each zone: `expect(chars.<role>).toBeLessThanOrEqual(Math.floor(<pct> * TODAY_CHARS.<role>))`. `TODAY_CHARS` is a constant in the test file, measured by Task 2 on 21bc2d2. Planner chars are printed only. E4: one marked gate test per duplicate Task 2 finds (see Task 2).
- Fails today with (Task 2, 21bc2d2 + gate commit 6c02171, fixture): chars projector 265239 > 159143; validator 189957 > 75982; writer 197200 > 157760; auditor 240193 > 192154; reviser 382159 > 305727 (planner 212210, reported). E4 a (zone corrected after the wave review, commits e9b2ebb, 667c52a): `{ goal: 2, memoSections: [2,2,2,2,2,2,2] }` (the goal and the first prose line of each of the 7 memo sections occur once under `## Chapter Control Inputs` and once in Context 1 `runtime/chapter_memo`), expected `{ goal: 1, memoSections: [1,1,1,1,1,1,1] }`. E4 b: `## Volume 2 · `, `## Volume 3 · `, `## Volume 4 · ` headings occur in both the projector and writer prompts (6), expected 0.
- Planted violation: revert `promptFacts` to return all facts. The projector test goes red (once it has graduated).
- Wave 2: Question 1 decides how the projector test graduates (1A: Task 8 cuts the current-state entries from the projector's Selected Context; 1B: the limit becomes 0.65, the operator's ruling, written by Task 8).
- Differs from the spec wording: E4 tests exist only for duplicates found today. The others go to the build report as "not one". Prompt characters count message content only, not the request's `tools` (tool descriptions and schemas); a change that moves text into a tool description is not measured.

### Part 2: No stale facts

- Spec wording: see spec "Goal gate" part 2 (inputs 135/58/77, 75 + 2; matching by subject + predicate + `validFromChapter`; projector baseline JSON and composer candidates: none of the 75, the 2 closed-key facts appear; writer prompt: none of the 75; validator: none of the 77 already expired at chapter 10, and facts closed by chapter 11 appear as changed targets).
- Runs through: exists today: same harness as part 1, plus a test `outlineSectionSelector` that records each `kind: "current-state"` request's `candidates`.
- Test: same file, seven gate tests (Task 2 gives assertions).
- Fails today with (Task 2): projector baseline carries 75 of the 75 (135 facts); selector candidates 75 of the 75 (135 candidates); writer prompt 75 of the 75 (135 fact excerpts); validator targets carry 77 of the 77 (155 state targets). Unmarked tests pass: the 2 closed-key facts are `Tessaly|core-side bank query|8` and `Scavenger crew|dawn plan (per Wren)|9`.
- Planted violation: drop the closed-key rule from `promptFacts`. Both "keeps the 2 closed-key facts" tests go red.
- Differs from the spec wording: no.

### Part 3: Lean pass

- Spec wording: "**Given** a revise of chapter 11 that changes one paragraph. **When** state is settled. **Then:** the projector prompt has no Selected Context and is at most 35% of the full projection prompt; when the fake validator rejects the lean result, one full projection runs. **Also:** a typical one-paragraph revise reports its settle count (expected: 1 when the lean pass validates) and total projector prompt characters, against today's (1 full settle); when the lean call fails with `WORKER_SCHEMA_INVALID`, one full projection runs; with `CLAUDE_CODE_USAGE_LIMIT`, the error propagates and no further settle runs; state correctness: when the fake model keeps every pre-issued receipt and adds none, the resulting state equals the stored chapter state, so every earlier expire still closes its fact. When it records one changed fact, only that fact differs. **Planted violation:** always call `settleChapterState`. The size check fails."
- Runs through: built here: `settleRevisedChapter` (Task 12) over `WriterAgent.settleCorrectionState` (Task 10), with a real `WriterAgent` on the fixture stub and a scripted validator object. Task 12 writes this part first, against a `settleRevisedChapter` that still does today's single full settle.
- Test: `packages/core/src/__tests__/token-usage-lean-gate.flow.test.ts` (fixture-gated), eight gate tests, all marked when written:
  - `part3: lean projector prompt has no Selected Context`: `expect(userText(firstProjector).includes("Selected Context")).toBe(false)`
  - `part3: lean projector prompt within 35% of the full projection`: `expect(promptChars(firstProjector)).toBeLessThanOrEqual(Math.floor(LEAN_LIMIT * LEAN_BASIS))`, where `LEAN_LIMIT` and `LEAN_BASIS` follow Question 2 (2A: `0.35` and `TODAY_CHARS.projector`; 2B: `0.65` and the chars of the full projection prompt captured in the same test file's full-settle case)
  - `part3: a rejected lean result runs one full projection`: `expect(fullSettles).toBe(1)`
  - `part3: WORKER_SCHEMA_INVALID on the lean call runs one full projection`: `expect(fullSettles).toBe(1)`
  - `part3: CLAUDE_CODE_USAGE_LIMIT on the lean call propagates`: `expect(errorCode).toBe("CLAUDE_CODE_USAGE_LIMIT")`
  - `part3: CLAUDE_CODE_USAGE_LIMIT on the lean call runs no further settle`: `expect(fullSettles).toBe(0)`
  - `part3: keeping every receipt reproduces the stored chapter state`: `expect(stateOf(output.runtimeStateSnapshot)).toEqual(stateOf(fx.snapshot11))`, `stateOf = s => ({ currentState: s.currentState, hooks: s.hooks, chapterSummaries: s.chapterSummaries })`
  - `part3: recording one changed fact changes only that fact`: `expect(factDifferences(fx.snapshot11, output.runtimeStateSnapshot)).toEqual([{ key: factKey(K), object: K.object + " (revised)" }])`, `K` being the first chapter-11 fact of `fx.snapshot11` in stored order
  - Printed, not asserted: settle count and total projector characters of the accepting one-paragraph case, next to `TODAY_CHARS.projector` (today: 1 full settle).
- Fails today with (Task 12, engine f92b703 + lean gate commit 10ebbc5, fixture): no Selected Context: `expected true to be false`; within 35%: `expected 166002 to be less than or equal to 92833`; rejected lean: `expected [ 'full', 'lean' ] to deeply equal [ 'lean', 'full' ]`; WORKER_SCHEMA_INVALID: `expected [ 'full' ] to deeply equal [ 'lean', 'full' ]`; usage limit propagates: `expected undefined to be 'CLAUDE_CODE_USAGE_LIMIT'`; no further settle: `expected 1 to be +0`; keeping every receipt: the stored and resulting states differ (deep-equal fails); one changed fact: 35 fact differences, expected 1.
- Wave 2 correction (towards "when the fake validator rejects the lean result, one full projection runs"): the two fallback zones compare the settle sequence, `expect(settles).toEqual(["lean", "full"])`, instead of `expect(fullSettles).toBe(1)`. Today's code runs exactly one full settle, so the plan's zone passed without the lean pass and could not be red. The sequence includes "one full settle" and adds that the lean pass ran first.
- Planted violation: `settleRevisedChapter` always calls `settleChapterState`. The two prompt tests go red.
- Differs from the spec wording: the size basis waits on Question 2. "Full projection prompt" has two readings; 2A reads it as today's, like the other size limits.

### Part 4: `claude -p` settings

- Spec wording: "The child env has `CLAUDE_CODE_PROMPT_CACHE_TTL=5m`, unless the parent env sets it. One case per override: with `CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, `FORCE_PROMPT_CACHING_5M=1` or `ENABLE_PROMPT_CACHING_1H=1` in the parent, the child env doesn't get the 5m value from InkOS." / "After an accepted final submit, the fake `claude` is ended before a second request, and the step is recorded as done. Its usage equals the per-message-id sum of the fake's assistant usage." / "The two skill copies (…) are byte-identical, and both carry the two C4 rules."
- Runs through: exists today on `origin/master`: `childEnv` (exported by Task 3), the fake `claude`, the two skill copies.
- Test: `packages/core/src/__tests__/token-usage-cc-gate.flow.test.ts` and `packages/cli/src/__tests__/token-usage-skill-gate.test.ts` (Task 3).
- Fails today with (Task 3, on 5b2523c + gate commit 434b43c): `part4: child env gets the 5-minute cache tier`: `CLAUDE_CODE_PROMPT_CACHE_TTL` is undefined, expected "5m". `part4: no request after the accepted submit`: 2 `response` events, expected 1. `part4: usage is the per-message-id sum`: onUsage reports 1000/200 (the fake's `result` line), expected 200/40 (2 messages × 100/20; after C2, 1 message → 100/20). `part4: both skill copies carry the two C4 rules`: `[[false,false],[false,false]]`. The unmarked override, "done" and byte-identical tests pass.
- Planted violation: `childEnv` always sets `5m` (the override tests go red); no kill after submit (the second-request test goes red).
- Differs from the spec wording: the two C4 rules are checked as the exact sentences fixed in Task 3.
- Wave 2 correction (freeze edit 3, towards "per-message-id sum"): the shared `submitStep` script's first response becomes `{ text: "Submitting.", toolCalls: [<valid submit>] }`, so it emits two assistant lines with one message id. Per-line summing then gives 200/40 and fails; per-id gives 100/20. Task 15 makes this edit and nothing else in the file. Observed after the edit on today's code: onUsage reports 1000/200 (the `result` line), expected 100/20.

### Part 5: Operator's real run

Manual, after both PRs merge. Task 18 adds `--window` to `/mnt/project-files/token-usage/analysis-scripts/agg.py`, which already weighs cache writes at 1.25× (5m) and 2× (1h). Not code in the repo.

### Part 6: Engine branch stays engine-only

- Spec wording: "`git diff --name-only 21bc2d2...claude/token-usage-engine` lists no path under `packages/core/src/llm/claude-code/`, `packages/core/src/agent/claude-code-worker.ts`, `.claude/skills/` or `packages/cli/assets/skills/`. No engine file it touched imports from those paths. Planted violation: put the C1 commit on the engine branch."
- Runs through: exists today: git. Script `scripts/check-engine-branch.mjs` on the cc branch (Task 3).
- Test: `node scripts/check-engine-branch.mjs claude/token-usage-engine` exits 0. Run at every wave end and by the reviewer.
- Planted violation: a scratch branch off the engine branch with one commit touching `packages/core/src/llm/claude-code/spawn.ts` (in wave 2: the C1 commit). The script exits 1 and names the path.
- Differs from the spec wording: a script, not a vitest test (see the operator entry).

## Global constraints

- Engine branch `claude/token-usage-engine` starts at `21bc2d2a9cde9cdbb31a40b970cd96229d35cf71`. It never touches or imports `packages/core/src/llm/claude-code/`, `packages/core/src/agent/claude-code-worker.ts`, `.claude/skills/` or `packages/cli/assets/skills/`.
- cc branch `claude/token-usage-cc` starts at `origin/master` (5b2523c) and gets the engine branch by merge, never by cherry-pick.
- The repository is public. Never commit the fixture, files extracted from it, or chapter text from it. Fixture tests read the archive path from `INKOS_TOKEN_FIXTURE` and extract it into an OS temp dir. Fact names quoted in the spec may appear in tests.
- Fixture: `/mnt/project-files/token-usage/book-snapshot.tgz`. Set `INKOS_TOKEN_FIXTURE` to it for every gate run at a wave end.
- Engine-branch tests capture prompts with an HTTP stub (`createLLMClient({service:'custom',provider:'openai',…, baseUrl: stub})`, as in `__tests__/state-authority-recovery.test.ts`), never with the fork's fake `claude`.
- Checks. Engine branch: `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm build && pnpm typecheck && env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm test && env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm test:flows` (call it **engine check**). cc branch: `pnpm check`. Run either in a separate git worktree.
- CONTRIBUTING.md: files under 800 lines, functions under 50 lines, immutable updates, errors surface (a `catch` that doesn't rethrow carries a comment). Commits use `type(scope): subject`.
- The operator's OAuth login never goes into the cloud session. Real runs are the operator's.


## Assumptions and fallbacks

From the spec. Checked in wave 2 planning where the code or the fixture could settle a row.

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| The engine branch merges into the fork's `master` without conflicts (checked 2026-12-09: the wave 1 engine branch a5ac2d1 merges into the cc branch 434b43c with no conflict; recheck in Task 13) | the merge into the cc branch conflicts | resolve in the cc branch's merge commit, keeping the engine branch upstream-shaped, and note it |
| Assistant `message.usage` lines carry the `cache_creation` tier breakdown (not checkable here: the fake's lines have none, real ones are on the operator's machine) | the trajectory's rawUsage for a killed run has no tier object | record totals only for killed runs and note it; the ledger is unaffected |
| The lean pass usually validates | the operator's run shows fallbacks on more than half of lean passes | report it; the spec's bounds still hold, and the operator decides on a follow-up |
| `editableRanges` match the real text difference (checked: holds by construction for spot-fix, since `contract.apply` keeps every byte outside the ranges; every other revise output has no ranges and uses `changedSourceRegion`) | `changedSourceRegion` on the same texts covers more than the ranges | use the larger of the two for the 30% rule |
| The semantic selector behaves the same with fewer candidates | gate 2's writer check fails in semantic mode | stop |
| Five minutes beats one hour for this workflow | the operator's run shows many cache misses on reruns 5–60 minutes apart | report it; the operator can set `CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, which C1 respects |

## Review focus

1. A revise whose stored chapter snapshot is missing or incomplete runs today's full settle, with no lean attempt (Task 12 test `missing stored snapshot runs a full settle`).
2. With `allowNewHooks: false`, hooks the earlier projection created are not pre-issued, and transitions naming them are dropped (Task 10 test `preissuedChanges drops created hooks when new hooks are not allowed`).
3. A hook superseded in the revised chapter: its pre-issued upsert carries only the withdrawal note, so re-applying it does not double the notes (Task 12 test `previousDeltaFromSnapshots keeps superseded notes single`).
4. The kill after an accepted submit can land while the MCP reply is still being written: the run must still count as done, and a late tool call must not throw (Task 15 test `a kill after submit is recorded as done`, plus gate part 4).
5. A validator correction naming an unchanged active fact (listed only in `unchangedActive`) is accepted, and a correction naming an unchanged expired fact by its `fact-<n>` id is accepted too, since `record` still checks the full target list (Task 5 tests).

## Tasks

Wave 1 (Tasks 1–4) is built; its text and result are in the record file. Wave 2 below. Tasks 5–12 run on the engine branch, Task 13 merges, Tasks 14–17 run on the cc branch, Task 18 edits a project file.

Gate file names used below: **gate file** = `packages/core/src/__tests__/token-usage-gate.flow.test.ts`; **lean gate file** = `packages/core/src/__tests__/token-usage-lean-gate.flow.test.ts`; **cc gate file** = `packages/core/src/__tests__/token-usage-cc-gate.flow.test.ts`. **Fixture run** = `INKOS_TOKEN_FIXTURE=/mnt/project-files/token-usage/book-snapshot.tgz env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run <file>`. A marked test that XPASSes graduates by the table in `harness:build` (marker removed, its planted violation run once).

### Task 5: E2, validator gets changed records only (engine branch)

**Depends on:** wave 1
**Rests on:** none
**Files:** modify `packages/core/src/agents/state-validator.ts:116-160`; test `packages/core/src/__tests__/state-validator.test.ts`; update `packages/core/src/__tests__/state-authority-recovery.test.ts:47`.

**Interfaces:**
- Consumes: `isActiveFact(fact: CurrentStateFact, chapter: number): boolean` (`state/state-projections.ts`).
- Produces: the validator's user JSON `{ chapter, targets, unchangedActive, sources }`, where `targets` holds only changed or new targets (ids unchanged: `fact-<index>`, `hook-<index>` over the full proposed lists) and `unchangedActive: Array<{ id: string; subject: string; predicate: string; object: string }>`.

- [x] Write failing tests in `state-validator.test.ts`, each with an HTTP stub that records the request and submits `submit_state_validation` (pattern: `state-authority-recovery.test.ts:16-38`). Previous: facts A (active, unchanged), B (expired before the chapter, unchanged), C (active, closed by this chapter: `validUntilChapter` null → chapter−1), hook H1 unchanged, H2 changed. Proposed adds D (new).
  - `validator targets hold only changed or new records`: `expect(input.targets.map(t => t.id)).toEqual([<id of C>, <id of D>, <id of H2>])` (ids as in the full proposed lists).
  - `validator lists unchanged active facts by id`: `expect(input.unchangedActive).toEqual([{ id: <id of A>, subject: A.subject, predicate: A.predicate, object: A.object }])`.
  - `validator accepts a correction to an unchanged active fact`: the stub records `record_state_correction` with `targetId` = A's id, then submits it; expect one observation with code `state-reconciliation:<id of A>`.
  - `validator accepts a correction to an unchanged expired fact id`: same with B's id (`record` still checks the full list).
  - `validator system prompt explains unchangedActive`: the system message contains the exact sentence below.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-validator.test.ts`; expect the new tests to FAIL.
- [x] Implement in `validateProjection`: build the full `targets` list exactly as today; `changed = targets.filter(t => t.before === undefined || !isDeepStrictEqual(t.before, t.after))` (`node:util`); `unchangedActive` from fact targets that are unchanged and `active`. Send `JSON.stringify({ chapter, targets: changed, unchangedActive, sources })`. Append to the system prompt, right after "Each target has an exact proposed record (after) and its corresponding baseline (before), if any.", the spec's sentence: `unchangedActive lists current facts the projection did not change; a correction may target one of them by id when the chapter changes it.` `record` keeps looking up the full `targets`.
- [x] Update `state-authority-recovery.test.ts:47` to read unchanged active facts from `unchangedActive` (spec, "Tests whose expectations change"). Run it and `state-validator.test.ts`; expect PASS.
- [x] Fixture run of the gate file. Expected to graduate: `part2: validator carries none of the 77` and `part1: validator prompt within 40% of today` (estimate 0.38). If the size test stays XFAIL, write its observed ratio under "Blocks" and go on; do not cut more validator text.
- [x] Commit `perf(core): validator sees changed records and an id list of unchanged facts`.

### Task 6: E3, shorter headings for current-state context (engine branch)

**Depends on:** Task 5
**Rests on:** none
**Files:** modify `packages/core/src/utils/narrative-control.ts:39-58`; test `packages/core/src/__tests__/narrative-control.test.ts` (create).

**Interfaces:**
- Produces: for an entry whose `source` starts with `runtime/current_state#`, `renderNarrativeSelectedContext` renders exactly two lines: `### ${heading} ${index + 1}: ${entry.source}` and, when there is an excerpt, `- ${detailLabel}: ${entry.excerpt}`. Every other entry renders as today.

- [x] Write failing tests: `current-state entries render the source once in the heading` (`expect(text).toBe("### Context 1: runtime/current_state#3-x\n- detail: subject: A")` for one entry, `en`); `other entries keep the source line and reason` (an `story/author_intent.md` entry renders today's three lines).
- [x] Run them; expect FAIL. Implement. Run; expect PASS.
- [x] Run `source-selection.flow.test.ts` and fix any expectation that pins the old current-state rendering (intended change; list each in the commit body).
- [x] Fixture run of the gate file: every graduated test stays green; the auditor ratio must not rise (wave 1: 0.792).
- [x] Commit `perf(core): drop wrapper text from current-state context entries`.

### Task 7: E4, the two duplicates (engine branch)

**Depends on:** Task 6
**Rests on:** none
**Files:** create `packages/core/src/utils/volume-sections.ts`; modify `packages/core/src/agents/composer.ts` (`selectOutlineSectionEntries`, about line 944), `packages/core/src/agents/writer.ts:527-548` (`buildSettlerGovernedControlBlock`); test `packages/core/src/__tests__/volume-sections.test.ts` (create).

**Interfaces:**
- Produces: `export function currentVolumeSections<T extends { readonly heading: string }>(sections: ReadonlyArray<T>, chapter: number): T[]` in `utils/volume-sections.ts`. Rules:
  - A volume heading is a section heading matching `/^(?:volume|vol\.)\s*\d+/i` or `/^第\s*[0-9零一二三四五六七八九十百]+\s*卷/`. A volume runs from its heading to the next volume heading.
  - A section heading with `/(\d+)\s*[–—-]\s*(\d+)/` covers chapters from the first to the second number. A volume is current when one of its sections covers `chapter`.
  - No volume heading, or no current volume: return all sections unchanged. Otherwise return the sections before the first volume heading plus the current volume's sections, in order.

- [x] Write failing tests in `volume-sections.test.ts`: `keeps only the current volume` (two volumes with `### Chapters 1–10` / `### Chapters 11–22` and `### Chapters 41–55`; chapter 11 → the first volume's three sections); `keeps everything without volume headings`; `keeps everything when no range covers the chapter`; `keeps sections before the first volume`; `reads Chinese volume headings` (`## 第二卷` … `### 第41-55章`).
- [x] Run; expect FAIL. Implement. Run; expect PASS.
- [x] E4 b: in `selectOutlineSectionEntries`, when `params.kind === "volume-map"`, pass `splitMarkdownSections(params.content)` through `currentVolumeSections(…, params.plan.intent.chapter)` before building candidates. Composer grows by at most 3 lines (it is over 800 already; no other growth there).
- [x] E4 a: in `buildSettlerGovernedControlBlock`, render `contextPackage.selectedContext.filter(entry => entry.source !== "runtime/chapter_memo")`, as the reviser already does (`reviser.ts:156`). The memo stays in `## Chapter Control Inputs` through `chapterIntent`.
- [x] Fixture run of the gate file. Expected to graduate: `part1: E4 a occurs once`, `part1: E4 b occurs once`. Planted violations: drop the filter (E4 a red); return `sections` unchanged from `currentVolumeSections` (E4 b red).
- [x] Engine check (fixture unset) green. Commit `perf(core): send one copy of the chapter memo and only the current volume`.

### Task 8: Projector limit, by Question 1 (engine branch)

**Depends on:** Task 7
**Rests on:** none
**Files:** 1A: modify `packages/core/src/agents/writer.ts` (`buildSettlerGovernedControlBlock`); test `packages/core/src/__tests__/settler-control-block.test.ts` (create). 1B: modify the gate file (the projector limit constant only).

- [x] Read the operator's ruling on Question 1 under "Rulings". Without one, stop and write a "Blocks" entry.
- [x] 1A. Write the failing test `projector control block leaves out current-state entries` (a context package with one `runtime/current_state#1-a` entry and one `story/author_intent.md` entry; the rendered block names the second and not the first). It reaches the private method through `settleChapterState` with a request-recording stub, as in `state-authority-recovery.test.ts`. Run; expect FAIL. Extend the Task 7 filter with `&& !entry.source.startsWith("runtime/current_state#")`. Run; expect PASS.
- [x] 1B. Change only the projector test's factor from `0.6` to `0.65`, with a comment quoting the ruling's date. This is the operator's change to the frozen gate, so the commit names the ruling.
- [x] Fixture run of the gate file. 1A: expect `part1: projector prompt within 60% of today` to graduate (estimate 0.52). 1B: expect it to graduate at 0.65 (estimate 0.625). If it stays XFAIL, record the ratio under "Blocks" and go on; the planted violation for the graduated test is `promptFacts` returning every fact.
- [x] Commit `perf(core): projector reads current facts from its baseline only` (1A) or `test(core): projector limit 0.65 by operator ruling` (1B).

### Task 9: E6, expire by id and short receipts (engine branch)

**Depends on:** Task 8
**Rests on:** none
**Files:** modify `packages/core/src/agent/recorded-inputs.ts:13-20`, `packages/core/src/agents/settler-tool.ts:60-89`, `packages/core/src/agents/settler-prompts.ts`, `packages/core/src/agents/writer.ts:316-406`; test `packages/core/src/__tests__/settler-tool.test.ts` (create), `packages/core/src/__tests__/recorded-inputs.test.ts` (create).

**Interfaces:**
- Consumes: `promptFacts(facts, chapter): Array<{ fact: CurrentStateFact; index: number }>`.
- Produces:
  - `RecordedInputs.tool<S>(name: string, description: string, parameters: S, prepare: (input: Static<S>) => T, label?: (input: Static<S>) => string): AgentTool`. Receipt: `{ changeId, operation: name, label }` with a label function, `{ changeId, operation: name }` without. The input is no longer echoed.
  - `export type SettlementChanges = Pick<RuntimeStateDelta, "factOps" | "hookOps" | "newHookCandidates">` (the existing `Changes`, exported).
  - `export interface PreissuedReceipt { readonly changeId: number; readonly operation: string; readonly change: unknown }`
  - `export function createSettlementTools(knownHookIds: ReadonlySet<string>, allowNewHooks: boolean, baselineFacts: ReadonlyArray<{ fact: CurrentStateFact; index: number }>, preissued?: SettlementChanges): { tools: AgentTool[]; selectedChanges(ids: readonly number[]): SettlementChanges; preissuedReceipts: ReadonlyArray<PreissuedReceipt> }` (`preissued` is wired in Task 10; here it is accepted and `preissuedReceipts` is `[]`).
  - `export function settlementDelta(chapter: number, changes: SettlementChanges, result: Static<typeof SettlementSelectionSchema>): RuntimeStateDelta` in `settler-tool.ts`, the `RuntimeStateDeltaSchema.parse` now inline at `writer.ts:380-393`.
  - `export function buildSettlementBaseline(baseline: RuntimeStateSnapshot, chapterNumber: number, allowNewHooks: boolean): { text: string; baselineFacts: Array<{ fact: CurrentStateFact; index: number }> }` in `settler-prompts.ts`. `text` is today's `\n\n## Settlement baseline\n…` block with each fact serialised as `{ id: \`f${index + 1}\`, ...fact }`; `baselineFacts` is the `promptFacts` result it used.

- [x] Write failing tests:
  - `recorded-inputs.test.ts`: `receipt carries the label, not the input` (`expect(details).toEqual({ changeId: 1, operation: "t", label: "L" })`); `receipt without a label names the operation only`.
  - `settler-tool.test.ts`: `expire_chapter_fact maps a baseline id to its selector` (baseline facts at stored indexes 0 and 4; `{ factId: "f5" }` then `selectedChanges([1])` gives `factOps.expire` `[{ subject, predicate, object }]` of index 4); `an unknown fact id is refused` (the tool's execute rejects with `code: "STATE_FACT_ID_UNKNOWN"`); `receipts label each settlement operation` (`record_chapter_fact` → `"<subject> / <predicate>"`, `expire_chapter_fact` → the fact id, `update_existing_hook` and `record_hook_transition` → the hookId, `propose_new_hook` → its type).
  - `settler-tool.test.ts`: `the settlement baseline gives each fact its stored id` (`buildSettlementBaseline` on facts where an expired one is dropped; the kept fact at stored index 2 has `id: "f3"`).
- [x] Run; expect FAIL. Implement:
  - `expire_chapter_fact`: parameters `Type.Object({ factId: Type.String({ minLength: 1 }) })`; description `End a baseline fact, by its id, that this chapter ends with no replacement. Recording a new value for the same subject and predicate closes the old one; expire only facts that end with no replacement.`; an unknown id throws `Object.assign(new Error(\`No fact with this ID exists in the settlement baseline: ${id}\`), { code: "STATE_FACT_ID_UNKNOWN", factId: id })`; a known id pushes `{ subject, predicate, object }` of that fact into `factOps.expire`.
  - `buildSettlerSystemPrompt`: append to the English prompt ` Recording a new value for the same subject and predicate closes the old one; expire only facts that end with no replacement.` and to the Chinese one `为同一主体和谓词记录新值会关闭旧值；只有事实结束且没有新值时才使用 expire_chapter_fact。`, both before `${fullCast}`.
  - `writer.ts` `settle`: use `buildSettlementBaseline` for the appended block and pass its `baselineFacts` to `createSettlementTools`; build the delta with `settlementDelta`.
- [x] Run the new tests, `state-authority-recovery.test.ts`, `longform-harness.flow.test.ts`, the `play-*` tests and `superseded-hooks.flow.test.ts`; expect PASS. A test that pinned an echoed receipt input is an intended change; list it in the commit body.
- [x] Fixture run of the gate file: every graduated test stays green (part 2's baseline parser ignores the added `id`).
- [x] Commit `perf(core): expire facts by baseline id and return short receipts`.

### Task 10: E5 core, the correction pass (engine branch)

**Depends on:** Task 9
**Rests on:** none
**Files:** create `packages/core/src/agents/settler-correction.ts`; modify `packages/core/src/agents/settler-tool.ts` (`preissued`), `packages/core/src/agents/writer.ts` (`settleCorrectionState`, extract the shared baseline loading and output assembly from `settleChapterState:264-314`); test `packages/core/src/__tests__/settler-correction.test.ts` (create).

**Interfaces:**
- Consumes: `createSettlementTools`, `SettlementChanges`, `PreissuedReceipt`, `settlementDelta`, `buildSettlementBaseline`, `buildSettlerSystemPrompt` (Task 9); `SettleChapterStateInput`, `WriteChapterOutput` (`agents/writer.ts`).
- Produces (in `agents/settler-correction.ts`):
  - `export type CorrectionTrigger = { readonly kind: "revision"; readonly changedPassages: string } | { readonly kind: "validation"; readonly feedback: string }`
  - `export interface ChangedRange { readonly before: string; readonly after: string }`
  - `export function renderChangedPassages(ranges: ReadonlyArray<ChangedRange>, language: "zh" | "en"): string`: per range `### Passage <n>\nBefore:\n<before>\nAfter:\n<after>` (zh: `### 段落 <n>\n修改前：\n<before>\n修改后：\n<after>`), joined by `\n\n`.
  - `export function preissuedChanges(previous: RuntimeStateDelta, baseline: RuntimeStateSnapshot, allowNewHooks: boolean): SettlementChanges`: fact ops as they are; hook upserts whose hookId is in the baseline as they are; other hook upserts become `{ type, expectedPayoff, notes }` candidates when `allowNewHooks`, else are dropped; mention/resolve/defer ids not in the baseline are dropped; `previous.newHookCandidates` are kept when `allowNewHooks`.
  - `export function buildCorrectionUserPrompt(params: { chapterNumber: number; title: string; content: string; baselineBlock: string; receipts: ReadonlyArray<PreissuedReceipt>; trigger: CorrectionTrigger; language: "zh" | "en" }): string`. Exact order: `Correct the projection of Chapter <n> "<title>".` (zh: `修正第<n>章「<title>」的运行时 truth 投影。`); `## Chapter body` (zh `## 本章正文`) and the content; the baseline block; `## Previous projection of this chapter` (zh `## 本章此前的投影`) with the line `These receipts are already recorded for this chapter. Keep each one that still holds; omit each one that is now wrong.` and one `JSON.stringify(receipt)` line per receipt; then `## Changed passages` (zh `## 修改的段落`) with `trigger.changedPassages`, or `## Reconciliation observations` (zh `## 状态对账观察`) with `trigger.feedback`. No Selected Context and no chapter control block.
  - `export async function settleCorrection(params: { submit: StructuredSubmit; book: BookConfig; bookRules: BookRules | null; language: "zh" | "en"; chapterNumber: number; title: string; content: string; baselineSnapshot: RuntimeStateSnapshot; allowNewHooks?: boolean; previous: RuntimeStateDelta; trigger: CorrectionTrigger }): Promise<{ settlement: { postSettlement: string; runtimeStateDelta: RuntimeStateDelta }; usage: TokenUsage }>`, where `StructuredSubmit` is the type of `BaseAgent.submitStructured` bound to the agent. It sends: system `buildSettlerSystemPrompt(...)`; user `buildCorrectionUserPrompt(...)`; system `Receipts 1–<n> are this chapter's earlier projection. Keep every receipt that still holds by listing its number in changeIds, leave out each one that is wrong, and record only new or corrected changes. Then submit the summary and the numbers of all changes to keep.` Tool: `submit_runtime_state_delta`, `SettlementSelectionSchema`, `maxTurns: 24`, `maxTokens: Math.min(16384, defaults.maxTokens)`, `professionalGuidance: false`, as `settle` does.
- Produces (in `agents/writer.ts`):
  - `export interface SettleCorrectionInput extends SettleChapterStateInput { readonly previous: RuntimeStateDelta; readonly trigger: CorrectionTrigger }`
  - `WriterAgent.settleCorrectionState(input: SettleCorrectionInput): Promise<WriteChapterOutput>`: loads the baseline exactly as `settleChapterState` does, calls `settleCorrection`, and builds the output with the same `buildRuntimeStateArtifactsFromSnapshot` call (`allowReapply`, `allowNewHooks` passed through). `validationFeedback` on the input is ignored.
- `createSettlementTools` with `preissued`: before any tool runs, each preissued op is recorded in `RecordedInputs` in this order: fact upserts (`record_chapter_fact`), fact expires (`expire_chapter_fact`, change = the selector), hook upserts (`update_existing_hook`), mentions/resolves/defers (`record_hook_transition`, change = `{ hookId, operation }`), candidates (`propose_new_hook`). `preissuedReceipts` lists them as `{ changeId, operation, change }`, ids 1..n.

- [x] Write failing tests in `settler-correction.test.ts` (HTTP stub replying with OpenAI `tool_calls`, as `state-authority-recovery.test.ts:16-38`):
  - `pre-issued receipts number the earlier operations 1..n`: `preissuedReceipts.map(r => [r.changeId, r.operation])` equals the order above for a delta with one of each.
  - `a new tool call after pre-issued receipts gets receipt n+1`.
  - `keeping every receipt reproduces the earlier delta`: stub submits `changeIds` 1..n; `settleCorrectionState(...).runtimeStateDelta` has the same `factOps` and `hookOps` as `previous` (fact upserts, expires, transitions).
  - `preissuedChanges turns created hooks into candidates` and `preissuedChanges drops created hooks when new hooks are not allowed` (Review focus 2).
  - `the correction prompt has no Selected Context or control block`: the user message contains `## Previous projection of this chapter` and neither `Selected Context` nor `## Chapter Control Inputs`.
  - `a revision trigger renders the changed passages` and `a validation trigger renders the observations` (exact headings above).
- [x] Run; expect FAIL. Implement. Keep `writer.ts` under 800 lines and each function under 50 (extract `loadSettleBaseline(input)` and `settledOutput(input, snapshot, settlement, usage, language)` from `settleChapterState` and reuse both).
- [x] Run the new tests and `state-authority-recovery.test.ts`; expect PASS. Engine check green.
- [x] Commit `feat(core): lean correction pass with pre-issued receipts`.

### Task 11: E5 reconciliation retry (engine branch)

**Depends on:** Task 10
**Rests on:** "The lean pass usually validates"
**Files:** modify `packages/core/src/pipeline/chapter-state-recovery.ts`, `packages/core/src/pipeline/chapter-truth-validation.ts:17-20, 76-93`, `packages/core/src/pipeline/runner.ts:1617-1624` (replay caller); update `packages/core/src/__tests__/state-authority-recovery.test.ts:43-53, 65-69`, `packages/core/src/__tests__/longform-harness.flow.test.ts:324`; test `packages/core/src/__tests__/chapter-state-recovery.test.ts` (create).

**Interfaces:**
- Consumes: `WriterAgent.settleCorrectionState`, `SettleCorrectionInput` (Task 10).
- Produces (in `chapter-state-recovery.ts`):
  - `SettlementRetryParams.writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState">` and a new required `failedDelta: RuntimeStateDelta`.
  - `export const CORRECTION_FALLBACK_CODES: ReadonlySet<string>` = `WORKER_SCHEMA_INVALID`, `WORKER_DOMAIN_INVALID`, `WORKER_RESULT_READBACK_REQUIRED`, `WORKER_FINAL_SUBMISSION_REQUIRED`, `WORKER_RESULT_MISSING`, `MODEL_OUTPUT_LIMIT`, `STATE_CHANGE_RECEIPT_UNKNOWN`, `STATE_FACT_ID_UNKNOWN`, `STATE_HOOK_ID_UNKNOWN`.
  - `export function isCorrectionFallbackError(error: unknown): boolean` (the error's string `code` is in the set).
  - `reconcileChapterStateAfterReview` sequence: correction pass (`trigger: { kind: "validation", feedback }`, `previous: params.failedDelta`, same baseline arguments as today's retry) → validate. Reconciled when consistent. Otherwise, or when the correction call throws a fallback error, one full `settleChapterState` with `validationFeedback: feedback` → validate → today's reconciled/unresolved result. Any other error propagates unchanged, with a comment naming the codes the catch handles (CONTRIBUTING.md:59). A validator error on the correction result returns `unresolved` as today's retry does, with no fallback settle.
- `validateChapterTruthPersistence` widens its `writer` type the same way and passes `failedDelta: persistenceOutput.runtimeStateDelta`; the replay caller passes `failedDelta: output.runtimeStateDelta`.

- [x] Write failing tests in `chapter-state-recovery.test.ts` with `vi.fn` writers and validators:
  - `reconciliation runs the correction pass first` (correction validates → `kind: "reconciled"`, `settleChapterState` not called, `settleCorrectionState` called once with `previous` = `failedDelta` and `trigger.kind === "validation"`).
  - `a rejected correction runs one full settle` (2 validations; `settleChapterState` once with `validationFeedback`).
  - `a schema-invalid correction runs one full settle` (`settleCorrectionState` rejects with `code: "WORKER_SCHEMA_INVALID"`).
  - `a usage-limit error propagates with no further settle` (`code: "CLAUDE_CODE_USAGE_LIMIT"`: rejects with that code; `settleChapterState` not called).
  - `a failed fallback is unresolved` (both validations reject → `kind: "unresolved"`; at most 2 settles inside the helper).
- [x] Run; expect FAIL. Implement; keep the helper functions under 50 lines.
- [x] Update the mocks in `state-authority-recovery.test.ts:43-53, 65-69` and `longform-harness.flow.test.ts:324` to add `settleCorrectionState` and to expect the retry to call it (spec, "Tests whose expectations change"). Run them; expect PASS.
- [x] Second demonstration (spec, Build step 1): in `chapter-state-recovery.test.ts`, `the smallest reconciliation retry` runs a real `WriterAgent` and `StateValidatorAgent` on an HTTP stub with a 2-fact baseline: the first validation rejects one fact, the correction keeps the other receipt and records the fix, the second validation accepts. Print the correction prompt's length next to the full prompt's.
- [x] Engine check green. Commit `feat(core): reconciliation retry uses the correction pass`.

### Task 12: E5 revise path and gate part 3 (engine branch)

**Depends on:** Task 11
**Rests on:** "`editableRanges` match the real text difference" (checked), "The lean pass usually validates"
**Files:** modify `packages/core/src/agents/reviser.ts:27-36, 251-256` (`changedRanges`), `packages/core/src/pipeline/chapter-state-recovery.ts`, `packages/core/src/pipeline/runner.ts:1070-1119`; modify `packages/core/src/__tests__/helpers/token-fixture.ts` (exports only); create the lean gate file; test `packages/core/src/__tests__/chapter-state-recovery.test.ts`.

**Interfaces:**
- Consumes: `ChangedRange`, `renderChangedPassages`, `CorrectionTrigger` (Task 10); `reconcileChapterStateAfterReview`, `isCorrectionFallbackError` (Task 11); `changedSourceRegion(before, after, maxCharsPerSide)` (`utils/source-text.ts:31`); `loadRuntimeStateSnapshotAtChapter`; from `token-fixture.ts`: `openTokenFixture`, `TokenFixture`, `promptChars`, `userText`, `factKey`, and (exported by this task) `startStub(): Promise<Stub>`, `type Stub`, `type Reply`, `agentContext(fx, stub): AgentContext`, `composeChapter11(fx, ctx, stub)`; `TODAY_CHARS` (export it from the gate file, or move it to `token-fixture.ts`, value unchanged).
- Produces:
  - `ReviseOutput.changedRanges?: ReadonlyArray<ChangedRange>`, set by `submitSpotFix` as `contract.ranges.map((range, index) => ({ before: range.content, after: result[replacementFields[index]!]! }))`.
  - In `chapter-state-recovery.ts`:
    - `export function previousDeltaFromSnapshots(baseline: RuntimeStateSnapshot, stored: RuntimeStateSnapshot, chapter: number): RuntimeStateDelta`: fact upserts = stored facts with `validFromChapter === chapter`; fact expires = stored facts with `validUntilChapter === chapter - 1` whose baseline twin (same subject, predicate, `validFromChapter`) is active at `chapter - 1`, unless an upsert has the same subject and predicate; hook upserts = stored hooks absent from the baseline or not deep-equal to it, where a hook that turned `superseded` in this chapter carries only the notes text after the baseline's notes; no mention/resolve/defer; `newHookCandidates: []`; `chapterSummary` = the stored row for `chapter`, if any.
    - `export function leanRevisionRanges(params: { mode: ReviseMode; stored: string; revised: string; changedRanges?: ReadonlyArray<ChangedRange> }): ReadonlyArray<ChangedRange> | undefined`: `undefined` for `rewrite` and `rework`, and when `stored === revised`; ranges = `changedRanges` or the one region `changedSourceRegion(stored, revised, Infinity)` gives (`before.content`, `after.content`); `undefined` when `Σ max(before.length, after.length) > 0.3 * stored.length`.
    - `export interface RevisionSettleParams { writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState">; validator: Pick<StateValidatorAgent, "validate">; book: BookConfig; bookDir: string; chapterNumber: number; title: string; storedContent: string; revisedContent: string; mode: ReviseMode; changedRanges?: ReadonlyArray<ChangedRange>; controlInput: { chapterIntent: string; contextPackage: ContextPackage }; baselineSnapshot: RuntimeStateSnapshot; oldState: string; oldHooks: string; authorityContext?: StateValidationAuthorityContext; language: LengthLanguage; logger?: Pick<Logger, "warn"> }`
    - `export async function settleRevisedChapter(params: RevisionSettleParams): Promise<{ output: WriteChapterOutput; validation: ValidationResult; recovery?: SettlementRetryResult["kind"] }>`. Sequence: when `leanRevisionRanges` gives ranges and `loadRuntimeStateSnapshotAtChapter({ bookDir, chapterNumber, language })` succeeds (any error from it means a full settle; comment says so, spec Q14), run `settleCorrectionState` with `previous = previousDeltaFromSnapshots(baselineSnapshot, stored, chapterNumber)` and `trigger: { kind: "revision", changedPassages: renderChangedPassages(ranges, language) }`, then validate; consistent → return. A fallback error or a rejecting validation → today's path: `settleChapterState` (with `baselineChapter: chapterNumber - 1`), validate, and when it is not consistent `reconcileChapterStateAfterReview` with `failedDelta` = that output's delta, returning `recovery` = its kind. Other errors propagate. All writer calls pass `baselineChapter: chapterNumber - 1`, as the runner does today.
  - Runner: the revise path calls `settleRevisedChapter` in place of lines 1070-1119, keeps its `.catch` decoration around that call (now also covering validation errors there; see Deviations), and keeps `preserveCanonicalRuntimeState` when `recovery === "unresolved"`. The runner grows by no more than 5 lines.

- [x] Gate first. Move lines 1070-1119 of `runner.ts` into `settleRevisedChapter` unchanged in behaviour (one full settle, validate, reconcile) and call it from the runner. Export the `token-fixture.ts` helpers listed above. Engine check green.
- [x] Write the lean gate file (fixture-gated, one shared `beforeAll` per case group). Quote the spec's part 3 sentence (Goal gate, Part 3) above each test. Setup:
  - Open the fixture; `startStub()`; compose chapter 11 with `composeChapter11`. Revised text: `fx.chapter11.content` with its third non-empty paragraph's first sentence followed by ` She paused.`; `changedRanges` = that paragraph before and after.
  - Stub reply for projector requests: when the user text contains `## Previous projection of this chapter`, read the highest `"changeId":` value `n` and submit `submit_runtime_state_delta` with `changeIds` 1..n and the summary fields of `fx.snapshot11`'s chapter-11 row (`postSettlement: ""`). For full projection requests, submit `changeIds: []` with the same summary fields. Count `fullSettles` = projector requests without that heading.
  - Validator: an object `{ validate: vi.fn() }`, scripted per case (accept; reject then accept).
  - Error cases: a writer wrapper `{ settleChapterState: real.settleChapterState.bind(real), settleCorrectionState: () => Promise.reject(Object.assign(new Error("x"), { code })) }` with `code` `WORKER_SCHEMA_INVALID` or `CLAUDE_CODE_USAGE_LIMIT`.
  - "One changed fact" case: `K` = the first fact of `fx.snapshot11` with `validFromChapter === 11`, in stored order. First lean response records `record_chapter_fact` `{ subject: K.subject, predicate: K.predicate, object: K.object + " (revised)" }`; the second submits every pre-issued id except the receipt whose `change` equals K's subject, predicate and object (parsed from the `## Previous projection of this chapter` lines), plus `n + 1`. `factDifferences(a, b)` lists, by `factKey`, every fact whose `object` or `validUntilChapter` differs or that exists on one side only, as `{ key, object }` from `b`.
  - The eight tests and assertions are those under "Goal gate", Part 3, with `LEAN_LIMIT`/`LEAN_BASIS` by the ruling on Question 2 (without one, stop and write a "Blocks" entry).
- [x] Fixture run of the lean gate file: every test XFAIL (red inside its zone). Record each failing line under Part 3 "Fails today with". A setup failure is repaired until it is red inside its zone.
- [x] Write failing unit tests in `chapter-state-recovery.test.ts`: `previousDeltaFromSnapshots turns new facts into upserts`; `previousDeltaFromSnapshots expires a fact closed with no replacement`; `previousDeltaFromSnapshots keeps superseded notes single` (Review focus 3: re-applying the result to the baseline gives the stored hook); `leanRevisionRanges refuses rewrite and rework`; `leanRevisionRanges refuses changes over 30%`; `leanRevisionRanges falls back to the changed region`; `missing stored snapshot runs a full settle` (Review focus 1); `a rejected lean result is followed by today's full settle and single retry` (at most 4 settles: lean, full, correction, full).
- [x] Implement `changedRanges`, `previousDeltaFromSnapshots`, `leanRevisionRanges` and the lean branch of `settleRevisedChapter`. Run the unit tests; expect PASS.
- [x] Fixture run of the lean gate file: all eight XPASS and graduate. Planted violation: `settleRevisedChapter` always calls `settleChapterState`; the two prompt tests go red. Paste the printed settle count and projector characters into "Wave 2 result".
- [x] Engine check green; fixture runs of both gate files green; `node scripts/check-engine-branch.mjs claude/token-usage-engine` (from a cc-branch worktree) exits 0. Commit `feat(core): small revises settle through the correction pass`.

### Task 13: Merge the engine branch into the cc branch

**Depends on:** Task 12
**Rests on:** "The engine branch merges into the fork's `master` without conflicts"
**Files:** merge commit on `claude/token-usage-cc`.

- [x] Push `claude/token-usage-engine`. On `claude/token-usage-cc`: `git merge --no-ff claude/token-usage-engine -m "merge: token-usage engine branch"`. A conflict is resolved in the merge commit, keeping the engine side upstream-shaped, and noted in "Wave 2 result".
- [x] `pnpm check` in a worktree: `check: passed`. Fixture runs of the gate file and the lean gate file on the cc branch: green (the cc branch's own worker path is not used by them).
- [x] Push `claude/token-usage-cc`.

### Task 14: C1, five-minute cache tier (cc branch)

**Depends on:** Task 13
**Rests on:** "Five minutes beats one hour for this workflow"
**Files:** modify `packages/core/src/llm/claude-code/spawn.ts:122-127`.

- [x] In `childEnv`, after stripping, set `env.CLAUDE_CODE_PROMPT_CACHE_TTL = "5m"` unless the parent env sets any of `CLAUDE_CODE_PROMPT_CACHE_TTL`, `FORCE_PROMPT_CACHING_5M`, `ENABLE_PROMPT_CACHING_1H` (non-empty), with a comment citing the spec's C1 and Claude Code ≥ 2.1.242.
- [x] Run the cc gate file: `part4: child env gets the 5-minute cache tier` XPASS → graduate; the three override tests stay green. Planted violation (Task 3's): `childEnv` always sets `5m`; the override tests go red.
- [x] `node scripts/check-engine-branch.mjs claude/token-usage-engine` exits 0. Commit `perf(claude-code): five-minute prompt cache tier`.

### Task 15: C2, end on submit (cc branch)

**Depends on:** Task 14
**Rests on:** "Assistant `message.usage` lines carry the `cache_creation` tier breakdown"
**Files:** modify `packages/core/src/llm/claude-code/mcp-server.ts:12-15, 85-95`, `packages/core/src/llm/claude-code/spawn.ts` (`ClaudeRun`, `ClaudeStreamState`, `settle`, `refusedRun`, `startClaude`, `spawnRun`), `packages/core/src/agent/claude-code-worker.ts:404-434` (`runChild`); modify the cc gate file (Part 4 correction only); update `__tests__/claude-code-worker.flow.test.ts:86, 134-140, 437`, `packages/cli/src/__tests__/claude-code.flow.test.ts:326-333, 392-406`; test `__tests__/claude-code-spawn.test.ts`, `__tests__/claude-code-mcp-server.test.ts`.

**Interfaces:**
- Produces:
  - `ToolServerHandlers.afterCall?(): void`, called on the HTTP response's `finish` event of every POST whose batch held a `tools/call` request.
  - `ClaudeRun.finish(): void`: ends the child after an accepted final submit. `spawnRun` sets `control.finished = true` and kills the tree; `startClaude` forwards it through `later`; `refusedRun` gets a no-op.
  - `ClaudeStreamState.snapshot(exitCode, failed, finished = false)`: with `finished` and no `result` line, `isError` is `false`, `usage` is the per-message-id sum (today's fallback), and `rawUsage` is the sum (`addRawUsage`) of each message id's last raw `usage` object, kept in a new `messageRawUsage: Map<string, Record<string, unknown>>` beside `messageUsage`.
  - `settle`: `failed = Boolean(control.guardError) || ((control.killed || code !== 0) && !control.finished)`; `recordRun` therefore records `ok: true` for a finished run.
  - `runChild` passes `afterCall: () => { if (session.hasSubmitted) child?.finish(); }`.

- [x] Part 4 correction first (see Goal gate, Part 4): change only `submitStep`'s first scripted response to `{ text: "Submitting.", toolCalls: [{ name: TOOL, args: VALID }] }`. Run the cc gate file: `part4: usage is the per-message-id sum` is still XFAIL, now with today's observed value; record it under Part 4.
- [x] Write failing tests: `mcp-server: afterCall runs once the tools/call reply is written`; `spawn: a finished run without a result line is not an error and sums usage per message id` (stream with two assistant lines of one id and one of another); `spawn: a finished run reports summed raw usage`; `worker: a kill after submit is recorded as done` (Review focus 4: ledger `steps 1, failedSteps 0`; a second tool call arriving after submit is answered with `WORKER_RESULT_ALREADY_FINALIZED` and does not throw).
- [x] Run; expect FAIL. Implement. Run; expect PASS.
- [x] Update the listed tests (spec, "Tests whose expectations change"): no second submit after the kill (the `WORKER_RESULT_ALREADY_FINALIZED` branch stays as a guard); runs ended after submit report the summed assistant usage instead of the fake's `result` line.
- [x] Run the cc gate file: `part4: no request after the accepted submit` and `part4: usage is the per-message-id sum` XPASS → graduate; `part4: the step is recorded as done` stays green. Planted violations: no `finish` after submit (the no-request test goes red); sum per assistant line instead of per id (the usage test goes red).
- [x] `pnpm check` green. Commit `perf(claude-code): end the run once the final submit is accepted`.

### Task 16: C3, cache layout (cc branch)

**Depends on:** Task 15
**Rests on:** none
**Files:** modify `packages/core/src/llm/claude-code/messages.ts:23-37`, `packages/core/src/llm/claude-code/spawn.ts:108-120, 436-452`, `packages/core/src/agent/claude-code-worker.ts:392-401`, `packages/core/src/__tests__/fixtures/fake-claude.mjs` (read `--system-prompt-file`); update `__tests__/claude-code-messages.test.ts:16-31`, `__tests__/claude-code.flow.test.ts:80-98`, `__tests__/claude-code-spawn.test.ts:44-48`, `__tests__/claude-code-text.flow.test.ts:60`, `__tests__/claude-code-worker.flow.test.ts:67, 336, 372`.

**Interfaces:**
- Produces:
  - `toClaudePrompt` returns one `{ type: "text" }` block per non-system message, in order, with `CONTINUE_SENTENCE` appended (after `\n\n`) to the last text block when it continues an assistant message; images follow.
  - `claudeArgs(input, mcpConfigArg, persist, systemPromptFile: string)` passes `--system-prompt-file <systemPromptFile>` instead of `--system-prompt <text>`. `spawnRun` writes `input.systemPrompt` to `join(scratch, "system-prompt.txt")` before spawning; the scratch dir is removed at close as today. `assertShellSafeArgs` is unchanged.
  - `assertPromptFits` estimates every text block, not only the first.
  - The fake `claude` reads the system prompt from `--system-prompt-file` (and still accepts `--system-prompt`).

- [x] Write failing tests: `messages: each message is its own block`; `messages: the continue sentence ends the last block`; `spawn: the system prompt goes in a file`(args hold `--system-prompt-file` and no multi-line argument); `worker: the context check counts every text block` (a prompt whose second block alone exceeds the window is refused).
- [x] Run; expect FAIL. Implement. Update the listed tests (spec, "Tests whose expectations change"). Run; expect PASS.
- [x] `pnpm check` green; the cc gate file stays green. Commit `perf(claude-code): one cacheable block per message, system prompt from a file`.

### Task 17: C4, skill rules (cc branch)

**Depends on:** Task 16
**Rests on:** none
**Files:** modify `.claude/skills/inkos/SKILL.md` and `packages/cli/assets/skills/inkos/SKILL.md` (byte-identical).

- [x] Under `## Running`, after the bullet about `write next`, `auto`, `revise` and `short run`, add two bullets holding exactly S1 and S2 (Task 3, in the record file): `Gather every change the user wants for a chapter into one \`inkos revise\` call, with all of them in the instruction text.` and `After a revise, report the audit notes and ask the user before running another revise for minor notes.` Copy the file byte for byte to the cli asset.
- [x] Run `packages/cli/src/__tests__/token-usage-skill-gate.test.ts`: `part4: both skill copies carry the two C4 rules` XPASS → graduate; the byte-identical test stays green. Planted violation: drop S2 from one copy (both tests go red).
- [x] `pnpm check` green; fixture runs of all three gate files green; `node scripts/check-engine-branch.mjs claude/token-usage-engine` exits 0. Commit `docs(skill): one revise per chapter`. Push `claude/token-usage-cc`.

### Task 18: `agg.py` chapter comparison (project files, not the repo)

**Depends on:** none
**Rests on:** none
**Files:** modify `/mnt/project-files/token-usage/analysis-scripts/agg.py` (read it again just before writing; other threads may change it); test with a scratch dir under `/tmp`.

**Interfaces:**
- Produces: `python agg.py --window <name>=<startISO>,<endISO> [--window …] [dirs…]`. With windows, sessions are assigned to the window holding their first timestamp `t0`; for each window it prints `fmt(total)` plus a line `processed=<in + cw + out>` (unweighted), and for two windows the ratios `units <b>/<a>` and `processed <b>/<a>` (second over first). Without `--window`, the output is today's.

- [x] Build a scratch `~/.claude/projects`-shaped dir under `/tmp` with two session files of known usage (one per window), run with `--window ch11=…,… --window ch12=…,…` and `ROOT` pointed at the scratch dir (add `AGG_ROOT` env override for this), and check the printed numbers by hand: units use 1.25× for `ephemeral_5m` and 2× for `ephemeral_1h` writes.
- [x] Re-read the file ten seconds after writing. No commit (project file).

## Wave 2 result

Branches: `claude/token-usage-engine` (21bc2d2 → 4f53bb5, engine check green), `claude/token-usage-cc` (origin/master → engine merged d5c75d6 → C1 04b91df, C2 742426f, C3 ff944c5, C4 d42ccec, gate follow-up 47befc6).

Fixture ratios after the wave (cc HEAD, chars of today): projector 0.626 (limit 0.65), validator 0.408 (limit 0.40, marked), writer 0.703, auditor 0.727, reviser 0.696 (limits 0.80), planner 0.537 (no limit). Lean one-paragraph revise: 1 settle (`[lean]`), 78491 projector characters, 0.296 of today's 265239 (today: 1 full settle).

### Names

- `agents/state-validator.ts`: user JSON `{ chapter, targets: <changed only>, unchangedActive: Array<{ id, subject, predicate, object }>, sources }`; module helpers `projectionTargets()`, `promptTargets()`.
- `utils/volume-sections.ts`: `currentVolumeSections<T extends { readonly heading: string }>(sections: ReadonlyArray<T>, chapter: number): T[]`.
- `agent/recorded-inputs.ts`: `RecordedInputs.tool(name, description, parameters, prepare, label?)`; receipts are `{ changeId, operation, label? }`.
- `agents/settler-tool.ts`: `SettlementChanges = Pick<RuntimeStateDelta, "factOps" | "hookOps" | "newHookCandidates">`; `PreissuedReceipt { changeId; operation; change }`; `createSettlementTools(knownHookIds, allowNewHooks, baselineFacts: ReadonlyArray<BaselineFact>, preissued?: SettlementChanges)` → `{ tools, selectedChanges, preissuedReceipts }`; `settlementDelta(chapter, changes, result): RuntimeStateDelta`; `expire_chapter_fact` takes `{ factId }` (`f<index+1>`), unknown id → `STATE_FACT_ID_UNKNOWN`.
- `agents/settler-prompts.ts`: `buildSettlementBaseline(baseline, chapterNumber, allowNewHooks): { text; baselineFacts: Array<{ fact; index }> }`.
- `agents/settler-correction.ts`: `CorrectionTrigger = { kind: "revision"; changedPassages } | { kind: "validation"; feedback }`; `ChangedRange { before; after }`; `StructuredSubmit`; `renderChangedPassages(ranges, language)`; `preissuedChanges(previous, baseline, allowNewHooks): SettlementChanges`; `buildCorrectionUserPrompt({ chapterNumber, title, content, baselineBlock, receipts, trigger, … })`; `settleCorrection({ submit, maxTokens, book, bookRules, language, chapterNumber, title, content, baselineSnapshot, allowNewHooks?, previous, trigger, … })`.
- `agents/writer.ts`: `SettleCorrectionInput extends SettleChapterStateInput { previous: RuntimeStateDelta; trigger: CorrectionTrigger }`; `WriterAgent.settleCorrectionState(input): Promise<WriteChapterOutput>`; private `loadSettleBaseline`, `settledOutput`.
- `pipeline/chapter-state-recovery.ts`: `SettlementRetryParams.failedDelta: RuntimeStateDelta` (required); `CORRECTION_FALLBACK_CODES`; `isCorrectionFallbackError(error): boolean`; `RevisionSettleParams`, `RevisionSettleResult { output; validation; recovery? }`; `previousDeltaFromSnapshots(baseline, stored, chapter): RuntimeStateDelta`; `leanRevisionRanges({ mode, stored, revised, changedRanges? }): ReadonlyArray<ChangedRange> | undefined`; `settleRevisedChapter(params): Promise<RevisionSettleResult>`.
- `ReviseOutput.changedRanges?: ReadonlyArray<ChangedRange>` (spot-fix sets it).
- cc: `childEnv(maxOutputTokens)` sets `CLAUDE_CODE_PROMPT_CACHE_TTL=5m` unless one of `CACHE_TIER_ENV` is set; `ToolServerHandlers.afterCall?(): void`; `ClaudeRun.finish(): void` (ends the child at once); `claudeArgs(input, mcpConfigArg, persist, systemPromptFile)`; `<scratch>/system-prompt.txt`.
- Tests: `helpers/token-fixture.ts` exports `TODAY_CHARS`, `startStub`, `Stub`, `Reply`, `agentContext`, `composeChapter11`; fake `claude` logs `systemPrompt` at start and a `call-sent` event before each tool call; script options `noWait` (no MCP wait before a response) and `messageUsage`; `FakeInvocation.responses`, `.systemPrompt`, `.sentCalls: Array<{ name; args; response }>` (core and cli helpers, identical).
- `/mnt/project-files/token-usage/analysis-scripts/agg.py`: `--window <name>=<startISO>,<endISO>` (repeatable), `AGG_ROOT` env; per session `after_submit` (model requests after an accepted `submit_*` result) and the 5m/1h cache-write split in every total.

### Found

- Graduated (task, planted violation used): part2 validator none of the 77 (T5, unfiltered targets); E4 a (T7, filter dropped); E4 b (T7, `currentVolumeSections` returns all); projector 0.65 (T8, `promptFacts` returns all → 0.884); part 3 all eight (T12, `settleRevisedChapter` → full settle only); part4 5-minute tier (T14, always 5m → override tests red); part4 no request after submit and per-message-id usage (T15, no `finish()` after submit); part4 C4 rules (T17, drop S2 from the asset copy). Final sweep on cc HEAD: each part's planted violation turns its tests red; part 6's scratch commit makes the script exit 1.
- `worker: the context check counts every text block` passes on today's code (today's prompt is one block). It is red only against the new `toClaudePrompt` with the old check, which is how it was seen failing.
- The smallest reconciliation retry: full prompt 2066 characters, correction prompt 2318 (feedback and receipts outweigh the control block in a 2-fact case; the savings appear at book size).

### Mechanisms

- T5: helpers `projectionTargets()`, `promptTargets()`.
- T7: composer +2 lines (1093).
- T8: the projector test's name still says 60%; only the factor changed, as the plan says.
- T9: optional `label` on recorded tools; `baselineFactSelector`, `ExpireFactToolSchema`, `EXPIRE_DESCRIPTION`; error code `STATE_FACT_ID_UNKNOWN`; the expire sentence in the en and zh settler prompts.
- T10: `settleCorrection` takes `maxTokens` (the plan's signature lacked it); `StructuredSubmit` typed explicitly (`submitStructured` is protected); `preissuedChanges` skips created hooks without type or payoff (the candidate schema needs them); log line "Phase 2: correcting…".
- T11: `CORRECTION_FALLBACK_CODES`, `isCorrectionFallbackError`, helpers `retrySettleInput`, `correctionAttempt`, `validateRetry`, `logRetryObservations`; a warning when the correction falls back; the runner's revise caller passes `failedDelta`.
- T12: `leanRevisionSettle`, `fullRevisionSettle`, `validateRevision`, `RevisionSettleResult`; a warning when the stored snapshot is missing; `longform-harness` spot-fix test asserts `changedRanges` (added assertion); `TODAY_CHARS` moved into `helpers/token-fixture.ts` (importing the gate file would re-register its tests); part 3 fallback zones corrected to the settle sequence (see Part 3).
- T14: `CACHE_TIER_ENV`.
- T15 (as amended by the final review, d82ce3a and 25840e0): the tool server calls `afterCall` once a tools/call is answered and before the reply is written, and the worker kills the child there (a first version waited for the child's tool-result line, up to 250 ms; with a fake as quick as the real CLI the closing request got out). A finished run without a result line is not an error and sums per-message-id usage (`messageRawUsage`); stdout lines after finish are ignored (else the fake's late result line made usage nondeterministic); a finished run sums the nested `cache_creation` tiers key by key; `FakeInvocation.responses`. The fake can no longer log the reply to the accepted submit, so it logs each call when sent (`sentCalls`), and tests check the sent submit while acceptance shows on the host side (resolved result, persisted chapter or review). Changed assertions: worker tests (happy path, invalid-then-valid, supporting tools, own-response gating, readback refusal, "keeps the first valid result", "accepts the first of two submissions"), `claude-code-review.flow`, worker usage 100/20/120, recover-output-limit usage 1100/220/1320; cli `claude-code.flow` part 1 totals are literal (600 and 840). Gate part 4's submit step uses `noWait` (setup made stricter: the 250 ms version turns it red). New tests: tier-sum per message id; the `WORKER_RESULT_ALREADY_FINALIZED` guard called directly.
- T16: the fake reads `--system-prompt-file` at start and logs it; tests read `invocation.systemPrompt`.
- 47befc6 and d82ce3a: provider-plan gate parts 2, 3 and 6b (cli and core `claude-code.flow`; 2 and 3 are in the spec's list only for usage, 6b not at all) now check the sent submit instead of the fake's reply or result line; the accepted result is shown by the persisted chapter or review. Part 5 (in the spec's list) reads every text block.
- Found by the review (internal): private `preissue()` in `settler-tool.ts` (records the earlier operations as receipts 1..n); module types `SettlementResult` and `Usage` in `settler-correction.ts`.
- 25cb9d7 (final review): the correction pass says "recorded no changes" instead of "Receipts 1–0" when there are none (`receiptInstruction`); gate part 3's usage-limit case asserts the settle sequence `["lean"]` (corrected towards "no further settle runs").

### Fallout

1 file edited only to follow a moved signature (`superseded-hooks.flow.test.ts`, `createSettlementTools` 3rd argument). List: `git diff --name-only 21bc2d2...claude/token-usage-engine -- '*.test.ts'`.

### Open

- Validator size 0.408 > 0.40 (Blocks).
- Part 5 (operator's run) can now be read with `agg.py --window`: it shows the 5m/1h split and sessions with a request after their accepted submit (expected: none). Per-role tiers come from the existing per-system-prompt grouping.
- Studio radar/style runs still log no usage (known gap, no task).

## Result

```
Result: done
Goal gate: green (validator 0.408 against 0.41 by ruling; no marker left); planted violation: fails as expected (parts 1-4, 6 swept on the final branches)
Checks: claude/token-usage-cc pnpm check: passed (6faa30e; comment-only 138462b after it); claude/token-usage-engine build+typecheck+test+test:flows: passed (25cb9d7; 4660d84 moves a comment, typecheck passed); fixture gates on cc: 29 + 2 passed; check-engine-branch: engine-only
Fallbacks fired: Task 5 "if the size test stays XFAIL": ratio recorded under Blocks, no extra cut
Blocks: none (Task 5's validator size settled by the 22:09 ruling)
Deviations from the plan: C2 kills before the reply is written (spec: after it is sent), found by the final review; part 3 fallback zones compare the settle sequence; part 4 setup uses noWait; provider-gate parts 2, 3, 6b and the review flow test check the sent submit plus host-side acceptance; agg.py also reports after-submit requests and the 5m tier (spec part 5)
Review: ready after 2 re-review cycles; rejected findings: projector test name "60%" (renaming a frozen gate test is a block; the ruling comment sits above it), composer.ts over 800 lines (pre-existing; +2 within the plan's allowance), mcp-server ordering test cannot tell the old hook from the new one (dropped: gate part 4 with noWait catches the old ordering, 0 of 27 red now vs ~3 in 7 before)
Needs the operator: nothing (both answered 22:08-22:09 UTC); part 5 is the operator's real run
```

## Later waves

None: wave 2 is the last.

## Blocks

- **Task 5, part 1 validator size (fired, plan's "If the size test stays XFAIL").** On the fixture the validator prompt is 77551 of 189957 characters, 0.408 against the 0.40 limit. `part1: validator prompt within 40% of today` keeps its marker and is red inside its zone (`expected 77551 to be less than or equal to 75982`). Breakdown: system 1751; targets 36081 (35 facts: 20 new + 15 closed by chapter 11; 7 hooks); `unchangedActive` 16401 (43 entries); sources 23263. The JSON is already compact. No validator text was cut beyond the spec (Task 5's rule). Decide item for the operator.

