# Token usage cut implementation plan

**Spec:** `.planning/specs/2026-12-09-token-usage-design.md` (approved, frozen at 57540c7; the builder reads both)
**Approach:** Two branches. `claude/token-usage-engine` starts at upstream state 21bc2d2 and holds only engine commits (E1–E6); `claude/token-usage-cc` starts at `origin/master` (5b2523c), merges the engine branch in, and holds the `claude -p` and skill commits (C1–C4). The plan runs in waves: wave 1 sets up both branches and their checks, writes every gate part that runs on today's code, and builds E1 (Build step 1) on the fixture. Wave 2 builds E2–E6, the lean correction pass with its gate part, and C1–C4.

## For the operator

### Wave 1 built (2026-12-09)

- **Held (answered 20:09 UTC: yes, see Rulings):** the wave review found test guards and two stricter gate checks I had not listed up front. They only make the checks stricter, but the rules want your OK before wave 2 is planned.
  - Yes (recommended): keep them. Wave 2 is planned against the stricter checks: the validator check also reads id-only lists (E2's planned `unchangedActive`), and the doubled-control-text check counts every memo section, not just the goal.
  - No: go back to the plan's original, looser wording for those two checks.
- **Works now:** nothing you can use yet; this is engine work on a branch. Expired facts no longer go into prompts. On your book (chapter 11, baseline chapter 10) the projector's state baseline shrinks from 72k to 39k characters (135 facts down to 60: 58 current plus the 2 closed ones). Whole prompts are now at 0.71 (projector), 0.77 (writer), 0.79 (auditor), 0.77 (reviser) and 0.79 (planner) of today's size.
- **Goal gate:** parts 2 and 6 hold their checks; 6 of the 15 marked tests have passed and are now plain tests (writer, auditor and reviser sizes; "none of the 75" in the projector baseline, the selector candidates and the writer). Still open, for wave 2: projector size (needs 0.60), validator size and validator stale facts (E2), the two duplicates E4 cuts, all `claude -p` checks (C1, C2, C4), and part 3 (lean pass, written in wave 2). Part 5 is your run.
  - Part 1 measures prompt text only, not tool descriptions. Part 4's skill check looks for the two exact sentences fixed in the plan. Part 6 is `scripts/check-engine-branch.mjs` on the cc branch.
- **Decide (answered 20:09 UTC: no, see Rulings):**
  1. Should part 1 also count tool descriptions? Recommended: no, keep counting message text only, as the plan measured it. Yes means re-measuring today's numbers with tools included, and wave 2 can't move text into tool descriptions without it showing.
- **Approve:** nothing.
- **Confirm:**
  - The duplicate checks: the chapter goal and the memo are sent twice to the projector, and volumes 2–4 of `volume_map.md` reach the projector and writer. Wave 2 cuts both. `author_intent.md` is not doubled, so wave 2 leaves it alone.
  - The auditor passes its 80% limit with little room (79.2%), so wave 2 must not add text to the auditor's prompt.
- **Blocked:** nothing.
- **Review:** ready after two fix cycles (1 critical, 2 major fixed, all in gate tests). It checked 12 unlisted mechanisms and found 4 of them itself.
- **Next:** start `harness:plan` with this plan's path for wave 2, after answering Held and Decide.

## Rulings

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
- Differs from the spec wording: E4 tests exist only for duplicates found today. The others go to the build report as "not one". Prompt characters count message content only, not the request's `tools` (tool descriptions and schemas); a change that moves text into a tool description is not measured.

### Part 2: No stale facts

- Spec wording: see spec "Goal gate" part 2 (inputs 135/58/77, 75 + 2; matching by subject + predicate + `validFromChapter`; projector baseline JSON and composer candidates: none of the 75, the 2 closed-key facts appear; writer prompt: none of the 75; validator: none of the 77 already expired at chapter 10, and facts closed by chapter 11 appear as changed targets).
- Runs through: exists today: same harness as part 1, plus a test `outlineSectionSelector` that records each `kind: "current-state"` request's `candidates`.
- Test: same file, seven gate tests (Task 2 gives assertions).
- Fails today with (Task 2): projector baseline carries 75 of the 75 (135 facts); selector candidates 75 of the 75 (135 candidates); writer prompt 75 of the 75 (135 fact excerpts); validator targets carry 77 of the 77 (155 state targets). Unmarked tests pass: the 2 closed-key facts are `Tessaly|core-side bank query|8` and `Scavenger crew|dawn plan (per Wren)|9`.
- Planted violation: drop the closed-key rule from `promptFacts`. Both "keeps the 2 closed-key facts" tests go red.
- Differs from the spec wording: no.

### Part 3: Lean pass

- Runs through: built here: `settleCorrection` / `WriterAgent.settleCorrectionState`, wave 2. Its first task writes this part, test first.
- Differs from the spec wording: to be stated by wave 2.

### Part 4: `claude -p` settings

- Spec wording: "The child env has `CLAUDE_CODE_PROMPT_CACHE_TTL=5m`, unless the parent env sets it. One case per override: with `CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, `FORCE_PROMPT_CACHING_5M=1` or `ENABLE_PROMPT_CACHING_1H=1` in the parent, the child env doesn't get the 5m value from InkOS." / "After an accepted final submit, the fake `claude` is ended before a second request, and the step is recorded as done. Its usage equals the per-message-id sum of the fake's assistant usage." / "The two skill copies (…) are byte-identical, and both carry the two C4 rules."
- Runs through: exists today on `origin/master`: `childEnv` (exported by Task 3), the fake `claude`, the two skill copies.
- Test: `packages/core/src/__tests__/token-usage-cc-gate.flow.test.ts` and `packages/cli/src/__tests__/token-usage-skill-gate.test.ts` (Task 3).
- Fails today with (Task 3, on 5b2523c + gate commit 434b43c): `part4: child env gets the 5-minute cache tier`: `CLAUDE_CODE_PROMPT_CACHE_TTL` is undefined, expected "5m". `part4: no request after the accepted submit`: 2 `response` events, expected 1. `part4: usage is the per-message-id sum`: onUsage reports 1000/200 (the fake's `result` line), expected 200/40 (2 messages × 100/20; after C2, 1 message → 100/20). `part4: both skill copies carry the two C4 rules`: `[[false,false],[false,false]]`. The unmarked override, "done" and byte-identical tests pass.
- Planted violation: `childEnv` always sets `5m` (the override tests go red); no kill after submit (the second-request test goes red).
- Differs from the spec wording: the two C4 rules are checked as the exact sentences fixed in Task 3.

### Part 5: Operator's real run

Manual, after both PRs merge. Wave 2 updates `/mnt/project-files/token-usage/analysis-scripts/agg.py` (tier weights 1.25× / 2×). Not code in the repo.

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

Unchanged from the spec. None could be settled before the build.

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| The engine branch merges into the fork's `master` without conflicts | the merge into the cc branch conflicts | resolve in the cc branch's merge commit, keeping the engine branch upstream-shaped, and note it |
| Assistant `message.usage` lines carry the `cache_creation` tier breakdown | the trajectory's rawUsage for a killed run has no tier object | record totals only for killed runs and note it; the ledger is unaffected |
| The lean pass usually validates | the operator's run shows fallbacks on more than half of lean passes | report it; the spec's bounds still hold, and the operator decides on a follow-up |
| `editableRanges` match the real text difference | `changedSourceRegion` on the same texts covers more than the ranges | use the larger of the two for the 30% rule |
| The semantic selector behaves the same with fewer candidates | gate 2's writer check fails in semantic mode | stop |
| Five minutes beats one hour for this workflow | the operator's run shows many cache misses on reruns 5–60 minutes apart | report it; the operator can set `CLAUDE_CODE_PROMPT_CACHE_TTL=1h`, which C1 respects |

## Review focus

1. A closed key with two expired facts of the same `validUntilChapter`: `promptFacts` keeps exactly one, the later in stored order (Task 4 test `promptFacts keeps one fact per closed key on a tie`).
2. With `INKOS_TOKEN_FIXTURE` unset, the gate files skip cleanly and the engine check stays green (Task 2 step "run without the fixture").
3. Kept facts keep today's candidate ids (`runtime/current_state#<stored index + 1>-…`), so a fact's id does not shift when expired facts before it are dropped (Task 4 test `candidate ids keep stored numbering`).
4. The fixture's own current state is chapter 11. Every capture must run on the chapter-10 rollback, or the "today" numbers mix baselines (Task 2 setup guard: `snapshot10.manifest.lastAppliedChapter === 10` and the composer's loaded snapshot chapter is 10).
5. A stub reply that ends a role's run must not trigger the client's retry loop, or captures double-count (Task 2 setup guard: exactly one request per single-call role).

## Tasks

### Task 1: Branches and checks

**Depends on:** none
**Rests on:** none
**Files:** create branch `claude/token-usage-engine` at 21bc2d2; create `packages/core/src/__tests__/helpers/gate.ts` and `packages/core/src/__tests__/gate-helpers.test.ts` on it, both copied byte-identical from `origin/master`; create branch `claude/token-usage-cc` at `origin/master`.

**Interfaces:**
- Produces: the two branches; `gate.ts` on the engine branch with the exports listed under "Goal gate".

- [x] Create both branches at the commits above.
- [x] On the engine branch, copy the two files with `git show origin/master:<path> > <path>`. Verify with `git diff --no-index <(git show origin/master:<path>) <path>`: no output for either file.
- [x] Run the engine check in a worktree of the engine branch. Expect exit 0 (on 21bc2d2 this planning session saw all four green: test core 819, studio 311, cli 88; test:flows core 193, studio 15, cli 11).
- [x] Run `pnpm check` in a worktree of the cc branch. Expect `check: passed`.
- [x] Commit on the engine branch: `test(core): add goal-gate helpers`.

### Task 2: Fixture harness, gate parts 1 and 2, E4 findings (engine branch)

**Depends on:** Task 1
**Rests on:** none
**Files:** create `packages/core/src/__tests__/helpers/token-fixture.ts`, `packages/core/src/__tests__/token-usage-gate.flow.test.ts`.

**Interfaces:**
- Consumes: `WriterAgent.settleChapterState`, `WriterAgent.writeChapter`, `StateValidatorAgent.validate`, `ContinuityAuditor.auditChapter`, `ReviserAgent.reviseChapter` (mode `"spot-fix"`), `PlannerAgent.planChapter`, `ComposerAgent.composeChapter`, `loadRuntimeStateSnapshotAtChapter`, `withStateProjectionContext`, `chapterDocumentBody` (`utils/chapter-document.ts`), `createLLMClient`.
- Produces (in `token-fixture.ts`):
  - `export const TOKEN_FIXTURE: string | undefined` (= `process.env.INKOS_TOKEN_FIXTURE`)
  - `export interface TokenFixture { root: string; bookDir: string; book: BookConfig; chapter11: { title: string; content: string }; intent11: string; plan11: PlanChapterOutput; snapshot10: RuntimeStateSnapshot; snapshot11: RuntimeStateSnapshot; cleanup(): Promise<void> }`
  - `export async function openTokenFixture(archive: string): Promise<TokenFixture>`. It extracts with `tar -xzf` into `mkdtemp(os.tmpdir())`, takes the single `works/*/source` dir as `bookDir`, and rolls the book's current state back to chapter 10. It copies `story/snapshots/10/state/*` over `story/state/` and `story/snapshots/10/*.md` over `story/`. `plan11` comes from `story/runtime/chapter-0011.plan.json` plus `intentMarkdown: intent11` and `runtimePath`. `intent11` is `story/runtime/chapter-0011.intent.md`.
  - `export interface StubRequest { body: { messages: Array<{ role: string; content: unknown }> } }`
  - `export function promptChars(request: StubRequest): number`, the sum over messages of `content.length` for a string, else `JSON.stringify(content).length`.
  - `export interface RolePrompts { projector: StubRequest; validator: StubRequest; writer: StubRequest; auditor: StubRequest; reviser: [StubRequest, StubRequest]; planner: StubRequest; currentStateCandidates: ReadonlyArray<{ source: string; excerpt: string }>; }`
  - `export async function captureRolePrompts(fx: TokenFixture): Promise<RolePrompts>`. It composes chapter 11 through `ComposerAgent.composeChapter` with an `outlineSectionSelector` and `memorySemanticSelector` that return every candidate, recording the `kind: "current-state"` candidates. No model request is allowed during compose: any is a setup failure. With that context package it calls each role once. The stub records the request and ends the run without a retry. The reviser's first call is answered with `submit_chapter_edit_ranges` naming one paragraph's lines, so its second call is captured. Validator inputs: previous `snapshot10`, proposed `snapshot11`, through `withStateProjectionContext`.
  - `export function factKey(f: { subject: string; predicate: string; validFromChapter: number }): string` (`subject|predicate|validFromChapter`)
  - `export function excerptFactKeys(text: string): string[]`, which parses `subject:` / `predicate:` / `validFromChapter:` line triples out of rendered context or candidate excerpts.

- [x] Write `token-usage-gate.flow.test.ts` with a shared `beforeAll` that opens the fixture and captures once. Setup guards (plain `Error`, outside any zone): `snapshot10.currentState.facts.length === 135`; the derived sets have sizes `SUPERSEDED.size === 75`, `CLOSED.size === 2`, `EXPIRED10.size === 77`; one request per single-call role. Sets: `EXPIRED10` = facts of `snapshot10` with `validUntilChapter !== null && validUntilChapter < 10`; `SUPERSEDED` = those whose subject+predicate has an active fact at 10; `CLOSED` = the rest. Keys via `factKey`.
- [x] Part 1. Quote the spec's sentence above the step. Run the harness once on 21bc2d2 and write the measured `TODAY_CHARS = { projector, validator, writer, auditor, reviser }` constant (reviser = sum of both calls) with a comment naming 21bc2d2 and the date. Write the five marked gate tests listed under Part 1. Print a before/after table, planner included, with `console.log`.
- [x] E4, on today's captures, before writing any E4 test:
  - (a) the chapter control text (`intent11`'s goal line) occurs in both `## Chapter Control Inputs` and Context 1 of the projector prompt;
  - (b) the projector or writer prompt includes `volume_map.md` beyond the current volume (a `## Volume 2` heading occurs);
  - (c) `author_intent.md`'s text occurs twice in the writer prompt.
  For each one found, write a marked gate test `part1: E4 <a|b|c> occurs once` whose zone is `expect(count).toBe(1)` (for b: `expect(otherVolumeHeadings).toBe(0)`). Write each one not found under "Blocks" in this plan as `E4 <x>: not one — <what was found>`. Wave 2 implements the cuts for the found ones.
- [x] Part 2, seven gate tests. Quote the spec's sentence above each:
  - `part2: projector baseline carries none of the 75` (marked): `expect(baselineKeys.filter(k => SUPERSEDED.has(k))).toEqual([])`, where `baselineKeys` are `factKey`s of `currentState.facts` parsed from the projector's `## Settlement baseline` JSON;
  - `part2: projector baseline keeps the 2 closed-key facts` (unmarked): `expect([...CLOSED].filter(k => !baselineKeys.includes(k))).toEqual([])`;
  - `part2: selector candidates carry none of the 75` (marked) and `part2: selector candidates keep the 2 closed-key facts` (unmarked): the same over `excerptFactKeys` of `currentStateCandidates`;
  - `part2: writer prompt carries none of the 75` (marked): the same over `excerptFactKeys` of the writer's user message;
  - `part2: validator carries none of the 77` (marked): over `factKey(t.after)` of the validator's `targets`;
  - `part2: validator shows facts closed by chapter 11 as changed targets` (unmarked): every fact of `snapshot11` with `validUntilChapter === 10` that is `null` in `snapshot10` appears as a target whose `before.validUntilChapter === null` and `after.validUntilChapter === 10`.
- [x] Run with the fixture: `INKOS_TOKEN_FIXTURE=/mnt/project-files/token-usage/book-snapshot.tgz pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/token-usage-gate.flow.test.ts`. Expect every marked test XFAIL and every unmarked one PASS. Record each marked test's failing observed value under its part's "Fails today with" in this plan.
- [x] Planted violations for the three unmarked "keeps/shows" tests: serialise only active facts in the `## Settlement baseline` JSON, and filter composer candidates to active. Both "keeps" tests go red. Make the validator's targets skip facts whose `before` differs; the "shows" test goes red. Revert each.
- [x] Run without the fixture (variable unset): the file reports skipped and the engine check is green.
- [x] Commit `test(core): token-usage goal gate parts 1-2 on the fixture`.

### Task 3: cc-branch gate parts 4 and 6

**Depends on:** Task 1
**Rests on:** none
**Files (cc branch):** modify `packages/core/src/llm/claude-code/spawn.ts:122` (export `childEnv`), modify `packages/core/src/__tests__/fixtures/fake-claude.mjs` (log a `response` event `{ n }` at the start of `runResponse`), create `packages/core/src/__tests__/token-usage-cc-gate.flow.test.ts`, `packages/cli/src/__tests__/token-usage-skill-gate.test.ts`, `scripts/check-engine-branch.mjs`.

**Interfaces:**
- Consumes: `installFakeClaude`, `readFakeLog` (`__tests__/helpers/fake-claude.ts`); the structured-step setup used in `__tests__/claude-code-worker.flow.test.ts`.
- Produces: `export function childEnv(maxOutputTokens: number | undefined): NodeJS.ProcessEnv` (unchanged body); the C4 sentences below; `scripts/check-engine-branch.mjs <ref>`.

C4 sentences, exact (wave 2 adds them to both skill copies):
- S1: `Gather every change the user wants for a chapter into one \`inkos revise\` call, with all of them in the instruction text.`
- S2: `After a revise, report the audit notes and ask the user before running another revise for minor notes.`

- [x] Gate tests, each with the spec's sentence quoted above it:
  - `part4: child env gets the 5-minute cache tier` (marked): with none of the three variables in the parent env (`vi.stubEnv`), `expect(childEnv(undefined).CLAUDE_CODE_PROMPT_CACHE_TTL).toBe("5m")`;
  - `part4: parent CLAUDE_CODE_PROMPT_CACHE_TTL=1h is kept` (unmarked): `.toBe("1h")`;
  - `part4: parent FORCE_PROMPT_CACHING_5M=1 gets no TTL from InkOS` and `part4: parent ENABLE_PROMPT_CACHING_1H=1 gets no TTL from InkOS` (unmarked): `.toBeUndefined()`;
  - `part4: no request after the accepted submit` (marked): fake entry `responses: [{ toolCalls: [<valid submit>] }, { text: "done" }]`; `expect(responseEvents).toBe(1)`, counting `response` events of that invocation;
  - `part4: the step is recorded as done` (unmarked): the step resolves with the submitted result, and its usage-ledger step entry shows success;
  - `part4: usage is the per-message-id sum` (marked): `expect({ promptTokens, completionTokens }).toEqual(<sum of the logged assistant usage per message id>)` (100/20 per response in the fake).
  - In cli: `part4: skill copies are byte-identical` (unmarked) and `part4: both skill copies carry the two C4 rules` (marked): `expect([a, b].map(t => [t.includes(S1), t.includes(S2)])).toEqual([[true, true], [true, true]])`.
- [x] Run both files. Expect marked XFAIL and unmarked PASS. Record the observed values under Part 4 "Fails today with".
- [x] Planted violations: `childEnv` always sets `5m` (the override tests go red); delete `.claude/skills/inkos/SKILL.md`'s last line (the byte-identical test goes red); make the worker report a failure after submit (the "done" test goes red). Revert each.
- [x] `scripts/check-engine-branch.mjs <ref>`: run `git diff --name-only 21bc2d2a9cde9cdbb31a40b970cd96229d35cf71...<ref>`. Exit 1 listing each path under the four forbidden prefixes, and each changed `.ts` file whose content at `<ref>` has an import specifier containing `llm/claude-code/` or `claude-code-worker`. Otherwise exit 0 with `engine branch: engine-only`.
- [x] Verify part 6: run the script on `claude/token-usage-engine`, expect exit 0. Planted: a scratch branch off it with one commit touching `packages/core/src/llm/claude-code/spawn.ts`; expect exit 1 naming that path. Delete the scratch branch.
- [x] `pnpm check` green. Commit `test: token-usage goal gate parts 4 and 6`.

### Task 4: E1, expired facts out of prompts (Build step 1, engine branch)

**Depends on:** Task 2
**Rests on:** "The semantic selector behaves the same with fewer candidates"
**Files:** modify `packages/core/src/state/state-projections.ts:94`, `packages/core/src/state/state-reducer.ts:155-157`, `packages/core/src/agents/state-validator.ts:121`, `packages/core/src/agents/composer.ts:302-306` and `:744-755`, `packages/core/src/agents/writer.ts:355`; test `packages/core/src/__tests__/state-projections.test.ts`.

**Interfaces:**
- Produces (in `state/state-projections.ts`):
  - `export function isActiveFact(fact: CurrentStateFact, chapter: number): boolean` (`validUntilChapter === null || validUntilChapter >= chapter`)
  - `export function promptFacts(facts: ReadonlyArray<CurrentStateFact>, chapter: number): Array<{ fact: CurrentStateFact; index: number }>`, where `index` is the position in `facts` and the result keeps stored order.

- [x] Write failing tests in `state-projections.test.ts`:
  - `promptFacts keeps active facts and drops expired ones on a live key`;
  - `promptFacts keeps only the latest expired fact of a closed key` (two expired facts of one key, `validUntilChapter` 3 and 5 → only the 5);
  - `promptFacts keeps one fact per closed key on a tie` (both 5 → the later in stored order);
  - `promptFacts returns stored indexes in stored order`.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-projections.test.ts`; expect FAIL (`promptFacts` is not exported).
- [x] Implement both functions. Replace the three inline active tests with `isActiveFact` (the reducer passes `delta.chapter`, the projection `state.chapter`, the validator `proposed.currentState.chapter`).
- [x] Composer: `selectCurrentStateEntries` builds candidates from `promptFacts(snapshot.currentState.facts, params.plan.intent.chapter)`, with source `runtime/current_state#${index + 1}-…` from the stored index. Add the test `candidate ids keep stored numbering` (a fact after a dropped expired one keeps its `#n`) to the existing composer or source-selection test file. `estimateSelectedContextTokens` leaves out `reason` for sources starting `runtime/current_state#`.
- [x] Writer `settle`: the `## Settlement baseline` JSON's `currentState` is `{ ...baselineSnapshot.currentState, facts: promptFacts(baselineSnapshot.currentState.facts, params.chapterNumber).map(p => p.fact) }`. Wave 2 (E6) adds ids here.
- [x] Run the state-projections test, the composer/source-selection tests and `state-authority-recovery.test.ts`; expect PASS.
- [x] Demonstration: with the fixture, print the projector `## Settlement baseline` length on 21bc2d2 (from Task 2's capture) and now. Paste both into "Wave 1 result".
- [x] Run the part 1–2 gate file with the fixture. Expected to XPASS and graduate (per `harness:build` "Graduation"): the three part-2 "carry none of the 75" tests for the projector, selector and writer. The validator test stays XFAIL until E2. Part 1 roles graduate only if they reach their limit. Planted violations: `promptFacts` returns all facts (the graduated "none of the 75" tests go red); drop the closed-key rule (both "keeps" tests go red).
- [x] Engine check green; part 6 script exit 0 on the engine branch. Commit `perf(core): keep expired facts out of prompts`.

## Wave 1 result

Branches: `claude/token-usage-engine` (21bc2d2 → 8672ced Task 1, 6c02171 Task 2, 9a0190c Task 4, review fixes c462159, e9b2ebb, d848105, 667c52a, a5ac2d1), `claude/token-usage-cc` (5b2523c → 434b43c Task 3). The engine branch is not merged into the cc branch yet (wave 2). Records on `claude/project-thread-losgjm`.

### Names

- `packages/core/src/state/state-projections.ts`:
  - `export function isActiveFact(fact: CurrentStateFact, chapter: number): boolean`
  - `export function promptFacts(facts: ReadonlyArray<CurrentStateFact>, chapter: number): Array<{ fact: CurrentStateFact; index: number }>` (active facts plus, per subject+predicate with no active fact, the expired one with the highest `validUntilChapter`, the later in stored order on a tie; stored order; `index` = stored position).
  - Callers: `state-reducer.ts` `applyFactOps` (`isActiveFact(fact, delta.chapter)`), `renderCurrentStateProjection` (`state.chapter`), `state-validator.ts` `validateProjection` (`proposed.currentState.chapter`), `composer.ts` `selectCurrentStateEntries` (`promptFacts(..., params.plan.intent.chapter)`, source `runtime/current_state#${index + 1}-…`), `writer.ts` `settle` (baseline JSON `currentState.facts = promptFacts(..., params.chapterNumber).map(p => p.fact)`).
- `packages/core/src/__tests__/helpers/token-fixture.ts` (engine branch):
  - `TOKEN_FIXTURE: string | undefined`
  - `interface TokenFixture { root; bookDir; bookId: string; book: BookConfig; chapter11: { title; content /* body */; document /* stored file, heading included */ }; intent11: string; plan11: PlanChapterOutput; snapshot10; snapshot11: RuntimeStateSnapshot; cleanup(): Promise<void> }`
  - `openTokenFixture(archive: string): Promise<TokenFixture>`
  - `interface StubRequest { body: { messages: Array<{ role: string; content: unknown }> } }`; `promptChars(request: StubRequest): number`; `userText(request: StubRequest): string` (all user messages joined by "\n")
  - `interface RolePrompts { projector; validator; writer; auditor: StubRequest; reviser: readonly [StubRequest, StubRequest]; planner: StubRequest; currentStateCandidates: ReadonlyArray<{ source; excerpt }>; requestCounts: Readonly<Record<string, number>>; composerSnapshotChapter: number }`
  - `captureRolePrompts(fx: TokenFixture): Promise<RolePrompts>`; `factKey(fact)` (`subject|predicate|validFromChapter`); `excerptFactKeys(text: string): string[]`
- `packages/core/src/__tests__/token-usage-gate.flow.test.ts`: `TODAY_CHARS = { projector: 265239, validator: 189957, writer: 197200, auditor: 240193, reviser: 382159 }`, `TODAY_PLANNER_CHARS = 212210`; test names as under "Goal gate" parts 1 and 2, plus `part1: E4 a occurs once`, `part1: E4 b occurs once`.
- cc branch: `export function childEnv(maxOutputTokens: number | undefined): NodeJS.ProcessEnv` (`llm/claude-code/spawn.ts`, body unchanged); fake `claude` logs `{ inv, event: "response", n }` per model request; `packages/core/src/__tests__/token-usage-cc-gate.flow.test.ts`, `packages/cli/src/__tests__/token-usage-skill-gate.test.ts` (constants `S1`, `S2` as in Task 3); `scripts/check-engine-branch.mjs <ref>` (exit 0 "engine branch: engine-only", exit 1 listing paths, exit 2 without a ref).

### Gate status after wave 1 (fixture set)

| Role | 21bc2d2 | after E1 | ratio | limit | test |
| --- | --- | --- | --- | --- | --- |
| projector | 265239 | 188132 | 0.709 | 0.60 | marked |
| validator | 189957 | 189957 | 1.000 | 0.40 | marked |
| writer | 197200 | 152204 | 0.772 | 0.80 | graduated |
| auditor | 240193 | 190248 | 0.792 | 0.80 | graduated |
| reviser (2 calls) | 382159 | 293091 | 0.767 | 0.80 | graduated |
| planner | 212210 | 167214 | 0.788 | none | printed |

- Build step 1 demonstration: the projector's `## Settlement baseline` section is 72166 characters on 21bc2d2 (135 facts) and 39443 after E1 (60 facts: 58 active + the 2 closed-key facts). The composer's current-state candidates go from 135 to 60.
- Graduated (Task 4 made them pass; planted violation for step 1: `promptFacts` returns every fact): `part1: writer prompt within 80% of today`, `part1: auditor prompt within 80% of today`, `part1: reviser prompts within 80% of today`, `part2: projector baseline carries none of the 75`, `part2: selector candidates carry none of the 75`, `part2: writer prompt carries none of the 75`. With the planted violation in, all six went red; dropping the closed-key rule turned both "keeps the 2 closed-key facts" tests red.
- Still marked: part 1 projector, validator, E4 a, E4 b; part 2 validator (all red in their zones with the lines under "Fails today with"); part 4 TTL, no-request, usage-sum, C4 rules.
- Part 6: `node scripts/check-engine-branch.mjs claude/token-usage-engine` exits 0 at 9a0190c; the planted scratch commit touching `packages/core/src/llm/claude-code/spawn.ts` exits 1 naming that path.

### Found

- E4 a is one: the chapter-11 goal occurs twice in the projector prompt (`## Chapter Control Inputs` and Context 1, `runtime/chapter_memo`); the memo body's sections are repeated the same way. Affects wave 2 E4.
- E4 b is one, in complete mode: the volume-map selector candidates are every section, so `## Volume 2 · ` to `## Volume 4 · ` sections (with their chapter-range subsections) reach both the projector and the writer prompt. The headings sit inside `- detail:` lines, not at line start. Affects wave 2 E4.
- E4 c is not one (see Blocks).
- Review notes for wave 2 (minor, not fixed in wave 1): `estimateSelectedContextTokens` already drops the current-state `reason` while the renderer prints it until E3, so E3 should land in the same engine PR; `composer.ts` is 1091 lines (1086 upstream, over the 800-line rule), so E1–E6 growth belongs elsewhere; part 4's usage test derives its expected value from `response` events and has one assistant line per message id, so it cannot tell per-id from per-line summing (C2 should add a response with text plus a tool call); `composerSnapshotChapter` re-reads the disk after compose (equivalent while no `checkpointChapter` is passed); `check-engine-branch.mjs` matches import specifier text in `.ts` files only (a relative `./claude-code/` import from `llm/` is caught only by typecheck).
- The projector needs another ~0.11 of today's size from E3/E4/E6 to reach 0.60; the auditor passes with little margin (0.792 against 0.80), so E3/E4 must not add text to the auditor prompt. The validator is untouched until E2.
- The harness selects every candidate (complete mode), as the operator's books run when the context fits; semantic-mode selection is not exercised by the gate.
- Part 4 today: 2 `response` events per structured step (the closing request), and onUsage reports the fake's `result` line (1000/200), not the per-message sum. Affects wave 2 C2 and the tests listed under "Tests whose expectations change".

### Mechanisms

- `token-fixture.ts`: `TokenFixture.bookId` and `chapter11.document` (the reviser takes the stored document with its heading, as the runner does; the other roles take the body); `RolePrompts.requestCounts` and `composerSnapshotChapter` (for the setup guards of Review focus 4 and 5); exported `userText`.
- The stub ends a role's run with HTTP 400 `token-usage gate: prompt captured` (not retried by the client); a role that rejects with any other error, or resolves, is a setup failure. Agents get `projectRoot` = the extracted root and `bookId` = the work id, as `agentCtxFor` does.
- Capture inputs not fixed by the plan: the projector runs `settleChapterState` with `baselineSnapshot: snapshot10`; the validator's authority context is `story_frame.md`, `book_rules.md` and chapter-10 summaries; the reviser runs `spot-fix` with instruction "Tighten the opening paragraph." and the first call answered with range line 1–1; the auditor gets the composed context package; the planner runs `planChapter` (its own complete-mode context, one request).
- The fixture rollback does not touch `story/memory.db` (it may hold chapter-11 rows); both "today" and "after" runs read it the same way.
- `part1: E4 b` counts `## Volume N · ` headings with N ≠ 1 across the projector and writer user messages.
- Fake `claude`: the `response` event is logged after the MCP wait (30 ms and tool relist) at the start of `runResponse`, so it marks the moment the request would be made; a kill right after the tool result lands before it.
- Part 4 "usage is the per-message-id sum" derives its expected value from the count of `response` events × 100/20, and "the step is recorded as done" reads the ledger through `runInClaudeUsageScope` (steps 1, failedSteps 0). Its planted violation is `recordRun` passing `ok: false` (a throw after setting the result inside `submit` is swallowed as a validation error and does not fail the step).
- `estimateSelectedContextTokens` (composer) leaves out `reason` for `runtime/current_state#` sources (Task 4 step; E3 drops the rendered reason in wave 2).
- New import edges: `state/state-reducer.ts` and `agents/state-validator.ts` import `isActiveFact` from `state/state-projections.ts`.
- Extra unit test `promptFacts treats a fact valid until the chapter as active`.
- Setup guards in `token-usage-gate.flow.test.ts` beyond the plan's list (plain `Error`, outside every zone; found by the review): `settlementBaseline` throws when the projector prompt has no `## Settlement baseline` or no JSON line; selector candidates must each yield one fact key; the writer prompt must carry at least one fact excerpt; the fixture must hold at least one fact closed by chapter 11; the projector baseline must hold more facts than the 2 closed-key ones (review fix d848105); the chapter-11 memo must have sections, each with a prose line (E4 a, a5ac2d1); `validatorFactKeys` throws on an unknown `fact-<n>` id and on any listed entry with fact fields or a `fact…` id it cannot resolve (fails closed, 667c52a).
- Gate corrections after the wave review (towards the spec's wording, assertions added, none removed): `part2: validator carries none of the 77` now reads every `fact-<n>` id in any other array of the validator's user JSON (E2's `unchangedActive` included) besides `targets[].after` (c462159; a planted E2-like change that moves unchanged facts into an id list stays red in the zone); `part1: E4 a occurs once` compares `{ goal, memoSections: per-section counts }` to all 1s instead of the goal count alone (e9b2ebb, 667c52a).

- Review notes not fixed (minor): `validatorFactKeys` reads top-level arrays only; a nested object, number indexes, or an entry with `predicate` but no `subject` would get past it. Wave 2's E2 task should keep `unchangedActive` as the spec shapes it (`{id, subject, predicate, object}`) or extend this check. E4 a samples one prose line per memo section, not every line.
- Checks: engine check (build, typecheck, test, test:flows, fixture unset) green at 9a0190c; review fixes after it touch only the fixture gate file (typecheck and the gate run with the fixture green at a5ac2d1). cc `pnpm check` green at 434b43c.

### Fallout

0 existing files edited only to follow a moved name (`git diff --name-only 21bc2d2...claude/token-usage-engine` and `git diff --name-only 5b2523c...claude/token-usage-cc` list only files named by the tasks).

### Open

- No blocks beyond the E4 c note. The cc branch does not carry the engine commits yet; wave 2 merges it.

## Later waves

| Wave | Scope | Depends on | Written when this is known |
| --- | --- | --- | --- |
| 2 | Engine branch: E2 (validator split, `unchangedActive`), E3 (renderer drops reason and protection line for current-state entries), the E4 cuts Task 2 found, E6 (expire by `factId` with `baselineFacts`, `STATE_FACT_ID_UNKNOWN`, receipt `{changeId, operation, label}`, the prompt sentence), E5 (`agents/settler-correction.ts`, `settleCorrectionState`, `preissued`, revise path with the 30% rule, reconciliation retry, fallback codes, plumbing in `chapter-state-recovery.ts`), gate part 3 written first in E5's task, the engine tests whose expectations change. cc branch: merge the engine branch, C1 (`childEnv` TTL), C2 (kill after submit, summed usage and `rawUsage`), C3 (one block per message, `--system-prompt-file`, `assertPromptFits`), C4 (S1, S2 in both copies), the cc tests whose expectations change, `agg.py` tier weights in project files | wave 1 | `promptFacts`/`isActiveFact` as built; Task 2's E4 findings and `TODAY_CHARS`; part 1 and 2 status after E1; Task 3's fake `response` event |

## Blocks

- E4 c: not one — `author_intent.md` (9,800 characters) occurs once in the writer prompt (in `## User direction`) and once in the projector prompt, on the fixture with every candidate selected. No gate test written; wave 2 leaves it as it is.
