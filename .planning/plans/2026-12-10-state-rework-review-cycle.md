# State rework and review cycle implementation plan

**Spec:** `.planning/specs/2026-12-10-state-reconciliation-review-cycle-design.md` (frozen 3e48203; the builder reads both). This plan covers the spec's **waves 2 and 3**. Spec wave 1 (unblock) is built; its plan and record are `2026-12-10-state-reconciliation-unblock.md` and `.record.md`.
**Approach:** Build wave A (= spec wave 2, engine): corrections get a severity, only blocking ones start a repair; a repair amends the rejected projection by record identity and is re-validated only on what it touched; notes go to the next chapter's settle; the settler is shown the active facts the chapter touches; `write sync --brief` reaches the settler. Build wave B (= spec wave 3): the re-review after a revise is scoped and carries the earlier findings and the original memo goal; written finding criteria and `repairScope`; `settler` and `reviser-selection` model keys (engine); per-role `--effort` and larger output caps on claude-code (cc only); the small items.

Naming: "spec wave 2/3" are the spec's; this plan builds them as **build wave A** (Tasks 1–8) and **build wave B** (Tasks 9–17). Engine work goes on `claude/token-usage-engine`, cc work on `claude/token-usage-cc`, which receives the engine branch by merge, never cherry-pick.

## For the operator

### Build done (2026-12-10)

- **Works now (cc branch, `claude/token-usage-cc` e4550c2):**
  - After a revise, the re-review checks the earlier issues again, lists earlier observations as already seen, reads the chapter's own memo (not the revise brief) and looks only at the changed passages and the lines that depend on them.
  - Review findings follow written criteria: only issues start a revision; an issue can say whether its fix is local or structural, and `inkos review` shows it.
  - `inkos revise` without `--mode` picks spot-fix when every open issue is local, rework when one is structural, otherwise rewrite as before.
  - New model keys: `settler` (settle and correction calls; follows `writer` when unset) and `reviser-selection` (spot-fix line selection; follows `reviser`). `show-models` shows which roles follow which.
  - Effort: `modelOverrides.<role> = {effort: "high"}` (no model needed) and `llm.effort` pass `--effort` to `claude -p`; HTTP providers ignore it with a warning.
  - Review and validation calls on claude-code may write up to 16,384 tokens (HTTP unchanged); a still-template `current_focus.md` is left out of the prompts; spot-fix selects the lines that depend on the changed fact; the long-writing skill has a "Count and story clock" section and the bundled `inkos` skill a "Revise briefs" section; the audit entry against `repairScope` is gone (spec Q20).
- **Goal gate:** spec wave 2 parts 1–7 and wave 3 parts 1–7 all green, no markers left. Each part's code matches its spec sentence; 3.3's "no `--mode`" claim is held by `pickReviseMode` in the gate plus a CLI test, as planned.
- **Decide:** nothing.
- **Approve:** nothing.
- **Confirm:**
  - The memo check after a revise holds for `inkos revise`. When a revise comes with an author request (agent or Studio), the memo is now added beside that request.
  - A revise without a brief whose review finds only observations now changes nothing and reports those observations, instead of revising.
- **Blocked:** nothing.
- **Review:** final review "not ready" (2 major: the skill row dropped `--mode` while the pick can fall back to a full rewrite; the "unless the caller asked" clause had no gate test), both fixed with 11 minors; re-review "ready". It found 4 mechanisms I had not listed (now in "Wave B result").
- **Next:** pull `claude/token-usage-cc` for your next chapters. To measure effort per role, set e.g. `"auditor": {"effort": "high"}` in `modelOverrides`.

## Rulings

- 2026-12-10 12:50 UTC, operator, Wave A Decide 1: "Raise limits (0.67 / 0.42)": token-usage gate part 1 projector limit 0.67, validator 0.42; wave 1 part 5 "fixture prompt chars unchanged" retired (engine 9f370dc; its cc-only counts file removed in the cc merge 3a8c901).
- 2026-12-10 11:23 UTC, operator, Question 1 (wave 1 gate part 5 golden): "A - yes its purpose is done": retire it in Task 1.
- 2026-12-10 11:23 UTC, operator ran the effort check (Opus, same prompt): low 97 output tokens (0 thinking), high 124 (16 thinking), ratio 1.28, below the agreed 1.5. `claude --help` names `--effort <level>` but lists no levels. Effort decision pending (rerun with a harder prompt, or drop).
- 2026-12-10 11:25 UTC, rerun with a multi-step arithmetic prompt: low 565 output tokens (553 thinking), high 783 (771 thinking), ratio 1.39; same answer. Operator: "roughly 1.5": effort is kept, Tasks 15–16 and gate part 3.4 are built. Levels (help lists none): `low`, `medium`, `high`, `max`.

## Before the tasks

