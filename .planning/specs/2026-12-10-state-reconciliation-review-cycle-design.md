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
