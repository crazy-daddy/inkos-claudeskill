# Cut engine token usage per chapter — design

Status: brainstorm in progress (not approved). Analysis it starts from: `.planning/analysis/2026-12-09-token-usage.md` (the operator's own measurement of chapters 2–11 of *The Architect's Ledger*).

## Goal (verbatim)

Original request (Operator, 2026-12-09 18:07 UTC):

> After the first 11 chapters: The quality is decent-good but the token usage is astronomical. I ran an analysis session on the agents files (attached) and would like to tackle them. They probably require a brainstorm first.

> The findings in code need verification - probably needs explore subagents to keep your context small :-)

Q: "What do you notice on your side … usage limits, or something else? Is there a target?" (2026-12-09 18:20 UTC):

> Why: between my projects the token limit gets tight. In addition I hate wastage (after all tokens equate to power draw and thus climate change etc).

> Regarding upstream: is it possible to decouple the changes a bit: one branch that might be sent upstream (changes that benefit everyone) and one that's just for me (the Claude -p side)

Q: "Does that match what you want: less real work per chapter, quality kept, in two branches?" (2026-12-09 18:22 UTC):

> The cache is also sth that's billed against my subscription - I believe it's roughly proportional to cost - so savings there are also benefitial, so especially the cheap changes (like TTL) should be taken