- **Precondition (checked by Task 1 step 1):** `claude/token-usage-cc` contains engine `ea35e6d` (the token-record and revise re-review fix; another thread is merging it). If not, write a Block and stop.
- `ea35e6d` already gives the re-review the earlier `issue` findings as required checks and the host-verified changed passages (`continuity.ts:84-101`, `runner.ts:~1104-1112`). Wave B builds on that; it does not redo it.
- The repair today: `reconcileChapterStateAfterReview` (`chapter-state-recovery.ts:84`) runs the lean correction (`settleCorrectionState`), validates (`validateRetry`), then one full settle and validation. Wave A keeps that order (the spec's Q10 fallback, wave 1 part 1). The amendment and the scoped re-check apply to the lean correction's output only.

## Goal gate

Gate helpers: `packages/core/src/__tests__/helpers/gate.ts` (`gateAssertions`, `gateTest`, `markedGateTest`, `GateRed`); identical copies in cli and studio. `markedGateTest` is the marker. Each zone holds one `expect(...)` on a plain object built in setup; an action expected to throw today is caught into a value in setup.

Harness: `packages/core/src/__tests__/helpers/state-flag-book.ts` (synthetic book "tide" at chapter 3, OpenAI-chat stub). Task 1 extends it; every extension is additive and off by default, so wave 1's frozen gate tests keep their inputs.

Engine gate files: `packages/core/src/__tests__/state-rework-gate.flow.test.ts` (wave 2), `packages/core/src/__tests__/review-cycle-gate.flow.test.ts` (wave 3). cc gate file: `packages/core/src/__tests__/claude-code-tuning-gate.test.ts` (wave 3 parts 4, 6, and the cc claim of part 3).

### Spec wave 2

#### Part 2.1: a note after a repair is saved, not flagged, and reaches the next settle

- Spec wording: "Given a first validation with a blocking correction on record A, the repair fixes A, and the second validation raises only a note on record B: the chapter is applied with no `STATE_RECORD_DISPUTED`, one `state-projection-review` observation naming B, and B's note appears in chapter n+1's settle prompt. Planted: severity ignored → repair loop."
- Runs through: built here: `severity` on `record_state_correction`; written by Task 3 step 1.
- Test: marked gate tests `w2p1: no flag`, `w2p1: one note names B`, `w2p1: note in chapter 5 settle`. Setup: `scriptSettles([{facts:[A,B]},{facts:[A'],keepPreissued:[2]}])`, `scriptValidations([[{targetId:"fact-0",severity:"blocking"}],[{targetId:"fact-1",severity:"note"}]])`, write chapter 4, then chapter 5. A = `{subject:"lamp",predicate:"state",object:"dark"}`, A' = `{subject:"lamp",predicate:"state",object:"lit"}`, B = `{subject:"tower",predicate:"door",object:"shut"}`.
  - `expect(stateFlags(entry4)).toEqual([])`
  - `expect(entry4.observations.filter(o=>o.code==="state-projection-review").map(o=>o.scope)).toEqual(["tower / door / from chapter 4"])`
  - `expect(firstSettlePrompt(chapter 5).includes(B's note reason)).toBe(true)`
- Fails today with: written by Task 3.
- Planted violation: `consistent` computed from all corrections (severity ignored).
- Differs from the spec wording: no.

#### Part 2.2: a note-only projection makes no repair call

- Spec wording: "Given a projection whose only correction is a note, no repair call is made (settle calls = 1). Planted: notes treated as blocking."
- Runs through: built here (Task 3 step 1).
- Test: marked `w2p2: one settle call`: `scriptValidations([[{targetId:"fact-0",severity:"note"}]])`, write chapter 4; `expect({settleCalls: stub.requests.filter(r=>r.kind==="settle"&&r.newCall).length}).toEqual({settleCalls:1})`.
- Planted violation: notes counted as blocking.
- Differs: no.

#### Part 2.3: identity-keyed correction survives a reorder

- Spec wording: "A correction keyed to a record's identity still resolves after the proposed list is reordered. Planted: positional ids."
- Runs through: exists today (`stateFlagsFrom`, `state-flags.ts:63`). Written by Task 1.
- Test: marked `w2p3: flag names B after reorder` (unit, in the gate file): build the correction observation exactly as `validateProjection` records it for `fact-1` of the list `[A,B]` (code `state-reconciliation:fact-1`, first sourceRef `{sourceId:"projection:fact-1",quote:JSON.stringify(target B)}`), validation `{consistent:false,reconciliationRequired:true,observations:[it]}`, proposed snapshot with facts `[B,A]`; `expect(stateFlagsFrom(validation, proposed, "en").map(f=>f.scope)).toEqual(["tower / door / from chapter 4"])`.
- Fails today with: `expected [ 'lamp / state / from chapter 4' ] to deeply equal [ 'tower / door / from chapter 4' ]` (Task 1, 8443238).
- Planted violation: resolve by position.
- Differs: no.

#### Part 2.4: the re-check after a repair reads only what the repair touched

- Spec wording: "After a repair that changed one record, the second validation's prompt contains that record and the original corrections, and none of the records the first validation passed unchanged."
- Runs through: exists today (`writeNextChapter`, stub records each validation request). Written by Task 1.
- Test: setup as part 2.1 but `scriptValidations([[{targetId:"fact-0"}],[]])`; `second = stub.requests.filter(r=>r.kind==="validation"&&r.newCall)[1]`, `text = JSON.stringify(second.messages)`. Three marked gate tests:
  - `w2p4: contains the repaired record`: `expect(text.includes('"object":"lit"')).toBe(true)` (holds today: unmarked)
  - `w2p4: contains the original correction`: `expect(text.includes("Gate reason 1")).toBe(true)`
  - `w2p4: omits records passed unchanged`: `expect(text.includes('"subject":"tower"')).toBe(false)`
- Planted violation (for the unmarked one): drop changed targets from the scoped prompt.
- Fails today with (Task 1): `contains the original correction`: `expected false to be true`; `omits records passed unchanged`: `expected true to be false`. Planted for the unmarked test (targets filtered to `[]`): fails, seen.
- Differs: no.

#### Part 2.5: stale-fact sweep lists the facts the chapter touches

- Spec wording: "The settler prompt for a chapter whose text names a subject with 3 active facts lists those 3 facts with the keep/expire/replace instruction; it lists no fact whose subject the chapter does not name."
- Runs through: exists today (first settle request). Written by Task 1. The block's heading and instruction are fixed in Task 5.
- Test: `seedBookAtChapter3(root,{facts:[keeper/post/"head keeper", keeper/mood/"tired", keeper/keys/"two", orchard/state/"bare"]})` (chapter 3 delta); write chapter 4; `block` = the first settle user message from `## Active facts this chapter touches` to the next `\n## ` or its end (`""` when absent). Marked:
  - `w2p5: lists the 3 facts with the instruction`: `expect({head:block.includes("head keeper"),tired:block.includes("tired"),two:block.includes('"two"'),instruction:block.includes("keep it, expire it or replace it")}).toEqual({head:true,tired:true,two:true,instruction:true})`
  - `w2p5: no unnamed subject` : `expect({block:block!=="",orchard:block.includes("orchard")}).toEqual({block:true,orchard:false})`
- Planted violation: list every active fact.
- Fails today with (Task 1): `expected { head: false, tired: false, …(2) } to deeply equal { head: true, tired: true, …(2) }`; `expected { block: false, orchard: false } to deeply equal { block: true, orchard: false }`.
- Differs: no.

#### Part 2.6: `write sync --brief` reaches the settler

- Spec wording: "`inkos write sync <book> <n> --brief \"X\"`: the settler prompt contains `X`."
- Runs through: exists today: `PipelineRunner` with `externalContext: "X"` (what `--brief` sets, `write.ts:320`), `resyncChapterStateAndAudit(BOOK_ID, 4)` on `seedBookAtChapter3(root,{pendingChapter4:true})`. Written by Task 1.
- Test: marked `w2p6: brief in sync settle`: `expect(JSON.stringify(firstSettleRequest.messages).includes("GATE-BRIEF-X")).toBe(true)`.
- Fails today with (Task 1): `expected false to be true`.
- Differs from the spec wording: yes, runner seam instead of the CLI (the CLI mapping exists today).

#### Part 2.7: a repair leaves uncorrected records byte-identical

- Spec wording: "After a repair of one record, every record the first validation did not correct is byte-identical in the applied snapshot."
- Runs through: exists today. Written by Task 1.
- Test: `scriptSettles([{facts:[A,B]},{facts:[A',{subject:"tower",predicate:"door",object:"open"}]}])` (the repair rewrites B and does not keep its receipt), `scriptValidations([[{targetId:"fact-0"}],[]])`; write chapter 4; `bFirst` = B in the first settle's proposed snapshot (read from the first validation request's targets JSON), `bApplied` = the `tower/door` fact in `story/state` after the save. Marked `w2p7: B byte-identical`: `expect(JSON.stringify(bApplied)).toBe(JSON.stringify(bFirst))`.
- Planted violation: apply the repair's delta as returned.
- Fails today with (Task 1): `expected '{"subject":"tower","predicate":"door"…' to be '{"subject":"tower","predicate":"door"…'` (applied `open`, first `shut`).
- Differs: no.

### Spec wave 3

#### Part 3.1: the re-review carries earlier findings, the memo goal, and no whole-chapter instruction

- Spec wording: "After a revise, the re-review's prompt carries the previous `issue` findings as required checks and the `observation` findings as already seen, carries the original memo goal (not the revise brief), and has no whole-chapter instruction unless the caller asked. Planted: today's hash filter (no prior findings)."
- Runs through: exists today (`reviseDraft`). Written by Task 9.
- Setup: chapter 4 saved (write it with the stub), its index entry given an issue finding `GATE-ISSUE` and an observation finding `GATE-SEEN` (quality, `targetHash` = current hash, cited line 1); `reviseDraft(BOOK_ID, 4, "spot-fix", "GATE-REVISE-BRIEF")`; `rr` = the last review request; `text = JSON.stringify(rr.messages)`.
  - `w3p1: issue as required check` (holds today, unmarked): `expect(text.includes('"reviewQuestions"') && text.includes("GATE-ISSUE")).toBe(true)`; planted: drop `priorFindings`.
  - `w3p1: observation as already seen` (marked): `expect(text.includes('"alreadySeen"') && text.includes("GATE-SEEN")).toBe(true)`
  - `w3p1: memo goal, not the brief` (marked): `expect({goal:memoExcerpt.includes("The keeper keeps the light."),brief:memoExcerpt.includes("GATE-REVISE-BRIEF")}).toEqual({goal:true,brief:false})` where `memoExcerpt` = the `runtime/chapter_memo` entry of the governed context in the request.
  - `w3p1: no whole-chapter instruction` (marked): `expect({audit:text.includes("Audit this chapter"),whole:text.includes("whole-chapter")}).toEqual({audit:false,whole:false})`
- Fails today with (Task 9): alreadySeen `expected false to be true`; memo `expected { goal: false, brief: true } to deeply equal { goal: true, brief: false }` (memo entry is `goal=GATE-REVISE-BRIEF | GATE-REVISE-BRIEF`); whole-chapter `expected { audit: true, whole: false } to deeply equal { audit: false, whole: false }`. Unmarked `issue as required check` fails with `priorFindings: []` planted.
- Differs: no.

#### Part 3.2: knock-on line is in the re-review's scope

- Spec wording: "Planted knock-on case: a revise that fixes finding F but contradicts a line outside the changed region that depends on F; the re-review receives that dependent line in its scope."
- Runs through: exists today. Written by Task 9. Chapter 4 text = `STUB_CHAPTER`; F cites line 4 (the bell); the stub's range replacement changes line 4 (`OTHER_ANSWERS`); line 3 (the logged hour) is the dependent line.
  - `w3p2: dependent line reaches the re-review` (holds today, unmarked): `expect(text.includes("She wrote the hour in the log")).toBe(true)`; planted: send only the changed passages.
  - `w3p2: scope names dependent lines` (marked): `expect(text.includes("lines that state or depend on")).toBe(true)`
- Fails today with (Task 9): `expected false to be true`. Unmarked test fails with the chapter source dropped from a host-verified re-review (planted).
- Differs: yes, split in two (see entry).

#### Part 3.3: review criteria, `repairScope`, issue-only revise, mode pick, audit

- Spec wording: "The review tool schema accepts `repairScope`; its description contains the issue/observation criteria; only `issue` findings start a revise; `inkos revise` with no `--mode` on a chapter whose open issues are all `local` runs spot-fix, and rework when one is `structural`; `pnpm check`'s semantic audit passes with the `repairScope` entry removed."
- Runs through: schema, description and issue-only exist today (Task 9); the mode pick is built here (Task 12 step 1); the audit runs on cc (Task 17 step 1).
  - `w3p3: schema accepts repairScope` (marked): `expect(Value.Check(SourcedReviewIndexToolSchema.properties.observations.items, {code:"x",summary:"s",assessment:"issue",sourceRefs:[{sourceId:"chapter-4",startLine:1,endLine:1}],repairScope:"local"})).toBe(true)`
  - `w3p3: description has criteria` (marked): `expect(JSON.stringify(SourcedReviewIndexToolSchema).includes("contradicts an established fact")).toBe(true)`
  - `w3p3: observation-only review starts no revise` (marked): stub review returns one `observation` finding; `reviseDraft(BOOK_ID, 4, "polish")` with no brief; `expect({changed:result.changed, reviserCalls}).toEqual({changed:false,reviserCalls:0})`
  - `w3p3: mode pick` (built here, Task 12): `expect([pickReviseMode([local issue]), pickReviseMode([local, structural issue])]).toEqual(["spot-fix","rework"])`, plus the CLI test in Task 12.
  - `w3p3: audit without repairScope` (cc, Task 17): `expect({exit, listed}).toEqual({exit:0, listed:false})` from `node scripts/check.mjs`'s semantic-audit step and the entry list.
