# Research input: findings from a long book run (2026-12-09)

**These are not harness specs.** They have not been through `harness:brainstorm`, and none of the pre-approval checks (spec-facts, spec-trace, spec-boundary, counter-spec) has been run. Treat them as research input for future specs, not as approved designs or plans.

Both documents were written by a local Claude Code session that profiled one long-form run on the claude-code provider (chapters 2–16). Line numbers and commit references are from master at `5b2523cc` and may have drifted.

| File | Covers |
| --- | --- |
| [inkos-state-reconciliation-spec.md](inkos-state-reconciliation-spec.md) | Settlement and validation of story records, chapters blocked by "still needs state reconciliation", re-projection cost. Has open decisions A–E. |
| [inkos-review-cycle-handoff.md](inkos-review-cycle-handoff.md) | Repeat review → revise loops, finding criteria, per-agent effort and override keys, output caps. |

The state document suggests building its parts 1–4 first, since they unblock writing. Book content (chapter text, names, plot) is kept out of this folder on purpose: the source book is private.
