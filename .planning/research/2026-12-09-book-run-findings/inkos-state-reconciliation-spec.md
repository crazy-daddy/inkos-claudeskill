# State reconciliation: draft spec

_Status: **Draft, not approved.** Written 2026-12-09 from two investigations of one book run. It is input for a brainstorm session in the InkOS checkout, not a finished design: the open decisions below are the operator's to make, and none of the pre-approval checks (facts, trace, boundary, counter-spec) has been run._

Target repo: this repository at `5b2523cc`. Paths are under `packages/core/src` unless they start with `packages/`.

Companion document: `inkos-review-cycle-handoff.md` covers the review → revise loop and model configuration. This spec owns everything about turning a chapter into story records.

## Goal

A saved chapter's story records are saved with it. A disagreement between the two models that produce and check those records costs at most one small repair, never the whole chapter's records, and never blocks the next chapter without telling the operator what to run.

## Problem

After a chapter is written or revised, the writer agent projects it into facts and hooks ("settlement") and a validator checks the result against the prose. Today:

1. **Any correction fails the whole projection.** `agents/state-validator.ts:171` returns `consistent: corrections.length === 0`. A correction has a reason and source lines but no severity.
2. **The one retry starts over.** `pipeline/chapter-state-recovery.ts:61-77` settles the chapter again from the previous chapter's baseline. The feedback lists each complaint with the single record it cited, but the settler does not get the rest of the rejected projection and produces a new one from scratch.
3. **Complaint ids do not survive the retry.** Targets are numbered by position (`fact-${index}`, `state-validator.ts:120`). The same id can name a different record in the new projection.
4. **The retry is validated from scratch.** A new complaint about a different record fails it, even when the first complaint was fixed.
5. **A second failure discards everything.** `pipeline/chapter-truth-validation.ts:95-97` calls `preserveCanonicalRuntimeState`, which keeps the previous chapter's state and sets `runtimeStateApplied: false`. The chapter is saved with `pendingStateProjection`.
6. **The next chapter refuses to start.** `pipeline/runner.ts:1396-1398` throws "An earlier saved chapter still needs state reconciliation before continuing." The message names neither the chapter nor the command that fixes it (`inkos write sync <book-id> <chapter>`).
7. **The CLI reports success.** `write next` prints "Done." and exits 0 after a discarded projection. Nothing in `packages/cli/src` reads `pendingStateProjection`.

### What it cost in one run (chapters 2–16)

| Measure | Value |
| --- | --- |
| Saves marked `STATE_PROJECTION_UNRESOLVED` | 9, across 6 of 16 chapters |
| `write next` refused to start | after chapters 10, 13 and 16 |
| Projections the validator corrected (chapters 2–14) | 24 of 49 |
| Corrections that were "record still active but the chapter contradicts it" | about two thirds of 39 |
| Share of run cost spent on projection and validation | about 55% ($78 of $142) |
| Cost of one projection plus validation, late in the book | about $3.00 |
| Active facts | 14 after chapter 1, 87 after chapter 15, no drop in between |

The settler is the most expensive agent in the pipeline and is re-run in full after every prose edit, including one-line fixes: two chapters were projected eight times each.

### Why the settler leaves stale facts

Its instructions point one way. The system prompt (`agents/settler-prompts.ts:15`) says "Preserve unrelated state and stable ids", and `packages/core/skills/inkos-long-writing/references/state-projection.md` says "Preserve unrelated facts and stable IDs". Neither tells it to end facts the chapter supersedes. The tool exists (`expire_chapter_fact`, `agents/settler-tool.ts:71`) but nothing directs a sweep. The validator, by contrast, is told to check "any updates it requires but the proposal omitted" (`state-validator.ts:150`). One model is asked to conserve and the other to hunt for omissions.

## Non-goals

- No change to what a fact or hook is, or to the storage format.
- No change to the chapter review (auditor) or to prose revision. See the companion handoff.
- No loosening of the rule that the prose is the evidence for what happened.
- No automatic sync on `write next`. The operator still starts every model run.

## Constraints

- Upstream-mergeable, as in the existing claude-code spec: new behaviour in new files, small local edits to existing ones.
- Tool schemas and their `validate()` callbacks stay the contract; new fields are optional.
- `pnpm test` and `pnpm test:flows` stay green. No test needs a real `claude` login.
- Existing coverage: `__tests__/state-authority-recovery.test.ts`, `__tests__/longform-harness.flow.test.ts`, `__tests__/projection-replay.flow.test.ts`.

## Design

In build order. Parts 1–4 fix the blocking problem; 5–7 cut cost and can wait.

### 1. Repair instead of restarting

