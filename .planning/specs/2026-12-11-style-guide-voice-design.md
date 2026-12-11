# Style guide and voice drift: design

Status: APPROVED by the operator 2026-12-11 17:55 UTC ("approved"). Next: harness:plan in a fresh session.

## Goal (verbatim)

Original request (operator, 2026-12-11 16:38 UTC):

> at inkos-style-guide-handoff.md on my machine there's a short handoff of a Fable session that analyzed the book as it's written by up to now. It's, I think, chapter 26, and it found several optimization possibilities. That means, however, we will further diverge from upstream. So the hard constraint to keep it easily mergeable will likely have to be lifted, and it becomes much more of a soft one. Like, if there's two options to do something, rather choose the one that's more easily mergeable.

Why (operator, 2026-12-11 16:58 UTC, answering "why does this matter to you now?"):

> The why question is, the book is now at chapter 26 and has gotten markedly worse. Like the first few chapters were very enjoyable to read, whilst now it's a bit of a drag. And Fable helped me identify that the lack of a style guide is one of the main reasons for this worsening in quality. Thus, I want for future projects to be able to generate one automatically, which then only gets tweaked. And for the existing book, generate one from the known good chapters. The other parts are in the same vein, trying to ensure coherence and quality throughout the book. As for the tokens, the double send I only took in because it's cheap. Like I don't want the token spend we just saved to get out of hand again, but like saving more tokens is not part of this spec.

## After the build

- A newly created book (`inkos book create`, with or without `--brief`) has `story/style_guide.md` before chapter 1: one guide in a fixed outline, written from the foundation, with provisional exemplars. The operator only tweaks it.
- For a book that already has chapters, `inkos style refresh <book> --chapters 1-3` writes a new guide from the chapters the operator names as good. The current guide goes in as input, the old one is kept as a backup, and every exemplar is a word-for-word quote from those chapters.
- The writer gets the guide once (system prompt), the settler not at all, and the auditor and reviser still get it.
- The writer contract says the memo decides what happens and the guide decides how it sounds.
- A review can report narration drift as at most one `voice-drift` observation. It never starts a revision, and the `inkos` skill tells the operator about it and suggests a fix.
- Still impossible: automatic refresh, a numeric drift metric, guides for fan-fiction or spinoff books without a parent guide, and anything that makes the prose itself better on its own. Whether the voice holds is judged by the operator reading the book, and whether revise rounds stay at the review-cycle baseline by their own run. A book that had no guide before now pays for one in every writer, planner, auditor and reviser call (about 1,600 tokens each at the cap): that is the cost of having a guide, not a regression. Guides from `style import` and imitation keep their old free shape; only creation and refresh use the outline.

## Non-goals

- No further token saving beyond removing the duplicate guide sends (operator: "saving more tokens is not part of this spec"). No planner change (the planner keeps getting the guide through the context package).
- Memo thinning (handoff change 6) is not built. The operator tries it by hand through `--context`.
- No previous-chapter prose anchor for the writer (handoff change 5). The guide's exemplars are the only anchor.
- No change to what `inkos style import`, imitation, spinoff or fan-fiction guides contain (import only gains the D-14 backup), and no automatic refresh.
- No prose-language work beyond passing `book.proseLanguage` through (C-1; owned by a separate thread), and nothing publishing-oriented (standing operator rule).

This is a failure even if every check passes when:
- a guide written at creation or by refresh routinely exceeds the length cap, and every writer, auditor and reviser call pays for it;
- refresh destroys the operator's tweaked guide with no backup;
- voice notes bring back review/revise loops (more revise rounds per chapter than the baseline of the review-cycle work).

## Constraints

