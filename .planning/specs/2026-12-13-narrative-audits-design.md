# Narrative-quality audits (AGY + Codex) follow-up: design

## Goal (verbatim)

Original request (2026-12-13):

> /harness:brainstorm on the two new reviews inside docs (by AGY and CODEX)

Asked: "Why now? What did you notice in your books, or in your usage, that made you ask for these audits?" (2026-12-13)

> I might be the culprit in #1 - I didn't adequately specify in AGYs prompt to restrict its scope to claude -p path.
>
> Why now: I realized quite a bit of "downward trend" even starting chapter 20 onwards. Before investing tokens into a new long-form book I want to make sure they are well spent and produce enjoyable content
>
> For kids' books it's arguably not as important, agreed

Asked: "the target is reader-visible quality from chapter 20 onwards on a new long book, with token spend as the guard rail ... Does that match what you're after?" (2026-12-13)

> You are correct in calling that out; I want to ensure to get "bang for the buck" before committing more tokens to the book though. I'd focus on "obvious wins" thus and then write a few more chapters to judge the gains on before going for a "multi-spec-rework"

Asked: Round 1, Q4 "Judging the gains" (2026-12-13):

> Q4 also yes   -   In principle I agree with Codex, but even with A/B it's very hard to "judge" accurately. The "second read" will be influenced by story fatigue from having read the first. In addition there's token cost and "time cost"

Sources: `.planning/research/2026-12-13-narrative-audits/AGY_LONG_FORM_NARRATIVE_AUDIT.md` and `.planning/research/2026-12-13-narrative-audits/CODEX_LONG_FORM_NARRATIVE_AUDIT.md` (committed unchanged, operator Q5).

## After the build

The operator continues their existing long book on the new branch with `inkos write next` and gets chapters where:

- the writer continues from the last ~600 words of the previous chapter instead of from summaries alone, and the planner plans from that same ending instead of the whole previous chapter;
- the writer reads the chapter memo once, not twice;
- the outline filter sends only the current volume's sections when the outline uses single-chapter headings, so later volumes' reveals stop reaching the planner and writer;
- the planner and the post-draft auditor see `book_rules.md`; book prohibitions reach the writer even when no protagonist is set;
- a length repair rewrites with the chapter's real context (style guide, roles, rules) instead of a one-line length note;
- the auditor reports at most one craft note per chapter (weakest beat, stalled thread, interchangeable dialogue, over-explanation), and the next chapter's planner reads that note plus the last five chapters' type and mood;
- a bare `inkos revise` on a chapter with no open issue prints the saved findings and changes nothing.

Still impossible after this build: relevance-budgeted context selection (the full history still goes to every worker below ~68k tokens), a leaner settler, per-worker skill routing, claims-vs-facts state, structured scene memos, foundation changes. Those wait for the multi-spec rework the operator will decide on after the trial chapters.

## Non-goals

- Everything in both audits not listed under "After the build". AGY: #1, #2 (skill routing, `inkos-story-review` in `write next`), #3, #4, #5 (rubric and tool changes; only the craft note is built), #6 (voice-drift upgrade and its guardrail), #7 (structured memo and pre-draft gate; only the length-repair context is built), #9 (pre-checks and craft ledger), #10, #12, #13 (the `--brief` copy into `author_intent.md`, chapter-0 facts, hook arc tags; only book rules to planner and auditor and prohibitions are built), #14 (context compaction and reordering; only memo dedup is built), #15, #16 (all but the volume filter). Codex: #1, #3, #5, #6, #7, #11, #12 (beyond book rules to planner and auditor).
- No change to the manual `inkos review` / `revise` path's whole-previous-chapter context (`withPreviousChapterContext`).
- No craft finding ever becomes an `issue`; the craft note never starts a revision by itself.
- No A/B or blind trial; no new model call anywhere in `write next`.
- No publishing-oriented work (standing rule).

A failure even if every check passes:
- the trial chapters cost noticeably more than the ch 18–22 baseline (more than about 10% per clean chapter, where a clean chapter needed no length repair, no state correction and no revise), so the spend guard is broken;
- the craft note turns into noise: a note on nearly every chapter about trivia, with nothing the operator would act on;
- the writer recaps the previous chapter's tail instead of continuing from it.

