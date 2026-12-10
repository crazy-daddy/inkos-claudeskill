# State reconciliation and review-cycle fixes: design

_Status: brainstorm in progress, not approved._

Research input: `.planning/research/2026-12-09-book-run-findings/` (state reconciliation draft spec and review-cycle handoff). Builds on the token-usage branches `claude/token-usage-engine` (a32b40c) and `claude/token-usage-cc` (6866266).

## Goal (verbatim)

Original request (operator, 2026-12-10 04:58 UTC):

> The test cannot happen because of the issues described in claude/project-thread-ci9cjr   -    so while I dislike mixing changes, I think it's needed... create a brainstorm thread with those two research specs as input and the knowledge over the two branches and their function

Asked "what would tell you this worked? Just the chapter 12+ run getting through, or also fewer review rounds and lower cost?" (operator, 2026-12-10 05:05 UTC):

> Ideally first a lean "unblock", so the cost savings of the other spec can be estimated. 
> Afterwards a more thorough "rework" with the findings in here to help further the savings and enable --effort to finetune individual roles. 
> So ideally a >2 wave spec with a clean stop after a lean unblock happened

## Approaches

Shared by all: wave 1 is a lean unblock that changes token usage as little as possible, so the token-usage branches' savings can be measured on the operator's chapter 12+ run; clean stop after wave 1. Wave 2 = state rework (severity, identity-keyed corrections, stale-fact sweep, `sync --brief`). Wave 3 = review cycle, `--effort`, override keys, output caps. The approaches differ in what wave 1 does when the lean correction and the full retry both fail (today: records discarded, chapter marked `pendingStateProjection`, `write next` refuses).

- **A. Apply and flag.** Apply the last validated projection; save the validator's open corrections with the chapter as flagged records; warn with the chapter number and the sync command. No extra model calls, no prompt changes. Suspect records enter canon, flagged.
- **B. Apply all but the disputed records.** Cleaner canon, but needs record identity that only wave 2 provides (corrections name `fact-N` positions).
- **C. Message only.** Keep the block; better message and non-zero exit. The run still stops, and `sync` repeats the same flow.

**Operator picked A** (2026-12-10 05:07 UTC): "A - when the suspect canon facts are cleanly flagged it should be possible to rewrite them "by hand" to get everything clean again. While I want to avoid "hand edits" outside the engine, here it's an acceptable one-off"

Branch placement: wave 1 and wave 2 are engine fixes on `claude/token-usage-engine`, merged into `claude/token-usage-cc` (merge, never cherry-pick). Wave 3: `--effort`, claude-code output caps and skill text are cc-only; the rest is engine.

## Design (in progress)

### Wave 1: lean unblock (operator answers, 2026-12-10 05:12 UTC)

- **W1-Q1 (yes):** every path that today ends with the chapter's records discarded (new chapter save, revise, `write sync`) applies the last validated projection instead and flags the validator's open corrections. A validator error (`unavailableStateValidation`) also applies the projection, with the whole chapter flagged "not validated". Usage limits and aborts still surface and stop the run.
- **W1-Q2:** flags are stored with the chapter, record identity resolved at save time from the exact target list the validator saw (subject, predicate, validFromChapter for facts; hookId for hooks); a correction about a missing record is a chapter-level note. Operator asked whether a similar command exists: it does (`inkos review [book]` shows persisted chapter observations; `inkos status --chapters` too). Proposed: flags are observations with their own code, so both commands show them; clearing is the open part (round 2).
- **W1-Q3 (yes):** exit code 0 after a flagged save; warning on stderr; flags in `--json` output.
- **W1-Q4 (yes):** the "still needs state reconciliation" error names the chapter and the exact `inkos write sync <book> <n>` command; one sync then clears the block (flagged if needed).
- **W1-Q5 (yes):** one override key for the state validator on all three paths, matching the other override keys' naming, listed by `inkos config show-models`.
- **W1-Q6 (yes):** clean stop: wave 1 ends when its gate is green and both branches are merged; the operator then runs further chapters (book is now at chapter 17) and compares with `agg.py`; wave 2 planning waits for those numbers.
- **W1-Q7 (yes):** `inkos review <book> --resolve <chapter>` removes that chapter's state-flag observations; a clean re-sync also clears them.
- **W1-Q8 (operator):** "12-14 was same as 1-11, 15+16 got tweaked models (fable for review, sonnet for reviser)". So no chapter has run on the token-usage branches yet; the measurement after wave 1 is the first. Chapters 15+ used a different model mix, so the comparison must hold the model config fixed or name the difference.
