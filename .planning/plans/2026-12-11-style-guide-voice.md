# Style guide and voice drift implementation plan

**Spec:** `.planning/specs/2026-12-11-style-guide-voice-design.md` (the builder reads both)
**Approach:** A new function `composeStyleGuide` writes a guide in one fixed seven-section outline, from the foundation at book creation or from chapters the operator names (`refreshStyleGuide`), with a shape check, a word-for-word exemplar check, a length cap and one shared retry. The outline text lives in a Skill that only this call activates. Later (wave 2) the writer stops getting the guide twice, the settler stops getting it, review reports voice drift as one observation, and `inkos style refresh` plus the skill texts are added.

## For the operator

### Wave 2 planned (2026-12-11)

- **This wave builds:** your German branch merged in, so one branch holds token-usage, German and the style guide for the kids' book run. German books get their guide written in German (seven English headings). The writer gets the guide once and the settler not at all; a review notes voice drift as one observation that never starts a revise on its own. `inkos style refresh --chapters 1-3,7` works from the command line, failed book creations get a guide on recovery, and the inkos skill tells Claude about all of it. One run sheet covers the whole trial.
- **Left after it:** nothing: this is the last wave.
- **Changed since the last entry:** the German merge is the first task (your 19:46 card). Your Confirm 1 now only affects Chinese books: a German book has `language: "en"`, so its warnings are English.
- **Goal gate:** G-2, G-4 and G-3 (c) close here. G-3 (c): "`inkos style refresh --chapters 2-9` on that book fails with `STYLE_GUIDE_CHAPTERS_MISSING` and makes no model call", differs: no (the book at chapter 3 is written through the CLI with the fake `claude`).
- **Deviations:**
  - Found by a trial merge plus full check: 3 German gate tests break on this branch, because the token-usage branch passes the system prompt in a file. Fix: the tests read it from there (setup only), and the "English prompts unchanged" fixture is recorded again from this branch before the merge. Goal check holds: German still must not change any English prompt.
  - D-10 adds one sentence to the English writer prompt, so that fixture gains exactly that sentence (diff checked).
  - German books often quote with »…«; the exemplar check treats » « › ‹ like curly quotes, so a German guide isn't rejected over quote style. Goal check holds: exemplars must still be real quotes.
- **Questions:**
  - Confirm 2 from wave 1, still open: the older chat-front-end test answers the extra guide request (one check added, none removed). Fine?
    - yes (recommended): nothing changes.
    - no: the builder reworks that test first.
- **Next:** start `harness:build` with this plan's path; your answer to the Question can come with it.

## Rulings

- 2026-12-11 17:55 UTC, operator: spec approved ("approved").
- 2026-12-11 18:06 UTC, operator ("recommended"): the outline lives in a new skill `inkos-style-guide`, activated only by the style-guide call.
- 2026-12-11 18:06 UTC, operator ("recommended"): every review code starting with `voice-drift` counts as voice drift; the first is kept and saved as `voice-drift`.
- 2026-12-11 19:46 UTC, operator (decision card): wave 2 starts by merging the German branch (`claude/project-thread-az55si`, PR 5) into this branch, then wires German into the guide; the token-usage changes come along.
- 2026-12-11 (coordinator relay): upstream mergeability is a soft tie-breaker; nothing publishing-oriented.
- 2026-12-11 20:10 UTC, operator ("approved"): wave 2 plan approved; wave-1 Confirm 1 (warning languages) and Confirm 2 (the chat-front-end test answers the guide request) accepted as recommended.
- 2026-12-11 22:52 UTC, operator ("yes to both"): build Confirms accepted: explicit revise keeps the saved voice-drift note (D-15 deviation, Task 9); the German gate fixture additions from Tasks 9 and 12 stand.

## Goal gate

Every gate test uses the vitest form in `packages/core/src/__tests__/helpers/gate.ts` (and the cli copy): `gateTest` for an unmarked test, `markedGateTest` for a marked one (the marker), one `gateAssertions(() => expect(observed).toEqual(expected))` zone per test, the zone comparing only values setup built. A missing file is read as `""` in setup (`readFile(...).catch(() => "")`), so a missing guide is red inside the zone, not a setup failure.

Literals written out in `packages/core/src/__tests__/style-guide-gate.flow.test.ts` (not imported, so the tests exist before the code):

- `HEADINGS = ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"]`
- `OUTLINE_LINE = "Copy these seven section headings verbatim, in English, whatever language the book is written in."` (Task 2 puts this exact line in the outline skill.)
- `GUIDE_OK`: a guide with `# Style guide`, then `## <h>` plus one plain line for each of the first six headings, then `## Exemplars (provisional)` and one blockquote `> The keeper trimmed the wick.`
- `hasHeadings(text) = HEADINGS.map((h) => text.split("\n").some((l) => l.startsWith(`## ${h}`)))`; `ALL_TRUE = HEADINGS.map(() => true)`.
- `textOf(r: StubRequest) = JSON.stringify(r.messages)`; `count(text, marker) = text.split(marker).length - 1`.

### G-1 New book gets a guide

- Spec wording: "Given a model stub whose `style-guide` call returns a guide with all seven outline headings, when `initBook` runs with brief "BRIEF-MARKER …", the operator sees `works/<id>/source/story/style_guide.md` with each heading of D-1, the stub saw one tool-less (`text`) request containing "BRIEF-MARKER", a marker line from a `roles/` file, a marker line from `book_rules.md`, a line of `style-guide-outline.md` and the word "provisional", and no chapter exists. The same run on a zh book passes the shape check with the English headings. When `initImitationBook` runs, the stub sees exactly one tool-less request (the reference one)."
- Runs through: exists today (`PipelineRunner.initBook`, `initImitationBook`; architect mocked per C-7).
- Test: `packages/core/src/__tests__/style-guide-gate.flow.test.ts`, `describe("style-guide gate, G-1")`. Setup: `vi.spyOn(ArchitectAgent.prototype, "generateFoundation").mockResolvedValue(FOUNDATION)` with `FOUNDATION: ArchitectOutput = { storyFrame: "A keeper keeps one light.", volumeMap: "Eight watches.", bookRules: "# Rules\nRULES-MARKER-5 Keep the lamp lit.", bookRulesData: BookRulesSchema.parse({ version: "2", prohibitions: [], enableFullCastTracking: false, allowedDeviations: [] }), roles: [{ tier: "major", name: "Keeper", content: "ROLE-MARKER-3 The keeper speaks in short sentences." }], initialHooks: [], pendingHooks: "" }`; one stub per run with `stub.scriptText([GUIDE_OK])`; `gateRunner(root, stub).initBook(book("beacon", "en"), { externalContext: "BRIEF-MARKER A keeper and one storm." })` where `book(id, language)` = `{ id, title: id, genre: "general", platform: "other", status: "outlining", language, targetChapters: 8, chapterWordCount: 60, createdAt: NOW, updatedAt: NOW }`; `guide` = `works/beacon/source/story/style_guide.md` (via `new StateManager(root).bookDir("beacon")`); `texts` = the `tool === "text"` requests; `req` = `texts.map(textOf).join("\n")`. The zh run is the same with `book("beacon-zh", "zh")`. The imitation run: `initImitationBook(book("echo", "en"), "Reference prose. The sea is grey.", "A keeper and one storm.", "ref")`.
  - `G-1: the new book has a guide with every outline heading`: `{ headings: hasHeadings(guide) }` equals `{ headings: ALL_TRUE }`
  - `G-1: one tool-less request`: `{ count: texts.length }` equals `{ count: 1 }`
  - `G-1: the request holds the brief`: `{ brief: req.includes("BRIEF-MARKER") }` equals `{ brief: true }`
  - `G-1: the request holds a roles line`: `{ role: req.includes("ROLE-MARKER-3") }` equals `{ role: true }`
  - `G-1: the request holds a book_rules line`: `{ rules: req.includes("RULES-MARKER-5") }` equals `{ rules: true }`
  - `G-1: the request holds the outline`: `{ outline: req.includes(OUTLINE_LINE) }` equals `{ outline: true }`
  - `G-1: the request says provisional`: `{ provisional: req.includes("provisional") }` equals `{ provisional: true }`
  - `G-1: no chapter exists`: `{ chapters: (await state.loadChapterIndex("beacon")).length }` (computed in setup) equals `{ chapters: 0 }`
  - `G-1: a zh book's guide passes with English headings`: `{ headings: hasHeadings(zhGuide) }` equals `{ headings: ALL_TRUE }`
  - `G-1: imitation makes one tool-less request`: `{ count: imitationTexts.length }` equals `{ count: 1 }`
