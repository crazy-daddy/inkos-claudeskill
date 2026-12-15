# Handoff: cut repeat review → revise cycles in InkOS

Target repo: this repository (origin `crazy-daddy/inkos-claudeskill`, branch `master`). All paths below are relative to it. Line numbers are from the checkout on 2026-12-09.

Nothing in this document has been built. It is a brief for a later session.

**Scope.** This covers the chapter review, the prose revision and model configuration. Everything about turning a chapter into story records (settlement, validation, re-projection, blocked chapters) is in `inkos-state-reconciliation-spec.md`. Build that first: it unblocks writing, and it removes the larger share of the cost of each revision round.

## Why

One long-form run on the claude-code provider (chapters 2–16, about 210 worker sessions, all Opus at medium effort until chapter 15) was profiled from its session transcripts.

- Chapters 2–14 took 32 reviews and 18 revision rounds for 13 chapters. Two chapters needed five reviews each.
- In at least five chapters a later review flagged text that was already in the first draft.
- Each extra round costs a review ($0.80 on Opus, about $2.90 on Fable) and a prose edit (about $1.00), and then triggers the far more expensive re-projection covered by the state spec.

## Changes

### 1. Carry prior findings across a revision

- **Now:** `packages/core/src/pipeline/runner.ts:873-878` passes `priorFindings` to the auditor only when `finding.targetHash === hash`, the hash of the current chapter text. Any revision changes the hash, so the re-review after a revision gets no prior findings. Confirmed in the transcripts: re-review prompts carry no `previousFindings` key.
- **Effect:** each re-review is a fresh whole-chapter audit. It re-derives everything, grades it afresh, and surfaces different findings each round.
- **Change:** after a revision, pass the previous review's `issue` findings as required checks (the `requiredChecks` path in `agents/continuity.ts:78` already exists), and pass its `observation` findings as "already seen, not blocking" so they are not re-graded. Limit new findings on a post-revision review to the changed region plus anything that depends on it.
- **Related:** `continuity.ts:85` adds "A narrow edit request does not narrow a separately requested whole-chapter review" whenever a comparison exists. For the automatic re-review after `revise`, that is the wrong default. Make whole-chapter scope something the caller asks for.
- **Related:** the revise brief replaces the chapter memo's goal in governed context (`runtime/chapter_memo ... goal=Fix only these three...`), so the re-review audits the chapter "against the memo" where the memo is now a fix list. Keep the original memo as the delivery contract and pass the brief separately.

### 2. Define what makes a finding an issue

- **Now:** the review tool (`agents/review-tool.ts:18,28-37`) offers `issue | resolved | observation | unavailable` with no criteria. The auditor system prompt (`continuity.ts:44`) is one sentence. The review skill (`packages/core/skills/inkos-story-review/SKILL.md` and `references/review-matrix.md`) asks for severity, "blocking issue" and a `local | structural | unknown` repair scope, but the schema has no field for any of them.
- **Effect:** the same passage is graded differently between passes. One review called a set of lines "loosely acceptable"; the next review of the same lines called them an issue. This happened with both Opus and Fable as reviewer.
- **Change:** put the criteria in the tool description and the skill, for example: `issue` = contradicts an established fact, the chapter's own text, a book rule or the memo, and a reader would notice; `observation` = defensible reading, taste, or risk worth noting. Add `repairScope` to the schema since the skill already asks for it. State that only `issue` triggers revision.
- **Decide together with the state spec's open decision A.** That spec adds blocking versus note to state corrections. "Blocking" should mean the same thing in both places.
- **Also:** 50 of 131 review entries in the Opus runs were `resolved` confirmations ("ledger reconciles"). Consider one summary line for checks that passed instead of an entry each.

### 3. Per-agent effort

- **Now:** `llm/claude-code/spawn.ts:108-120` passes `--model` but no effort, and `--setting-sources ""`, so every worker runs at the CLI default (medium). `AgentLLMOverrideSchema` (`models/project.ts:80-86`) is strict and has no effort field. `claude --help` lists `--effort <level>`.
- **Change:** add optional `effort` to the override object and to the base `llm` config, thread it through `resolveOverride` (`pipeline/runner.ts:387`) to `claudeArgs`. Ignore it for HTTP providers.
- **Why:** the writer thinks about 2k tokens per 10k of output and the settler about 1k per 12k. Both produce the errors that start the loops.

