# Style guide and voice drift implementation plan

**Spec:** `.planning/specs/2026-12-11-style-guide-voice-design.md` (the builder reads both)
**Approach:** A new function `composeStyleGuide` writes a guide in one fixed seven-section outline, from the foundation at book creation or from chapters the operator names (`refreshStyleGuide`), with a shape check, a word-for-word exemplar check, a length cap and one shared retry. The outline text lives in a Skill that only this call activates. Later (wave 2) the writer stops getting the guide twice, the settler stops getting it, review reports voice drift as one observation, and `inkos style refresh` plus the skill texts are added.

## For the operator

### Wave 1 built (2026-12-11)

- **Works now:** creating a new book (`inkos book create`) also writes `story/style_guide.md` in a fixed seven-part outline (narrator, register, voices, rhythm, callbacks, self-check, exemplars), from the brief, rules and cast; one extra model call, two at most. If it fails, the book is still created and a warning says to refresh the guide later. The refresh from chosen chapters exists in the engine, but has no command yet (wave 2).
- **Goal gate:** 2 of 4 parts green (G-1 new book gets a guide; G-3 refresh a/a2/b). G-2 (guide sent once to the writer, never to the settler) and G-4 (voice drift is only an observation) close in wave 2, as does G-3 (c), the CLI check. G-1 checks every heading, the brief, a roles line, a rules line, the outline and "provisional" in the one request, as the spec says; G-3 checks the backup, the chapters in the request, and that a made-up exemplar fails with the guide left untouched.
- **Decide:**
  1. Merge order for the trial run (your "both together" ask): recommended, wave 2 starts by merging the German branch (PR 5) into this branch, then wires the German setting into the guide. Note: this branch sits on the token-usage branch, which master doesn't have yet, so merging the two brings those token-usage changes along; a trial merge conflicts in two files this wave didn't touch. The alternative is to rebase this work onto master instead, which leaves the token-usage changes out.
- **Approve:** nothing
- **Confirm:**
  1. The warning texts at book creation and refresh (over the length cap, guide not written) use English for English books and Chinese for every other language, so a German book gets the Chinese warning until wave 2's German wiring.
  2. One older chat-front-end test now answers the extra guide request; it gained a check that the guide is written and lost nothing.
- **Blocked:** nothing
- **Review:** ready after fixes (1 major fixed: a guide backup could be skipped silently; minors fixed); the review checked 8 mechanisms and found 3 of them itself.
- **Next:** start `harness:plan` with this plan's path, after answering Decide and Confirm.

## Rulings

- 2026-12-11 17:55 UTC, operator: spec approved ("approved").
- 2026-12-11 18:06 UTC, operator ("recommended"): the outline lives in a new skill `inkos-style-guide`, activated only by the style-guide call.
- 2026-12-11 18:06 UTC, operator ("recommended"): every review code starting with `voice-drift` counts as voice drift; the first is kept and saved as `voice-drift`.
- 2026-12-11 19:46 UTC, operator (decision card): wave 2 starts by merging the German branch (`claude/project-thread-az55si`, PR 5) into this branch, then wires German into the guide; the token-usage changes come along.
- 2026-12-11 (coordinator relay): upstream mergeability is a soft tie-breaker; nothing publishing-oriented.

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
  - `G-2: the draft request holds the guide once`: received `{ draft: 2 }`
  - `G-2: no settle request holds the guide`: received `{ settle: 2 }` (two settle requests, one marker each)
  - `G-2: the review request holds the guide once`: holds today
  - `G-2: the review request names voice-drift`: received `{ voiceDrift: false }`
  - `G-2: only the style-guide call carries the outline`: holds today
- Planted violation: removing the filter in `buildGovernedUserPrompt` makes the draft count 2. For the unmarked ones, in Task 1: dropping the `style_guide.md` entry in `composer.ts:647` makes the review count 0; copying a file whose body contains `OUTLINE_LINE` into `packages/core/skills/inkos-long-writing/references/` makes the draft and review requests carry it.
- Differs from the spec wording: the outline line is `OUTLINE_LINE` (as G-1); otherwise no.

### G-3 Refresh from named chapters

- Spec wording: "(a) Given a book at chapter 3 with guide "OLD-GUIDE-MARKER" and a stub that returns an outline-complete guide whose one exemplar is a sentence copied from chapter 2, when the refresh runs for chapters 1-3, the new guide is saved, the backup holds "OLD-GUIDE-MARKER", and the request contained the text of chapters 1, 2 and 3 and "OLD-GUIDE-MARKER". (b) Given a stub whose exemplar is in no chapter on both tries, the command fails with `STYLE_GUIDE_EXEMPLAR_UNQUOTED` and the guide file is byte-identical to before. (a2) The same with chapter 2 containing curly quotes and an em dash, and the stub's exemplar using straight quotes and `-`, saves the guide. (c) `inkos style refresh --chapters 2-9` on that book fails with `STYLE_GUIDE_CHAPTERS_MISSING` and makes no model call."
- Runs through: built here: `PipelineRunner.refreshStyleGuide` through `createRefreshStyleGuideTool` (a, a2, b; written by Task 4); the `inkos style refresh` command (c; written by wave 2).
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
  - (c): `packages/cli/src/__tests__/style-refresh.test.ts`, written by wave 2.