- Base: branch `claude/token-usage-cc` at `e4550c2`. Everything (engine and skill copies) is built on the work branch off the cc branch; it is not the engine branch, so `scripts/check-engine-branch.mjs` does not apply. Work branch `claude/project-thread-kcjli5`. Checks: `pnpm check` (scripts/check.mjs).
- Upstream mergeability is a soft constraint (operator, 2026-12-11): divergence is allowed, but when two options are otherwise equal, pick the more mergeable one.
- The repository is public. Tests and commits use synthetic books only (`packages/core/src/__tests__/helpers/state-flag-book.ts`). No operator chapter text, names or plot.
- Output-language lines, word counting (`utils/length-metrics.ts`) and the `language` enum belong to the German prose-language thread. New prompts use the existing `language === "en" ? … : …` pattern and change no shared language helper.
- Every model call runs on the claude-code provider as one `claude -p`. No unattended runs.

## Approaches

Source: the handoff `inkos-style-guide-handoff.md` (operator's machine, books folder; written against `e4550c24`). Its changes: 1 a guide at book creation, 2 refresh from accepted chapters, 3 guide once to the writer and not to the settler, 4 voice in review, 5 a prose anchor for the writer, 6 thinner planner memos plus one writer-contract line.


- **Chosen (operator, decision card 2026-12-11 16:46 UTC, "Recommended set"):** handoff changes 3, 1, 2, a lighter 5 (guide exemplars only), the one writer line from 6, and 4 as a single observation. Memo thinning is tried by hand first.
- Rejected: all six as written. The previous-chapter anchor carries drift forward, and issue-level voice findings restart review loops.
- Rejected: only 3 and 1. That leaves the existing book without a way to get a guide from its good chapters, which the operator asked for.
- For change 1, a separate guide call was chosen over a bigger architect prompt: it can be retried on its own, it keeps the architect's prompt unchanged, and it merges more easily.

## Design

`D-n` are operator decisions, `C-n` are my calls.

### Guide outline

- **D-1 One fixed outline.** Guides written at creation and by refresh have these `##` sections, in this order: `Narrator`, `Register`, `Voices`, `Rhythm`, `Callbacks`, `Self-check`, `Exemplars`. Narrator covers whose mind narrates and the domain its comparisons come from. Register covers which register belongs to narration and which only to dialogue. Voices gives a few lines per recurring voice, with sample lines. Callbacks covers how much reminder a callback to an earlier chapter needs. Self-check is a short list. Exemplars holds two or three passages as Markdown blockquotes. The outline's text (what each section must say) lives in a new Skill reference, `packages/core/skills/inkos-long-writing/references/style-guide-outline.md`, which `composeStyleGuide` loads as activated skill guidance the way `compileStyleGuide` loads its skills (upstream rule: craft goes in Skills, `docs/harness-result-first-redesign.md:46,168`). The headings are these English words in every book language (the prompt says to copy them verbatim, also for zh), so the shape check is the same for all books. The reference is passed as a resource of the style-guide call only, so no other agent's prompt carries it (references of `inkos-long-writing` load on demand, its SKILL.md says so). Code holds only the heading list, the constant `STYLE_GUIDE_HEADINGS` in `packages/core/src/agents/style-guide.ts`, for the shape check.
- **D-2 Length cap about 1,200 words** (operator, 17:00 UTC). `composeStyleGuide` counts with the existing `countChapterLength(text, resolveLengthCountingMode(language))` (`utils/length-metrics.ts`): 1,200 for `en_words`, and 2,000 characters for the zh character mode (my call, roughly the same token size). The function returns `{ guide: string; overCap: boolean }`. When `overCap` is true, the caller logs a warning naming the count and the cap, and the guide is still saved (operator, 17:30 UTC). If it ever pushes protected context over the input budget, the composer's existing error (`agents/composer.ts:190-207`) stops that chapter, as it does today.
- **D-13 Exceptions to the Skill-first rule** (operator, 17:30 UTC). Two pieces stay in code despite upstream's rule that craft lives in Skills and the host sets no length gates (`docs/harness-result-first-redesign.md:46,168`; `scripts/audit-semantic-patterns.mjs:26-31`): the D-10 writer sentence and the D-2 host length count.
- **C-1 New sibling function, not a new mode on `compileStyleGuide`.** `composeStyleGuide(input: { client; model; projectRoot; language?; signal?; activeSkills?; source: { kind: "foundation"; foundation: string } | { kind: "chapters"; chapters: string; currentGuide?: string } }): Promise<{ guide: string; overCap: boolean }>` in `agents/style-guide.ts`. `compileStyleGuide` (reference mode, reached through `generateStyleGuide` from `style import`, imitation and draft recovery, and called directly by Studio at `packages/studio/src/api/server.ts:5993`) stays unchanged by this spec, which is the more mergeable of the two equal options. It runs through `runWorkerAgent` with the label `"style-guide"`, like `compileStyleGuide`. Its system prompt points at that reference and states the cap. Prose language: the German prose-language spec (branch `claude/project-thread-80zcer`, `.planning/specs/2026-12-11-german-prose-design.md`) adds `book.proseLanguage` and gives `compileStyleGuide` a `proseLanguage?: string` input that prepends `outputLanguageDirective(proseLanguageName(code))` from `utils/prose-language.ts`. `composeStyleGuide` takes the same optional input and handles it the same way, and `initBook`/`refreshStyleGuide` pass `book.proseLanguage`. Whichever of the two builds lands second wires this (see Assumptions). In foundation mode the prompt tells the model to head the section `## Exemplars (provisional)` and to write the passages itself.
- **C-2 Checks and one shared retry.** After each reply `composeStyleGuide` runs, in this order: the shape check (every D-1 heading present as a `## ` line; the Exemplars heading matches by prefix, so `## Exemplars (provisional)` passes), the quote check of D-7 (chapters mode only) and the length count. If the shape or quote check fails, or the length is over the cap, there is exactly one retry, whose message names every failure at once. After the retry a shape failure throws `STYLE_GUIDE_SHAPE`, a quote failure throws `STYLE_GUIDE_EXEMPLAR_UNQUOTED`, and an over-cap length only sets `overCap`. So there are at most two model calls per guide.

### Creation (handoff change 1)

- **D-3 Every book created through `initBook` gets a guide** (operator, 17:00 UTC; widened 17:18 UTC after the trace showed every `create_book` caller passes brief text, e.g. `Create <title>` at `packages/cli/src/commands/book.ts:107`). `PipelineRunner.initBook` (`packages/core/src/pipeline/runner.ts`) writes `story/style_guide.md` into the staging directory after `architect.writeFoundationFiles` and the brief, before files are collected. Foundation text = `brief.md` (when present), `outline/story_frame.md`, `outline/volume_map.md`, `book_rules.md` and every file under `roles/`, each under a `## <path>` header.
- **D-4 Skip rules** (operator, 17:00 and 17:18 UTC). `InitBookOptions` gets `readonly skipStyleGuide?: boolean`. `initImitationBook` passes `true`, so imitation keeps making exactly one style-guide call. Spinoff (`initSpinoffBook`) and fan fiction (`initFanficBook`) do not call `initBook` and are unchanged. When `story/style_guide.md` already exists in the book directory (`this.state.bookDir(book.id)`, e.g. a preserved draft), no call is made and the staged write leaves it as it is.
- **D-12 Draft recovery and resume** (operator, 17:18 UTC). `recoverDraftFoundation` (`runner.ts`, finishing a failed creation) runs the same step after `writeFoundationFiles` when the book has no guide, no `imitation_reference.md` (whose own guide call stays), and no `parent_canon.md` or `fanfic_canon.md` (spinoff and fan-fiction drafts stay unchanged, so `foundation-revision.flow.test.ts:45-78`, which recovers a spinoff draft with an empty client, is unaffected). A failure there follows D-5. The early return of `initBook` for an already complete directory makes no call: that book was created before and keeps what it has.
- **D-5 Failure warns** (operator, 17:00 UTC). If `composeStyleGuide` throws in `initBook` (except where the existing `isStateValidationStopError` (`pipeline/state-validation-stop.ts`) is true, i.e. an abort or `CLAUDE_CODE_USAGE_LIMIT`, and except `CLAUDE_CODE_NOT_SUBSCRIPTION` (operator, 17:30 UTC); these keep stopping the run), the runner logs a warning naming `inkos style refresh` and the book is still created without a guide.

### Refresh (handoff change 2)

- **D-6 Whole guide from named chapters** (operator, 16:58 and 17:00 UTC). New `PipelineRunner.refreshStyleGuide(bookId: string, chapters: ReadonlyArray<number>): Promise<{ guide: string; backupPath?: string }>`. It reads the listed chapter files from the chapter index (every number must exist, else `STYLE_GUIDE_CHAPTERS_MISSING`; more than 8 chapters is refused with `STYLE_GUIDE_CHAPTERS_TOO_MANY`, my call, to keep one `claude -p` input bounded) and the current `story/style_guide.md` if present. It calls `composeStyleGuide` with `{ kind: "chapters", chapters, currentGuide }`, and the prompt says to keep the current guide's rules where the chapters support them.
- **D-7 Exemplars are verified quotes.** There must be at least one blockquote under `## Exemplars`. Each blockquote paragraph (the `> ` prefix stripped) must occur in the joined chapter text after both sides are normalised the same way: whitespace runs collapsed, curly quotes and apostrophes to straight ones, en/em dashes to `-`, `…` to `...`, and `*`/`_` emphasis markers removed. The new function `unquotedExemplars(guide: string, chapters: string): string[]` lives in `agents/style-guide.ts`. It does not reuse the sourced-review check (`models/observation.ts:31-76`): that check verifies tool-submitted references, while the guide is free Markdown returned as text. A miss goes through C-2's shared retry. If it still misses, `STYLE_GUIDE_EXEMPLAR_UNQUOTED` is thrown and nothing is written.
- **D-8 Backup.** Before writing, the current guide is copied to `<projectRoot>/.inkos/style-guide-backups/<bookId>/<timestamp>.md`, outside the Work's `source/` tree so it never becomes a Work artifact (`harness/source-sync.ts:291-305` registers every file under `source/`). The new guide is written through `syncWorkSourceArtifacts` as `generateStyleGuide` does.
- **D-14 `style import` gets the same backup** (operator, 17:30 UTC). `PipelineRunner.generateStyleGuide` copies an existing guide to the D-8 backup location before it writes, so `style import`, Studio's import route and imitation recovery no longer overwrite a guide without a backup. Its output is otherwise unchanged.
- **D-9 Command** (operator, 17:00 UTC). `inkos style refresh [book-id] [--chapters <list>] [--json]` in `packages/cli/src/commands/style.ts`. The list takes ranges and single numbers (`1-3,7`), default `1-3`. It prints the guide path and backup path. The route mirrors `style import`: a new tool `createRefreshStyleGuideTool` next to `createGenerateStyleGuideTool` in `packages/core/src/harness/tools/longform-production.ts` (action id `refresh_style_guide`), run through `executeExplicitCapabilityTool`.

### Who receives the guide (handoff change 3)

- **C-3 Filter by source path.** New constant `STYLE_GUIDE_SOURCE = "story/style_guide.md"` (`agents/writer.ts`). `buildGovernedUserPrompt` leaves it out of `otherEntries`, and `buildSettlerGovernedControlBlock` leaves it out of `entries`. `composer.ts` keeps adding it to the package, so the auditor (`continuity.ts`), reviser (`reviser.ts`) and planner are unchanged.

### Writer contract (handoff changes 5 and 6)

- **D-10 One line.** `governedContract` in `agents/writer-prompts.ts` gains, in en: "The chapter memo decides what happens; the style guide decides how it sounds." The zh branch gets the equivalent sentence. No previous-chapter excerpt is added to the writer.

### Voice in review (handoff change 4)

- **D-15 Explicit revises see the note** (operator, 17:30 UTC). An explicit revise keeps passing every observation to the reviser (`pipeline/runner.ts:1054-1056`), `voice-drift` included, so a revise the operator asks for also fixes the noted voice drift. A revise that was not explicitly requested passes only issues (same lines), so after C-4 it never carries `voice-drift`.

- **D-11 Observation only, at most one** (operator, 17:00 UTC). The craft skill line in `packages/core/skills/inkos-long-writing/SKILL.md` ("In a review, a finding is an issue when …") gains this: when the governed context has a style guide, compare the narration with its rules and exemplars, and report drift as at most one observation with code `voice-drift` that quotes the guide rule and the worst passage, never as an issue.
- **C-4 Host enforcement.** In `ContinuityAuditor` (`agents/continuity.ts`), where the result observations are mapped, a `voice-drift` observation gets `assessment: "observation"` and loses `repairScope`, and only the first is kept. The exported constant is `VOICE_DRIFT_CODE`. So `pickReviseMode` and auto-revise never see it as an issue. The generic artifact review (`harness/tools/artifact-methods.ts`, a Studio path) does not go through `ContinuityAuditor` and is not changed.

### Skill text

- **C-5** `packages/core/skills/inkos-long-writing/references/foundation-design.md` gets a short "Prose voice" paragraph that points to `style-guide-outline.md` (the outline is written once, there).
- **D-16 Existing projects keep their skill copy** (operator, 17:30 UTC). `installInkosSkill` (`packages/cli/src/claude-code-skill.ts:12-18`) still installs only when the project has none. The build's report gives the operator a one-line copy command for their own project.
- **C-6** `packages/cli/assets/skills/inkos/SKILL.md`. Step 5: the guide is written at book creation; edit it with the user, and after the first good chapters offer `inkos style refresh`. Step 6 lists `style_guide.md`. "Running" gains two lines: on a `voice-drift` observation, tell the user, quote it, and suggest a spot-fix revise of the passage or `--context` for the next chapters, never revising on your own; after `book create`, check that `story/style_guide.md` exists and tell the user when it does not (the creation warning names `inkos style refresh`); after a refresh, show the user what changed against the backup, so dropped rules are seen; and run `style refresh` only between chapters, because a refresh discards the saved draft of an interrupted chapter (the guide is part of that draft's identity, `packages/core/src/pipeline/runner.ts:1477-1482`). The command table gets `style refresh`. The same edit goes into the repository copy `.claude/skills/inkos/SKILL.md`, which `token-usage-skill-gate.test.ts:20-23` requires to be byte-identical to the asset.

- **C-7 Gate files and inputs.** The goal gate lives in the new `packages/core/src/__tests__/style-guide-gate.flow.test.ts`, on the synthetic book and HTTP model stub from `helpers/state-flag-book.ts`, plus `packages/cli/src/__tests__/style-refresh.test.ts` for G-3 (c), which spawns the built CLI and makes no model call, like `state-flags-resolve-gate.flow.test.ts`. Today the stub cannot answer the gate's calls, so the helper is extended: (1) a scripted text reply for a tool-less call (the style-guide call goes through `runWorkerAgent` with no tools; the stub records it under tool name `text`, `state-flag-book.ts:163`); (2) a new setter `reviewFindings(list)` scripts several findings, each with an optional `repairScope`; the existing `reviewFinding` and `reviewObservation` setters and their callers stay as they are; (3) `seedBookAtChapter3` gets an optional `styleGuide` text, written and synced as `story/style_guide.md`. The architect is not run against the stub: G-1 mocks `ArchitectAgent.prototype.generateFoundation` with a fixed foundation, as `foundation-revision.flow.test.ts:52` does.

## Goal gate

- **G-1 New book gets a guide.** Exists today: `PipelineRunner.initBook` (architect mocked per C-7). Given a model stub whose `style-guide` call returns a guide with all seven outline headings, when `initBook` runs with brief "BRIEF-MARKER …", the operator sees `works/<id>/source/story/style_guide.md` with each heading of D-1, the stub saw one tool-less (`text`) request containing "BRIEF-MARKER", a marker line from a `roles/` file, a marker line from `book_rules.md`, a line of `style-guide-outline.md` and the word "provisional", and no chapter exists. The same run on a zh book passes the shape check with the English headings. When `initImitationBook` runs, the stub sees exactly one tool-less request (the reference one). Planted violation: `initBook` without the new step leaves no guide file.

- **G-2 The guide reaches the writer once and the settler never.** Exists today: chapter write through `gateRunner`. Given a book seeded at chapter 3 whose guide contains "GUIDE-MARKER-7", when chapter 4 is written, the writer's first draft request (stub kind `draft`) contains "GUIDE-MARKER-7" exactly once, the settle request contains it zero times, the review request contains it exactly once and contains the text `voice-drift` (the D-11 skill line reaches the auditor), and no request but the style-guide one contains a line of `style-guide-outline.md`. Planted violation: removing the filter in `buildGovernedUserPrompt` makes the draft count 2.

- **G-3 Refresh from named chapters.** Built here: `PipelineRunner.refreshStyleGuide` run through `createRefreshStyleGuideTool` for (a) and (b), and the `inkos style refresh` command for (c) (the refresh is what the goal asks for). (a) Given a book at chapter 3 with guide "OLD-GUIDE-MARKER" and a stub that returns an outline-complete guide whose one exemplar is a sentence copied from chapter 2, when the refresh runs for chapters 1-3, the new guide is saved, the backup holds "OLD-GUIDE-MARKER", and the request contained the text of chapters 1, 2 and 3 and "OLD-GUIDE-MARKER". (b) Given a stub whose exemplar is in no chapter on both tries, the command fails with `STYLE_GUIDE_EXEMPLAR_UNQUOTED` and the guide file is byte-identical to before. (a2) The same with chapter 2 containing curly quotes and an em dash, and the stub's exemplar using straight quotes and `-`, saves the guide. (c) `inkos style refresh --chapters 2-9` on that book fails with `STYLE_GUIDE_CHAPTERS_MISSING` and makes no model call. Planted violation: skipping the quote check makes (b) replace the guide.

- **G-4 Voice drift never starts a revision.** Exists today: `ContinuityAuditor` and `pickReviseMode`. Given an auditor stub returning two `voice-drift` findings with `assessment: "issue"` and `repairScope: "local"`, the saved review holds exactly one `voice-drift` observation, with `assessment: "observation"` and no `repairScope`, and `pickReviseMode` on it picks the same mode as for an empty review. Planted violation: without C-4, two issues reach `pickReviseMode` and it picks spot-fix.

## Build step 0

None.

## Build step 1

Kinds of case for guide creation: book through `initBook` (the commonest; one `create_book` tool behind 5 call sites, with or without a real brief, en or zh), imitation book (1, skip via `skipStyleGuide`), draft recovery (1, D-12), resume of a complete book (1, no call), existing book refresh (1, chapters mode). Spinoff and fan fiction are untouched. Demonstration: G-1 on a brief book (the commonest kind): `composeStyleGuide` foundation mode plus the `initBook` step. Second demonstration: G-3 (a) on the book at chapter 3 (chapters mode).

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| `countChapterLength(text, "en_words")` exists and counts English words | the counting mode name differs | use the existing English word mode; note it in the report |
| `initBook`'s staging directory holds `roles/` and `outline/` after `writeFoundationFiles` | foundation files are not in staging at that point | read them from the architect's `foundation` object instead; no behaviour change |
| `style import`'s capability binding works the same for a new action id | `executeExplicitCapabilityTool` rejects an unregistered action | register `refresh_style_guide` next to `generate_style_guide`; if the registry can't take it, stop (a direct pipeline call from `packages/cli/src/commands/` breaks the capability rule in `scripts/audit-semantic-patterns.mjs:77-92`) |
| The `inkos-long-writing` SKILL.md body (a required skill of the `longform-novel` profile, `harness/builtin-profiles.ts:18`, activated in `agents/base.ts:213`) reaches the auditor's request | G-2's review request lacks `voice-drift` | stop |
| Context compaction never drops the protected guide entry before the auditor | a gate run shows the review request without the guide marker | stop |
| `utils/prose-language.ts` (German build) is not on the base when this is built | the file exists on the base | pass `book.proseLanguage` into `composeStyleGuide` and prepend the directive as `compileStyleGuide` does; otherwise leave it out, and the German build wires it |
| The German thread has not changed `governedContract` when this is built | a merge conflict in `writer-prompts.ts` | keep both changes; the D-10 sentence goes after the existing memo sentence in each language |
<!-- harness-check: spec ok 3a2ac58d 2026-12-11 -->