- The retry gets the rejected projection (the recorded operations with their receipt numbers) together with the corrections, and is asked to amend only what the corrections require: change a record, expire one, add a missing one.
- Corrections refer to records by stable identity (subject, predicate and `validFromChapter` for facts; `hookId` for hooks), not by list position.
- The second validation checks only records the repair touched, plus a confirmation that each original correction is settled. Records the validator already passed are byte-identical and are not re-opened.

### 2. Severity on corrections

- A correction is either **blocking** or a **note**. Only blocking corrections fail a projection.
- Notes are saved with the chapter and shown to the next settlement as known loose ends.
- The blocking list is open decision A.

### 3. Close stale facts during settlement

- Add to the settler prompt and to `state-projection.md`: before submitting, go through every active fact whose subject the chapter touches and leave it, expire it or replace it. Facts that state a number, a location, a belief or "does not know" are the usual casualties.
- The host can list those facts for the settler; it already has the active facts and the chapter text. Whether to require an explicit answer per listed fact is open decision C.

### 4. Tell the operator

- After a save whose records were not applied, `write next`, `auto` and `revise` print a warning that names the chapter and the exact sync command.
- The "still needs state reconciliation" error names the chapter and the command.
- Exit code after a degraded save is open decision D.
- `write sync --brief` either reaches the settler or is removed. Today `_resyncChapterArtifactsLocked` (`pipeline/runner.ts:1584-1587`) takes only `allowNewHooks`; the brief is passed as `externalContext` and never read. The settler gets the book rules and nothing else (`runner.ts:1612-1614`).

### 5. Do not re-project a whole chapter after a local edit

- `pipeline/runner.ts:1071` re-settles the full revised chapter after every revision. With part 1 in place, a revision with known edit ranges can use the same repair path: give the settler the chapter's accepted projection and the changed ranges, and ask only for operations those ranges affect.
- When an edit touches no recorded fact, skip projection.

### 6. One name for the validator

- The validator is created with the override key `"stateValidator"` at `runner.ts:1070` and `"state-validator"` at `1494` and `1605`. A model override under one key silently misses the other path, and `inkos config show-models` lists neither. Use one key everywhere and list it.

### 7. Smaller validator input (optional)

- The validator receives every fact as a target, including closed historical ones: 216 KB of targets for one chapter late in the run, against 20 KB of chapter text. Sending only records the projection changed, plus active facts on subjects the chapter touches, would cut its cost and its room for unrelated complaints. Not needed for parts 1–4.

## Open decisions

- **A. What blocks.** Proposed: a wrong number in the resource ledger, wrong ownership or location of something the plot depends on, a wrong statement of what a character knows, a wrong hook status. Everything else is a note. Does the operator want a different line?
- **B. What happens when the repair also fails.** Today: discard the chapter's records and block. Alternatives: apply the projection and mark the disputed records, or apply everything except the disputed records. Either lets writing continue with known-suspect records.
- **C. Stale-fact sweep: prompt only, or enforced.** Prompt only is a text change. Enforced means the settler must answer keep / expire / replace for each listed fact before it can submit, which costs output tokens on every chapter.
- **D. Exit code after a degraded save.** Non-zero makes scripts and the Claude Code skill notice; it also changes behaviour for anyone who relies on 0.
- **E. Whether the validator should propose the corrected record.** Today it gives a reason only. A proposed replacement would make repairs mechanical but lets the checker write canon.

## How to tell it worked

- New test: the first validation flags record A; the repair fixes A; the second validation raises a note about B. The chapter ends up applied, with the note saved.
- New test: a correction keyed to a record's identity still finds it after the list order changes.
- New test: `write next` after a degraded save prints the chapter number and the sync command.
- On a real run of comparable length: no chapter blocked by reconciliation; fewer than 1 in 5 projections corrected (baseline 24 of 49); projections per chapter near 1 plus the number of prose revisions that changed facts (baseline 3.8).

## Not verified

- That a prompt-only sweep (part 3) reduces stale facts. The link between the prompts and the errors is an inference from their wording and the error mix.
- That stale facts will keep rising with book length. Active facts grew every chapter; the correction rate rose in the later chapters; no controlled comparison was made.
- `write sync --brief` being inert was read from the code, not run.
- How the settler's operations are stored between the first attempt and the retry, and so how much plumbing part 1 needs. `RecordedInputs` in `agents/settler-tool.ts` holds them within one call.
- Whether the 9 unresolved saves all came from the two-failure path, or some from validator errors (`unavailableStateValidation`), which take the same exit.

## Workaround until built

Run `inkos write sync <book-id> <chapter>` for the blocked chapter, then `write next`. A sync settles and validates again with one retry, so it can fail the same way.