- Fails today with:
  - `G-3a: the new guide is saved`: holds today (graduated in Task 4; was received `{ saved: "# Old\n\nOLD-GUIDE-MARKER Plain words." }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a: the backup holds the old guide`: holds today (graduated in Task 4; was received `{ backups: [] }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a: the request held chapters 1-3`: holds today (graduated in Task 4; was received `{ chapters: [false, false, false] }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a: the request held the old guide`: holds today (graduated in Task 4; was received `{ old: false }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3a2: a normalised quote saves the guide`: holds today (graduated in Task 4; was received `{ saved: false }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3b: an unquoted exemplar fails`: holds today (graduated in Task 4; was received `{ unquoted: false }`; violation: `refreshStyleGuide` throwing `not built` as its first line)
  - `G-3b: the guide is unchanged`: holds today (unmarked; verified red with the quote check skipped)
  - (c): written by wave 2.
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
  - `G-4: one voice-drift observation is saved`: received `{ codes: ["voice-drift", "voice-drift-2"] }`
  - `G-4: it is an observation without repair scope`: received two entries `{ assessment: "issue", repairScope: "local" }`
  - `G-4: pickReviseMode ignores it`: received `{ mode: "spot-fix" }`, expected `{ mode: "rewrite" }` (the empty-review mode)
- Planted violation: without C-4, two issues reach `pickReviseMode` and it picks spot-fix.
- Differs from the spec wording: the two findings carry the codes `voice-drift` and `voice-drift-2`, because the review tool keeps one finding per code (`agents/base.ts`, "Resubmitting the same code replaces that finding"); see Questions.

## Global constraints

- Base: branch `claude/token-usage-cc` at `e4550c2`; build on a work branch off this plan's branch. `scripts/check-engine-branch.mjs` does not apply.
- Install with `npx -y pnpm@9 install --frozen-lockfile` (newer pnpm refuses the lockfile's overrides). `pnpm check` (scripts/check.mjs) must be green at the end of every task; it strips proxy variables itself. Run single files with `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run <file>`.
- The repository is public: synthetic books only (`packages/core/src/__tests__/helpers/state-flag-book.ts`), no operator text, names or plot.
- New prompts use the existing `language === "en" ? … : …` pattern. Do not change `utils/length-metrics.ts`, the `language` enum or any shared language helper (German thread).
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
- `utils/prose-language.ts` is not on the base: holds today; check again at build time (row 2 above).
- Not as the spec says: "references of `inkos-long-writing` load on demand". Every activation searches all of the skill's files against the prompt (`agent/skill-tool.ts:221-246`, `retrieveSkillResources`); a probe file placed in its `references/` reached the draft and review requests. Deviation 1; the plan uses a separate skill.

## Review focus

- A chapters-mode reply headed `## Exemplars (provisional)` passes the shape check (prefix match). Test in Task 2.
- An exemplar blockquote with two paragraphs (`>` line, blank `>` line, `>` line): each paragraph is checked on its own, and a paragraph found in no chapter fails. Test in Task 2.
- A refresh on a book with no guide yet: no backup, `backupPath` undefined, guide saved. Test in Task 4.
- A guide still over the cap after the retry: saved, and the warning names the count and the cap. Test in Task 3.
- `initBook` for a draft whose book directory already has `story/style_guide.md`: no style-guide request and the file unchanged. Test in Task 3.

## Tasks

### Task 1: Goal gate

**Depends on:** none
**Rests on:** none
**Covers:** C-7, G-1, G-2, G-4
**Files:** modify `packages/core/src/__tests__/helpers/state-flag-book.ts`, create `packages/core/src/__tests__/style-guide-gate.flow.test.ts`

**Interfaces:**
- Consumes: `startModelStub`, `seedBookAtChapter3`, `gateRunner`, `BOOK_ID` (`helpers/state-flag-book.ts`); `gateTest`, `markedGateTest`, `gateAssertions` (`helpers/gate.ts`); `ArchitectAgent`, `ArchitectOutput` (`agents/architect.ts`); `BookRulesSchema`; `pickReviseMode`, `readStoredChapterContent` (`pipeline/revise-mode.ts`); `chapterReviewContentHash` (`utils/chapter-review-hash.ts`).
- Produces, in `helpers/state-flag-book.ts`:
  - `ModelStub.scriptText(replies: ReadonlyArray<string>): void`: the k-th request without tools answers `{ choices: [{ finish_reason: "stop", message: { role: "assistant", content: replies[k] } }] }`; past the list, the last reply; before any call, tool-less requests keep today's answer. The request is still recorded with `tool: "text"`, kind `"other"`.
  - `ModelStub.reviewFindings(list: ReadonlyArray<{ code: string; assessment: "issue" | "observation"; repairScope?: "local" | "structural" }> | null): void`: the review stub's first response records one `record_review_observation` per entry (with `repairScope` when given; the rest as `reviewFinding` does), the next submits all their codes. `reviewFinding` and `reviewObservation` stay as they are.
  - `seedBookAtChapter3(root, { styleGuide?: string })`: written as `story/style_guide.md` before the final sync.
  - `export const CHAPTER_BODIES` (today's private constant, exported unchanged).
  - `export function stubClient(stub: ModelStub): LLMClient` (the client `gateRunner` builds today; `gateRunner` uses it).

- [x] Extend the helper as under Produces. Existing gate files must still pass: run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/state-flags-gate.flow.test.ts src/__tests__/review-cycle-gate.flow.test.ts`; expect PASS.
- [x] Spec G-1 (quoted under "Goal gate", G-1). Write the ten G-1 gate tests in `style-guide-gate.flow.test.ts` exactly as listed there: `no chapter exists` and `imitation makes one tool-less request` with `gateTest`, the other eight with `markedGateTest`. Restore the architect spy in `afterAll`.
- [x] Spec G-2 (quoted under "Goal gate", G-2). Write the five G-2 gate tests as listed: `the review request holds the guide once` and `only the style-guide call carries the outline` with `gateTest`, the other three with `markedGateTest`.
- [x] Spec G-4 (quoted under "Goal gate", G-4). Write the three G-4 gate tests as listed, all `markedGateTest`.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-gate.flow.test.ts`; expect PASS with every marked test red inside its zone. Repair any setup failure (setup only) until it is. Record each marked test's failing line under "Fails today with" (expected: draft count 2, settle 1, voice-drift false, two drift codes, mode `spot-fix`).
- [x] Verify the unmarked tests on their planted violations (G-1 and G-2 "Planted violation"): each fails, then revert.
- [x] Commit `test: style guide goal gate G-1, G-2, G-4`.

### Task 2: Build step 1a: outline skill and `composeStyleGuide`

**Depends on:** Task 1
**Rests on:** none
**Covers:** D-1, D-2, D-7 (`unquotedExemplars`), D-13 (host length count), C-1, C-2
**Files:** create `packages/core/skills/inkos-style-guide/SKILL.md`, modify `packages/core/src/agents/style-guide.ts`, modify `packages/core/src/__tests__/external-skill-loader.test.ts` (add `"inkos-style-guide"` to `BUILTIN_SKILL_IDS` in the order the loader returns), test `packages/core/src/__tests__/style-guide-compose.test.ts`

**Interfaces:**
- Consumes: `stubClient`, `startModelStub` + `scriptText` (Task 1); `runWorkerAgent`, `prepareWorkerMessages`, `loadAvailableAgentSkills`, `mergeActivatedSkillGuidance` (as `compileStyleGuide` uses them); `countChapterLength`, `resolveLengthCountingMode`.
- Produces, in `packages/core/src/agents/style-guide.ts` (exported from the core index the way `compileStyleGuide` is):
  - `STYLE_GUIDE_HEADINGS: readonly ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"]`
  - `STYLE_GUIDE_CAP: Readonly<Record<LengthCountingMode, number>>` = `{ en_words: 1200, zh_chars: 2000 }`
  - `STYLE_GUIDE_SKILL_ID = "inkos-style-guide"`
  - `unquotedExemplars(guide: string, chapters: string): string[]`
  - `composeStyleGuide(input: { client: LLMClient; model: string; projectRoot: string; language?: "zh" | "en"; signal?: AbortSignal; activeSkills?: ReadonlyArray<ActivatedSkillGuidance>; source: { kind: "foundation"; foundation: string } | { kind: "chapters"; chapters: string; currentGuide?: string } }): Promise<{ guide: string; overCap: boolean }>`; `language` defaults to `"zh"` as in `compileStyleGuide`. `compileStyleGuide` is not changed.

- [x] Write the failing tests in `style-guide-compose.test.ts` (stub + `stubClient`, temp `projectRoot`):
  - foundation mode, valid reply: returns `{ guide: GUIDE_OK.trim(), overCap: false }`; one `text` request; it contains `OUTLINE_LINE`, `provisional`, `1200` and the foundation text.
  - shape retry: replies `[guide without "## Rhythm", GUIDE_OK]` → returns `GUIDE_OK.trim()`; 2 requests; the second request's last user message contains `## Rhythm`.
  - shape failure: two replies without `## Rhythm` → rejects with `code: "STYLE_GUIDE_SHAPE"`; 2 requests.
  - chapters mode: exemplar `The keeper trimmed the wick.` in chapters `"## Chapter 2\n\nThe keeper trimmed the wick."` → resolves; request contains the chapters and, with `currentGuide: "OLD"`, contains `OLD`.
  - chapters mode, `## Exemplars (provisional)` heading with a quoted exemplar → resolves.
  - chapters mode, unquoted twice → rejects `STYLE_GUIDE_EXEMPLAR_UNQUOTED`; 2 requests; no blockquote under Exemplars counts as unquoted.
  - over cap: two replies of `GUIDE_OK` plus 1,250 extra words → `{ overCap: true }`; 2 requests; the second names `1200`. zh: 2,100 extra characters with `language: "zh"` → `overCap: true`.
  - `unquotedExemplars`: curly quotes, `—`/`–`, `…`, `*`/`_` and whitespace runs normalise on both sides; a two-paragraph blockquote returns only the paragraph not found; a guide whose Exemplars section has no blockquote returns `["(no exemplar)"]`.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-compose.test.ts`; expect FAIL with `composeStyleGuide is not a function` (or the matching import error).
- [x] Write `packages/core/skills/inkos-style-guide/SKILL.md`: front matter `name: inkos-style-guide`, `description: Outline and rules for a book's style guide (story/style_guide.md). Used by InkOS when it composes or refreshes a guide.`; body: what each of the seven sections must say (spec D-1: Narrator = whose mind narrates and the domain its comparisons come from; Register = which register belongs to narration and which only to dialogue; Voices = a few lines per recurring voice, with sample lines; Rhythm; Callbacks = how much reminder a callback to an earlier chapter needs; Self-check = a short list; Exemplars = two or three passages as Markdown blockquotes), the line `OUTLINE_LINE` verbatim, and no `references/` link.
- [x] Implement in `style-guide.ts`:
  - The skill activation: `inkos-style-guide` with `resources: []`, merged with `input.activeSkills` (throw `Style guide requires unavailable skill: inkos-style-guide` when missing), worker label `"style-guide"`.
  - System prompt (en; zh equivalent): `Write the book's style guide with the seven sections of the activated inkos-style-guide skill, in that order. Keep it under ${cap} words. Return Markdown only.` (zh: `… 全文不超过 ${cap} 字 …`). Foundation mode adds: `There are no chapters yet: write two or three short exemplar passages yourself, in the voice the foundation implies, under the heading "## Exemplars (provisional)".` Chapters mode adds: `Every exemplar must be a word-for-word quote from the chapters. Keep the current guide's rules where the chapters support them.`
  - User message: foundation mode `Foundation:\n\n${foundation}`; chapters mode `Chapters:\n\n${chapters}` plus `\n\nCurrent guide:\n\n${currentGuide}` when given.
  - Checks after each reply, in order: shape (every heading as a line starting `## <heading>`), quote (`unquotedExemplars`, chapters mode only), length (`countChapterLength(guide, resolveLengthCountingMode(language))` against `STYLE_GUIDE_CAP`). Any failure → one retry: the first messages, the assistant reply, and a user message `Fix these problems and return the whole guide again:` followed by one `- ` line per failure (`missing section: ## <h>`; `exemplar not found in the chapters: "<paragraph>"`; `length <n> words, cap <cap>`). After the retry: shape → throw `STYLE_GUIDE_SHAPE`; quote → throw `STYLE_GUIDE_EXEMPLAR_UNQUOTED`; over cap → `overCap: true`. Empty reply → throw `Style guide composition returned an empty guide.`
  - `unquotedExemplars`: the Exemplars section is from the `## Exemplars` line to the next `## ` line; a paragraph is a run of `>` lines between blank `>` lines or non-`>` lines, prefix `> ` / `>` stripped; normalise as D-7 says (whitespace runs to one space and trimmed; `“”„″` to `"`, `‘’‚′` to `'`; `–—` to `-`; `…` to `...`; remove `*` and `_`); a paragraph that is not a substring of the normalised chapters is returned as written.
- [x] Run the test file and `src/__tests__/external-skill-loader.test.ts`; expect PASS.
- [x] Commit `feat: composeStyleGuide with the fixed outline skill`.

### Task 3: Build step 1b: a guide at book creation

**Depends on:** Task 2
**Rests on:** none
**Covers:** D-3, D-4, D-5, D-2 (caller warning)
**Files:** modify `packages/core/src/pipeline/runner.ts` (`InitBookOptions` at 224-228, `initBook` at 548-640, `initImitationBook` at 883-913), test `packages/core/src/__tests__/style-guide-create.test.ts`

**Interfaces:**
- Consumes: `composeStyleGuide`, `STYLE_GUIDE_CAP` (Task 2); `isStateValidationStopError` (`pipeline/state-validation-stop.ts`); `this.logWarn`, `this.currentActivatedSkills("style-guide")`, `this.currentAbortSignal()` (runner).
- Produces:
  - `InitBookOptions.skipStyleGuide?: boolean`
  - `private async styleGuideFoundationText(storyDir: string): Promise<string>`: `story/brief.md` (when present), `outline/story_frame.md`, `outline/volume_map.md`, `book_rules.md`, then every file under `roles/` (recursive, paths sorted), each as `## <path relative to storyDir>\n<content>`, joined with `\n\n`.
  - `private async composeFoundationStyleGuide(book: BookConfig, storyDir: string): Promise<string | undefined>`: calls `composeStyleGuide({ client: this.config.client, model: this.config.model, projectRoot, language: book.language, activeSkills: this.currentActivatedSkills("style-guide"), signal: this.currentAbortSignal(), source: { kind: "foundation", foundation } })`. Over cap → `logWarn` en `style guide is <n> words, over the <cap>-word cap; saved anyway.` (zh `文风指南 <n> 字，超过 <cap> 字上限，仍已保存。`) and returns the guide. A throw where `isStateValidationStopError(error)` or `error.code === "CLAUDE_CODE_NOT_SUBSCRIPTION"` is rethrown; any other throw → `logWarn` en ``style guide not written (<message>); run `inkos style refresh <bookId>` once the first chapters are good.`` (zh equivalent) and returns `undefined`.

- [x] Write the failing tests in `style-guide-create.test.ts` (architect mocked as in G-1, stub + `gateRunner`, a logger that records `warn` lines):
  - over cap: `scriptText([long, long])` with 1,250 extra words → guide file saved, one warning containing `1200` and the count.
  - existing guide: `prepareDraftBook(book)`, write `story/style_guide.md` = `KEEP` into the book directory, then `initBook(book)` → no `text` request; file still `KEEP`.
  - failure: `scriptText(["no headings", "no headings"])` → book created (`isCompleteBookDirectory` true), no guide file, one warning containing `inkos style refresh`.
  - stop error: a client whose tool-less call rejects with `Object.assign(new Error("CLAUDE_CODE_USAGE_LIMIT: x"), { code: "CLAUDE_CODE_USAGE_LIMIT" })` (wrap `stubClient` and override the call `runWorkerAgent` uses) → `initBook` rejects with that code. Same for `CLAUDE_CODE_NOT_SUBSCRIPTION`.
  - `skipStyleGuide: true` → no `text` request, no guide.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-create.test.ts`; expect FAIL with the over-cap test finding no `style_guide.md`.
- [x] Implement: in `initBook`, after `snapshotStateAt(stagingBookDir, 0)` and before the `writes` collection, when `!options.skipStyleGuide` and `story/style_guide.md` does not exist in `this.state.bookDir(book.id)`: `const guide = await this.composeFoundationStyleGuide(book, join(stagingBookDir, "story"))`; when defined, write it to `join(stagingBookDir, "story", "style_guide.md")`. Log stage en `writing style guide` / zh `生成文风指南` before the call. In `initImitationBook`, pass `skipStyleGuide: true` to its `initBook` call.
- [x] Run the test file and `style-guide-gate.flow.test.ts`; expect the new tests PASS and the eight marked G-1 tests XPASS. Graduate them: remove the marker from those eight and nothing else (harness:build "Graduation"); run the planted violation for G-1 (drop the new step: the graduated tests fail), revert.
- [x] Run `pnpm check`; expect PASS.
- [x] Commit `feat: write a style guide when a book is created`.

### Task 4: Build step 1c: refresh from named chapters, and the import backup

**Depends on:** Task 3
**Rests on:** none
**Covers:** D-6, D-7 (in refresh), D-8, D-14, D-9 (the tool; the command is wave 2), G-3 (a, a2, b)
**Files:** modify `packages/core/src/pipeline/runner.ts` (new methods next to `generateStyleGuide` at 1717-1739), modify `packages/core/src/harness/tools/longform-production.ts` (next to `createGenerateStyleGuideTool` at 325-354), modify `packages/core/src/harness/index.ts:77`, modify `packages/core/src/__tests__/style-guide-gate.flow.test.ts`, test `packages/core/src/__tests__/style-guide-refresh.test.ts`

**Interfaces:**
- Consumes: `composeStyleGuide`, `STYLE_GUIDE_CAP` (Task 2); `readStoredChapterContent` (`pipeline/revise-mode.ts`); `syncWorkSourceArtifacts`; `executeExplicitCapabilityTool`; `LongformToolOptions`, `runPipeline`, `activatedSkills`, `resolveBookId`, `textResult` (`longform-production.ts`).
- Produces:
  - `PipelineRunner.refreshStyleGuide(bookId: string, chapters: ReadonlyArray<number>): Promise<{ guide: string; backupPath?: string }>`
  - `private async backupStyleGuide(bookId: string): Promise<string | undefined>`: when `story/style_guide.md` exists, copies it to `<projectRoot>/.inkos/style-guide-backups/<bookId>/<new Date().toISOString().replace(/[:.]/g, "-")>.md` and returns that absolute path.
  - `createRefreshStyleGuideTool(pipeline: PipelineRunner, activeBookId: string, options?: LongformToolOptions): AgentTool<typeof RefreshStyleGuideParams>`; name `refresh_style_guide`, label `Refresh style guide`; `RefreshStyleGuideParams = Type.Object({ chapters: Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1 }) })`; details `{ kind: "style_guide_refreshed", workId, bookId, chapters, guidePath: "story/style_guide.md", backupPath?: string, guideLength: number }`. Exported where `createGenerateStyleGuideTool` is.
  - Error codes: `STYLE_GUIDE_CHAPTERS_TOO_MANY` (more than 8 distinct numbers, checked first), `STYLE_GUIDE_CHAPTERS_MISSING` (message lists the missing numbers).

- [x] Add `refreshStyleGuide` and `createRefreshStyleGuideTool` with these signatures and a body that throws `Error("not built")`, so the gate's setup can run.
- [x] Spec G-3 (a), (a2), (b) (quoted under "Goal gate", G-3). Write the seven G-3 gate tests as listed: `G-3b: the guide is unchanged` with `gateTest`, the other six with `markedGateTest`. Run the gate file; expect PASS with the six red inside their zones; record their lines under "Fails today with". Planted violation for the unmarked one comes after the implementation (next steps).
- [x] Write the failing tests in `style-guide-refresh.test.ts` (seeded book, stub): no current guide → saved, `backupPath` undefined, no backup directory; 9 chapters → rejects `STYLE_GUIDE_CHAPTERS_TOO_MANY` with no `text` request; `[2, 9]` → rejects `STYLE_GUIDE_CHAPTERS_MISSING`, message names `9`, no `text` request; over cap → saved and one warning with the count; `generateStyleGuide` on a book with a guide → one backup holding the old guide, then the new guide saved.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/style-guide-refresh.test.ts`; expect FAIL with `not built`.
- [x] Implement `refreshStyleGuide`: check the count (distinct, sorted), then the numbers against `loadChapterIndex`; chapters text = `## Chapter <n>\n\n<readStoredChapterContent(bookDir, n)>` joined `\n\n`; `currentGuide` = `story/style_guide.md` (missing or blank → undefined); `composeStyleGuide({ … source: { kind: "chapters", chapters, currentGuide } })` with the runner's client, model, `book.language`, `currentActivatedSkills("style-guide")` and signal; over cap → the same warning as Task 3; then `backupStyleGuide`, then write through `syncWorkSourceArtifacts` exactly as `generateStyleGuide` does. Nothing is written or backed up when compose throws.
- [x] Implement the tool (as `createGenerateStyleGuideTool`, calling `pipeline.refreshStyleGuide(bookId, params.chapters)` inside `runPipeline`), and call `backupStyleGuide(bookId)` in `generateStyleGuide` right before its write (D-14; its output is otherwise unchanged).
- [x] Run the refresh tests and the gate file; expect PASS and the six marked G-3 tests XPASS. Graduate them (remove the marker only). Planted violations: skip the quote check → `G-3b: the guide is unchanged` fails; skip the normalisation → `G-3a2` fails. Revert both.
- [x] Run `pnpm check`; expect PASS.
- [x] Commit `feat: style guide refresh from named chapters, backups before every replace`.

## Later waves

| Wave | Scope | Covers | Depends on | Written when this is known |
| --- | --- | --- | --- | --- |
| 2 | `inkos style refresh [book-id] [--chapters <list>] [--json]` (list `1-3,7`, default `1-3`; prints guide and backup path from `action.data`) through `executeExplicitCapabilityTool`; add `pipeline.refreshStyleGuide(` to `FORBIDDEN_ENTRY_CALLS` in `scripts/audit-semantic-patterns.mjs`; G-3 (c) in `packages/cli/src/__tests__/style-refresh.test.ts` (fake `claude` via `installFakeClaude`, log empty) | D-9, G-3 (c) | Task 4 (`createRefreshStyleGuideTool`, its details shape) | wave 1 built; the tool's `data` as the CLI receives it |
| 2 | Draft recovery: `recoverDraftFoundation` runs `composeFoundationStyleGuide` after `writeFoundationFiles` when the book has no guide, no `imitation_reference.md`, `parent_canon.md` or `fanfic_canon.md`; failure per D-5 | D-12 | Task 3 (`composeFoundationStyleGuide`) | wave 1 built |
| 2 | Writer and settler filter: `STYLE_GUIDE_SOURCE` in `agents/writer.ts`, left out of `buildGovernedUserPrompt`'s `otherEntries` and `buildSettlerGovernedControlBlock`'s `entries`; graduates G-2 draft and settle | C-3, G-2 | none (wave cut only) | wave 1 built |
| 2 | Writer contract line in `governedContract` (en sentence of D-10, zh equivalent) | D-10 | none (wave cut only) | wave 1 built; German `writer-prompts.ts` state (row 3) |
| 2 | Voice drift: `VOICE_DRIFT_CODE` and the mapping in `ContinuityAuditor` (codes starting `voice-drift`, first kept, saved as `voice-drift`, `assessment: "observation"`, no `repairScope`); the D-11 line in `inkos-long-writing/SKILL.md`; graduates G-4 and G-2 voice-drift | D-11, D-15, C-4, G-4 | none (wave cut only) | wave 1 built (codes by prefix: ruling 18:06 UTC) |
| 2 | Skill texts: C-5 "Prose voice" paragraph in `foundation-design.md` (pointing to the `inkos-style-guide` skill, no `references/` link to it); C-6 in the CLI asset and `.claude/skills/inkos/SKILL.md` (byte-identical); build report with the one-line copy command (D-16) | C-5, C-6, D-16 | the CLI command | wave 2 CLI task written |
| 2 | German wiring: `proseLanguage?: string` on `composeStyleGuide`, passed by `initBook`, recovery and refresh, if `utils/prose-language.ts` is on the base by then | C-1 (prose language) | the German build | whether the German build has landed (row 2) |

## Wave 1 result

- **Names**:
  - `packages/core/src/agents/style-guide.ts`: `STYLE_GUIDE_HEADINGS = ["Narrator", "Register", "Voices", "Rhythm", "Callbacks", "Self-check", "Exemplars"] as const`
  - `packages/core/src/agents/style-guide.ts`: `STYLE_GUIDE_CAP: Readonly<Record<LengthCountingMode, number>>` (`{ en_words: 1200, zh_chars: 2000 }`)
  - `packages/core/src/agents/style-guide.ts`: `STYLE_GUIDE_SKILL_ID = "inkos-style-guide"`
  - `packages/core/src/agents/style-guide.ts`: `unquotedExemplars(guide: string, chapters: string): string[]`
  - `packages/core/src/agents/style-guide.ts`: `composeStyleGuide(input: { client: LLMClient; model: string; projectRoot: string; language?: "zh" | "en"; signal?: AbortSignal; activeSkills?: ReadonlyArray<ActivatedSkillGuidance>; source: { kind: "foundation"; foundation: string } | { kind: "chapters"; chapters: string; currentGuide?: string } }): Promise<{ guide: string; overCap: boolean }>` (all five exported from `packages/core/src/index.ts`)
  - `packages/core/skills/inkos-style-guide/SKILL.md`: `name: inkos-style-guide` (outline skill; holds OUTLINE_LINE verbatim)
  - `packages/core/src/pipeline/runner.ts`: `InitBookOptions.skipStyleGuide?: boolean`
  - `packages/core/src/pipeline/runner.ts`: `function ignoreMissing<T>(fallback: T): (error: unknown) => T` (module-private)
  - `packages/core/src/pipeline/runner.ts`: `function readFileIfPresent(path: string): Promise<string | undefined>` (module-private)
  - `packages/core/src/pipeline/runner.ts`: `private async writeFoundationStyleGuide(book: BookConfig, stagingBookDir: string, options: InitBookOptions, stageLanguage: LengthLanguage): Promise<void>`
  - `packages/core/src/pipeline/runner.ts`: `private async styleGuideFoundationText(storyDir: string): Promise<string>`
  - `packages/core/src/pipeline/runner.ts`: `private async composeFoundationStyleGuide(book: BookConfig, storyDir: string): Promise<string | undefined>`
  - `packages/core/src/pipeline/runner.ts`: `async refreshStyleGuide(bookId: string, chapters: ReadonlyArray<number>): Promise<{ guide: string; backupPath?: string }>`
  - `packages/core/src/pipeline/runner.ts`: `private async backupStyleGuide(bookId: string): Promise<string | undefined>` (writes `<projectRoot>/.inkos/style-guide-backups/<bookId>/<ISO time, : and . as ->.md`)
  - `packages/core/src/pipeline/runner.ts`: `private async writeStyleGuide(bookId: string, guide: string): Promise<void>`
  - `packages/core/src/pipeline/runner.ts`: `private warnStyleGuideOverCap(language: "zh" | "en", guide: string): void`
  - `packages/core/src/harness/tools/longform-production.ts`: `createRefreshStyleGuideTool(pipeline: PipelineRunner, activeBookId: string, options?: LongformToolOptions): AgentTool<typeof RefreshStyleGuideParams>` (exported from `packages/core/src/harness/index.ts`; tool name `refresh_style_guide`; details `{ kind: "style_guide_refreshed", workId, bookId, chapters, guidePath: "story/style_guide.md", backupPath?, guideLength, skillIds }`; `RefreshStyleGuideParams` is not exported)
  - `packages/core/src/agents/style-guide.ts`: `STYLE_GUIDE_SHAPE`, `STYLE_GUIDE_EXEMPLAR_UNQUOTED` (error codes thrown by composeStyleGuide)
  - `packages/core/src/pipeline/runner.ts`: `STYLE_GUIDE_CHAPTERS_TOO_MANY`, `STYLE_GUIDE_CHAPTERS_MISSING` (error codes thrown by refreshStyleGuide)
  - `packages/core/src/__tests__/helpers/state-flag-book.ts`: `ModelStub.scriptText(replies: ReadonlyArray<string>): void`
  - `packages/core/src/__tests__/helpers/state-flag-book.ts`: `ModelStub.reviewFindings(list: ReadonlyArray<{ code: string; assessment: "issue" | "observation"; repairScope?: "local" | "structural" }> | null): void`
  - `packages/core/src/__tests__/helpers/state-flag-book.ts`: `seedBookAtChapter3(root: string, options?: { pendingChapter4?: boolean; facts?: …; styleGuide?: string })`
  - `packages/core/src/__tests__/helpers/state-flag-book.ts`: `export const CHAPTER_BODIES: string[]`
  - `packages/core/src/__tests__/helpers/state-flag-book.ts`: `export function stubClient(stub: ModelStub): LLMClient`
- **Found**:
  - German build landed as PR 5 on branch `claude/project-thread-az55si` (off master, which lacks this plan's base `e4550c2`, the token-usage cc branch, 106 commits). `utils/prose-language.ts` exists there. A trial merge of az55si into this branch conflicts in `packages/core/src/agents/state-validator.ts` and `packages/cli/src/__tests__/claude-code.flow.test.ts`, neither touched by wave 1 (base difference). The operator wants both merged together for one real run. Affects the wave-2 "German wiring" stub: it now applies (row 2 fires), and wave 2 needs a merge step with az55si first.
  - `pickReviseMode([], hash)` is `rewrite`, not `spot-fix`; G-4 compares against it, so nothing changes. Affects the voice-drift stub only as a fact.
  - G-2 sees two settle requests per chapter (settle count 2 today); the filter stub must clear both.
  - Planting a file into `inkos-long-writing/references/` leaks only when it shares words with the prompt (skill retrieval scores it); a bare one-line file did not leak. Relevant to the skill-texts stub: keep the outline out of that skill entirely.
- **Mechanisms**:
  - `packages/core/src/index.ts` edited to export the five new names (the task said "exported from the core index"; the file is not on its Files line).
  - Private helpers in `style-guide.ts`: `normaliseQuote`, `composePrompts`, `checkGuide`, `codedError`, type `ComposeSource` (function-size rule).
  - The quote check runs whenever an `## Exemplars` heading is present (fixed after the wave review), so one retry names shape and quote problems together; `## Chapter <n>` header lines split the chapters and a quote must sit inside one chapter (found by the review).
  - Module helpers `ignoreMissing` and `readFileIfPresent` in `runner.ts`: guide reads treat only ENOENT as "no guide" and rethrow the rest, so a backup is never skipped silently (found by the review, major).
  - `skillIds` in the `style_guide_refreshed` details, copied from `createGenerateStyleGuideTool` (found by the review, internal).
  - `unquotedExemplars` returns `["(no exemplar)"]` also when the Exemplars heading is missing; the zh length failure line reads `length <n> chars, cap <cap>`; the zh prompt wording is the builder's translation.
  - The over-cap warning recomputes the count with `countChapterLength` (compose returns only `overCap`); warnings use `book.language`, non-`en` as zh.
  - `writeStyleGuide` and `warnStyleGuideOverCap` shared by refresh, `generateStyleGuide` and `composeFoundationStyleGuide`.
  - `packages/core/src/__tests__/pi-stream.test.ts`: the chat-front-end initialization test's fetch mock counted the new tool-less style-guide request as an extra main call; it now answers tool-less requests with a synthetic guide, and a new assertion checks `story/style_guide.md` holds `## Rhythm`. No assertion removed.
- **Fallout**: 0 files edited only to follow a moved name (`git diff --stat 642fe5c..HEAD`).
- **Open**: the harness gate check (`check_gate.py`) runs on pytest logs and cannot run on this vitest project; gate graduation was judged by the vitest runs (XPASS → planted violation XFAIL → XPASS → unmarked pass).

## Blocks

- Gate check: `check_gate.py` cannot run, the project's tests run on vitest, not pytest.

<!-- harness-check: plan ok 31a7efdd spec 3a2ac58d 2026-12-11 -->