- Fails today with:
  - `G-1: the new book has a guide with every outline heading`: holds today (graduated in Task 3; was received `{ headings: [false ×7] }`; violation: `initBook` without the style-guide step)
  - `G-1: one tool-less request`: holds today (graduated in Task 3; was received `{ count: 0 }`; violation: `initBook` without the style-guide step)
  - `G-1: the request holds the brief`: holds today (graduated in Task 3; was received `{ brief: false }`; violation: `initBook` without the style-guide step)
  - `G-1: the request holds a roles line`: holds today (graduated in Task 3; was received `{ role: false }`; violation: `initBook` without the style-guide step)
  - `G-1: the request holds a book_rules line`: holds today (graduated in Task 3; was received `{ rules: false }`; violation: `initBook` without the style-guide step)
  - `G-1: the request holds the outline`: holds today (graduated in Task 3; was received `{ outline: false }`; violation: `initBook` without the style-guide step)
  - `G-1: the request says provisional`: holds today (graduated in Task 3; was received `{ provisional: false }`; violation: `initBook` without the style-guide step)
  - `G-1: no chapter exists`: holds today
  - `G-1: a zh book's guide passes with English headings`: holds today (graduated in Task 3; was received `{ headings: [false ×7] }`; violation: `initBook` without the style-guide step)
  - `G-1: imitation makes one tool-less request`: holds today
- Planted violation: `initBook` without the new step leaves no guide file (the marked tests stay red). For the unmarked ones, in Task 1: `saveChapterIndexAt(stagingBookDir, [one entry])` makes "no chapter exists" fail; calling `generateStyleGuide` twice in `initImitationBook` makes the imitation count 2.
- Differs from the spec wording: "a line of `style-guide-outline.md`" is checked as the fixed line `OUTLINE_LINE` of the outline skill (the file does not exist when the gate is written, and the plan moves it; see Questions).

### G-2 The guide reaches the writer once and the settler never

- Spec wording: "Given a book seeded at chapter 3 whose guide contains "GUIDE-MARKER-7", when chapter 4 is written, the writer's first draft request (stub kind `draft`) contains "GUIDE-MARKER-7" exactly once, the settle request contains it zero times, the review request contains it exactly once and contains the text `voice-drift` (the D-11 skill line reaches the auditor), and no request but the style-guide one contains a line of `style-guide-outline.md`."
- Runs through: exists today (chapter write through `gateRunner`).
- Test: same file, `describe("style-guide gate, G-2")`. Setup: `seedBookAtChapter3(root, { styleGuide: "# Guide\n\nGUIDE-MARKER-7 The narrator keeps a plain register.\n" })`, `stub.settleFacts(["lamp"])`, `gateRunner(root, stub).writeNextChapter(BOOK_ID)`; `draft` = first request with `kind === "draft"`; `review` = first with `kind === "review"`; `settles` = all with `kind === "settle"`.
  - `G-2: the draft request holds the guide once`: `{ draft: count(textOf(draft), "GUIDE-MARKER-7") }` equals `{ draft: 1 }`
  - `G-2: no settle request holds the guide`: `{ settle: settles.length > 0 ? settles.reduce((n, r) => n + count(textOf(r), "GUIDE-MARKER-7"), 0) : -1 }` equals `{ settle: 0 }`
  - `G-2: the review request holds the guide once`: `{ review: count(textOf(review), "GUIDE-MARKER-7") }` equals `{ review: 1 }`
  - `G-2: the review request names voice-drift`: `{ voiceDrift: textOf(review).includes("voice-drift") }` equals `{ voiceDrift: true }`
  - `G-2: only the style-guide call carries the outline`: `{ others: stub.requests.filter((r) => r.tool !== "text" && textOf(r).includes(OUTLINE_LINE)).map((r) => r.kind) }` equals `{ others: [] }`
- Fails today with (seen on a probe run on e4550c2: draft 2, settle 1, review 1):
  - `G-2: the draft request holds the guide once`: holds today (graduated in Task 7; was received `{ draft: 2 }`; violation: the style-guide filters in `buildGovernedUserPrompt` and the settler block removed)
  - `G-2: no settle request holds the guide`: holds today (graduated in Task 7; was received `{ settle: 2 }`; violation: the style-guide filters in `buildGovernedUserPrompt` and the settler block removed)
  - `G-2: the review request holds the guide once`: holds today
  - `G-2: the review request names voice-drift`: holds today (graduated in Task 9; was received `{ voiceDrift: false }`; violation: the voice-drift sentence removed from the `inkos-long-writing` SKILL.md)
  - `G-2: only the style-guide call carries the outline`: holds today
- Planted violation: removing the filter in `buildGovernedUserPrompt` makes the draft count 2. For the unmarked ones, in Task 1: dropping the `style_guide.md` entry in `composer.ts:647` makes the review count 0; copying a file whose body contains `OUTLINE_LINE` into `packages/core/skills/inkos-long-writing/references/` makes the draft and review requests carry it.
- Differs from the spec wording: the outline line is `OUTLINE_LINE` (as G-1); otherwise no.

### G-3 Refresh from named chapters