- Fails today with (Task 9): schema `expected false to be true` (additionalProperties); description `expected false to be true`; observation-only `expected { changed: undefined, reviserCalls: 1 } to deeply equal { changed: false, reviserCalls: +0 }` (the polish revise goes on to the reviser).
- Differs: no.

#### Part 3.4: effort per role (cc)

- Spec wording: "With `modelOverrides.auditor = {effort: \"high\"}` on claude-code, the fake `claude` receives `--effort high` for the auditor and no `--effort` for the writer; on an HTTP project the same config warns and sends nothing extra. (Dropped with the effort part if the first task finds `--effort` ineffective.)"
- Runs through: built here (Task 15 step 1). Dropped if Rulings say effort is ineffective.
- Differs: no.

#### Part 3.5: settler and reviser-selection keys

- Spec wording: "With `modelOverrides.settler = {model: \"s\"}` the settle and correction calls use `s`, the writer does not; without it they use the writer's. Same for `reviser-selection`."
- Runs through: exists today (`modelOverrides` takes any key; the stub records `model`). Written by Task 9.
  - `w3p5: settler key` (marked): with `{settler:{model:"s"}}` and one validation dispute: `expect({settle:[...new Set(models of settle requests)], draft:[...new Set(models of draft requests)]}).toEqual({settle:["s"],draft:["fixture"]})`
  - `w3p5: settler falls back to writer` (unmarked, holds today): with `{writer:{model:"w"}}`: settle models `["w"]`.
  - `w3p5: reviser-selection key` (marked): spot-fix revise with `{"reviser-selection":{model:"r"}}`: the request offering `submit_chapter_edit_ranges` has model `"r"`, the replacement request does not.
  - `w3p5: reviser-selection falls back to reviser` (unmarked): with `{reviser:{model:"v"}}` both use `"v"`.
- Fails today with (Task 9): settler `expected { settle: [ 'fixture' ], …(1) } to deeply equal { settle: [ 's' ], …(1) }`; reviser-selection `expected { selection: [ 'fixture' ], …(1) } to deeply equal { selection: [ 'r' ], …(1) }`. Unmarked fallbacks fail with the writer and reviser built from another role's context (planted).
- Differs: no.

#### Part 3.6: output caps on claude-code (cc)

- Spec wording: "On claude-code the auditor and validator calls carry `maxTokens` 16384; on HTTP they are unchanged."
- Runs through: exists today (spy on `submitStructured` as in `planner-context-dedup.test.ts`). Written by Task 17 step 1 (cc).
  - `w3p6: claude-code caps` (marked): `expect({auditor, validator}).toEqual({auditor:16384, validator:16384})`, where auditor = the `maxTokens` reaching `submitStructured` from `auditChapter`, validator = from `validateProjection`.
  - `w3p6: HTTP unchanged` (unmarked): with provider `openai`, `defaults.maxTokens 64000`: `{auditor:8192, validator:8192}`.
- Differs: yes, see entry (call-level 16384).

#### Part 3.7: small items

- Spec wording: "Small items: a template-equal `current_focus.md` is absent from context; the spot-fix instruction contains the dependent-lines sentence; the long-writing skill and bundled skill contain the new sections."
- Runs through: exists today. Written by Task 9 (engine claims) and Task 17 (bundled skill, cc).
  - `w3p7: template focus absent` (marked): a book whose `current_focus.md` equals `StateManager`'s English template: the planner request and the composer's selected context contain no `Describe what the next 1-3 chapters should prioritize`.
  - `w3p7: spot-fix dependent-lines sentence` (marked): the `submit_chapter_edit_ranges` request contains `Include every line that states or depends on the fact you change.`
  - `w3p7: long-writing skill` (marked): `packages/core/skills/inkos-long-writing/SKILL.md` contains `## Count and story clock`.
  - `w3p7: bundled skill` (cc, marked): `packages/cli/assets/skills/inkos/SKILL.md` and `.claude/skills/inkos/SKILL.md` each contain `## Revise briefs`.
- Fails today with (Task 9, engine claims): template focus `expected { plannerRan: true, …(2) } to deeply equal { plannerRan: true, …(2) }` (template text in the planner and draft requests); spot-fix sentence and long-writing skill `expected false to be true`.
- Differs: no.

## Global constraints

- Upstream-mergeable: new behaviour in new files, small local edits to existing ones. `runner.ts` gets dispatch lines only.
- Engine on `claude/token-usage-engine`; cc on `claude/token-usage-cc` by merge of the engine branch, never cherry-pick.
- Checks: engine = `pnpm build && pnpm typecheck && pnpm test && pnpm test:flows`; cc = `pnpm check`. Fixture gates need `INKOS_TOKEN_FIXTURE` and proxy vars unset.
- No test needs a real `claude` login; tests use the HTTP stub or the fake `claude` binary.
- The repo is public: no book content, names or plot anywhere. Gate books are synthetic (lighthouse "tide").
- Keep green: `state-authority-recovery.test.ts`, `chapter-state-recovery.test.ts`, `longform-harness.flow.test.ts`, `projection-replay.flow.test.ts`, token-usage gate parts 1–3, wave 1 gate parts 1–4, 6–8 (part 5 per Ruling on Question 1), `chapter-token-usage.flow.test.ts`.
- New optional fields only; no storage-format change.
- The validator never writes canon and never proposes replacement records.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Applying a rejected projection breaks no invariant checked later | a later chapter's settle fails on a flagged record | stop |
| The operator's book has chapter 16 saved pending | — | settled by the operator's hand fix (2026-12-10) |
| A revise without `--mode` has a default the host can replace | checked 2026-12-10: true (`revise.ts:25` commander default) | — |
| A record flagged in chapter n is not disputed again in each later chapter | the same identity is flagged in two consecutive chapters | measurement reports those retries separately |
| `--effort` is honoured under `-p --setting-sources ""` | the effort check shows high < 1.5× low output tokens | drop Tasks 15–16 and part 3.4 |

## Review focus

1. A correction that targets a baseline fact (an `unchangedActive` id): the repair may change that fact; the amendment must not revert it. Test in Task 4.
2. A note while the validation is otherwise consistent on the first try (no repair): the note is still saved on the chapter. Test in Task 3.
3. A Chinese book: subject matching for the sweep uses plain substring on the original text (no lowercasing effect). Test in Task 5.
4. A correction naming a record the repair removed: the flag still names it, from the correction's own quote. Test in Task 2.
5. A sync replay with a note on a replayed chapter: the old notes of that chapter are replaced, not duplicated. Test in Task 3.

## Tasks

### Build wave A (spec wave 2, engine; Task 8 merges into cc)

### Task 1: Gate for spec wave 2 (parts 2.3–2.7) and harness extensions