## Constraints

- The repo is public: tests and fixtures use synthetic text only; no operator name, local path or book content.
- Every prompt change ships in both English and Chinese; German books run through the English prompts (`countingMode` `en_words`).
- `pnpm check` stays green; new tests are Vitest under `packages/core/src/__tests__/` and `packages/cli/src/__tests__/`.
- Upstream mergeability is a soft constraint (operator, 2026-12-11): when two options are equal, take the more mergeable one.
- Earlier rulings that bind: voice-drift stays one observation (style-guide spec); an explicit revise hands the voice-drift note to the reviser (D-15 of that spec).
- The `write next` path keeps its current model calls: planner, writer (+ length repair when needed), settler, auditor, state validator, and the composer's selector calls when the context does not fit half the window (`packages/core/src/agents/composer.ts:381`).

## Approaches

- **A. Plumbing fixes only**: volume filter, memo dedup, previous-chapter tail, length-repair context, book rules to planner and auditor, bare revise. Low risk, roughly token-neutral, but only reaches the "drag" through continuity.
- **B. A plus two small craft nudges** (picked by the operator, 2026-12-13): an auditor craft note (Codex #4, one observation) and a recent chapter type/mood trail for the planner. About +150–300 input tokens a chapter; the only option aimed straight at pacing, which is what the operator noticed.
- **C. A plus a context relevance budget** (both audits' top token item). Biggest saving but risks dropping old payoffs; needs recall fixtures. Not an obvious win; left for the later rework.

## Design

Ids: `D-n` are the operator's decisions, `C-n` are my calls.

- **D-1 Approach B.** The operator picked B: the six plumbing fixes plus the craft note and the type/mood trail.
- **D-2 Previous-chapter tail.** The writer and the planner each get the previous chapter's ending: whole paragraphs taken from the end until at least 600 words (`en_words`) or 1,000 characters (`zh_chars`), never more than the whole chapter. The planner no longer gets the whole previous chapter. The post-draft auditor is unchanged.
  - New `readPreviousChapterTail(bookDir: string, chapterNumber: number, countingMode: LengthCountingMode): Promise<string | undefined>` in `packages/core/src/utils/planning-materials.ts` replaces the body of `readPreviousEndingExcerpt` (that function returns the whole body today). It keeps that function's reading of the file (first matching `chapters/NNNN*.md`, title line dropped), so the planner's text changes only in length. `loadPlanningSeedMaterials` gets a `language` parameter and returns the tail as `previousEndingExcerpt`; `PlannerAgent.planChapter` passes `input.book.language` and keeps the `runtime/previous_chapter#N` entry with reason "Ending of the previous chapter, for the chapter transition."
  - `WriterAgent.writeChapter` reads the tail itself from `bookDir/chapters` (it has `bookDir` and `chapterNumber`; no chapters folder means no tail block) and passes it to `buildGovernedUserPrompt`, which renders it as `## Previous chapter ending` (zh `## 上一章结尾`) with the line "Continue from this point. Do not retell it." directly above the memo block. It is not added to `contextPackage`, so the settler, auditor and length repair do not receive it. Neither this block nor the planner's new entries count toward the composer's half-window test (`completeContextWithinBudget`): together they are a few thousand tokens against the half of the window that test keeps free, and the planner drops the whole previous chapter at the same time.
- **D-3 Craft note feeds forward.** The previous chapter's craft note (C-5) goes to the next chapter's planner only, and only the most recent chapter's note. New `readPreviousCraftNote(bookDir: string, chapterNumber: number): Promise<string | undefined>` in `planning-materials.ts` reads `chapters/index.json` (each `ChapterMeta` holds `observations`, each with `code` and `summary`), finds chapter N-1, and returns the `summary` of its first observation whose `code` is `craft-note`. It parses the file with `ChapterMetaSchema` rather than going through `StateManager.loadChapterIndex`, because `planning-materials.ts` works from `bookDir` alone and the planner has no `StateManager`; the filter-by-code-and-feed-forward shape is the same as `looseEndsBlock` in `pipeline/state-flags.ts`. A missing `chapters/index.json`, a missing chapter N-1 entry or no such observation returns `undefined` and adds no entry (`StateManager.loadChapterIndex` treats a missing index as empty too). `PlannerAgent.planChapter` adds it as entry `runtime/previous_craft_note#<N-1>`, protection `protected`, reason "A craft weakness the review found in the previous chapter; do not repeat it."
- **D-4 Bare revise changes nothing without an open issue.** In `packages/cli/src/commands/revise.ts`, when neither `--brief` nor `--mode` is given and the target chapter has no open issue, the command prints the chapter's saved findings and exits 0 without calling `executeExplicitCapabilityTool`. `--brief` and `--mode` behave as today. Mechanism: new `reviseTarget(bookDir: string, index: ReadonlyArray<ChapterMeta>, chapterNumber?: number): Promise<{ chapterNumber: number; mode: ReviseMode; openIssues: number; current: Observation[]; stale: number } | undefined>` in `packages/core/src/pipeline/revise-mode.ts` (exported from the package index); `reviseModeForChapter` becomes a thin call of it. "Open issue" is exactly `pickReviseMode`'s filter. `current` is the observations whose `targetHash` matches the stored text; `stale` counts the rest. Output: one line per current finding (`<code>: <summary>`), then "No open issue: nothing revised. Use --mode or --brief to act on a finding."; when `stale > 0`, also "<n> findings are for an earlier text; run inkos review <n> to refresh." With `--json` it prints `{ chapterNumber, changed: false, observations: current }`. When `reviseTarget` returns `undefined` (no index entry) the command behaves as today. With `--notify`, the early exit sends the usual revise notification through `formatNotifyReviseBody` with `changed: false`, the index entry's `wordCount` and the count of `current`. The `--mode` help text in `revise.ts` changes to "default: from the chapter's open issues; with none, nothing is revised unless --brief is given".
- **D-5 Trial.** The gains are judged on 5 more chapters of the operator's existing long book on this branch: tokens per chapter against the ch 18–22 baseline (recorded in the project's token-usage notes, not in the repo) with `agg.py` (the operator's analysis script, kept with the project files outside the repo), quality by the operator's own reading plus the craft notes. No A/B. A run sheet goes to `.planning/plans/` with the plan, with placeholders for paths and the book id.
- **D-6 Audits committed.** The two audits are committed unchanged under `.planning/research/2026-12-13-narrative-audits/` (done 2026-12-13).

- **D-7 Craft rubric in the auditor's prompt.** The craft-note text of C-5 lives in `ContinuityAuditor`'s own system prompt, not in a Skill, as a recorded exception to "Specialized creative methods live in the applicable Skills" (`spec/creative-harness-v2.md`): a line in `inkos-long-writing` would reach the planner, writer and reviser too. Operator: "Q6: Yes".
- **D-8 Golden prompt fixture.** The build regenerates only the auditor line of `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json` (read by `claude-code.flow.test.ts`, "English prompts are unchanged"); every other line stays pinned. Operator: "Q7: OK".
- **D-9 Token-gate ceilings.** The writer and auditor ceilings of `token-usage-gate.flow.test.ts` (0.8 of the old prompt size) stay. The build runs the gate with the operator's fixture; if a ceiling is crossed it stops and asks the operator. Operator: "Q8: Try it first."
- **D-10 Status marks unchanged.** `inkos status --chapters` and analytics keep counting every observation, the craft note included. Operator: "Q9: OK - one COULD think about another symbol for this kind of note - but let's first see how it goes".

### Calls

- **C-1 Memo once.** `WriterAgent.buildGovernedUserPrompt` (`packages/core/src/agents/writer.ts:531`) also filters `entry.source !== "runtime/chapter_memo"` from `otherEntries`. The memo still reaches the writer through `renderMemoAsNarrativeBlock`.
- **C-2 Volume filter.** `coversChapter` in `packages/core/src/utils/volume-sections.ts` first reads a chapter label anchored at the heading start, as `renderFoundationVolumes` (`packages/core/src/agents/architect-tool.ts:38`) writes it: `Chapter N` / `Chapters N–M` (case-insensitive) and `第N章` / `第N–M章` (any of `–—-` between the numbers). A single number covers that chapter; a range covers its span. Numbers later in the heading (for example `Chapter 5 · Days 3–7`) are then ignored. Only a heading with no anchored label falls back to today's unanchored `CHAPTER_RANGE` search, so hand-written legacy headings keep today's result.
- **C-3 Book rules to planner and auditor.** New `withBookRules(bookDir: string, contextPackage: ContextPackage, reason: string): Promise<ContextPackage>` in `packages/core/src/utils/book-rules-context.ts` appends `story/book_rules.md` as one `protected` entry (no entry when it is already present). Every book has the file (`prepareExistingChapterContext` reads it without an ENOENT guard today); a missing file still adds no entry rather than throwing, because for the planner, auditor and repair it is supporting evidence, while the writer keeps `readBookRules`, which throws, since its system prompt needs the rules. The saved-chapter replay in `runner.ts` (`story/book_rules.md` read together with the story frame for the settler) is left as it is: it is outside the `write next` path this spec changes. Callers: `PlannerAgent.planChapter` (reason "Book rules: binding constraints for the plan."), `reviewChapterDraft` in `packages/core/src/pipeline/chapter-review.ts` before it calls `auditChapter` (reason "Book rules the chapter must keep."), and `prepareExistingChapterContext` in `runner.ts`, replacing its inline read. The writer prompt is unchanged: it already has the rules in its system prompt.
- **C-4 Prohibitions without protagonist.** `buildWriterSystemPrompt` (`packages/core/src/agents/writer-prompts.ts`) adds `## Book prohibitions` (zh `## 本书禁忌`) with `bookRules.prohibitions` when there is no protagonist and the list is not empty. With a protagonist the output is unchanged.
- **C-5 Craft note.** The full-audit system prompt in `ContinuityAuditor.auditChapter` (`packages/core/src/agents/continuity.ts`; not the scoped re-review prompt) gains, in English and Chinese: "Trace the opening pressure, decisive choice and changed end state. Find the strongest passage where cutting a beat would lose nothing, a promised story line stalls, dialogue becomes interchangeable, or narration explains what the scene already showed. Report it as at most one observation with code craft-note: cite the lines, the reader consequence and the smallest edit. Return no craft note if none is supported." `foldVoiceDrift` is generalised to `foldOnce<T extends Observation>(observations: ReadonlyArray<T>, code: string): T[]`; `foldVoiceDrift` stays as `observations => foldOnce(observations, VOICE_DRIFT_CODE)` (its test imports it by name), and `auditChapter` applies the fold for both `voice-drift` and `craft-note`: the first finding with that code prefix is kept as an `observation` without `repairScope` and with its code rewritten to exactly `voice-drift` or `craft-note` (as `foldVoiceDrift` does today), later ones are dropped. The exact code is what D-3 and C-6 match on.
- **C-6 Explicit revise sees the craft note.** The D-15 filter in `_reviseDraftMetered` (`packages/core/src/pipeline/runner.ts:1131`) also keeps `craft-note`, so `--mode` or `--brief` can act on it.
- **C-7 Type/mood trail.** New `readRecentChapterTrail(bookDir: string, chapterNumber: number): Promise<string | undefined>` in `planning-materials.ts` reads `story/state/chapter_summaries.json` and renders the last five rows before chapter N as `Chapter <n>: <chapterType> · <mood>`, skipping rows where both fields are empty; a missing file or no earlier rows returns `undefined` and adds no entry. `PlannerAgent.planChapter` adds it as entry `runtime/recent_chapter_trail`, protection `protected`, reason "Recent chapter types and moods: vary the next chapter rather than repeat them." Planner only. It does not repeat the summaries: the composer renders summary rows as title, events, state changes and hook activity only (`packages/core/src/agents/composer.ts:714`), so `mood` and `chapterType` reach no worker today.
- **C-8 Length repair keeps the context.** The length repair in `WriterAgent.writeChapter` (`packages/core/src/agents/writer.ts:202`) passes `{ chapter, selectedContext: [...input.contextPackage.selectedContext, <the existing length-check entry>] }` instead of the length-check entry alone, run through `withBookRules` (C-3, reason "Book rules the repaired chapter must keep.") because the writer's package has no book rules. Mode stays `rewrite`. This makes a length repair send the whole composed package, up to the half-window allowance, where today it sends one note; a repair runs only on a hard length miss, and such a chapter does not count as clean for the spend guard. The reviser already renders every package entry, the style guide included, as its governed context (`reviser.ts` filters only `runtime/chapter_memo`, and only on the author-request path).
- **C-9 Skill text.** The revise row of the `inkos` skill says a bare revise falls back to rewriting the whole chapter. Both copies (`.claude/skills/inkos/SKILL.md:25` and `packages/cli/assets/skills/inkos/SKILL.md:25`) change to: without `--mode` and `--brief`, a chapter with no open issue is left unchanged and its findings are printed. Line 64 of both copies (what to do with a `voice-drift` observation) also covers `craft-note`: tell the user, quote it, suggest a revise with `--brief` naming the passage, or `--context` for the next chapters, and drop its outdated clause about a revise without `--brief`.
- **C-10 Branch.** Built on a branch off master, one PR to master; no engine/cc split.

## Goal gate

Each part is a Vitest test written before the build against synthetic books, frozen once the spec is approved.

- **G-1 Volume filter (exists today: `currentVolumeSections`).** Given section headings as `splitMarkdownSections` in `composer.ts` produces them (without the leading `#`s): `Volume 1 · A`, `Chapter 1 · a`, `Chapter 2 · b`, `Volume 2 · B`, `Chapter 3 · c`, `Chapter 4 · d` and the same in Chinese (`第1卷 · A`, `第1章 · a`, …), `currentVolumeSections(sections, 3)` returns exactly the three Volume 2 headings and `currentVolumeSections(sections, 2)` exactly the three Volume 1 headings, in both languages. Range headings (`Chapters 3–4`) still work, and a heading `Chapter 1 · Days 3–7` in Volume 1 does not make Volume 1 cover chapter 3. Planted violation: today's code returns all six headings for chapter 3.
- **G-2 Writer prompt (exists today: `WriterAgent.writeChapter` with a scripted client that captures requests, as in `chapter-revision-recovery.flow.test.ts`).** Given a book whose chapter 1 has 40 paragraphs of 50 words each, the first containing `FIRST-PARA-MARKER` and the last `LAST-PARA-MARKER`, and a context package for chapter 2 containing a `runtime/chapter_memo` entry whose text is the memo with `MEMO-MARKER`, the creative user message contains `LAST-PARA-MARKER` once, does not contain `FIRST-PARA-MARKER`, and contains `MEMO-MARKER` once; the settler's request contains neither paragraph marker. Planted violation: today's writer shows `MEMO-MARKER` twice and no previous-chapter text.
- **G-3 Planner inputs (exists today: `PlannerAgent.planChapter` with `planChapterMemo` spied, as in `planner-context-dedup.test.ts`).** Given a book at chapter 3 with `story/book_rules.md` containing `RULES-MARKER`, chapter 2 as in G-2, a chapter index whose chapter 2 holds an observation `craft-note` with summary `CRAFT-MARKER`, and `chapter_summaries.json` rows 1–2 with chapterType `TYPE-ONE`/`TYPE-TWO` and mood `MOOD-ONE`/`MOOD-TWO`, the planner message contains `RULES-MARKER`, `CRAFT-MARKER`, `TYPE-TWO`, `MOOD-TWO` and `LAST-PARA-MARKER` once each, and does not contain `FIRST-PARA-MARKER`. Planted violation: today the planner gets the whole chapter 2 (both markers) and none of the other four.
- **G-4 Auditor (exists today: `reviewChapterDraft` with a stub auditor, as in `longform-harness.flow.test.ts`, and `ContinuityAuditor.auditChapter` with a scripted server, as in `chapter-review-scope.flow.test.ts`).** (a) Given a book with `story/book_rules.md` containing `RULES-MARKER`, `reviewChapterDraft` hands the auditor a context package with one `story/book_rules.md` entry holding `RULES-MARKER`. (b) A full audit's system prompt contains `craft-note` in English and in Chinese; a scoped re-review's does not. (c) When the model returns two `craft-note` findings, both with `repairScope: "local"` and assessment `issue`, the result holds one `craft-note` observation with assessment `observation` and no `repairScope`. Planted violation: today the package has no rules entry, the prompt has no craft instruction, and both findings come back as issues.
- **G-5 Length repair context (exists today: `WriterAgent.writeChapter` with a scripted client whose first draft misses the length bounds).** Given a context package with a `story/style_guide.md` entry containing `STYLE-MARKER`, the length-repair request contains `STYLE-MARKER` and, for a book whose `story/book_rules.md` contains `RULES-MARKER`, `RULES-MARKER`. Planted violation: today the repair request holds only the length-check note (neither marker).
- **G-6 Prohibitions (exists today: `buildWriterSystemPrompt`).** Given book rules with no protagonist and prohibitions `["PROHIBIT-MARKER"]`, the English and Chinese system prompts each contain `PROHIBIT-MARKER`; with a protagonist the output equals today's. Planted violation: today the marker is missing without a protagonist (the test passes an empty `book_rules.md` body).
- **G-7 Bare revise (exists today: the `inkos revise` command under the mocks of `packages/cli/src/__tests__/revise-mode.test.ts`).** Given chapter 1 whose saved observations on the current text are one `voice-drift` and one `craft-note` (both `observation`), `inkos revise tide 1` does not call `executeExplicitCapabilityTool` and logs both codes and "nothing revised"; `inkos revise tide 1 --mode rewrite` calls it with mode `rewrite`; a chapter with an open `local` issue still calls it with `spot-fix`. Planted violation: today the bare command calls it with mode `rewrite`.

## Build step 0

None.

## Build step 1

Demonstration: G-1, the volume filter on a two-volume outline (the smallest case).

Kinds of case (as the trace found them in the code): deterministic filter or condition change (volume filter C-2, memo dedup C-1, prohibitions C-4: 3); planner context entry added in `planChapter` (tail D-2, book rules C-3, craft note D-3, trail C-7: 4); writer reads a file itself and renders its own block (writer tail D-2: 1); auditor package entry (book rules in `reviewChapterDraft` C-3: 1); auditor prompt text plus result folding (C-5: 1); reviser context widening (length repair C-8, D-15 filter C-6: 2); CLI control flow plus a new core function (bare revise D-4: 1); skill text (C-9: 1). G-1 is the deterministic kind. The commonest kind is the planner entry, so the second demonstration is its smallest case: the craft note of chapter 2 reaches chapter 3's planner (the `CRAFT-MARKER` assertion of G-3 alone).

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Outline headings are written by `renderFoundationVolumes` (`Chapter N` / `Chapters N–M` / `第N章`) | a test book or the operator's book uses another heading form | leave other forms on today's fallback (all sections); note it in the report |
| `chapter_summaries.json` rows carry `chapterType` and `mood` | rows are empty strings in real books | skip empty rows; if all are empty the trail entry is left out |
| The added inputs keep a clean chapter's cost about flat (planner loses ~3k tokens of full chapter; writer +~800, rules +their size, craft +~300) | the trial's clean chapters cost more than ~10% over the ch 18–22 baseline | report to the operator; no code change in this build |
<!-- harness-check: spec ok cda49327 2026-12-13 -->
| Chapter N has no saved plan when the trial reaches it (a saved plan makes `resolveGovernedPlan` skip `planChapter` and the new planner entries) | `story/runtime/chapter-<NNNN>.intent.md` (four-digit chapter number) already exists for the first trial chapter | the run sheet tells the operator to delete that one file before the first trial chapter; no code change |
| One `craft-note` observation fits under the auditor's output cap (`reviewOutputCap`: 8,192 on claude-code) | a trial or test audit comes back `review-unavailable` with an output-limit cause | report it to the operator with the audit's output size; no cap change in this build |