- Spec wording: "(a) Given a book at chapter 3 with guide "OLD-GUIDE-MARKER" and a stub that returns an outline-complete guide whose one exemplar is a sentence copied from chapter 2, when the refresh runs for chapters 1-3, the new guide is saved, the backup holds "OLD-GUIDE-MARKER", and the request contained the text of chapters 1, 2 and 3 and "OLD-GUIDE-MARKER". (b) Given a stub whose exemplar is in no chapter on both tries, the command fails with `STYLE_GUIDE_EXEMPLAR_UNQUOTED` and the guide file is byte-identical to before. (a2) The same with chapter 2 containing curly quotes and an em dash, and the stub's exemplar using straight quotes and `-`, saves the guide. (c) `inkos style refresh --chapters 2-9` on that book fails with `STYLE_GUIDE_CHAPTERS_MISSING` and makes no model call."
- Runs through: built here: `PipelineRunner.refreshStyleGuide` through `createRefreshStyleGuideTool` (a, a2, b; written by Task 4); the `inkos style refresh` command (c; written by Task 11).
- Test: (a), (a2), (b) in `style-guide-gate.flow.test.ts`, `describe("style-guide gate, G-3")`. Each run: `seedBookAtChapter3(root, { styleGuide: "# Old\n\nOLD-GUIDE-MARKER Plain words.\n" })`, then `executeExplicitCapabilityTool({ projectRoot: root, binding: { capabilityId: "longform", actionId: "refresh_style_guide", profileId: "longform-novel", risk: "recoverable-write" }, tool: createRefreshStyleGuideTool(gateRunner(root, stub), BOOK_ID), workId: BOOK_ID, parameters: { chapters: [1, 2, 3] } })` wrapped in a `caught` helper (as `state-flags-gate.flow.test.ts:29-37`) that returns `{ message }`. `req` = the joined `textOf` of the `text` requests. `backups` = contents of every file in `<root>/.inkos/style-guide-backups/tide/` (`[]` when the directory is missing).
  - (a) stub `scriptText([GUIDE_OK])` (its exemplar `The keeper trimmed the wick.` is chapter 2's text, `CHAPTER_BODIES[1]`):
    - `G-3a: the new guide is saved`: `{ saved: guideAfter.trim() }` equals `{ saved: GUIDE_OK.trim() }`
    - `G-3a: the backup holds the old guide`: `{ backups: backups.map((b) => b.includes("OLD-GUIDE-MARKER")) }` equals `{ backups: [true] }`
    - `G-3a: the request held chapters 1-3`: `{ chapters: CHAPTER_BODIES.map((t) => req.includes(t)) }` equals `{ chapters: [true, true, true] }`
    - `G-3a: the request held the old guide`: `{ old: req.includes("OLD-GUIDE-MARKER") }` equals `{ old: true }`
  - (a2) before the run, chapter 2's file body is replaced by `The keeper said, “Trim it—now.”` and synced (`syncWorkSourceArtifacts({ projectRoot: root, workId: BOOK_ID, accept: true })`); stub returns `GUIDE_OK` with the blockquote `> The keeper said, "Trim it-now."`:
    - `G-3a2: a normalised quote saves the guide`: `{ saved: guideAfter.includes('> The keeper said, "Trim it-now."') }` equals `{ saved: true }`
  - (b) stub `scriptText([GUIDE_BAD, GUIDE_BAD])`, `GUIDE_BAD` = `GUIDE_OK` with the blockquote `> The lighthouse sang to the moon.`:
    - `G-3b: an unquoted exemplar fails`: `{ unquoted: result.message.includes("STYLE_GUIDE_EXEMPLAR_UNQUOTED") }` equals `{ unquoted: true }`
    - `G-3b: the guide is unchanged`: `{ same: guideAfterBytes.equals(guideBeforeBytes) }` equals `{ same: true }`
  - (c): `packages/cli/src/__tests__/claude-code.flow.test.ts`, `describe("style-guide gate, G-3 (c)")`, setup and both tests are listed in Task 11's first step: `G-3c: refresh of missing chapters fails with the code` (marked), `G-3c: refresh of missing chapters makes no model call` (unmarked).
- Fails today with:
  - `G-3a: the new guide is saved`: holds today (graduated in Task 4; was received `{ saved: "# Old\n\nOLD-GUIDE-MARKER Plain words." }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a: the backup holds the old guide`: holds today (graduated in Task 4; was received `{ backups: [] }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a: the request held chapters 1-3`: holds today (graduated in Task 4; was received `{ chapters: [false, false, false] }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a: the request held the old guide`: holds today (graduated in Task 4; was received `{ old: false }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a2: a normalised quote saves the guide`: holds today (graduated in Task 4; was received `{ saved: false }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3b: an unquoted exemplar fails`: holds today (graduated in Task 4; was received `{ unquoted: false }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3b: the guide is unchanged`: holds today (unmarked; verified red with the quote check skipped)
  - `G-3c: refresh of missing chapters fails with the code`: holds today (graduated in Task 11; was received `{ nonZero: true, code: false }` (commander refused the unknown `refresh`); violation: the `style refresh` command unregistered)
  - `G-3c: refresh of missing chapters makes no model call`: holds today (unmarked; verified red with a model call made before the chapter check)
- Planted violation: skipping the quote check makes (b) replace the guide (`G-3b: the guide is unchanged` fails); skipping the normalisation makes (a2) fail.
- Differs from the spec wording: no.

### G-4 Voice drift never starts a revision

- Spec wording: "Given an auditor stub returning two `voice-drift` findings with `assessment: "issue"` and `repairScope: "local"`, the saved review holds exactly one `voice-drift` observation, with `assessment: "observation"` and no `repairScope`, and `pickReviseMode` on it picks the same mode as for an empty review."
- Runs through: exists today (`ContinuityAuditor`, `pickReviseMode`).
- Test: same file, `describe("style-guide gate, G-4")`. Setup: `seedBookAtChapter3(root)`; `stub.reviewFindings([{ code: "voice-drift", assessment: "issue", repairScope: "local" }, { code: "voice-drift-2", assessment: "issue", repairScope: "local" }])`; `gateRunner(root, stub).reviewChapter(BOOK_ID, 3)`; `entry3` = chapter 3 of `state.loadChapterIndex(BOOK_ID)`; `drift = entry3.observations.filter((o) => o.code.startsWith("voice-drift"))`; `hash = chapterReviewContentHash(await readStoredChapterContent(bookDir, 3), 3)`.
  - `G-4: one voice-drift observation is saved`: `{ codes: drift.map((o) => o.code) }` equals `{ codes: ["voice-drift"] }`
  - `G-4: it is an observation without repair scope`: `{ shape: drift.map((o) => ({ assessment: o.assessment, repairScope: o.repairScope ?? null })) }` equals `{ shape: [{ assessment: "observation", repairScope: null }] }`
  - `G-4: pickReviseMode ignores it`: `{ mode: pickReviseMode(entry3.observations, hash) }` equals `{ mode: pickReviseMode([], hash) }`
- Fails today with:
  - `G-4: one voice-drift observation is saved`: holds today (graduated in Task 9; was received `{ codes: ["voice-drift", "voice-drift-2"] }`; violation: `foldVoiceDrift` skipped in `ContinuityAuditor`)
  - `G-4: it is an observation without repair scope`: holds today (graduated in Task 9; was received two entries `{ assessment: "issue", repairScope: "local" }`; violation: `foldVoiceDrift` skipped in `ContinuityAuditor`)
  - `G-4: pickReviseMode ignores it`: holds today (graduated in Task 9; was received `{ mode: "spot-fix" }`, expected `{ mode: "rewrite" }`; violation: `foldVoiceDrift` skipped in `ContinuityAuditor`)
- Planted violation: without C-4, two issues reach `pickReviseMode` and it picks spot-fix.
- Differs from the spec wording: the two findings carry the codes `voice-drift` and `voice-drift-2`, because the review tool keeps one finding per code (`agents/base.ts`, "Resubmitting the same code replaces that finding"); see Questions.

## Global constraints

- Base: this plan's branch `claude/project-thread-sahics` (the wave 2 plan on top of the wave 1 build `claude/project-thread-va2atf`, which sits on `claude/token-usage-cc` at `e4550c2`); build on a work branch off it. Task 5 merges the German branch `claude/project-thread-az55si` in first. `scripts/check-engine-branch.mjs` does not apply.
- The harness `check_gate.py` reads pytest logs and cannot run here; graduation is judged on the vitest runs (XFAIL, then XPASS, planted violation, unmarked pass).
- Install with `npx -y pnpm@9 install --frozen-lockfile` (newer pnpm refuses the lockfile's overrides). `pnpm check` (scripts/check.mjs) must be green at the end of every task; it strips proxy variables itself. Run single files with `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run <file>`.
- The repository is public: synthetic books only (`packages/core/src/__tests__/helpers/state-flag-book.ts`), no operator text, names or plot.
- New prompts use the existing `language === "en" ? … : …` pattern. A German book is `language: "en"` plus `proseLanguage: "de"`. Beyond the merge in Task 5, do not change `utils/length-metrics.ts`, `utils/prose-language.ts` or the `language` enum.
- Every model call is one `claude -p` on the claude-code provider; no unattended runs. Tests use the HTTP stub, never a real `claude`.
- Length cap: 1,200 for `en_words`, 2,000 for `zh_chars`, counted with `countChapterLength(text, resolveLengthCountingMode(language))`. Over the cap after the retry: warn and still save.
- At most two model calls per guide (one retry).
- Upstream mergeability is a soft tie-breaker: additive options and small edits in shared files.
- Nothing publishing-oriented. Swallowed errors carry a comment (`CONTRIBUTING.md:59`); commits use `<type>: <description>` (`CONTRIBUTING.md:34`).
- Error codes are thrown as `Object.assign(new Error("<CODE>: <text>"), { code: "<CODE>" })`, as `llm/claude-code/spawn.ts:325` does, so the code survives in the message.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Context compaction never drops the protected guide entry before the auditor | a gate run shows the review request without the guide marker | stop |
| `utils/prose-language.ts` (German build) is not on the base when this is built | the file exists on the base | pass `book.proseLanguage` into `composeStyleGuide` and prepend the directive as `compileStyleGuide` does; otherwise leave it out, and the German build wires it |
| The German thread has not changed `governedContract` when this is built | a merge conflict in `writer-prompts.ts` | keep both changes; the D-10 sentence goes after the existing memo sentence in each language |

Checked 2026-12-11 on `ea941ca` (= `e4550c2` plus the spec):

- `countChapterLength(text, "en_words")` exists and counts English words (`utils/length-metrics.ts:15-27`): holds.
- `initBook`'s staging directory holds `story/outline/`, `story/book_rules.md` and `story/roles/<tier>/<name>.md` after `writeFoundationFiles` (`agents/architect.ts:150-177` writes into the directory it is given): holds.
- A new action id works with `executeExplicitCapabilityTool`: it builds a one-tool registry from the binding (`harness/production-capabilities.ts:177-189`) and confirmed explicit actions are authorized (`harness/runtime.ts:224-237`): holds, no registration needed.
- The `inkos-long-writing` SKILL.md body reaches the auditor's request: holds (probe run: its skill files were searched into the review request).
- `utils/prose-language.ts` is not on the base: held for wave 1. Checked again 2026-12-11 for wave 2: row 2 fires (the German branch has it, and the operator chose to merge it, ruling 19:46 UTC); Task 6 wires it.
- Row 3 checked 2026-12-11 on a trial merge: the German branch changes neither `writer-prompts.ts` nor `writer.ts` nor `continuity.ts`; holds.
- Trial merge of `bd04687` with az55si (2026-12-11): conflicts only in `state-validator.ts` and `claude-code.flow.test.ts`; full check then fails on 3 German gate tests (setup: system prompt now in a file). Task 5.
- Not as the spec says: "references of `inkos-long-writing` load on demand". Every activation searches all of the skill's files against the prompt (`agent/skill-tool.ts:221-246`, `retrieveSkillResources`); a probe file placed in its `references/` reached the draft and review requests. Deviation 1; the plan uses a separate skill.

## Review focus

- A German guide whose exemplar uses »…« or straight quotes while the chapter uses „…“: passes the quote check. Test in Task 6.
- `--chapters " 1 - 3 , 7"` (spaces) parses to `[1, 2, 3, 7]`; `--chapters 3-1` fails before any model call. Test in Task 11.
- Recovery of an imitation draft makes only the reference call, not a second guide call. Test in Task 10.
- An explicit revise after a `voice-drift` note still hands the note to the reviser (D-15). Test in Task 9.
- A refresh on a German book keeps the seven English headings (the shape check is unchanged and the directive keeps specified headings). Test in Task 6 (the refresh run saves `GUIDE_OK`).

## Tasks

Wave 1 (Tasks 1-4) is in the record file (`records/2026-12-11-style-guide-voice.md`). Wave 2 starts at Task 5.

### Task 5: Merge the German branch

**Depends on:** none (wave 1 is built)
**Rests on:** row 2, row 3
**Covers:** ruling 19:46 UTC (merge first); none of this spec's ids
**Files:** modify `packages/core/src/agents/state-validator.ts` (merge conflict), modify `packages/cli/src/__tests__/claude-code.flow.test.ts` (merge conflict; German gate helpers at the two `const sys =` lines and the fixture test's `observed`), create `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json` (arrives with the merge, then recorded again), create `.planning/plans/2026-12-11-german-prose-manual-run.md` (arrives with the merge, unchanged)

**Interfaces:**
- Consumes: `origin/claude/project-thread-az55si` (PR 5); `FakeInvocation.systemPrompt` (`packages/cli/src/__tests__/helpers/fake-claude.ts:32`, the prompt the fake read from `--system-prompt-file`); `setupGateProject`, `GATE_WRITE_SCRIPT`, `readFakeLog` (claude-code.flow.test.ts).
- Produces: on this branch, `BookConfig.proseLanguage?: string`, `utils/prose-language.ts` (`proseLanguageName(code): string | undefined`, `outputLanguageDirective(name): string`), `compileStyleGuide` input `proseLanguage?: string`, `loadProseLanguageName(ctx)` (`agents/base.ts`), the `--prose-lang` option of `book create`, and the German run sheet `.planning/plans/2026-12-11-german-prose-manual-run.md`.

Found on a trial merge of `bd04687` with az55si (2026-12-11): conflicts only in the two files below; with them resolved, `pnpm check` fails on exactly 3 tests, all in the German gate of `claude-code.flow.test.ts`: G-1 "every German step's system prompt holds the directive" (`missing: 5`), G-1 "English prompts are unchanged" (received `undefined` ×5), G-5 "the architect is told German" (`missing: 4`). Cause: this branch passes the system prompt through `--system-prompt-file` (`core/src/llm/claude-code/spawn.ts:119`), so `argValue(argv, "--system-prompt")` is undefined. With the helpers reading `invocation.systemPrompt`, 10 of the 11 German tests pass; the fixture test then fails on prompt text the token-usage branch changed (for example the validator's `unchangedActive` sentence).

- [x] Record the fixture before merging, on this branch as it is: add a temporary `it` in `claude-code.flow.test.ts` that runs `setupGateProject(GATE_WRITE_SCRIPT)`, then `run(["write", "next", "gate"], {}, 120_000)`, and writes `JSON.stringify(readFakeLog(logPath).map((i) => i.systemPrompt), null, 2) + "\n"` to `/tmp/german-prose-en-system-prompts.json`. Run it alone (`-t` its name), then delete the temporary test. Nothing is committed in this step. Match the layout of the az55si fixture (`git show origin/claude/project-thread-az55si:packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json | head -c 200`).
- [x] `git merge --no-ff origin/claude/project-thread-az55si`. Resolve `state-validator.ts`: imports `validatorOutputCap` (HEAD) and `{ BaseAgent, loadProseLanguageName }` (az55si); the system message is HEAD's (with `unchangedActive`, `${SEVERITY_LINE}`, the `REPAIR_RECHECK` line and the `repairTargets`/`promptTargets` user content) with its `'Respond in English.'` replaced by az55si's `` `Respond in ${(await loadProseLanguageName(this.ctx))??'English'}.` ``. Resolve `claude-code.flow.test.ts`: keep both sides whole, HEAD's state-flags part 7 blocks first (close its last `describe`), then the German blocks from `const DIRECTIVE_DE`.
- [x] Setup repair of the German gate (allowed edit 2: the zones, cases and inputs stay): both `const sys = (invocation: FakeInvocation): string => …` become `invocation.systemPrompt ?? ""`, and the fixture test's observed becomes `englishLog.map((i) => i.systemPrompt)`. Copy `/tmp/german-prose-en-system-prompts.json` over the fixture.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm -C packages/cli exec vitest run src/__tests__/claude-code.flow.test.ts -t german` (build core first, `pnpm --filter @actalk/inkos-core build`, if the run cannot resolve it); expect 11 PASS. If "English prompts are unchanged" still fails, the German code changed an English prompt that exists only on the token-usage branch: fix that code so the English text is the recorded one; in this task the fixture is never edited by hand.
- [x] Run `pnpm check`; expect PASS. Commit the merge as `merge: German prose support (PR 5) into the style guide branch`.

### Task 6: The guide in the book's prose language

**Depends on:** Task 5
**Rests on:** row 2
**Covers:** C-1 (prose language)
**Files:** modify `packages/core/src/agents/style-guide.ts` (`compileStyleGuide` directive block, `composeStyleGuide`, `normaliseQuote`), modify `packages/core/src/pipeline/runner.ts` (`composeFoundationStyleGuide`, `refreshStyleGuide`), test `packages/core/src/__tests__/style-guide-compose.test.ts`, `packages/core/src/__tests__/style-guide-create.test.ts`, `packages/core/src/__tests__/style-guide-refresh.test.ts`

**Interfaces:**
- Consumes: `proseLanguageName`, `outputLanguageDirective` (Task 5); `composeStyleGuide`, `unquotedExemplars` (wave 1); `stubClient`, `scriptText`, `seedBookAtChapter3`, `textOf` as in the wave-1 tests.
- Produces:
  - `composeStyleGuide` input gains `readonly proseLanguage?: string`.
  - module-private `proseLanguageMessages(code: string | undefined): ReadonlyArray<{ readonly role: "system"; readonly content: string }>` in `style-guide.ts`: `[]` for undefined; unknown code throws `Unknown prose language code <code> in book.json` (the text `compileStyleGuide` throws today); otherwise one system message `outputLanguageDirective(name)`. `compileStyleGuide` uses it in place of its inline block, behaviour unchanged.
  - `normaliseQuote` also maps `«` `»` to `"` and `‹` `›` to `'`.

- [x] Write the failing tests:
  - compose, foundation mode, `proseLanguage: "de"`: the one `text` request contains `outputLanguageDirective("German")` exactly once and still contains `OUTLINE_LINE`.
  - compose, `proseLanguage: "xx-nonsense!"`: rejects with `Unknown prose language code xx-nonsense! in book.json`; no request.
  - compose without `proseLanguage`: no request contains `Output language:`.
  - `unquotedExemplars("…## Exemplars\n\n> \"Trim it\", said the keeper. 'Now.'\n", "»Trim it«, said the keeper. ‹Now.›")` equals `[]`.
  - create: `initBook({ ...book("beacon-de", "en"), proseLanguage: "de" }, { externalContext: "BRIEF-MARKER x" })` → the `text` request contains `outputLanguageDirective("German")`.
  - refresh: `seedBookAtChapter3` with a guide, then `saveBookConfig` with `proseLanguage: "de"`, `refreshStyleGuide(BOOK_ID, [1, 2, 3])` with `scriptText([GUIDE_OK])` → the request contains `outputLanguageDirective("German")`.
- [x] Run the three files (`env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-compose.test.ts src/__tests__/style-guide-create.test.ts src/__tests__/style-guide-refresh.test.ts`); expect FAIL with the directive tests finding no `Output language:` line and the guillemet test returning one unquoted paragraph.
- [x] Implement: `composeStyleGuide` puts `proseLanguageMessages(input.proseLanguage)` before its own messages, as `compileStyleGuide` does; `composeFoundationStyleGuide` and `refreshStyleGuide` pass `proseLanguage: book.proseLanguage`; the guillemet mapping in `normaliseQuote`.
- [x] Run the three files and `style-guide-gate.flow.test.ts`; expect PASS. Run `pnpm check`; expect PASS.
- [x] Commit `feat: style guide follows the book's prose language`.

### Task 7: The writer gets the guide once, the settler never

**Depends on:** Task 5
**Rests on:** row 1
**Covers:** C-3, G-2 (draft, settle)
**Files:** modify `packages/core/src/agents/writer.ts` (`buildGovernedUserPrompt` at the `otherEntries` filter, about line 528; `buildSettlerGovernedControlBlock`, about line 592), modify `packages/core/src/__tests__/style-guide-gate.flow.test.ts` (graduation only)

**Interfaces:**
- Consumes: the context entry `source: "story/style_guide.md"` (`agents/composer.ts`, `maybeContextSource(storyDir, "style_guide.md", …)`, which sets `source: \`story/${fileName}\``).
- Produces: `export const STYLE_GUIDE_SOURCE = "story/style_guide.md"` in `agents/writer.ts`.

- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-gate.flow.test.ts -t G-2`; expect `G-2: the draft request holds the guide once` and `G-2: no settle request holds the guide` XFAIL with the lines recorded under G-2.
- [x] Implement: `otherEntries` also drops entries whose `source === STYLE_GUIDE_SOURCE`; the settler's `entries` drop `runtime/chapter_memo` and `STYLE_GUIDE_SOURCE`. The writer system prompt keeps its `authorityBlock("Style guide", styleGuide)`; `composer.ts` is unchanged, so the auditor, reviser and planner still get the guide.
- [x] Run the G-2 tests; expect both XPASS. Graduate them (remove the marker only). Planted violation: drop the `otherEntries` filter → the draft test fails with `{ draft: 2 }`; revert.
- [x] Run `pnpm check`; expect PASS.
- [x] Commit `fix: send the style guide to the writer once and not to the settler`.

### Task 8: One writer line on memo versus guide

**Depends on:** Task 5
**Rests on:** row 3 (checked: the German branch does not touch `writer-prompts.ts`)
**Covers:** D-10, D-13 (writer sentence)
**Files:** modify `packages/core/src/agents/writer-prompts.ts` (`governedContract`, lines 39-45), modify `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json`, test `packages/core/src/__tests__/writer-prompts.test.ts` (create)

**Interfaces:**
- Consumes: `buildWriterSystemPrompt(book, bookRules, bookRulesBody, styleGuide, languageOverride?, lengthSpec?)` (`agents/writer-prompts.ts:7`).
- Produces: nothing new.

- [x] Write the failing tests: `buildWriterSystemPrompt(enBook, null, "", "")` contains `The chapter memo decides what happens; the style guide decides how it sounds.`, placed after `Satisfy every populated memo requirement in the prose; do not duplicate or rename an existing narrative promise.`; the zh prompt contains `chapter memo 决定发生什么，文风指南决定怎么写。` after the existing memo sentence.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/writer-prompts.test.ts`; expect FAIL with the prompt not containing `The chapter memo decides what happens`.
- [x] Implement: append the sentence, space-separated, at the end of each language's `governedContract` paragraph.
- [x] The German gate's "English prompts are unchanged" now fails on the writer prompt only. Insert the same sentence, at the same place, into the writer prompt entry of the fixture. `git diff` of the fixture must show only that sentence added. Run the German tests (Task 5's command); expect 11 PASS.
- [x] Run `pnpm check`; expect PASS.
- [x] Commit `feat: writer contract says the memo decides what happens, the guide how it sounds`.

### Task 9: Voice drift is one observation

**Depends on:** Task 5
**Rests on:** row 1
**Covers:** D-11, D-15, C-4, G-4, G-2 (voice-drift)
**Files:** modify `packages/core/src/agents/continuity.ts` (the `observations: result.observations.map(…)` return, about line 154), modify `packages/core/skills/inkos-long-writing/SKILL.md` (the "In a review, a finding is an issue …" line, line 18), modify `packages/core/src/__tests__/style-guide-gate.flow.test.ts` (graduation only), test `packages/core/src/__tests__/voice-drift.test.ts` (create)

**Interfaces:**
- Consumes: `Observation` (`models/observation.ts`: `code`, `assessment`, `repairScope?: "local" | "structural" | "unknown"`).
- Produces, exported from `agents/continuity.ts`:
  - `VOICE_DRIFT_CODE = "voice-drift"`
  - `foldVoiceDrift<T extends Observation>(observations: ReadonlyArray<T>): T[]`: the first observation whose code starts with `voice-drift` stays at its index with `code: "voice-drift"`, `assessment: "observation"` and no `repairScope` key; every later one is dropped; all others unchanged.

- [x] Write the failing tests in `voice-drift.test.ts`: two findings `voice-drift` (issue, local) and `voice-drift-2` (issue, local) around a `continuity` issue → `[continuity issue, { code: "voice-drift", assessment: "observation" }]` in their order, `"repairScope" in drift` false; a list without drift is returned equal; a lone `voice-drift-x` observation becomes `voice-drift`.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/voice-drift.test.ts src/__tests__/style-guide-gate.flow.test.ts`; expect FAIL with `foldVoiceDrift` not exported, and the three G-4 tests plus `G-2: the review request names voice-drift` XFAIL.
- [x] Implement `foldVoiceDrift` and apply it in the return: `observations: foldVoiceDrift(result.observations).map(…targetHash…)`. Add to the SKILL.md line, after "Only issues start a revision.": `When the governed context has a style guide, compare the narration with its rules and exemplars and report drift as at most one observation with code voice-drift that quotes the guide rule and the worst passage, never as an issue.` Do not put the outline text there. Explicit revise (`pipeline/runner.ts`, observations passed to the reviser) is not changed (D-15).
- [x] Write the D-15 test in `voice-drift.test.ts`: `seedBookAtChapter3(root)`, `stub.reviewFindings([{ code: "voice-drift", assessment: "observation" }])`, `reviewChapter(BOOK_ID, 3)`; then `reviseDraft(BOOK_ID, 3, "spot-fix", "Fix the narrator's register.")` → the reviser's request (the stub's revise kind, `helpers/state-flag-book.ts`) contains `voice-drift`; on a fresh seed, `reviseDraft(BOOK_ID, 3)` without context makes no reviser request. It holds today and must keep holding.
- [x] Run both files; expect PASS and the four marked tests XPASS. Graduate them (remove the marker only). Planted violations: skip `foldVoiceDrift` → G-4 fails with two codes and `spot-fix`; remove the SKILL.md sentence → `G-2: the review request names voice-drift` fails. Revert both.
- [x] Run `pnpm check` (`external-skill-loader` and token-usage skill tests read skill files); expect PASS.
- [x] Commit `feat: voice drift is reported as one observation and never starts a revise`.

### Task 10: A guide on draft recovery

**Depends on:** Task 6
**Rests on:** none
**Covers:** D-12, D-5 (recovery)
**Files:** modify `packages/core/src/pipeline/runner.ts` (`recoverDraftFoundation`, after `writeFoundationFiles` and the imitation branch), test `packages/core/src/__tests__/style-guide-create.test.ts`

**Interfaces:**
- Consumes: `composeFoundationStyleGuide(book: BookConfig, storyDir: string): Promise<string | undefined>` (wave 1, with `proseLanguage` from Task 6); `this.pathExists`. The guide file is written into `bookDir/story/` before the existing `syncWorkSourceArtifacts` call, which accepts the changed paths.
- Produces: nothing new.

- [x] Write the failing tests (reach recovery the way `foundation-revision.flow.test.ts` does, a preserved draft without chapters, architect mocked as in G-1, stub `scriptText([GUIDE_OK])`):
  - a plain draft with no guide → after recovery `story/style_guide.md` has every outline heading; one `text` request.
  - a draft that already has `story/style_guide.md` = `KEEP` → no `text` request; file still `KEEP`.
  - a draft with `parent_canon.md` (and one with `fanfic_canon.md`) → no `text` request, no guide.
  - a draft with `imitation_reference.md` → exactly one `text` request (the existing reference call), none from compose.
  - compose failing twice on shape → recovery completes, no guide, one warning containing `inkos style refresh`.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-create.test.ts`; expect FAIL with the plain-draft test finding no `story/style_guide.md`.
- [x] Implement: after the imitation branch, when none of `story/style_guide.md`, `story/imitation_reference.md`, `story/parent_canon.md`, `story/fanfic_canon.md` exists, `const guide = await this.composeFoundationStyleGuide(book, join(bookDir, "story"))` and, when defined, write it to `story/style_guide.md`. Its errors follow D-5 inside `composeFoundationStyleGuide`; stop errors reach the existing `catch` and `preserveFailedWork`.
- [x] Run the file and `foundation-revision.flow.test.ts`; expect PASS. Run `pnpm check`; expect PASS.
- [x] Commit `feat: write a style guide when a draft book is recovered`.

### Task 11: `inkos style refresh`

**Depends on:** Task 6
**Rests on:** none
**Covers:** D-9, G-3 (c)
**Files:** modify `packages/cli/src/commands/style.ts`, modify `scripts/audit-semantic-patterns.mjs` (`FORBIDDEN_ENTRY_CALLS`, line 77), modify `packages/cli/src/__tests__/claude-code.flow.test.ts` (new describe for G-3 (c), after the state-flags part 7 blocks), test `packages/cli/src/__tests__/style-refresh.test.ts` (create; parser only)

**Interfaces:**
- Consumes: `createRefreshStyleGuideTool` (details `{ kind: "style_guide_refreshed", workId, bookId, chapters, guidePath, backupPath?, guideLength, skillIds }`), `executeExplicitCapabilityTool` (returns `ActionResult`; the CLI reads `action.data` as `revise.ts:74` does); `sfProject`, `sfCleanChapter`, `readFakeLog` (claude-code.flow.test.ts); `gateTest`, `markedGateTest`, `gateAssertions` (cli `helpers/gate.ts`).
- Produces:
  - `export function parseChapterList(text: string): number[]` in `commands/style.ts`: `"1-3,7"` → `[1, 2, 3, 7]`; sorted, distinct; spaces ignored; an empty part, a range whose end is below its start, or a number below 1 throws `invalid --chapters list: <text>`.
  - Command `inkos style refresh [book-id] [--chapters <list>] [--json]`, default list `1-3`, action id `refresh_style_guide`, binding as `style import` (`capabilityId: "longform"`, `profileId: "longform-novel"`, `risk: "recoverable-write"`), skills `resolveCliProfileSkills(root, "longform-novel")`. Text output: `Style guide refreshed for "<bookId>" from chapters <n, n, n>`, then `Guide: works/<bookId>/source/story/style_guide.md`, then `Backup: <backupPath>` when present. `--json`: `{ bookId, chapters, styleGuide: "story/style_guide.md", backupPath? }`. Errors as `style import` (`Refresh failed: <error>`, exit 1).

Spec G-3 (c): "`inkos style refresh --chapters 2-9` on that book fails with `STYLE_GUIDE_CHAPTERS_MISSING` and makes no model call."

- [x] Write G-3 (c) first, in `describe("style-guide gate, G-3 (c)")`: setup `sfProject([...sfCleanChapter(), ...sfCleanChapter(), ...sfCleanChapter()])`, `run(["write", "next", "gate", "--count", "3"], {}, 180_000)` (a non-zero exit is a setup failure, thrown before the zone), `before = readFakeLog(logPath).length`, `refresh = run(["style", "refresh", "gate", "--chapters", "2-9"])`, `after = readFakeLog(logPath).length`. Gate tests, both `markedGateTest`:
  - `G-3c: refresh of missing chapters fails with the code`: `{ nonZero: exitedNonZero(refresh.code), code: (refresh.stdout + refresh.stderr).includes("STYLE_GUIDE_CHAPTERS_MISSING") }` equals `{ nonZero: true, code: true }`
  - `G-3c: refresh of missing chapters makes no model call`: `{ calls: after - before }` equals `{ calls: 0 }` — this one holds before the command exists (commander refuses `refresh`), so write it with `gateTest`, and verify it on the planted violation below.
- [x] Run `env -u … pnpm -C packages/cli exec vitest run src/__tests__/claude-code.flow.test.ts -t "G-3 \\(c\\)"`; expect the marked test XFAIL (no code in the output) and the unmarked one PASS. Record the marked test's line under G-3 "Fails today with".
- [x] Write the failing tests for `parseChapterList` in `style-refresh.test.ts` (the examples under Produces, plus `"2-9"` → `[2, …, 9]` and `"3-1"` throws). Run `env -u … pnpm -C packages/cli exec vitest run src/__tests__/style-refresh.test.ts`; expect FAIL with `parseChapterList` not exported.
- [x] Implement `parseChapterList` and the command. Add `"pipeline.refreshStyleGuide("` to `FORBIDDEN_ENTRY_CALLS`.
- [x] Run both files; expect PASS and the marked G-3 (c) test XPASS. Graduate it (remove the marker only). Planted violation: in the command, call the model before the check (for a moment, call `executeExplicitCapabilityTool` with `chapters: [1]` first) → `makes no model call` fails; revert.
- [x] Run `pnpm check` (runs the semantic audit); expect PASS.
- [x] Commit `feat: inkos style refresh --chapters`.

### Task 12: Skill texts

**Depends on:** Task 9, Task 11
**Rests on:** none
**Covers:** C-5, C-6, D-16
**Files:** modify `packages/core/skills/inkos-long-writing/references/foundation-design.md`, modify `packages/cli/assets/skills/inkos/SKILL.md`, modify `.claude/skills/inkos/SKILL.md` (byte-identical copy, `token-usage-skill-gate.test.ts:20-23`)

**Interfaces:**
- Consumes: the command and output of Task 11; the `voice-drift` code of Task 9.
- Produces: nothing new.

- [x] `foundation-design.md`: a `## Prose voice` section after `## Characters`, two or three sentences: the book's narrator voice, register and rhythm are fixed in `story/style_guide.md`, written by the `inkos-style-guide` skill's outline at book creation; foundation documents describe characters' speech so the guide can quote it. No link into `references/`, no outline text (G-2's last test guards this).
- [x] Asset SKILL.md, as C-6 says: step 5 becomes "The style guide `story/style_guide.md` is written at book creation. Go through it with the user and edit it. After the first good chapters, offer `inkos style refresh <book-id> --chapters 1-3`. `inkos style import <sample.txt>` still replaces it from a prose sample." Step 6 lists `style_guide.md`. "Writing in another language" gains: the guide is written in the prose language, with its seven headings in English. "Running" gains the C-6 lines: on a `voice-drift` observation, tell the user, quote it, suggest a spot-fix revise of the passage or `--context` for the next chapters, never revise on your own; after `book create`, check that `story/style_guide.md` exists and tell the user when it does not (the warning names `inkos style refresh`); after a refresh, show the user the changes against the backup it printed, so dropped rules are seen; run `style refresh` only between chapters, because it discards the saved draft of an interrupted chapter. The command table gets a row: "a new style guide from good chapters | `inkos style refresh <book-id> --chapters 1-3,7`".
- [x] Copy the asset to `.claude/skills/inkos/SKILL.md`. Run `env -u … pnpm -C packages/cli exec vitest run src/__tests__/token-usage-skill-gate.test.ts` and the G-2 gate tests; expect PASS.
- [x] Run `pnpm check`; expect PASS. Commit `docs: inkos skill and foundation craft know the style guide`.
- [x] Build report (D-16): give the operator the one-line copy command for an existing project (it is step 2 of the run sheet, Task 13).

### Task 13: One run sheet for the German trial

**Depends on:** Task 12
**Rests on:** none
**Covers:** ruling 19:46 UTC (one combined run); the German plan's run sheet is folded in
**Files:** create `.planning/plans/2026-12-11-german-style-guide-run.md`, modify `.planning/plans/2026-12-11-german-prose-manual-run.md` (first line points to the new sheet)

**Interfaces:**
- Consumes: the German run sheet (Task 5), the commands and outputs of Tasks 6-12.
- Produces: the run sheet.

- [x] Write the sheet in the German sheet's form (plain steps, a "Check" list and a "Report back if" list per step), with no names of people. It names this build's branch. Steps:
  1. Get the build (`git fetch`, `git checkout <build branch>`, `pnpm install`, `pnpm build`).
  2. Replace the project's skill copy (the D-16 copy command); check: `Select-String "style refresh" .claude\skills\inkos\SKILL.md` finds a line.
  3. Create the German book (the German sheet's command, `--prose-lang de --genre children --platform other --chapter-words 950 --target-chapters 16 --brief brief.md`). The German sheet's four checks, plus: `story\style_guide.md` exists, has the seven English headings with German text, `## Exemplars (provisional)` with German passages, and is at most about 1,200 words (a cap warning is a report, not a failure). Report back: no guide plus the warning line.
  4. Read and edit the guide together with Claude before chapter 1.
  5. Write chapter 1: the German sheet's checks, plus: the review lists at most one `voice-drift` observation, and none of them started a revise.
  6. Write chapter 2: the German sheet's checks.
  7. Refresh the guide from the good chapters: `inkos style refresh <id> --chapters 1-2`. Checks: the command prints `Guide:` and `Backup:`; the backup holds the guide from step 4; the new guide is German with the seven English headings; every exemplar is a sentence that is in chapter 1 or 2 word for word (quote marks may differ). Report back: `STYLE_GUIDE_EXEMPLAR_UNQUOTED` (paste the guide the error names), or rules from step 4 that the refresh dropped.
  8. The German sheet's "Which English is expected" list, plus: the guide's seven headings stay English by design.
  9. Optional, for the existing English book: `inkos style refresh <old-id> --chapters <the good chapters>`; the hand-written guide is in the backup.
  The summary table maps the German sheet's risks plus: guide in German (3, 7), exemplars real quotes (7), voice drift is only a note (5, 6).
- [x] Put `Superseded for the combined trial by 2026-12-11-german-style-guide-run.md.` as the first line of the German sheet.
- [x] Commit `docs: one run sheet for the German style guide trial`.

## Later waves

none: wave 2 is the last wave.

## Blocks

<!-- harness-check: plan ok ac270446 spec 3a2ac58d 2026-12-11 -->

## Build notes (for the final report)

- Task 7: G-2 draft and settle tests graduated; planted violation used: both style-guide filters in `writer.ts` removed (draft + settler).
- Task 9: G-2 "review names voice-drift" and the three G-4 tests graduated; planted violations: `foldVoiceDrift` skipped, and the D-11 SKILL.md sentence removed.
- Deviation, Task 9 (D-15): the plan's premise "explicit revise already passes every observation" was false on this base (token-usage branch: `runner.ts` explicit path keeps only saved `issue` observations). To honour D-15, the explicit-revise filter in `runner.ts` now also keeps saved `voice-drift` observations for the current hash; nothing else widened. The D-15 test spies on `ReviserAgent.prototype.reviseChapter` (the stub's range answers do not fit the one-line seeded chapter), and its no-context case uses `reviseDraft(BOOK_ID, 3, "spot-fix")`. Confirm item for the operator.
- Deviation, Task 9: the D-11 SKILL.md sentence is part of every English longform system prompt, so the German gate fixture `german-prose-en-system-prompts.json` gained exactly that sentence in 3 entries (word-diff: pure addition), as Task 8 did for D-10.
- Open: `claude-code-usage-ledger.test.ts` "a killed silent run adds one failed step with its silence" is timing-flaky (`expected 221/246 >= 250`), seen in 2 of 7 full checks; passes on rerun; not touched by this build.

- Task 11: G-3c "fails with the code" graduated; planted violation: the `style refresh` command unregistered. The unmarked "makes no model call" verified red with a model call made before the chapter check (`{ calls: 1 }`).

- Deviation, Task 12: the new `## Prose voice` section of `foundation-design.md` reaches every English longform system prompt that loads `inkos-long-writing` references, so the German gate fixture gained exactly that section in 3 entries plus the reference's range header (`0-2156` → `0-2449`); word-diff checked: pure addition. Fixture is not in Task 12's Files line (as in Tasks 8 and 9).
- D-16 copy command (run sheet step 2): `Copy-Item <inkos checkout>\packages\cli\assets\skills\inkos\SKILL.md <book project>\.claude\skills\inkos\SKILL.md -Force`

## Result

```
Result: done
Goal gate: green (G-1, G-2, G-3 a/a2/b/c, G-4; no marker left); planted violation: fails as expected (each part's violation re-run at the end: every part red with GateRed; all gate tests green after revert)
Checks: pnpm check: passed (079a8fa)
Fallbacks fired: row 2 (prose-language exists on the base after the German merge): Task 6 wires it, as planned
Blocks: none
Deviations from the plan:
- Resume: plan stamp re-written at the start (the earlier build's graduation edits on the "Fails today with (seen on …)" line and the "Build notes" section are not owned text for check_plan, so --verify called the stamp stale); wave base line given its backticks.
- Task 9 (D-15): explicit revise also keeps saved voice-drift observations for the current hash (the plan's premise was false on this base).
- Tasks 9 and 12: the German gate fixture gained the D-11 sentence and the `## Prose voice` section (plus its range header 0-2156 to 0-2449), pure additions; Task 8's sentence was planned.
- Task 11: `parseChapterList` also refuses lists over 8 chapters (review fix), so the CLI says `invalid --chapters list` instead of the engine's STYLE_GUIDE_CHAPTERS_TOO_MANY.
Review: ready, 2 cycles (full + re-review), rejected findings: none
Known gaps:
- G-3c computes exitedNonZero/includes inside the gateAssertions zone (frozen gate part; left as is).
- CLI over-8 refusal hides the engine's TOO_MANY code and repeats the limit 8 (minor, harm B, unlikely).
- Builder report: the older German run sheet names a person and a local path (public repo); the new sheet uses placeholders.
Needs the operator:
- Confirm D-15 deviation: an explicit revise with --brief also gets the saved voice-drift note (yes, recommended / no: revert to issues only).
- Confirm the German fixture additions from Tasks 9 and 12 (yes, recommended: they are pure additions matching the new skill text).
```
