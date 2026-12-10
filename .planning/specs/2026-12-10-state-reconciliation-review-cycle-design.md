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