### 4. Separate override keys

- **Settler shares the writer's key.** `settleChapterState` lives on `WriterAgent`, so `modelOverrides.writer` sets both. Give projection its own key (for example `settler`), falling back to `writer`.
- **Reviser range selection shares the reviser's key.** `submit_chapter_edit_ranges` (`agents/reviser.ts:203`) is a mechanical selection; the replacement call is prose. A separate key would let the selection run on a small model.
- The validator's two key names are a bug and are in the state spec (part 6).

### 5. Output caps that bite once thinking is on

- The reviewer hit the output limit once on Fable and the planner once on Opus; each is a paid retry. The caps are `Math.min(4096, ...)` in `continuity.ts:96`, `plannerOutputCap(...)` in `planner.ts:157`, and 8192 in `state-validator.ts:103,167`. Thinking tokens count against them. Raise them for the claude-code provider, or set them from observed usage (the reviewer on Fable averaged about 10k output tokens including thinking).

### 6. Smaller items

- **Spot-fix reach:** `reviser.ts:205` asks for "the smallest non-overlapping inclusive source line ranges". Add: include every line that states or depends on the fact being changed.
- **Empty focus file:** `story/current_focus.md` ships as a template ("(Describe what the next 1-3 chapters should prioritize.)") and is injected as protected context on every call. Skip it while it still equals the template.
- **Writer prompt:** `agents/writer-prompts.ts` has no instruction about counts, durations or elapsed time. A generic line in the long-writing skill would help every book: derive elapsed-time phrases from the recorded timeline, and count before stating a count.
- **Bundled skill:** `packages/cli/assets/skills/inkos/SKILL.md` (and `.claude/skills/inkos/SKILL.md`, same bytes) gives the orchestrating session no guidance on writing a revise brief or when to stop. The project copy in the profiled project now has a "Writing a revise brief" section that could be upstreamed.

## Constraint

The existing claude-code spec (`.planning/specs/2026-12-08-claude-code-skills-design.md`) requires changes to stay mergeable with upstream: new behaviour in new files, small local edits to existing ones. Changes 1 and 2 touch shared auditor code and skills, so keep them to prompt text, optional schema fields and one filter.

## How to tell it worked

Compare against the profiled baseline (chapters 2–14, Opus medium):

| Measure | Baseline |
| --- | --- |
| Reviews per chapter | 2.5 |
| Revision rounds per chapter | 1.4 |
| Chapters where a later review flagged first-draft text | at least 5 of 13 |
| Findings re-graded between passes on unchanged text | seen in 2 chapters, not counted systematically |

The per-session numbers come from the transcripts under `~/.claude/projects/<project>/*.jsonl` (`cost-state` rows for cost, tool-use names for agent role). `inkos analytics` may give the same per chapter; that was not checked.

Two project-level changes went in on 2026-12-09 and will move these numbers on their own: a counts-and-story-clock section in the book's rules, and the revise-brief guidance in the project's copy of the skill. Take a fresh baseline before judging any code change.

## Not verified

- Whether limiting a post-revision review to the changed region lets real knock-on errors through. Change 1 should be tested on a chapter where a fix created a contradiction elsewhere.
- Whether `--effort` is honoured with `--setting-sources ""` and `-p`. Only the flag's presence in `claude --help` was checked.
- Whether a cheaper model can do range selection reliably. One revision round on Sonnet fixed all three targeted issues with no regressions; that is one data point.
- The comparison block in `continuity.ts:53-76` was sometimes absent on re-reviews ("no pre-revision baseline supplied" findings appear in several reviews). The cause was not traced.

## Before pushing

- The evidence above comes from a private book project. Keep chapter text, character names and plot details out of commits, PR descriptions and test fixtures.
- The repo has a leak-guard hook on push; if it blocks, rewrite the content instead of bypassing it.