**Depends on:** none
**Rests on:** none
**Files:** modify `packages/core/src/__tests__/helpers/state-flag-book.ts`; create `packages/core/src/__tests__/state-rework-gate.flow.test.ts`; on Question 1 "retire": modify `packages/core/src/__tests__/state-flags-gate.flow.test.ts` (remove part 5's golden test and its fixture file, nothing else).

**Interfaces:**
- Produces (helper, all off by default):
  - `ModelStub.scriptSettles(calls: Array<{ facts: Array<{subject:string;predicate?:string;object?:string}>; keepPreissued?: number[] }>): void` — the k-th settle call (first request of a call) records every listed fact with `record_chapter_fact` (`predicate` default `"state"`, `object` default `"set"`) in one response, then submits the receipts it recorded plus `keepPreissued`. Calls past the list fall back to today's behaviour.
  - `ModelStub.scriptValidations(calls: Array<Array<{ targetId: string; severity?: "blocking" | "note" }>>): void` — the k-th validation call records those corrections (reason `Gate reason <n>: the record contradicts line 1.`, n counting all corrections, `severity` sent only when given), then submits them. Calls past the list submit `[]`.
  - `ModelStub.reviewAnswers(questions: "resolve"): void` — the review stub records one `resolved` observation for each code in a request's `reviewQuestions` (cited line 1) before submitting. Off by default.
  - `seedBookAtChapter3(root, { pendingChapter4?: boolean; facts?: Array<{subject;predicate;object}> })` — `facts` go into chapter 3's delta as upserts.
  - Test helpers in the gate file: `firstSettleRequest(stub, chapterMarker)`, `validationRequests(stub)`.

- [x] Verify the precondition: `git merge-base --is-ancestor ea35e6d origin/claude/token-usage-cc`; on failure write a Block and stop.
- [x] Extend the helper as in Produces; run wave 1 gate file and `chapter-token-usage.flow.test.ts`; expect unchanged results.
- [x] Write the gate tests of parts 2.3, 2.4, 2.5, 2.6, 2.7 as written in "Goal gate", quoting each part's spec sentence above its tests.
- [x] Run `pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-rework-gate.flow.test.ts`; expect every marked test XFAIL (red inside its zone) and `w2p4: contains the repaired record` PASS. Record each failing line under "Fails today with" in the plan.
- [x] Plant: for `w2p4: contains the repaired record`, filter the second validation's targets to `[]` locally; see it fail; revert.
- [x] On Ruling Q1 "retire": delete wave 1 part 5's golden test; on "re-capture": leave it and mark it with a note that Task 17 replaces it (it fails from Task 3 on; record in Blocks as expected).
- [x] Commit.

### Task 2: Record identity of a correction

**Depends on:** Task 1
**Rests on:** none
**Files:** create `packages/core/src/pipeline/record-identity.ts`; modify `packages/core/src/pipeline/state-flags.ts:50-56`; test `packages/core/src/__tests__/record-identity.test.ts`.

**Interfaces:**
- Produces:
  - `type RecordIdentity = { readonly kind: "fact"; readonly subject: string; readonly predicate: string; readonly validFromChapter: number } | { readonly kind: "hook"; readonly hookId: string }`
  - `correctionIdentity(observation: Observation): RecordIdentity | "missing-state-fact" | "missing-hook" | undefined` — from the first sourceRef with `sourceId` starting `projection:`: `missing-*` ids return the string; otherwise parse its quote JSON (`kind` "state" → fact from `after`, "hook" → `after.hookId`); undefined when absent or unparsable.
  - `identityLabel(identity: RecordIdentity): string` — `"<subject> / <predicate> / from chapter <n>"` or the hookId (today's `recordScope` strings).
  - `sameIdentity(a: RecordIdentity, b: RecordIdentity): boolean`
  - `identityOfFact(fact: CurrentStateFact): RecordIdentity`, `identityOfHook(hook: {hookId:string}): RecordIdentity`

- [x] Write failing tests: `correctionIdentity` on a fact quote, a hook quote, `missing-hook`, a malformed quote; `identityLabel` strings as above.
- [x] Implement; `stateFlagsFrom` uses `correctionIdentity(observation)` for the scope (label, or `"chapter"` for missing-* and undefined) instead of re-indexing `proposed`.
- [x] Review focus 4: a correction whose record the applied snapshot no longer holds still gets its label. Test in `state-flags.test.ts`.
- [x] Run the gate file; expect `w2p3` XPASS → graduate it (remove the marker only); wave 1 gate part 1 still PASS.
- [x] Commit.

### Task 3: Severity: blocking vs note

**Depends on:** Task 2
**Rests on:** none
**Files:** create `packages/core/src/agents/correction-severity.ts`; modify `packages/core/src/agents/state-validation-tool.ts:10-18`, `packages/core/src/agents/state-validator.ts:159-196`, `packages/core/src/pipeline/state-flags.ts`, `packages/core/src/pipeline/chapter-projection-replay.ts:~90-97`, `packages/core/src/pipeline/runner.ts` (write path ~1496 and sync callback ~1613: dispatch lines), `packages/core/src/agents/writer.ts` (input field), `packages/core/src/agents/settler-prompts.ts:22-44`; tests `packages/core/src/__tests__/state-validator.test.ts`, `state-flags.test.ts`, `projection-replay.flow.test.ts`.

**Interfaces:**
- Consumes: `correctionIdentity`, `identityLabel` (Task 2).
- Produces:
  - `BLOCKING_CASES = "a wrong number in a resource ledger; wrong ownership or location of something the plot depends on; a wrong statement of what a character knows; a wrong hook status"` and `SEVERITY_LINE = \`A correction is blocking only for ${BLOCKING_CASES}. Every other correction (for example a small distance in a note, or the order of two items) is a note: record it with severity "note".\`` in `correction-severity.ts`.
  - `StateCorrectionToolSchema` gains `severity: Type.Optional(Type.Union([Type.Literal("blocking"), Type.Literal("note")], { description: SEVERITY_LINE }))`.
  - A note is recorded as `{ code: "state-projection-review", category: "execution", assessment: "observation", scope: identityLabel(...) or "chapter", summary: reason, evidence: [], sourceRefs }`; a blocking correction as today. `consistent` = no blocking correction.
  - `STATE_NOTE_CODE = "state-projection-review"` and `stateNotes(observations: ReadonlyArray<Observation>): Observation[]` (code equals it and `scope` set) in `state-flags.ts`.
  - `keepStateFlags` also keeps `stateNotes` of `previous`; `mergeStateFlags(meta, flags, notes?: ReadonlyArray<Observation>)` also replaces the chapter's old notes with `notes` when given.
  - `looseEndsBlock(entry: ChapterMeta | undefined, language: "zh" | "en"): string` — `""` without notes; else `"## Known loose ends from chapter <n>"` (zh `"## 第<n>章遗留的小出入"`) and one line `- <scope>: <summary>` per note.
  - `WriteChapterInput.knownLooseEnds?: string`; `buildSettlerUserPrompt({..., knownLooseEnds?: string})` appends it as a block after the control block when non-empty (absent → byte-identical prompt).
  - Replay `project` callback may return `stateNotes?: Observation[]`.

- [x] Write parts 2.1 and 2.2 as in "Goal gate" (spec sentences quoted). Add only the optional `severity` schema field; run; expect red inside the zone (repair runs, flag saved). Record "Fails today with".
- [x] Unit tests: `validateProjection` with a note-only submission returns `consistent: true` and one `state-projection-review` with the scope label; the system prompt contains `SEVERITY_LINE`; `buildStateReconciliationFeedback` omits notes.
- [x] Implement in `state-validator.ts` (record by severity; `SEVERITY_LINE` appended to the system prompt), `state-flags.ts` (helpers above).
- [x] Write path (`runner.ts`): append `stateNotes(truthValidation.validation.observations)` to the saved observations also when the validation is consistent (review focus 2: test a first-try note); pass `knownLooseEnds: looseEndsBlock(entry n-1, lang)` into `writer.writeChapter`; `writeChapter` passes it to its settle only.
- [x] Sync: the callback returns `stateNotes` of its final validation; the replay merges them per chapter with `mergeStateFlags` (review focus 5 test in `projection-replay.flow.test.ts`).
- [x] Run gate; expect 2.1, 2.2 XPASS → graduate. Wave 1 gate parts 1–4 PASS (default severity is blocking).
- [x] Commit.

### Task 4: A repair amends the rejected projection by identity

**Depends on:** Task 3
**Rests on:** row 1
**Files:** create `packages/core/src/pipeline/projection-amend.ts`; modify `packages/core/src/agents/writer.ts` (one public method), `packages/core/src/pipeline/chapter-state-recovery.ts:24-48, 84-103, 121-137`, callers that build `SettlementRetryParams` (`chapter-truth-validation.ts:211`, `runner.ts` sync callback, `chapter-state-recovery.ts:373`); test `packages/core/src/__tests__/projection-amend.test.ts`.

**Interfaces:**
- Consumes: `correctionIdentity`, `RecordIdentity` (Task 2).
- Produces:
  - `amendRepairDelta(params: { failed: RuntimeStateDelta; repaired: RuntimeStateDelta; corrected: ReadonlyArray<RecordIdentity | "missing-state-fact" | "missing-hook">; baseline: RuntimeStateSnapshot }): RuntimeStateDelta` — start from `failed`; for each corrected fact identity (key subject+predicate) replace failed's upsert/expire ops on that key by repaired's; for each corrected hookId replace its upsert/mention/resolve/defer entries by repaired's; add repaired fact upserts whose key is neither in failed's ops nor an active baseline fact, and repaired hook upserts / new-hook candidates whose hookId is in neither failed nor the baseline; keep failed's `chapterSummary`.
  - `WriterAgent.projectDelta(input: SettleChapterStateInput, delta: RuntimeStateDelta): Promise<WriteChapterOutput>` — `loadSettleBaseline` + `settledOutput` with zero usage; no model call.
  - `SettlementRetryParams.failedSnapshot?: RuntimeStateSnapshot` (the rejected output's snapshot) and `writer: Pick<WriterAgent, "settleChapterState" | "settleCorrectionState" | "projectDelta">`.
  - In `reconcileChapterStateAfterReview`, the lean correction's output is replaced by `writer.projectDelta(retrySettleInput(params), amendRepairDelta({...}))`, `corrected` = identities of the original validation's blocking corrections.

- [x] Unit tests for `amendRepairDelta`: uncorrected upsert kept as failed had it although repaired changed it; corrected record replaced; corrected record dropped when repaired omits it; addition kept; repaired expire of an uncorrected baseline fact reverted; review focus 1 (a corrected baseline fact may change).
- [x] Implement; extend test doubles of `writer` that `Pick` the new method.
- [x] Run gate; expect `w2p7` XPASS → graduate. Wave 1 parts 1 and 5 (if kept) as ruled.
- [x] Commit.

### Task 5: Scoped re-check after a repair

**Depends on:** Task 4
**Rests on:** none
**Files:** modify `packages/core/src/agents/state-validator.ts:13-67,151-197`, `packages/core/src/pipeline/chapter-state-recovery.ts:139-172`; test `state-validator.test.ts`.

**Interfaces:**
- Consumes: `RecordIdentity`, `sameIdentity`, `identityOfFact`, `identityOfHook` (Task 2); `failedSnapshot` (Task 4).
- Produces:
  - `StateValidationAuthorityContext.projection.repair?: { readonly rejected: Pick<RuntimeStateSnapshot,"currentState"|"hooks">; readonly corrections: ReadonlyArray<Observation> }`
  - With `repair`, the user JSON is `{chapter, targets, removedRecords, originalCorrections, sources}`: `targets` = targets whose `after` differs from the same-identity record of `rejected` or has none there (ids still index the full proposed list); `removedRecords` = identity labels in `rejected` absent from proposed; `originalCorrections` = `corrections.map(({scope,summary})=>({record:scope,summary}))`; no `unchangedActive`. One more system message: `This is a re-check after a repair. targets lists only the records the repair changed; originalCorrections are the corrections it answered. Record an original correction again only if the repaired records still do not settle it.`
  - `validateRetry` passes `repair` for the lean correction's output only (not for the full retry).

- [x] Unit test: re-check prompt with one changed record lists only it, lists the original correction, has no `unchangedActive`.
- [x] Implement.
- [x] Run gate; expect part 2.4's two marked tests XPASS → graduate; wave 1 parts 1–4 PASS.
- [x] Commit.

### Task 6: Stale-fact sweep

**Depends on:** Task 3
**Rests on:** none
**Files:** modify `packages/core/src/agents/settler-prompts.ts`, `packages/core/src/agents/writer.ts:~375-395` (`settle`), `packages/core/skills/inkos-long-writing/references/state-projection.md`; test `packages/core/src/__tests__/settler-prompts.test.ts` (create if absent).

**Interfaces:**
- Produces: `buildTouchedFactsBlock(baselineFacts: ReadonlyArray<{fact: CurrentStateFact; index: number}>, chapterNumber: number, content: string, language: "zh" | "en"): string` — active facts (`isActiveFact(fact, chapterNumber - 1)`) whose trimmed subject occurs in `content` (case-insensitive for en; plain substring for zh); `""` when none. en text: `\n\n## Active facts this chapter touches\nBefore submitting, decide for each fact below whether this chapter leaves it as it is, or you keep it, expire it or replace it (expire_chapter_fact, or a new value for the same subject and predicate).\n` then one JSON line `{"id":"f<index+1>","subject","predicate","object"}` per fact. zh heading `## 本章涉及的现有事实`, same instruction in Chinese including `保留、结束或替换`.
- `settle()` appends it after `baseline.text`. The lean correction prompt is unchanged.
- `state-projection.md`, section "Project incrementally": add `Before submitting, go through every active fact whose subject the chapter touches and keep it, expire it or replace it. Facts that state a number, a location, a belief or what someone does not know go stale most often.`

- [x] Unit tests (en and zh, review focus 3): 3 matching facts listed, the unnamed one not; no match → `""`.
- [x] Implement.
- [x] Run gate; expect part 2.5 XPASS → graduate.
- [x] Commit.

### Task 7: `write sync --brief` reaches the settler

**Depends on:** Task 3
**Rests on:** none
**Files:** modify `packages/core/src/agents/writer.ts:52-65,269-284,~360-395`, `packages/core/src/agents/settler-prompts.ts:22-44`, `packages/core/src/pipeline/chapter-state-recovery.ts:24-48,105-119`, `packages/core/src/pipeline/runner.ts` (sync callback, dispatch only); test `packages/core/src/__tests__/settler-prompts.test.ts`.

**Interfaces:**
- Produces: `SettleChapterStateInput.operatorGuidance?: string`; `buildSettlerUserPrompt({..., operatorGuidance?: string})` renders `## Operator guidance for this chapter` (zh `## 作者对本章的说明`) + text right after the reconciliation block when non-empty; `SettlementRetryParams.operatorGuidance?: string`, passed by `retrySettleInput` (full retry only). The sync callback passes `operatorGuidance: chapter.number === target ? this.config.externalContext : undefined` to the first settle and the reconciliation.

- [x] Unit test: prompt with and without guidance (without → byte-identical to today's).
- [x] Implement.
- [x] Run gate; expect part 2.6 XPASS → graduate.
- [x] Run the full engine check; commit; push the engine branch.

### Task 8: Merge wave A into cc

**Depends on:** Tasks 1–7
**Files:** cc branch merge; `packages/core/fixtures/state-flags-fixture-chars.cc.json` only if Ruling Q1 kept part 5.

- [x] `git merge origin/claude/token-usage-engine` on `claude/token-usage-cc` (never cherry-pick); resolve conflicts keeping both sides' behaviour. (3a8c901, after the ruling; pushed.)
- [x] Run `pnpm check`; then with the fixture (`INKOS_TOKEN_FIXTURE=/mnt/project-files/token-usage/book-snapshot.tgz`, proxy vars unset) the token-usage gates; expect green.
- [x] Push; write "Wave A result".

### Build wave B (spec wave 3)

### Task 9: Gate for spec wave 3 (engine parts 3.1, 3.2, 3.3 first three, 3.5, 3.7 engine claims)

**Depends on:** Task 8
**Files:** create `packages/core/src/__tests__/review-cycle-gate.flow.test.ts`; helper: `reviewAnswers("resolve")` (Task 1), plus `ModelStub.reviewFinding(finding: { code: string; assessment: "issue" | "observation" } | null)` (additive; records that one finding).

- [x] Write the tests of parts 3.1, 3.2, 3.3 (schema, description, issue-only), 3.5, 3.7 (focus, spot-fix sentence, long-writing skill) as in "Goal gate", spec sentences quoted.
- [x] Run; expect each marked test XFAIL and each unmarked PASS; record lines. Plant for each unmarked test as named; see it fail; revert.
- [x] Commit.

### Task 10: Scoped re-review

**Depends on:** Task 9
**Files:** create `packages/core/src/pipeline/re-review.ts`; modify `packages/core/src/agents/continuity.ts:30-133`, `packages/core/src/pipeline/runner.ts:~1095-1112, ~2092-2125` (dispatch); test `packages/core/src/__tests__/continuity-re-review.test.ts`.

**Interfaces:**
- Produces:
  - `auditChapter` options gain `alreadySeen?: readonly Observation[]` and `wholeChapter?: boolean`. With `revision` set and `wholeChapter !== true` the first system message is `RE_REVIEW_PROMPT` = `Re-check this revised chapter. Recheck each previous finding. Report new findings only in the changed passages and in lines that state or depend on what they changed. alreadySeen lists earlier observations: do not report them again as issues.` (instead of today's whole-chapter prompt), and the comparison message drops its last sentence (`A narrow edit request …`). The user JSON adds `alreadySeen: [{code,summary}]` when non-empty, and `revisionRequest` when given.
  - `reReviewContext(contextPackage: ContextPackage, memoGoal: string | undefined): ContextPackage` in `re-review.ts` — replaces the `runtime/chapter_memo` entry's excerpt by `goal=<memoGoal>` (from `loadPersistedPlan(bookDir, n)?.memo.goal`; unchanged when undefined).
  - `reviseDraft`'s re-review passes `alreadySeen` = the chapter's `observation` findings (category not execution/scope, current hash), `contextPackage: reReviewContext(...)`, `revisionRequest: revisionIntent`.
- [x] Unit tests on the messages; implement.
- [x] Run gate; 3.1 (three marked), 3.2 (marked) XPASS → graduate.
- [x] Commit.

### Task 11: Finding criteria and `repairScope`

**Depends on:** Task 10
**Files:** modify `packages/core/src/agents/review-tool.ts`, `packages/core/src/models/observation.ts:4-15`, `packages/core/src/agents/correction-severity.ts`, `packages/core/skills/inkos-long-writing/SKILL.md` (review criteria line), `packages/cli/src/commands/review.ts` (print `repairScope`), `packages/core/src/pipeline/runner.ts:~1000-1015` (issue-only); test `review-tool.test.ts` (create if absent).

**Interfaces:**
- Consumes: `BLOCKING_CASES` (Task 3).
- Produces:
  - `REVIEW_FINDING_CRITERIA` in `correction-severity.ts` = `issue: the text contradicts an established fact, the chapter's own text, a book rule or the chapter memo, and a reader would notice; ${BLOCKING_CASES} is always an issue. observation: anything else worth noting, including compatible readings and style alternatives. Only issues start a revision. Summarize passed checks in one line.`
  - `assessment` description in `SourcedReviewToolSchema`/`SourcedReviewIndexToolSchema` = `REVIEW_FINDING_CRITERIA`; optional `repairScope: Type.Union(["local","structural","unknown"] literals, {description:"For an issue: local when fixing it changes a few lines; structural when it needs scenes reordered or rewritten."})` on both, and `repairScope: z.enum(["local","structural","unknown"]).optional()` on `ObservationSchema`.
  - In `reviseDraft`, the non-explicit path keeps only `assessment === "issue"` findings for the "nothing to revise" check and as reviser input.
- [x] Tests; implement. The `repairScope` audit entry is removed in Task 17 (cc runs the audit).
- [x] Run gate; part 3.3 first three XPASS → graduate.
- [x] Commit.

### Task 12: `inkos revise` picks the mode from open issues

**Depends on:** Task 11
**Rests on:** row 3
**Files:** create `packages/core/src/pipeline/revise-mode.ts`; modify `packages/cli/src/commands/revise.ts:25,55`; tests `packages/core/src/__tests__/revise-mode.test.ts`, `packages/cli/src/__tests__/revise-mode.test.ts`.

**Interfaces:**
- Produces: `pickReviseMode(observations: ReadonlyArray<Observation>, currentHash: string): ReviseMode` — open issues = `assessment "issue"`, category not execution/scope, `targetHash === currentHash`; any `structural` → `"rework"`; non-empty and all `local` → `"spot-fix"`; else `DEFAULT_REVISE_MODE`.
- CLI: `--mode` has no commander default; when absent the command reads the chapter's index entry and current hash (`chapterReviewContentHash`) and calls `pickReviseMode`; prints the chosen mode as today.
- [x] Write `w3p3: mode pick` (gate) and the CLI test (no `--mode`, local issues → `spot-fix` passed to the tool); expect red, then implement; graduate.
- [x] Commit.

### Task 13: `settler` and `reviser-selection` keys

**Depends on:** Task 9
**Files:** create `packages/core/src/agents/settler-agent.ts`, `packages/core/src/agents/reviser-selection.ts`; modify `packages/core/src/agents/writer.ts` (constructor option, settle paths), `packages/core/src/agents/settler-correction.ts` (unchanged signature: `submit` given by the writer), `packages/core/src/agents/reviser.ts:~205-212`, `packages/core/src/pipeline/runner.ts:398-402` (fallback) and the WriterAgent/ReviserAgent construction sites (dispatch), `packages/cli/src/commands/config.ts:163`.

**Interfaces:**
- Produces:
  - `class SettlerAgent extends BaseAgent` (name `"settler"`) with `submitSettlement: StructuredSubmit` (public wrapper of `submitStructured`).
  - `new WriterAgent(ctx, { settler?: SettlerAgent })`; `settle()` and `settleCorrection`'s `submit` go through `settler` when given.
  - `class ReviserRangeSelector extends BaseAgent` (name `"reviser-selection"`) with `selectRanges(messages, originalChapter: string, maxTokens: number): Promise<{ ranges; usage }>` holding today's `submit_chapter_edit_ranges` call; `ReviserAgent` constructor option `{ selector?: ReviserRangeSelector }`.
  - `resolveOverride`: `"settler"` falls back to `modelOverrides.writer`, `"reviser-selection"` to `modelOverrides.reviser`.
  - `KNOWN_AGENTS` adds `"settler"`, `"reviser-selection"`, `"planner"`.
  - Runner helper `private writerAgent(bookId: string): WriterAgent` used at every `new WriterAgent(this.agentCtxFor("writer", …))` site.
- [x] Implement; run gate; part 3.5 marked tests XPASS → graduate; unmarked still PASS.
- [x] Commit.

### Task 14: Small engine items

**Depends on:** Task 9
**Files:** create `packages/core/src/utils/control-templates.ts`; modify `packages/core/src/state/manager.ts:64-68` (export the template), `packages/core/src/utils/planning-materials.ts:~70`, `packages/core/src/agents/composer.ts:~630` (focus entry), `packages/core/src/agents/reviser.ts:~208` (description), `packages/core/skills/inkos-long-writing/SKILL.md`.

**Interfaces:**
- Produces: `isTemplateCurrentFocus(text: string): boolean` (trimmed text equals either language's `defaultCurrentFocus` trimmed). Planning materials return `""` and the composer omits the entry when true. Range-selection description gains `Include every line that states or depends on the fact you change.` SKILL.md gains `## Count and story clock` with: `Before revising or continuing, check counts (money, items, people) and the story clock (time of day, days passed) against the last chapter; a change must be stated in the text.`
- [x] Implement; run gate; part 3.7 engine tests XPASS → graduate. Run the engine check; commit; push the engine branch.

### Task 15: Effort on overrides (cc)

**Depends on:** Task 17 step 1 (wave B engine work merged into cc); effort kept by Ruling 2026-12-10 11:25
**Rests on:** row 5
**Files:** modify `packages/core/src/models/project.ts:78-84`, `packages/core/src/pipeline/runner.ts:398-447`, `packages/core/src/agent/claude-code-worker.ts:~420`, `packages/core/src/llm/claude-code/spawn.ts:24-32,114-126`, `packages/cli/src/commands/config.ts:~282` (show-models); test `claude-code-tuning-gate.test.ts`, `claude-code-spawn.test.ts`.

**Interfaces:**
- Produces: `AgentLLMOverrideSchema` gains `effort: z.enum(["low","medium","high","max"]).optional()`, and `model` becomes optional with a refinement requiring `model` or `effort`; `LLMConfigSchema` gains the same optional `effort`. `resolveOverride` returns the base model when `model` is absent; on a claude-code client it sets `defaults.extra.claudeCodeEffort`; on other providers it logs `effort is ignored on HTTP providers (<agent>)` once per agent. `ClaudeRunInput.effort?: string` → `claudeArgs` adds `"--effort", effort`. show-models prints `effort <level>` beside an override that has one.
- [x] Write part 3.4 (spec sentence quoted): fake `claude` argv for auditor contains `["--effort","high"]`, for writer none; HTTP project with the same config: a warning and unchanged request. Expect red; implement; graduate.
- [x] Commit.

### Task 16: Effort on the base `llm` config (cc)

**Depends on:** Task 15
- [x] Test: `llm.effort: "low"` → every claude-code step gets `--effort low` unless an override sets its own. Implement in `createClaudeCodeClient` (`defaults.extra.claudeCodeEffort`). Commit.

### Task 17: cc merge, caps, audit entry, bundled skill

**Depends on:** Task 14 (Tasks 15–16 follow its step 1)
**Files:** cc merge; create `packages/core/src/llm/claude-code/output-caps.ts`; modify `packages/core/src/agents/continuity.ts:118`, `packages/core/src/agents/state-validator.ts:138,192`, `scripts/audit-semantic-patterns.mjs:41`, `packages/cli/assets/skills/inkos/SKILL.md`, `.claude/skills/inkos/SKILL.md`; create `packages/core/src/__tests__/claude-code-tuning-gate.test.ts`.

**Interfaces:**
- Produces: `reviewOutputCap(provider: string): number` (claude-code 8192, else 4096; the reviewer doubles it) and `validatorOutputCap(provider: string): number` (claude-code 16384, else 8192), used as `Math.min(cap, client.defaults.maxTokens)` at the three sites.
- [x] Merge `origin/claude/token-usage-engine` into cc (never cherry-pick); `pnpm check` green.
- [x] Write parts 3.6, 3.3 audit claim, 3.7 bundled-skill claim (spec sentences quoted); expect red; record lines.
- [x] Implement caps; remove the `["repairScope", …]` entry with commit message `audit: drop the repairScope entry; review findings carry repairScope again (spec Q20)`, baseline file unchanged; add to both skill files `## Revise briefs`: `Name the passage, the fact to change and what must stay. Prefer spot-fix for issues marked local; use rework for structural ones.`
- [x] Graduate; then Tasks 15–16 (if ruled); on Ruling Q1 "re-capture", record the new golden of wave 1 part 5's scenario as a plain test `state-prompts-golden.flow.test.ts` (engine) and merge again.
- [x] `pnpm check` and the fixture gates green; push; write "Wave B result".

## Later waves

none: both build waves are written.

## Blocks

- **Task 8 (2026-12-10), blocked, then unblocked by the 12:50 UTC ruling (cc 3a8c901, `pnpm check` with the fixture green).** The merge into cc (local d3275d0, not pushed) passes `pnpm check` without the fixture, but with `INKOS_TOKEN_FIXTURE` three frozen fixture checks are red: token-usage gate part 1 `projector prompt within 60% of today`: `expected 176198 to be less than or equal to 172405` (limit 0.65; now 0.664) and `validator prompt within 40% of today`: `expected 77884 to be less than or equal to 77882` (limit 0.41; now 0.410); wave 1 gate part 5 `fixture prompt chars unchanged`: projector 176198 vs recorded 165990. Cause: Task 6's sweep block (~10.2k chars of facts the snapshot chapter names, already present in the baseline JSON) and Task 3's `SEVERITY_LINE` in the validator system prompt. Tried: compact one-line format (projector 175214, still over); ids only (166359, within, but changes gate 2.5's frozen assertion on fact values). Both fixes change a frozen gate: operator Decide 1. Unblocks: a ruling; then merge, `pnpm check` with the fixture, push cc, Task 9.

## Wave A result

### Names

- `packages/core/src/pipeline/record-identity.ts`: `type RecordIdentity = {kind:"fact";subject;predicate;validFromChapter} | {kind:"hook";hookId}`; `type CorrectionTarget = RecordIdentity | "missing-state-fact" | "missing-hook"`; `correctionIdentity(observation: Observation): CorrectionTarget | undefined`; `identityLabel(identity: RecordIdentity): string`; `sameIdentity(a, b): boolean`; `identityOfFact(fact: Pick<CurrentStateFact,"subject"|"predicate"|"validFromChapter">): RecordIdentity`; `identityOfHook(hook: {hookId: string}): RecordIdentity`.
- `packages/core/src/agents/correction-severity.ts`: `BLOCKING_CASES`, `SEVERITY_LINE` (text as in Task 3). `StateCorrectionToolSchema.severity?: "blocking" | "note"`.
- `packages/core/src/pipeline/state-flags.ts`: `STATE_NOTE_CODE = "state-projection-review"`; `stateNotes(observations): Observation[]` (code + scope set); `mergeStateFlags(meta, flags, notes?)`; `keepStateFlags(previous, next)` (keeps flags and notes); `looseEndsBlock(entry: ChapterMeta | undefined, language): string`; `withFirstValidationNotes(first: ValidationResult, final: ValidationResult): ValidationResult`.
- `packages/core/src/pipeline/projection-amend.ts`: `amendRepairDelta({failed, repaired, corrected: ReadonlyArray<CorrectionTarget>, baseline}): RuntimeStateDelta`.
- `WriterAgent.projectDelta(input: SettleChapterStateInput, delta: RuntimeStateDelta): Promise<WriteChapterOutput>` (no model call).
- `SettlementRetryParams`: `writer: Pick<WriterAgent,"settleChapterState"|"settleCorrectionState"|"projectDelta">`, `failedSnapshot?: RuntimeStateSnapshot`, `operatorGuidance?: string`. `RevisionSettleParams.writer` and `validateChapterTruthPersistence`'s writer have the same Pick. `SettlementRetryResult` (both kinds) gains `repairRecheck?: boolean`.
- `StateValidationAuthorityContext.projection.repair?: {rejected: Pick<RuntimeStateSnapshot,"currentState"|"hooks">; corrections: ReadonlyArray<Observation>}`; `withStateProjectionContext(authority, previous?, proposed?, repair?)`. Re-check user JSON: `{chapter, targets, removedRecords, originalCorrections: [{record, targetId?, summary}], sources}`.
- `packages/core/src/agents/settler-prompts.ts`: `buildTouchedFactsBlock(baselineFacts, chapterNumber, content, language): string`; `buildSettlerUserPrompt({..., knownLooseEnds?, operatorGuidance?})`. `WriteChapterInput.knownLooseEnds?: string`; `SettleChapterStateInput.operatorGuidance?: string`. Replay `project` callback may return `stateNotes?: ReadonlyArray<Observation>`.
- Gate helper `packages/core/src/__tests__/helpers/state-flag-book.ts`: `ModelStub.scriptSettles(calls: ReadonlyArray<ScriptedSettle>)`, `ScriptedSettle = {facts: ReadonlyArray<ScriptedFact>; keepPreissued?: ReadonlyArray<number>}`; `ModelStub.scriptValidations(calls: ReadonlyArray<ReadonlyArray<ScriptedCorrection>>)`, `ScriptedCorrection = ({targetId: string} | {subject: string}) & {severity?: "blocking"|"note"}`; `ModelStub.reviewAnswers(mode: "resolve" | null)` (reads `reviewQuestions` as an object keyed by code); `seedBookAtChapter3(root, {pendingChapter4?, facts?})`; `gateRunner(root, stub, modelOverrides?, options?: {externalContext?})`. Gate file helpers (local): `messageText`, `validationRequests(stub)`, `firstSettleRequest(stub, from = 0)`, `userMessage`.
- Engine branch head: `claude/token-usage-engine` 16b7c1b (pushed). cc unchanged at 7b73b9a.

### Found

- The reducer orders proposed facts (in the gate book B `tower` comes before A `lamp`), so positional ids in the plan's gate setups named the wrong record; gate setups name records by subject. Affects Task 9 (review-cycle gate setups that target records).
- The fixture token gates are the binding size limit for any prompt text wave B adds (Tasks 10, 11, 14 add text to the auditor, reviser and skill). Affects Task 9/17 planning: measure with the fixture after each prompt change.
- Spec parts 2.1 and 2.4 conflict as built (Confirm item): a note on an untouched record cannot be raised in the scoped re-check.

### Mechanisms

- Graduations (planted violation used in step 1 → XFAIL, removed → XPASS, marker off): w2p3 (Task 2): scope resolved by position. w2p1 x3 + w2p2 (Task 3): severity ignored. w2p7 (Task 4): no amendment. w2p4 x2 (Task 5): no repair context; unmarked w2p4 "contains the repaired record" fails with re-check targets forced to `[]`. w2p5 x2 (Task 6): "list every active fact" reaches "no unnamed subject"; for "lists the 3 facts" the block was taken away. w2p6 (Task 7): guidance taken away. `w2p1: chapter 4 is applied` (added after the review, toward the spec wording; holds since wave 1): planted = wave 1's pending save (unapplied chapter fails it). 2.1 and 2.2 were written and seen red in zone before their implementation but committed together with it (be6c7dd); red lines: `expected [ { …(7) } ] to deeply equal []`, `expected [] to deeply equal [ 'tower / door / from chapter 4' ]`, `expected false to be true`, `expected { settleCalls: 2 } to deeply equal { settleCalls: 1 }`.
- Setup repairs (zones unchanged): part 2.4's text joins message contents unescaped (`JSON.stringify(messages)` escaped the quotes the zone looks for); part 2.1 adds a third scripted settle and validation so that with severity ignored the note recurs (the stub's fallback full retry otherwise validated clean); 2.1, 2.4, 2.7 name A by subject (reducer order); 2.1's second validation names B by its full-list id `fact-0` (b07f2d4, Confirm item); 2.4/2.7 setup throws when the request or record is missing.
- `amendRepairDelta`: a `missing-state-fact` (`missing-hook`) correction lets the repair add operations on any key (hook) the rejected delta does not touch, baseline facts included.
- Amendment skipped (lean output applied as before) when `previousProjection` is absent or a blocking correction has no readable `projection:` quote.
- `projectDelta` re-admits created hooks as new-hook candidates (`preissuedChanges`); its output has `postSettlement ""` and zero `tokenUsage` (unread; the call is metered).
- Re-check lists corrected records too, with `targetId` in `originalCorrections`; `REPAIR_RECHECK` text says "the records the repair changed and the records the corrections named" (found by the review: a repair that left the disputed record unchanged passed silently).
- `withFirstValidationNotes`, applied only when the result came from the scoped repair re-check (`repairRecheck`) (found by the review: first-validation notes were lost).
- Sweep matches English subjects as whole words (found by the review: "Al" matched "also").
- `projectionResult` (private, state-validator.ts): observation assembly moved out of `validateProjection` (function size).
- Test fixture edits (found by the review): state-flags.test.ts `correction()` quotes the full target; chapter-state-recovery.test.ts `params()` gains `previousProjection` (turns the amend path on); state-authority-recovery.test.ts outputs gain `runtimeStateDelta`, and its re-check call is asserted to have no `unchangedActive` (`[true,true,true,false]`).
- Wave 1 golden retired (Ruling Q1): test, `GOLDEN_PATH`, `stable()` and fixtures/state-flags-golden.json removed; wave 1 part 5 "fixture prompt chars unchanged" kept (now red with the fixture: Decide 1).

### Fallout

2 files edited only to follow the new writer Pick (`projectDelta` added to a double): `git -C <engine> diff --stat ea35e6d..16b7c1b -- packages/core/src/__tests__/longform-harness.flow.test.ts packages/core/src/__tests__/token-usage-lean-gate.flow.test.ts`.

### Open

- Block Task 8 (Decide 1).
- Notes are passed to the next chapter only on the write path (plan deviation 2); a sync replay or revise saves them without passing them on.
- The sync path's carrying of first-validation notes has no flow test (write path does).

## Wave B result

### Names

- `packages/core/src/pipeline/re-review.ts`: `RE_REVIEW_PROMPT`, `RE_REVIEW_PROMPT_ZH`; `reReviewContext(contextPackage: ContextPackage, memoGoal: string | undefined): ContextPackage`; `alreadySeenFindings(indexed: ReadonlyArray<Observation>, reviewed: ReadonlyArray<Observation>, currentHash: string): Observation[]`.
- `ContinuityAuditor.auditChapter` options gain `alreadySeen?: readonly Observation[]`, `wholeChapter?: boolean`, `revisionRequest?: string`. Runner `collectReviewObservations` auditOptions gain `alreadySeen?`, `revisionRequest?`.
- `packages/core/src/agents/correction-severity.ts`: `REVIEW_FINDING_CRITERIA`. `review-tool.ts`: optional `repairScope: "local"|"structural"|"unknown"` on `SourcedReviewToolSchema`, `SourcedReviewIndexToolSchema` (and so `ArtifactReviewIndexToolSchema`); `ObservationSchema.repairScope?`.
- `packages/core/src/pipeline/revise-mode.ts`: `pickReviseMode(observations, currentHash): ReviseMode`; `readStoredChapterContent(bookDir, chapterNumber): Promise<string>`; `reviseModeForChapter(bookDir, index, chapterNumber?): Promise<ReviseMode>`. Core index exports `pickReviseMode`, `reviseModeForChapter`, `chapterReviewContentHash`.
- `packages/core/src/agents/settler-agent.ts`: `class SettlerAgent` (name `settler`), `submitSettlement: StructuredSubmit`. `new WriterAgent(ctx, {settler?})`.
- `packages/core/src/agents/reviser-selection.ts`: `class ReviserRangeSelector` (name `reviser-selection`), `selectRanges(messages, originalChapter, maxTokens): Promise<{ranges: SelectedRanges; usage}>`, `type SelectedRanges`. `new ReviserAgent(ctx, {selector?})`.
- Runner: `OVERRIDE_FALLBACKS` (`settler`→`writer`, `reviser-selection`→`reviser`); `private writerAgent(bookId)`, `private reviserAgent(bookId)`. cc only: `overrideFor(agent)`, `overrideClient(override)`, `effortWarned`.
- `packages/core/src/utils/control-templates.ts`: `defaultCurrentFocus(language)`, `isTemplateCurrentFocus(text)`.
- cli `config.ts`: `KNOWN_AGENTS` adds `settler`, `reviser-selection`, `planner`; `ROLE_FALLBACKS`.
- cc `packages/core/src/llm/claude-code/output-caps.ts`: `reviewOutputCap(provider)`, `validatorOutputCap(provider)`. cc `models/project.ts`: `ClaudeCodeEffortSchema`, `type ClaudeCodeEffort`; `AgentLLMOverrideSchema` (model optional, `effort?`, refine: model, or effort without baseUrl); `LLMConfigSchema.effort?`. cc `llm/claude-code/client.ts`: `withClaudeCodeEffort(client, effort)`, `claudeCodeEffort(extra)`; `ClaudeRunInput.effort?: string`.
- Gate helper: `ModelStub.reviewFinding(finding | null)`; `StubRequest.toolText`; stub answers `submit_chapter_edit_ranges` (line 7) and fills every offered replacement field. Gate files: engine `review-cycle-gate.flow.test.ts`, cc `claude-code-tuning-gate.test.ts`.
- Heads: engine `claude/token-usage-engine` 5e9b61c; cc `claude/token-usage-cc` 7a0e476 (both pushed; engine full check and fixture gates green, cc `pnpm check` with fixture green).

### Found

- Plan Task 17 step 1 asked for a green `pnpm check` right after the merge; it cannot be green before the `repairScope` audit entry is removed (that failure is the 3.3 audit claim, red today). All suites were green; only the audit step failed.
- The scoped re-review's memo check holds for `reviseDraft` called without execution evidence (the CLI path); under execution evidence the memo entry is replaced by the author request entry (unchanged).
- Fixture ratios after wave B (engine, base 9f370dc → now): projector 0.664→0.663, validator 0.410, writer 0.706, auditor 0.730, reviser 0.697, planner 0.726.

### Mechanisms

- Graduations (planted → XFAIL, removed → XPASS, marker off): w3p1 alreadySeen (runner passes `[]`), memo goal (`reReviewContext` returns its input), no whole-chapter + w3p2 scope names dependent lines (scoped re-review off); w3p3 schema (`repairScope` as `Never`), description (criteria removed), observation-only (all findings start a revise), mode pick (`pickReviseMode` returns the default); w3p5 settler key (writer without settler), reviser-selection key (reviser without selector); w3p7 template focus (`isTemplateCurrentFocus` false), spot-fix sentence (removed), long-writing skill (heading renamed); cc: w3p6 caps (HTTP values), w3p3 audit (entry re-added), w3p7 bundled skill (heading renamed), w3p4 auditor effort (spawn drops `--effort`), w3p4 HTTP (no warning). Unmarked tests fail with their plants: w3p1 issue check (`priorFindings: []`), w3p2 dependent line (chapter source dropped), w3p5 fallbacks (writer/reviser from another role's context), w3p6 HTTP (claude-code caps everywhere).
- Setup repairs (zones unchanged): 3.1/3.2 one setup, GATE-SEEN recorded by the write's review, GATE-ISSUE (F) a copy as issue citing the bell line, `reviewAnswers("resolve")`; text checks use unescaped `messageText`, the memo entry is parsed from the governed context; 3.7 template focus forces the planner by removing chapter 4's plan and adds `plannerRan: true` to the zone object; 3.3 observation-only catches the revise error; 3.4 catches a failure to build a role's context (today an effort-only override throws there).
- Stub: `toolText` (the dependent-lines sentence is a tool description); answers for range selection and replacement fields.
- Scoped first message = `RE_REVIEW_PROMPT` + today's format sentences ("Identify each observation ... An empty observations array is valid."); `RE_REVIEW_PROMPT_ZH`; `revisionRequest` option; `alreadySeenFindings` also takes the fresh review's observations (non-explicit revise).
- `assessment` description = criteria + today's "Use unavailable when ..." sentence; long-writing SKILL.md review-criteria bullet (wording mine); `inkos review` prints ` [repair: <scope>]`; non-explicit revise feeds only issues to the reviser too.
- `readStoredChapterContent` (runner's `readChapterContent` delegates); `reviseModeForChapter`; CLI `--mode` help names the pick.
- Default selector/settler = the agent's own context; settle's `maxTokens` still from the writer's client; unused `TextEditRangeSchema` import removed from reviser.ts.
- `defaultCurrentFocus` moved to control-templates.ts (StateManager delegates); `source-selection.flow.test.ts:74` expected context drops `story/current_focus.md` (the book's focus is the template; spec Q16) — changed assertion.
- show-models: `<role> → as <parent>` for a following role, kept out of "Using default"; prints `effort <level>`, `(project model)` for an effort-only override, `(effort <level>)` beside the default model.
- cc: runner conflict resolution keeps `isStaleClaudeCodeAlias` and the fallback chain; text-transport (chat steps) passes effort too; the audit claim runs `node scripts/check.mjs audit`; caps measured by spying `BaseAgent.prototype.submitStructured`; bundled skill's revise row names `--brief` and the mode pick.

### Fallout

0 files edited only to follow a moved name.

### Open

- Ruling Q1 was "retire", so no re-captured golden (Task 17's last step skipped).

## Result

Result: done
Goal gate: green (engine state-rework-gate + review-cycle-gate, cc claude-code-tuning-gate); planted violation: fails as expected (each part, see "Wave B result" Mechanisms)
Checks: cc `pnpm check` with INKOS_TOKEN_FIXTURE: passed at e4550c2 (includes engine 262218a); engine full check (build, typecheck, test, test:flows) passed at 62a3ff1, later engine fixes covered by the cc check and targeted engine runs
Fallbacks fired: none
Blocks: none
Deviations from the plan: Task 17 step 1's green check before removing the audit entry was impossible (the audit is the 3.3 claim); scoped re-review prompt keeps today's format sentences; finding criteria keep the "unavailable" sentence; effort reaches the text transport too; review fixes listed below
Review: final review not ready → 1 fix cycle → ready; rejected findings: none (left as is: gate 3.3 CLI claim in a non-gate test, the plan's split; `wholeChapter` runner pass-through has no caller yet)
Needs the operator: nothing

Review fixes (found by the review, now mechanisms): bundled skill row keeps `--mode spot-fix` and names the rewrite fallback; gate `w3p1: whole-chapter instruction when the caller asks` and runner `wholeChapter` pass-through; observation-only revise returns its observations; `reReviewContext(pkg, {goal, body?})` carries goal + body (body skipped when equal to the goal) and adds the memo beside an author request; plan-file errors in the re-review are caught; `RE_REVIEW_PROMPT` keeps "against the activated review Skill and supplied governed context"; settler/selector caps clamp to their own client; CLI test runs `set-model settler`; cc: `llm.effort` warns once on HTTP ("effort is ignored on HTTP providers (llm)"); an effort-only settler/reviser-selection override takes its parent role's model; Studio keeps effort-only rows (effort only). Unlisted mechanisms the review found: settle and range-selection calls now log and record evidence as workers `settler` / `reviser-selection` (internal); claude-code-worker `effortOf` (internal); two added CLI tests (rule: test edits, additive).

