# Narrative-quality audits follow-up implementation plan

**Spec:** `.planning/specs/2026-12-13-narrative-audits-design.md` (the builder reads both)
**Approach:** Approach B of the spec: six small plumbing fixes on the `write next` path (volume filter, memo once, previous-chapter tail, book rules to planner and auditor, prohibitions without protagonist, length repair with context), plus two craft nudges (one auditor craft note that feeds the next planner, and a type/mood trail for the planner), plus a bare `inkos revise` that changes nothing without an open issue. No new model call anywhere. One wave.

## For the operator

### Plan written (2026-12-13)

- **This plan builds:** everything under "After the build" in the spec, in one wave of 13 tasks: the 7 gate parts first, then one task per fix, then the token-gate run and the trial run sheet. The build will hand off to a fresh session after about Task 8.
- **Goal gate:** 7 parts. G-4 (c) differs: the two craft findings carry the codes `craft-note` and `craft-note-2`, because the review tool keeps only one finding per code. This is the same as the voice-drift gate you accepted on 12-11. No other part differs.
- **Deviations:** none.
- **Assumptions checked:** 4 of the 5 held against the code. The cost row can only be settled by the trial.
- **Questions:** none (Q1 and Q2 answered 2026-12-13 09:13 UTC; see Rulings).
- **Next:** start `harness:build` with this plan's path.

## Rulings

- 2026-12-13 08:59 UTC, operator ("approved"): spec approved, approach B (D-1); Q6 (D-7), Q7 (D-8), Q8 (D-9), Q9 (D-10) answered in the spec.
- 2026-12-13 09:13 UTC, operator ("Q1: yes"): the stale line of a bare revise reads `<n> findings are for an earlier text and are not shown.`; a chapter re-review command is left as a seed (`docs/project/seeds/2026-12-13-chapter-re-review-command.md`) for the later multi-spec rework.
- 2026-12-13 09:13 UTC, operator ("Q2: agreed"): the D-9 token gate runs on the operator's PC after the build; Task 13 runs it here only if `INKOS_TOKEN_FIXTURE` is set, and the run sheet carries the command.
- 2026-12-11 (standing, coordinator relay): upstream mergeability is a soft tie-breaker; nothing publishing-oriented.

## Goal gate

Every gate test uses `packages/core/src/__tests__/helpers/gate.ts` (and the cli copy `packages/cli/src/__tests__/helpers/gate.ts`): `gateTest` is unmarked, `markedGateTest` is the marker, and each test has one `gateAssertions(() => expect(observed).toEqual(expected))` zone. The zone only compares an `observed` object that setup has already built. Parts G-1 to G-6 live in `packages/core/src/__tests__/narrative-audits-gate.flow.test.ts`. G-7 lives in `packages/cli/src/__tests__/revise-bare-gate.test.ts`.

Shared literals in the core gate file. They are written out in the file, not imported, so that the tests exist before the code:

- `count(text, marker) = text.split(marker).length - 1`; `s(...headings) = headings.map((heading) => ({ heading }))`.
- `PREV_PARAS`: 40 paragraphs. Paragraph `i` is `[i === 0 ? "FIRST-PARA-MARKER" : i === 39 ? "LAST-PARA-MARKER" : \`Para${i}\`, ...Array(49).fill("word")].join(" ")`. `PREV_BODY = PREV_PARAS.join("\n\n")`.
- `scripted(handler)`: an `http` server like the one in `chapter-revision-recovery.flow.test.ts:117-123`. It records `{ tool: body.tools[0].function.name, messages: body.messages }` for every request in `requests` and answers with one tool call that holds `handler(toolName, requestIndex)`. `client` = `createLLMClient({ provider: "openai", service: "custom", configSource: "studio", apiFormat: "chat", stream: false, model: "fixture", apiKey: "fixture", baseUrl, thinkingBudget: 0 })`.
- `SETTLE_ARGS = { postSettlement: "The key is returned.", changeIds: [], title: "Return", characters: "Mara", events: "The key is returned.", stateChanges: "", hookActivity: "", mood: "calm", chapterType: "resolution" }` (copied from `chapter-revision-recovery.flow.test.ts:121`).
- `writerBook(root, rulesMd)`: `mkdir story`, writes `story/book_rules.json` = `{"version":"2","prohibitions":[],"enableFullCastTracking":false,"allowedDeviations":[]}` and `story/book_rules.md` = `rulesMd`, then runs `createInitialRuntimeState({ bookDir: root, language: "en" })`.
- `EN_BOOK(chapterWordCount)` = `{ id: "work", title: "Return", genre: "general", platform: "other", status: "active", targetChapters: 3, chapterWordCount, language: "en", createdAt: NOW, updatedAt: NOW }`.
  - Setup repair (Task 1, recorded at the final review): the gate file's `EN_BOOK` uses `id: "story", title: "Story"`, which matches the `id: "story"` that G-3 already passes to `planChapter`. No assertion reads the id or title.

### G-1 Volume filter

- Spec wording: "Given section headings as `splitMarkdownSections` in `composer.ts` produces them (without the leading `#`s): `Volume 1 · A`, `Chapter 1 · a`, `Chapter 2 · b`, `Volume 2 · B`, `Chapter 3 · c`, `Chapter 4 · d` and the same in Chinese (`第1卷 · A`, `第1章 · a`, …), `currentVolumeSections(sections, 3)` returns exactly the three Volume 2 headings and `currentVolumeSections(sections, 2)` exactly the three Volume 1 headings, in both languages. Range headings (`Chapters 3–4`) still work, and a heading `Chapter 1 · Days 3–7` in Volume 1 does not make Volume 1 cover chapter 3."
- Runs through: exists today (`currentVolumeSections`, `utils/volume-sections.ts`).
- Test: `describe("narrative-audits gate, G-1")`. `EN = s("Volume 1 · A", "Chapter 1 · a", "Chapter 2 · b", "Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d")`; `ZH = s("第1卷 · A", "第1章 · a", "第2章 · b", "第2卷 · B", "第3章 · c", "第4章 · d")`; `RANGE = s("Volume 1 · A", "Chapters 1–2 · a", "Volume 2 · B", "Chapters 3–4 · c")`; `DAYS = s("Volume 1 · A", "Chapter 1 · Days 3–7", "Chapter 2 · b", "Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d")`; `h(list) = list.map((x) => x.heading)`.
  - `G-1: en chapter 3 gets volume 2` (marked): `{ headings: h(currentVolumeSections(EN, 3)) }` equals `{ headings: ["Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d"] }`
  - `G-1: en chapter 2 gets volume 1` (marked): `{ headings: h(currentVolumeSections(EN, 2)) }` equals `{ headings: ["Volume 1 · A", "Chapter 1 · a", "Chapter 2 · b"] }`
  - `G-1: zh chapter 3 gets volume 2` (marked): `{ headings: h(currentVolumeSections(ZH, 3)) }` equals `{ headings: ["第2卷 · B", "第3章 · c", "第4章 · d"] }`
  - `G-1: zh chapter 2 gets volume 1` (marked): `{ headings: h(currentVolumeSections(ZH, 2)) }` equals `{ headings: ["第1卷 · A", "第1章 · a", "第2章 · b"] }`
  - `G-1: range headings still work` (unmarked): `{ headings: h(currentVolumeSections(RANGE, 3)) }` equals `{ headings: ["Volume 2 · B", "Chapters 3–4 · c"] }`
  - `G-1: a later number in a heading is not a chapter range` (marked): `{ headings: h(currentVolumeSections(DAYS, 3)) }` equals `{ headings: ["Volume 2 · B", "Chapter 3 · c", "Chapter 4 · d"] }`
- Fails today with:
  - `G-1: en chapter 3 gets volume 2`: holds today (graduated in Task 3; was received all six headings; violation: today's `volume-sections.ts` restored, which returns all six headings).
  - `G-1: en chapter 2 gets volume 1`: holds today (graduated in Task 3; was received all six headings; violation: today's `volume-sections.ts` restored, which returns all six headings).
  - `G-1: zh chapter 3 gets volume 2`: holds today (graduated in Task 3; was received all six headings; violation: today's `volume-sections.ts` restored, which returns all six headings).
  - `G-1: zh chapter 2 gets volume 1`: holds today (graduated in Task 3; was received all six headings; violation: today's `volume-sections.ts` restored, which returns all six headings).
  - `G-1: range headings still work`: holds today.
  - `G-1: a later number in a heading is not a chapter range`: holds today (graduated in Task 3; was received Volume 1 (`Days 3–7` counted as covering chapter 3); violation: today's `volume-sections.ts` restored, which returns all six headings).
- Planted violation: `coversChapter` returning `false` always makes every test get all sections. For the unmarked one in Task 1, the same violation makes it fail.
- Differs from the spec wording: no.

### G-2 Writer prompt

- Spec wording: "Given a book whose chapter 1 has 40 paragraphs of 50 words each, the first containing `FIRST-PARA-MARKER` and the last `LAST-PARA-MARKER`, and a context package for chapter 2 containing a `runtime/chapter_memo` entry whose text is the memo with `MEMO-MARKER`, the creative user message contains `LAST-PARA-MARKER` once, does not contain `FIRST-PARA-MARKER`, and contains `MEMO-MARKER` once; the settler's request contains neither paragraph marker."
- Runs through: exists today (`WriterAgent.writeChapter` with `scripted`).
- Test: `describe("narrative-audits gate, G-2")`, one setup in `beforeAll`. `root` is a temp dir; `writerBook(root, "# Rules\nKeep facts.")`; write `chapters/0001_One.md` = `# Chapter 1: One\n\n${PREV_BODY}\n`. Handler: `submit_chapter_draft` → `{ title: "Return", content: "Mara returns the borrowed key and waits beside the door." }` (10 words); any other tool → `SETTLE_ARGS`. Run `new WriterAgent({ client, model: "fixture", projectRoot: root }).writeChapter({ book: EN_BOOK(10), bookDir: root, chapterNumber: 2, chapterIntent: "Return the key.", chapterMemo: { chapter: 2, goal: "Return the key.", body: "MEMO-MARKER Mara returns the key.", threadRefs: [] }, contextPackage: { chapter: 2, selectedContext: [{ source: "runtime/chapter_memo", reason: "Carry the planner's chapter memo into governed writing.", excerpt: "goal=Return the key. | MEMO-MARKER Mara returns the key.", protection: "protected" }] }, lengthSpec: buildLengthSpec(10, "en", { minChapterLength: 8, maxChapterLength: 12 }) })`. `draftUser` = the `content` of the `user` message of the first `submit_chapter_draft` request; `settle` = `JSON.stringify(messages)` of the first `submit_runtime_state_delta` request.
  - `G-2: the draft holds the previous chapter's last paragraph once` (marked): `{ last: count(draftUser, "LAST-PARA-MARKER") }` equals `{ last: 1 }`
  - `G-2: the draft does not hold the previous chapter's first paragraph` (unmarked): `{ first: count(draftUser, "FIRST-PARA-MARKER") }` equals `{ first: 0 }`
  - `G-2: the draft holds the memo once` (marked): `{ memo: count(draftUser, "MEMO-MARKER") }` equals `{ memo: 1 }`
  - `G-2: the settle request holds neither paragraph marker` (unmarked): `{ markers: [count(settle, "FIRST-PARA-MARKER"), count(settle, "LAST-PARA-MARKER")] }` equals `{ markers: [0, 0] }`
- Fails today with:
  - `G-2: the draft holds the previous chapter's last paragraph once`: holds today (graduated in Task 7; was received `{ last: 0 }`; violation: `readPreviousChapterTail` returns undefined).
  - `G-2: the draft does not hold the previous chapter's first paragraph`: holds today.
  - `G-2: the draft holds the memo once`: holds today (graduated in Task 8; was received `{ memo: 2 }`; violation: `writer.ts` before Task 8, which keeps the memo entry in the context block).
  - `G-2: the settle request holds neither paragraph marker`: holds today.
- Setup repair (Task 1, recorded at the final review): the setup also writes `lastAppliedChapter: 1` into `story/state/manifest.json`, because the settler of chapter 2 refuses to run without an applied chapter 1. It runs before the zone and changes no assertion, case or input.
- Planted violation: today's writer shows `MEMO-MARKER` twice and no previous-chapter text. For the unmarked tests in Task 1: temporarily append `{ source: "runtime/previous_chapter#1", reason: "x", excerpt: PREV_BODY, protection: "protected" }` to `input.contextPackage` at the top of `writeChapter`. Both unmarked tests must then fail. Revert.
- Differs from the spec wording: no.

### G-3 Planner inputs

- Spec wording: "Given a book at chapter 3 with `story/book_rules.md` containing `RULES-MARKER`, chapter 2 as in G-2, a chapter index whose chapter 2 holds an observation `craft-note` with summary `CRAFT-MARKER` and the `targetHash` of chapter 2's stored text (a second variant with a stale `targetHash` must not show `CRAFT-MARKER`), and `chapter_summaries.json` rows 1–2 with chapterType `TYPE-ONE`/`TYPE-TWO` and mood `MOOD-ONE`/`MOOD-TWO`, the planner message contains `RULES-MARKER`, `CRAFT-MARKER`, `TYPE-TWO`, `MOOD-TWO` and `LAST-PARA-MARKER` once each, and does not contain `FIRST-PARA-MARKER`."
- Runs through: exists today (`PlannerAgent.planChapter` with `planChapterMemo` spied, as in `planner-context-dedup.test.ts:33-45`).
- Test: `describe("narrative-audits gate, G-3")`. `plannerBook(targetHash)`: `root` is a temp dir and `bookDir = join(root, "works/story/source")`. Run `createInitialRuntimeState({ bookDir, language: "en" })`. Write `story/book_rules.md` = `"# Rules\nRULES-MARKER Keep the lamp lit."`, `mkdir story/outline`, `chapters/0001_One.md` = `"# Chapter 1: One\n\nThe keeper climbed the stairs.\n"` and `chapters/0002_Two.md` = `` `# Chapter 2: Two\n\n${PREV_BODY}\n` ``. Write `story/state/chapter_summaries.json` = `{ rows: [{ chapter: 1, title: "One", characters: "", events: "Climb.", stateChanges: "", hookActivity: "", mood: "MOOD-ONE", chapterType: "TYPE-ONE" }, { chapter: 2, title: "Two", characters: "", events: "Watch.", stateChanges: "", hookActivity: "", mood: "MOOD-TWO", chapterType: "TYPE-TWO" }] }`. Call `new StateManager(root).saveChapterIndexAt(bookDir, [meta(1, []), meta(2, [{ code: "craft-note", summary: "CRAFT-MARKER The middle drags.", evidence: [], category: "quality", assessment: "observation", targetHash }])])`, where `meta(n, observations) = { number: n, title: String(n), wordCount: 5, createdAt: NOW, updatedAt: NOW, provenance: "generated", observations }`. Current variant: `targetHash = chapterReviewContentHash(await readStoredChapterContent(bookDir, 2), 2)`; stale variant: `targetHash = "stale-hash"`. Then `message` = `buildPlannerUserMessage({ chapterNumber: 3, contextPackage: captured, currentInstruction: undefined, lengthBudget: { target: 1000, unit: "words" }, language: "en" })` after `planChapter({ book: { ...EN_BOOK(1000), id: "story" }, bookDir, chapterNumber: 3 })` with the dedup test's `client`.
  - `G-3: the planner sees the book rules once` (marked): `{ rules: count(message, "RULES-MARKER") }` equals `{ rules: 1 }`
  - `G-3: the planner sees the previous craft note once` (marked): `{ craft: count(message, "CRAFT-MARKER") }` equals `{ craft: 1 }`
  - `G-3: the planner sees chapter 2's type once` (marked): `{ type: count(message, "TYPE-TWO") }` equals `{ type: 1 }`
  - `G-3: the planner sees chapter 2's mood once` (marked): `{ mood: count(message, "MOOD-TWO") }` equals `{ mood: 1 }`
  - `G-3: the planner sees the previous chapter's last paragraph once` (unmarked): `{ last: count(message, "LAST-PARA-MARKER") }` equals `{ last: 1 }`
  - `G-3: the planner does not see the previous chapter's first paragraph` (marked): `{ first: count(message, "FIRST-PARA-MARKER") }` equals `{ first: 0 }`
  - `G-3: a stale craft note is not shown` (unmarked, stale variant): `{ craft: count(staleMessage, "CRAFT-MARKER") }` equals `{ craft: 0 }`
- Fails today with:
  - `G-3: the planner sees the book rules once`: holds today (graduated in Task 6; was received `{ rules: 0 }`; violation: `withBookRules` returns the package unchanged).
  - `G-3: the planner sees the previous craft note once`: holds today (graduated in Task 4; was received `{ craft: 0 }`; violation: `readPreviousCraftNote` returns undefined for every chapter).
  - `G-3: the planner sees chapter 2's type once`: holds today (graduated in Task 5; was received `{ type: 0 }`; violation: `readRecentChapterTrail` returns undefined for every chapter).
  - `G-3: the planner sees chapter 2's mood once`: holds today (graduated in Task 5; was received `{ mood: 0 }`; violation: `readRecentChapterTrail` returns undefined for every chapter).
  - `G-3: the planner sees the previous chapter's last paragraph once`: holds today.
  - `G-3: the planner does not see the previous chapter's first paragraph`: holds today (graduated in Task 7; was received `{ first: 1 }`; violation: `readPreviousChapterTail` returns the whole body).
  - `G-3: a stale craft note is not shown`: holds today.
- Planted violation: today the planner gets the whole of chapter 2 (both markers) and none of the other four. For the unmarked tests in Task 1: (a) in `planChapter`, temporarily push the `runtime/previous_chapter` entry twice, and the last-paragraph test fails with `{ last: 2 }`; (b) temporarily append an entry whose excerpt is every observation summary of chapter 2 in `chapters/index.json`, with no hash check, and the stale test fails. Revert both.
- Differs from the spec wording: no.

### G-4 Auditor

- Spec wording: "(a) Given a book with `story/book_rules.md` containing `RULES-MARKER`, `reviewChapterDraft` hands the auditor a context package with one `story/book_rules.md` entry holding `RULES-MARKER`. (b) A full audit's system prompt contains `craft-note` in English and in Chinese; a scoped re-review's does not. (c) When the model returns two `craft-note` findings, both with `repairScope: "local"` and assessment `issue`, the result holds one `craft-note` observation with assessment `observation` and no `repairScope`."
- Runs through: exists today. (a) uses `reviewChapterDraft` with a stub auditor, as in `longform-harness.flow.test.ts:370-381`. (b) and (c) use `ContinuityAuditor.auditChapter` against the scripted stub of `helpers/state-flag-book.ts` (`startModelStub`, `seedBookAtChapter3`, `stubClient`, `CHAPTER_BODIES`).
- Test: `describe("narrative-audits gate, G-4")`.
  - (a) Setup: `bookDir` is a temp dir with `story/book_rules.md` = `"# Rules\nRULES-MARKER Keep the lamp lit."`. Call `reviewChapterDraft({ book: { genre: "general" }, bookDir, chapterNumber: 3, output: { content: "The keeper watched the harbour." }, controlInput: { contextPackage: { chapter: 3, selectedContext: [] } }, lengthSpec: buildLengthSpec(9, "en"), initialUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, auditor: { auditChapter: async (_d, _c, _n, _g, options) => { pkg = options.contextPackage; return { observations: [], summary: "ok" }; } }, assertNotEmpty: () => undefined, addUsage: (left) => left })`.
    - `G-4a: the auditor gets the book rules` (marked): `{ rules: pkg.selectedContext.filter((e) => e.source === "story/book_rules.md").map((e) => (e.excerpt ?? "").includes("RULES-MARKER")) }` equals `{ rules: [true] }`
  - (b) Setup: `seedBookAtChapter3(root)`, `stub.reviewFindings([])`, `auditor = new ContinuityAuditor({ client: stubClient(stub), model: "fixture", projectRoot: root })`. Run three audits of `CHAPTER_BODIES[2]` as chapter 3, with `contextPackage: { chapter: 3, selectedContext: [] }`: `language: "en"`; `language: "zh"`; and `language: "en", revision: { before: CHAPTER_BODIES[1] }`. `sys(i)` = `String(reviewRequests[i].messages[0].content)`, where `reviewRequests` = `stub.requests.filter((r) => r.kind === "review" && r.newCall)` in run order.
    - `G-4b: an en full audit asks for a craft note` (marked): `{ craft: sys(0).includes("craft-note") }` equals `{ craft: true }`
    - `G-4b: a zh full audit asks for a craft note` (marked): `{ craft: sys(1).includes("craft-note") }` equals `{ craft: true }`
    - `G-4b: a scoped re-review does not ask for one` (unmarked): `{ craft: sys(2).includes("craft-note") }` equals `{ craft: false }`
  - (c) Setup: a fresh stub, `seedBookAtChapter3(root)`, `stub.reviewFindings([{ code: "craft-note", assessment: "issue", repairScope: "local" }, { code: "craft-note-2", assessment: "issue", repairScope: "local" }])`, `result = await auditor.auditChapter(bookDir, CHAPTER_BODIES[2], 3, "general", { language: "en", contextPackage: { chapter: 3, selectedContext: [] } })`, and `craft = result.observations.filter((o) => o.code.startsWith("craft-note"))`.
    - `G-4c: two craft findings fold to one craft-note` (marked): `{ codes: craft.map((o) => o.code) }` equals `{ codes: ["craft-note"] }`
    - `G-4c: it is an observation without repair scope` (marked): `{ shape: craft.map((o) => ({ assessment: o.assessment, repairScope: o.repairScope ?? null })) }` equals `{ shape: [{ assessment: "observation", repairScope: null }] }`
- Setup repair (Task 1, recorded at the final review): part (b) calls `stub.reviewFindings(null)` where this section says `stub.reviewFindings([])`. Part (b) asserts only on the system prompts sent, never on the findings returned, so the zone sees the same input.
- Fails today with:
  - `G-4a: the auditor gets the book rules`: holds today (graduated in Task 6; was received `{ rules: [] }`; violation: `withBookRules` returns the package unchanged).
  - `G-4b: an en full audit asks for a craft note`: holds today (graduated in Task 11; was received `{ craft: false }`; violation: the C-5 craft text removed from both full-audit prompts).
  - `G-4b: a zh full audit asks for a craft note`: holds today (graduated in Task 11; was received `{ craft: false }`; violation: the C-5 craft text removed from both full-audit prompts).
  - `G-4b: a scoped re-review does not ask for one`: holds today.
  - `G-4c: two craft findings fold to one craft-note`: holds today (graduated in Task 11; was received `["craft-note", "craft-note-2"]`; violation: `auditChapter` folds voice-drift only, without the craft fold).
  - `G-4c: it is an observation without repair scope`: holds today (graduated in Task 11; was received two entries, each `issue` with `repairScope: "local"`; violation: `auditChapter` folds voice-drift only, without the craft fold).
- Planted violation: today the package has no rules entry, the prompt has no craft instruction, and both findings come back as issues. For the unmarked test in Task 1: temporarily append ` craft-note` to `RE_REVIEW_PROMPT`; it fails. Revert.
- Differs from the spec wording: (c) the second finding's code is `craft-note-2`, not `craft-note`. The review tool keeps one finding per code ("Resubmitting the same code replaces that finding", `agents/base.ts:142`), and C-5 folds every code with the `craft-note` prefix. The 2026-12-11 voice-drift gate did the same.

### G-5 Length repair context

- Spec wording: "Given a context package with a `story/style_guide.md` entry containing `STYLE-MARKER`, the length-repair request contains `STYLE-MARKER` and, for a book whose `story/book_rules.md` contains `RULES-MARKER`, `RULES-MARKER`."
- Runs through: exists today (`WriterAgent.writeChapter` with `scripted`; the first draft misses the bounds).
- Test: `describe("narrative-audits gate, G-5")`, one setup. `writerBook(root, "# Rules\nRULES-MARKER Keep the lamp lit.")`. Handler: `submit_chapter_draft` → `{ title: "Return", content: "word ".repeat(30).trim() }` (30 words); `submit_revised_chapter` → `{ revisedContent: "Mara returns the borrowed key and waits beside the door." }`; any other tool → `SETTLE_ARGS`. Then `writeChapter({ book: EN_BOOK(10), bookDir: root, chapterNumber: 1, chapterIntent: "Return the key.", chapterMemo: { chapter: 1, goal: "Return the key.", body: "Mara returns the key.", threadRefs: [] }, contextPackage: { chapter: 1, selectedContext: [{ source: "story/style_guide.md", reason: "User-approved style guidance for this Work.", excerpt: "STYLE-MARKER Plain words.", protection: "protected" }] }, lengthSpec: buildLengthSpec(10, "en", { minChapterLength: 8, maxChapterLength: 12 }) })`. `repair` = `JSON.stringify(messages)` of the first `submit_revised_chapter` request.
  - `G-5: the length repair holds the style guide` (marked): `{ style: repair.includes("STYLE-MARKER") }` equals `{ style: true }`
  - `G-5: the length repair holds the book rules` (marked): `{ rules: repair.includes("RULES-MARKER") }` equals `{ rules: true }`
- Fails today with:
  - `G-5: the length repair holds the style guide`: holds today (graduated in Task 10; was received `{ style: false }`; violation: the repair's old one-entry `contextPackage` restored).
  - `G-5: the length repair holds the book rules`: holds today (graduated in Task 10; was received `{ rules: false }`; violation: the repair's old one-entry `contextPackage` restored).
- Planted violation: today the repair request holds only the length-check note, with neither marker.
- Differs from the spec wording: no.

### G-6 Prohibitions

- Spec wording: "Given book rules with no protagonist and prohibitions `["PROHIBIT-MARKER"]`, the English and Chinese system prompts each contain `PROHIBIT-MARKER`; with a protagonist the output equals today's."
- Runs through: exists today (`buildWriterSystemPrompt`, `agents/writer-prompts.ts:7`).
- Test: `describe("narrative-audits gate, G-6")`. `RULES = BookRulesSchema.parse({ version: "2", prohibitions: ["PROHIBIT-MARKER"], enableFullCastTracking: false, allowedDeviations: [] })`; `WITH_HERO = BookRulesSchema.parse({ ...RULES, protagonist: { name: "Mara", personalityLock: ["steady"], behavioralConstraints: ["keeps promises"] } })`; `book(language)` as in `writer-prompts.test.ts:5-18`; the body argument is `""` and the style guide is `""`. `HERO_EN` and `HERO_ZH` are string literals: Task 1 prints `buildWriterSystemPrompt(book("en"), WITH_HERO, "", "")` (and the zh call) on today's code and pastes the output into the file.
  - `G-6: en prompt has prohibitions without a protagonist` (marked): `{ has: buildWriterSystemPrompt(book("en"), RULES, "", "").includes("PROHIBIT-MARKER") }` equals `{ has: true }`
  - `G-6: zh prompt has prohibitions without a protagonist` (marked): the same with `book("zh")`
  - `G-6: en prompt with a protagonist is unchanged` (unmarked): `{ prompt: buildWriterSystemPrompt(book("en"), WITH_HERO, "", "") }` equals `{ prompt: HERO_EN }`
  - `G-6: zh prompt with a protagonist is unchanged` (unmarked): the same with `book("zh")` and `HERO_ZH`
- Fails today with:
  - `G-6: en prompt has prohibitions without a protagonist`: holds today (graduated in Task 9; was received `{ has: false }`; violation: `prohibitionsContract` returns `""` always).
  - `G-6: zh prompt has prohibitions without a protagonist`: holds today (graduated in Task 9; was received `{ has: false }`; violation: `prohibitionsContract` returns `""` always).
  - `G-6: en prompt with a protagonist is unchanged`: holds today.
  - `G-6: zh prompt with a protagonist is unchanged`: holds today.
- Planted violation: today the marker is missing when there is no protagonist. For the unmarked tests in Task 1: temporarily add `## Book prohibitions\n…` whether or not there is a protagonist; both fail. Revert.
- Differs from the spec wording: no.

### G-7 Bare revise

- Spec wording: "Given chapter 1 whose saved observations on the current text are one `voice-drift` and one `craft-note` (both `observation`), `inkos revise tide 1` does not call `executeExplicitCapabilityTool` and logs both codes and \"nothing revised\"; `inkos revise tide 1 --mode rewrite` calls it with mode `rewrite`; a chapter with an open `local` issue still calls it with `spot-fix`."
- Runs through: exists today (the `inkos revise` command under the mocks of `packages/cli/src/__tests__/revise-mode.test.ts:12-31`).
- Test: `packages/cli/src/__tests__/revise-bare-gate.test.ts`, `describe("narrative-audits gate, G-7")`. It copies the two `vi.mock` blocks and the book setup of `revise-mode.test.ts:12-47` into the new file, with the observations given per run. `executeExplicitCapabilityTool` pushes `input.parameters.mode` to `calls`. Each run calls `vi.resetModules()`, then imports `../commands/revise.js` fresh, because commander keeps an option's value between `parseAsync` calls on the same command. `logged` = every `logMock` argument joined with `"\n"`. `obs(code, assessment, extra)` = `{ code, summary: \`${code} summary\`, evidence: [], category: "quality", assessment, targetHash: chapterReviewContentHash(BODY, 1), ...extra }`.
  - Notes run: observations `[obs("voice-drift", "observation"), obs("craft-note", "observation")]`, then `revise(["tide", "1"])`.
    - `G-7: a bare revise without an open issue makes no tool call` (marked): `{ calls }` equals `{ calls: [] }`
    - `G-7: it logs both codes` (marked): `{ codes: [logged.includes("voice-drift"), logged.includes("craft-note")] }` equals `{ codes: [true, true] }`
    - `G-7: it says nothing was revised` (marked): `{ nothing: logged.includes("nothing revised") }` equals `{ nothing: true }`
  - Mode run: the same observations, then `revise(["tide", "1", "--mode", "rewrite"])`.
    - `G-7: --mode rewrite still revises` (unmarked): `{ calls }` equals `{ calls: ["rewrite"] }`
  - Issue run: observations `[obs("f0", "issue", { repairScope: "local" })]`, then `revise(["tide", "1"])`.
    - `G-7: an open local issue still picks spot-fix` (unmarked): `{ calls }` equals `{ calls: ["spot-fix"] }`
- Fails today with:
  - `G-7: a bare revise without an open issue makes no tool call`: holds today (graduated in Task 12; was received `calls: ["rewrite"]`; violation: the early exit in `revise.ts` skipped, `if (false && target && target.openIssues === 0)`).
  - `G-7: it logs both codes`: holds today (graduated in Task 12; was received `[false, false]`; violation: the early exit in `revise.ts` skipped, `if (false && target && target.openIssues === 0)`).
  - `G-7: it says nothing was revised`: holds today (graduated in Task 12; was received `nothing: false`; violation: the early exit in `revise.ts` skipped, `if (false && target && target.openIssues === 0)`).
  - `G-7: --mode rewrite still revises`: holds today.
  - `G-7: an open local issue still picks spot-fix`: holds today.
- Planted violation: today the bare command calls the tool with mode `rewrite`. For the unmarked tests in Task 2: temporarily force `mode = "polish"` in `revise.ts`; both fail. Revert.
- Differs from the spec wording: no. The new file is a setup detail, and the mocks are the same.

## Global constraints

- Base: this plan's branch `claude/project-thread-4x9bwt`. It is master at `1b56f6c9` plus the audits, the spec and this plan, and the same as `claude/project-thread-l3vswc` plus this plan. Build on a work branch off it. C-10: one PR to master; it merges only after the operator has judged the trial chapters. `scripts/check-engine-branch.mjs` does not apply.
- Install with `npx -y pnpm@9 install --frozen-lockfile`; newer pnpm refuses the lockfile's overrides. `pnpm check` (`scripts/check.mjs`) must be green at the end of every task. Run a single core file with `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run <file>`, and a cli file with `pnpm -C packages/cli exec vitest run <file>` under the same `env -u …`. Build core first (`pnpm --filter @actalk/inkos-core build`) when cli cannot resolve a new core export.
- The `harness` `check_gate.py` reads pytest logs and cannot run here. Graduation is judged on the vitest runs: XFAIL, then XPASS, then the planted violation, then the unmarked pass.
- The repo is public: tests and fixtures use synthetic text only, with no operator name, local path or book content.
- Every prompt change ships in English and Chinese. The new context-entry `reason` strings stay English-only in both languages, as every existing entry reason does (`agents/composer.ts`). German books run through the English prompts.
- New tests are Vitest under `packages/core/src/__tests__/` and `packages/cli/src/__tests__/`.
- The `write next` path keeps its model calls: planner, writer (plus length repair when needed), settler, auditor, state validator, and the composer's selector calls. No new call. `claude-code.flow.test.ts` "English prompts are unchanged" pins the count and order of calls, and only its auditor entry (index 3) changes (D-8).
- No change to `withPreviousChapterContext` (`pipeline/runner.ts:2351`, the manual review/revise path), to the saved-chapter replay's book-rules read (`runner.ts:1762-1769`), or to `inkos status --chapters` and analytics (D-10).
- No craft finding ever becomes an `issue`, and the craft note never starts a revision by itself.
- Commits are `<type>: <description>` (`CONTRIBUTING.md:34`), subject at most 50 characters, signed, with no AI attribution. If signing fails, stop. Swallowed errors carry a comment (`CONTRIBUTING.md:59`).
- Upstream mergeability is a soft tie-breaker: additive options and small edits in shared files.

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| Outline headings are written by `renderFoundationVolumes` (`Chapter N` / `Chapters N–M` / `第N章`) | a test book or the operator's book uses another heading form | leave other forms on today's fallback (all sections); note it in the report |
| `chapter_summaries.json` rows carry `chapterType` and `mood` | rows are empty strings in real books | skip empty rows; if all are empty the trail entry is left out |
| The added inputs keep a clean chapter's cost about flat (planner loses ~3k tokens of full chapter; writer +~800, rules +their size, craft +~300) | the trial's clean chapters cost more than ~10% over the ch 18–22 baseline | report to the operator; no code change in this build |
| Chapter N has no saved plan when the trial reaches it (a saved plan makes `resolveGovernedPlan` skip `planChapter` and the new planner entries) | `story/runtime/chapter-<NNNN>.intent.md` (four-digit chapter number) already exists for the first trial chapter | the run sheet tells the operator to delete that one file before the first trial chapter; no code change |
| One `craft-note` observation fits under the auditor's output cap (`reviewOutputCap`: 8,192 on claude-code) | a trial or test audit comes back `review-unavailable` with an output-limit cause | report it to the operator with the audit's output size; no cap change in this build |

Checked 2026-12-13 on `6478ac03`:

- Row 1: `renderFoundationVolumes` (`agents/architect-tool.ts:38-49`) writes `## Volume N · …` / `## 第N卷 · …`, then `### Chapter N` or `### Chapters N–M` / `### 第N章` or `### 第N–M章`, each followed by ` · heading` when there is one. Holds for books made by the current architect; the operator's book is checked on the run sheet.
- Row 2: `ChapterSummaryRowSchema` (`models/runtime-state.ts:39-48`) requires both as strings, which may be empty. Holds; empty values can only be seen in the trial.
- Row 3: the trial settles it.
- Row 4: `resolveGovernedPlan` returns `loadPersistedPlan(bookDir, chapterNumber)` before it calls `planChapter` (`pipeline/runner.ts:2444-2449`). Holds.
- Row 5: `reviewOutputCap("claude-code")` = 8192 (`llm/claude-code/output-caps.ts:6-7`). Holds; whether it fits can only be seen in the trial.
- Not in the spec: `inkos review` takes only `[book-id]` and shows saved findings (`packages/cli/src/commands/review.ts:5-8`). No CLI command re-reviews one chapter. Ruled 2026-12-13 (Q1).
- Not in the spec: `token-usage-gate.flow.test.ts` is `describe.skipIf(!TOKEN_FIXTURE)`, and `INKOS_TOKEN_FIXTURE` is not set in this sandbox. Ruled 2026-12-13 (Q2).

## Review focus

- A previous chapter shorter than 600 words (or 1,000 zh characters) gives its whole body as the tail, never more; a chapter that is one long paragraph gives that paragraph whole. Test in Task 7.
- A craft note on chapter N-1 that a later revise made stale is not fed forward; a craft note on chapter N-2 is never fed forward. Test in Task 4.
- An explicit revise (`--mode` or `--brief`) after a craft note hands the note to the reviser (C-6). Test in Task 11.
- A bare revise on a chapter whose only issues are on older text counts them as stale, prints the stale line and changes nothing. Test in Task 12.
- A bare revise on a chapter with no index entry behaves as today: it calls the tool with the default mode. Test in Task 12.

## Tasks

### Task 1: Goal gate in core (G-1 to G-6)

**Depends on:** none
**Rests on:** none
**Covers:** G-1, G-2, G-3, G-4, G-5, G-6
**Files:** test `packages/core/src/__tests__/narrative-audits-gate.flow.test.ts` (create)

**Interfaces:**
- Consumes: `currentVolumeSections` (`utils/volume-sections.ts:22`); `WriterAgent` (`agents/writer.ts`); `PlannerAgent` (`agents/planner.ts`); `buildPlannerUserMessage` (`agents/planner-prompts.ts`); `reviewChapterDraft` (`pipeline/chapter-review.ts:24`); `ContinuityAuditor` (`agents/continuity.ts`); `buildWriterSystemPrompt` (`agents/writer-prompts.ts:7`); `BookRulesSchema` (`models/book-rules.ts`); `readStoredChapterContent` (`pipeline/revise-mode.ts`); `chapterReviewContentHash` (`utils/chapter-review-hash.ts`); `StateManager.saveChapterIndexAt`; `createInitialRuntimeState`; `buildLengthSpec`; `createLLMClient`; `startModelStub`, `seedBookAtChapter3`, `stubClient`, `CHAPTER_BODIES` (`helpers/state-flag-book.ts`); `gateTest`, `markedGateTest`, `gateAssertions` (`helpers/gate.ts`).
- Produces: the gate file, with the test names listed under G-1 to G-6.

- [x] Write every gate test of G-1 to G-6 as listed under "Goal gate", with the shared literals at the top of the file. Use `markedGateTest` for the tests marked there and `gateTest` for the others. Every setup step runs before the zone. Above each part's `describe`, quote the spec wording from the Goal gate section, word for word, as a comment.
- [x] Task 1 records `HERO_EN` and `HERO_ZH` from today's code before anything else changes: run a throwaway script that prints the two strings, paste them as literals, and delete the script.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/narrative-audits-gate.flow.test.ts`. Expect every marked test to pass as XFAIL (red inside its zone) and every unmarked one to pass. A setup failure (any error before the zone, or `Setup failure in marked gate test`) is repaired in setup only, until the test is red inside its zone. Record each marked test's failing line, the `received` of the zone, under "Fails today with", and "holds today" for the unmarked ones.
- [x] Run each planted violation named for the unmarked tests and see them fail. Revert each one.
- [x] Run `pnpm check`; expect PASS. Commit `test: add the narrative-audits goal gate (core)`.

### Task 2: Goal gate in cli (G-7)

**Depends on:** none
**Rests on:** none
**Covers:** G-7
**Files:** test `packages/cli/src/__tests__/revise-bare-gate.test.ts` (create)

**Interfaces:**
- Consumes: `reviseCommand` (`packages/cli/src/commands/revise.ts:22`); `StateManager`, `chapterReviewContentHash`, `ChapterMeta` (core index); the mocks of `revise-mode.test.ts:12-31`.
- Produces: the gate file, with the test names listed under G-7.

- [x] Write the gate tests of G-7 as listed. Quote the spec wording above the `describe`.
- [x] Run `env -u … pnpm -C packages/cli exec vitest run src/__tests__/revise-bare-gate.test.ts`. Expect the three marked tests to be XFAIL, with `calls` received as `["rewrite"]` for the first, and the two unmarked tests to pass. Record the lines under G-7.
- [x] Run the planted violation (`mode = "polish"`) and see both unmarked tests fail. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `test: add the bare-revise goal gate`.

### Task 3: Volume filter (Build step 1)

**Depends on:** Task 1
**Rests on:** row 1
**Covers:** C-2, G-1
**Files:** modify `packages/core/src/utils/volume-sections.ts:4-20`, test `packages/core/src/__tests__/volume-sections.test.ts`

**Interfaces:**
- Consumes: `currentVolumeSections` as it is.
- Produces: no new export. Module-private `chapterLabel(heading: string): { first: number; last: number } | undefined`.

- [x] Write the failing tests in `volume-sections.test.ts`: `currentVolumeSections(s("Volume 1 · A", "Chapter 1 · a", "Volume 2 · B", "Chapter 2 · b"), 2)` equals `s("Volume 2 · B", "Chapter 2 · b")`; `s("Volume 1", "Chapter 10 · x", "Volume 2", "Chapter 1 · y")` for chapter 1 gives `s("Volume 2", "Chapter 1 · y")`; `s("第1卷", "第3—4章", "第2卷", "第5章")` for chapter 4 gives `s("第1卷", "第3—4章")`; and a legacy heading with no anchored label (`"Part one, Chapters 3–4"` inside volume 1) still covers chapter 3 through today's search.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/volume-sections.test.ts`; expect FAIL with `AssertionError` on the single-chapter cases (all sections returned).
- [x] Implement `chapterLabel`. English: `/^chapters?\s+(\d+)(?:\s*[–—-]\s*(\d+))?/i`. Chinese: `/^第\s*(\d+)(?:\s*[–—-]\s*(\d+))?\s*章/`. It returns `{ first, last: second ?? first }`. `coversChapter` uses the label when there is one and ignores the rest of the heading. Only a heading with no label falls back to today's `CHAPTER_RANGE`. Update the file comment.
- [x] Run `volume-sections.test.ts` and the G-1 gate tests. Expect the marked G-1 tests to XPASS. Graduate them by removing the marker only. Planted violation: `coversChapter` returns `false` always, and the G-1 tests fail; revert.
- [x] Run `pnpm check`; expect PASS. Commit `fix: volume filter reads single-chapter headings`.

### Task 4: The previous craft note reaches the planner (second demonstration)

**Depends on:** Task 1
**Rests on:** none
**Covers:** D-3, G-3 (craft note, stale variant)
**Files:** modify `packages/core/src/agents/continuity.ts:27` (add the constant), modify `packages/core/src/utils/planning-materials.ts`, modify `packages/core/src/agents/planner.ts:73-88`, test `packages/core/src/__tests__/planning-materials.test.ts` (create)

**Interfaces:**
- Consumes: `ChapterMetaSchema` (`models/chapter.ts:5`); `readStoredChapterContent` (`pipeline/revise-mode.ts`); `chapterReviewContentHash`.
- Produces: `export const CRAFT_NOTE_CODE = "craft-note"` in `agents/continuity.ts`, next to `VOICE_DRIFT_CODE`. `export async function readPreviousCraftNote(bookDir: string, chapterNumber: number): Promise<string | undefined>` in `utils/planning-materials.ts`. A private `appendPlannerEntries(selected: ContextPackage, entries: ReadonlyArray<ContextPackage["selectedContext"][number] | undefined>): ContextPackage` in `planner.ts`; Tasks 5, 6 and 7 add their entries through it.

- [x] Write the failing tests in `planning-materials.test.ts`. Each one builds the index with `saveChapterIndexAt` and chapter files as in G-3's `plannerBook`.
  - A current craft note on chapter 2 → `readPreviousCraftNote(bookDir, 3)` returns its summary.
  - A stale `targetHash` → `undefined`.
  - The note sits on chapter 1 and the call is for chapter 3 → `undefined`.
  - No `chapters/index.json` → `undefined`.
  - Chapter 2 has two `craft-note` observations → the first one's summary.
  - A `voice-drift` observation only → `undefined`.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/planning-materials.test.ts`; expect FAIL with `readPreviousCraftNote is not a function` (or the TypeScript import error naming it).
- [x] Implement `readPreviousCraftNote`. Read `chapters/index.json`; ENOENT returns `undefined`, and any other error is thrown. Parse it with `z.array(ChapterMetaSchema)` and find entry `chapterNumber - 1`. Hash `readStoredChapterContent(bookDir, n - 1)` with `chapterReviewContentHash(text, n - 1)`, and return the `summary` of the first observation with `code === CRAFT_NOTE_CODE` and that `targetHash`. A missing chapter file returns `undefined`, with a comment.
- [x] In `planChapter`, after `withoutRepeatedSeedParts`, build the package with `appendPlannerEntries`. Keep the existing previous-chapter entry as it is (Task 7 changes it). Add `{ source: \`runtime/previous_craft_note#${n - 1}\`, reason: "A craft weakness the review found in the previous chapter; do not repeat it.", excerpt: note, protection: "protected" }` when the note is defined. `plannerInputs` lists the new source.
- [x] Run the file and the G-3 gate tests. `G-3: the planner sees the previous craft note once` should XPASS: graduate it. Planted violation: skip the hash comparison, and `G-3: a stale craft note is not shown` fails. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `feat: feed the previous craft note to the planner`.

### Task 5: Type and mood trail for the planner

**Depends on:** Task 4
**Rests on:** row 2
**Covers:** C-7, G-3 (type, mood)
**Files:** modify `packages/core/src/utils/planning-materials.ts`, modify `packages/core/src/agents/planner.ts`, test `packages/core/src/__tests__/planning-materials.test.ts`

**Interfaces:**
- Consumes: `ChapterSummariesStateSchema` (`models/runtime-state.ts:52`); `appendPlannerEntries` (Task 4).
- Produces: `export async function readRecentChapterTrail(bookDir: string, chapterNumber: number): Promise<string | undefined>` in `utils/planning-materials.ts`.

- [x] Write the failing tests:
  - Rows 1–7 with type `T<n>` and mood `M<n>`, called for chapter 8 → exactly `"Chapter 3: T3 · M3\nChapter 4: T4 · M4\nChapter 5: T5 · M5\nChapter 6: T6 · M6\nChapter 7: T7 · M7"`.
  - Rows after N are ignored.
  - A row with both fields `""` is skipped, and the five come from the rows that are left.
  - Every row empty → `undefined`; no file → `undefined`; called for chapter 1 → `undefined`.
- [x] Run `planning-materials.test.ts`; expect FAIL with `readRecentChapterTrail is not a function`.
- [x] Implement it. Read `story/state/chapter_summaries.json` and parse it with `ChapterSummariesStateSchema`; ENOENT returns `undefined`. Take the rows with `chapter < chapterNumber` sorted by chapter, drop rows where both `chapterType.trim()` and `mood.trim()` are empty, keep the last five, and render each one as `` `Chapter ${chapter}: ${chapterType} · ${mood}` `` joined with `"\n"`. In `planChapter`, add `{ source: "runtime/recent_chapter_trail", reason: "Recent chapter types and moods: vary the next chapter rather than repeat them.", excerpt, protection: "protected" }`.
- [x] Run the file and the G-3 gate tests. Graduate `G-3: the planner sees chapter 2's type once` and `… mood once`. Planted violation: drop the entry, and both fail. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `feat: give the planner the recent type/mood trail`.

### Task 6: Book rules for planner, auditor and existing-chapter context

**Depends on:** Task 4
**Rests on:** none
**Covers:** C-3, G-3 (rules), G-4 (a)
**Files:** create `packages/core/src/utils/book-rules-context.ts`, modify `packages/core/src/agents/planner.ts`, modify `packages/core/src/pipeline/chapter-review.ts:53-61`, modify `packages/core/src/pipeline/runner.ts:2383-2396`, test `packages/core/src/__tests__/book-rules-context.test.ts` (create)

**Interfaces:**
- Consumes: `ContextPackage` (`models/input-governance.ts`); `appendPlannerEntries` (Task 4).
- Produces: `export const BOOK_RULES_SOURCE = "story/book_rules.md"` and `export async function withBookRules(bookDir: string, contextPackage: ContextPackage, reason: string): Promise<ContextPackage>` in `utils/book-rules-context.ts`.

- [x] Write the failing tests:
  - A file with `"# Rules\nR1"` → one entry appended last: `{ source: "story/book_rules.md", reason, excerpt: "# Rules\nR1", protection: "protected" }`.
  - A missing file → the same package, unchanged and not copied.
  - A package that already has a `story/book_rules.md` entry → unchanged.
  - A file that is only whitespace → unchanged.
  - Any other read error (a directory at that path) → throws.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/book-rules-context.test.ts`; expect FAIL with `Failed to load url ../utils/book-rules-context.js` (the module does not exist).
- [x] Implement `withBookRules`. Wire it into three callers:
  - `planChapter`: reason `"Book rules: binding constraints for the plan."`. It is the first appended entry, after `selected`.
  - `reviewChapterDraft`: `contextPackage: await withBookRules(params.bookDir, params.controlInput.contextPackage, "Book rules the chapter must keep.")`.
  - `prepareExistingChapterContext`: replace the inline `readFile` and the appended entry with `withBookRules(bookDir, { ...contextPackage, selectedContext }, "Author constraints for the existing chapter.")`, keeping the same reason as today.
- [x] Run the file, the G-3 and G-4 gate tests, `longform-harness.flow.test.ts` and `voice-drift.test.ts`. Graduate `G-3: the planner sees the book rules once` and `G-4a: the auditor gets the book rules`. Planted violation: `withBookRules` returns its input, and both fail. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `feat: send book rules to the planner and auditor`.

### Task 7: Previous-chapter tail for planner and writer

**Depends on:** Task 4
**Rests on:** none
**Covers:** D-2, G-2 (last paragraph, settle), G-3 (first and last paragraph)
**Files:** modify `packages/core/src/utils/planning-materials.ts:21-83`, modify `packages/core/src/agents/planner.ts`, modify `packages/core/src/agents/writer.ts` (`writeChapter` at about line 126, `buildGovernedUserPrompt` at about lines 514-570), test `packages/core/src/__tests__/planning-materials.test.ts`, test `packages/core/src/__tests__/writer-previous-tail.flow.test.ts` (create)

**Interfaces:**
- Consumes: `countChapterLength`, `resolveLengthCountingMode` (`utils/length-metrics.ts:18,33`); `LengthCountingMode` (`models/length-governance.ts:4`); `appendPlannerEntries` (Task 4).
- Produces: `export async function readPreviousChapterTail(bookDir: string, chapterNumber: number, countingMode: LengthCountingMode): Promise<string | undefined>` in `utils/planning-materials.ts`, which replaces `readPreviousEndingExcerpt`. `loadPlanningSeedMaterials(params: { bookDir: string; chapterNumber: number; language: "zh" | "en" })`. The parameter `previousChapterTail?: string` on `buildGovernedUserPrompt`.

- [x] Write the failing test cases in `planning-materials.test.ts`:
  - On `PREV_BODY` (copy the literal), for chapter 2 in `en_words` → the result ends with paragraph 39, holds no paragraph 0, starts at a paragraph boundary, counts at least 600 words, and dropping its first paragraph leaves fewer than 600.
  - A 3-paragraph, 90-word chapter → the whole body.
  - One 2,000-word paragraph → that paragraph whole.
  - A zh chapter of 30 paragraphs of 50 Han characters in `zh_chars` → the last 20 paragraphs (1,000 characters).
  - Chapter 1 → `undefined`; no chapters folder → `undefined`.
  - The title line is never part of the tail.
- [x] Write the failing test in `writer-previous-tail.flow.test.ts`. Use G-2's setup with a zh book (`language: "zh"`, a chapter 1 of 30 paragraphs of 50 Han characters, with markers `首段标记` in the first paragraph and `末段标记` in the last). The draft user message contains `## 上一章结尾` and `从这里接着写，不要复述。`, contains `末段标记` once and does not contain `首段标记`. The `## 上一章结尾` block comes before the memo's `## 目标` heading.
- [x] Run `planning-materials.test.ts` and `writer-previous-tail.flow.test.ts`; expect FAIL with `readPreviousChapterTail is not a function` and, for the writer, `expected … to contain '## 上一章结尾'`.
- [x] Implement:
  - `readPreviousChapterTail` keeps today's file read: the first `chapters/NNNN*.md`, the title line dropped, trimmed. It splits on `/\n\s*\n/` and takes whole paragraphs from the end until `countChapterLength(tail, mode)` reaches 600 for `en_words` or 1,000 for `zh_chars`, or the paragraphs run out. It joins them with `"\n\n"`.
  - `loadPlanningSeedMaterials` passes `resolveLengthCountingMode(params.language)`.
  - `planChapter` passes `language: input.book.language`, and the previous-chapter entry's reason becomes `"Ending of the previous chapter, for the chapter transition."`.
  - `writeChapter` reads `readPreviousChapterTail(bookDir, chapterNumber, resolvedLengthSpec.countingMode)` and passes it to `buildGovernedUserPrompt`. It never adds it to `contextPackage`.
  - `buildGovernedUserPrompt` renders `## Previous chapter ending\nContinue from this point. Do not retell it.\n\n<tail>\n` in English, or `## 上一章结尾\n从这里接着写，不要复述。\n\n<tail>\n` in Chinese, between `userDirectionBlock` and `briefNarrative`. It renders nothing when the tail is undefined.
- [x] Run both files and the G-2 and G-3 gate tests. Graduate `G-2: the draft holds the previous chapter's last paragraph once` and `G-3: the planner does not see the previous chapter's first paragraph`. Planted violations: the tail returns the whole body, and both G-2/G-3 first-paragraph tests fail; adding the tail to `contextPackage` makes `G-2: the settle request holds neither paragraph marker` fail. Revert both.
- [x] Run `pnpm check`; expect PASS. Commit `feat: continue from the previous chapter's ending`.

### Task 8: The writer reads the memo once

**Depends on:** Task 1
**Rests on:** none
**Covers:** C-1, G-2 (memo)
**Files:** modify `packages/core/src/agents/writer.ts` (`otherEntries` filter in `buildGovernedUserPrompt`, about line 531)

**Interfaces:**
- Consumes: `STYLE_GUIDE_SOURCE` (`agents/writer.ts:56`).
- Produces: nothing new.

- [x] Run the G-2 gate tests; expect `G-2: the draft holds the memo once` XFAIL with `{ memo: 2 }`.
- [x] Implement: `otherEntries` also drops `entry.source === "runtime/chapter_memo"`.
- [x] Run the G-2 tests; expect XPASS and graduate. Planted violation: remove the new condition, and the test fails with `{ memo: 2 }`. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `fix: send the chapter memo to the writer once`.

### Task 9: Book prohibitions without a protagonist

**Depends on:** Task 1
**Rests on:** none
**Covers:** C-4, G-6
**Files:** modify `packages/core/src/agents/writer-prompts.ts:17-36,60-70`

**Interfaces:**
- Consumes: `BookRules` (`models/book-rules.ts`).
- Produces: module-private `prohibitionsContract(bookRules: BookRules | null, language: "zh" | "en"): string`.

- [x] Run the G-6 gate tests; expect the two marked tests XFAIL.
- [x] Implement `prohibitionsContract`. It returns `""` when there is a protagonist or the list is empty. Otherwise it returns `## Book prohibitions\n- <p>` (one line per prohibition) in English, or `## 本书禁忌\n- <p>` in Chinese. Place it right after `protagonistContract` in both section lists.
- [x] Run the G-6 tests: the two marked tests XPASS (graduate them) and the two unmarked tests still pass. Run `writer-prompts.test.ts`. Planted violation: drop the protagonist check, and the unmarked tests fail. Revert.
- [x] Run `pnpm check`; expect PASS. The German fixture does not change: the gate book has `prohibitions: []`. Commit `fix: book prohibitions reach the writer`.

### Task 10: Length repair keeps the chapter's context

**Depends on:** Task 6
**Rests on:** none
**Covers:** C-8, G-5
**Files:** modify `packages/core/src/agents/writer.ts:202-215`

**Interfaces:**
- Consumes: `withBookRules` (Task 6).
- Produces: nothing new.

- [x] Run the G-5 gate tests; expect both XFAIL.
- [x] Implement: the repair's `contextPackage` becomes `await withBookRules(bookDir, { chapter: chapterNumber, selectedContext: [...input.contextPackage.selectedContext, <the existing length-check entry, unchanged>] }, "Book rules the repaired chapter must keep.")`. The mode stays `rewrite`.
- [x] Run the G-5 tests and `chapter-revision-recovery.flow.test.ts`. Graduate both G-5 tests. Planted violation: the old one-entry package makes both fail. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `fix: length repair keeps the chapter context`.

### Task 11: The auditor's craft note

**Depends on:** Task 4
**Rests on:** row 5
**Covers:** C-5, C-6, D-7, D-8, D-10, G-4 (b, c)
**Files:** modify `packages/core/src/agents/continuity.ts:29-41,78-81,170`, modify `packages/core/src/pipeline/runner.ts:24,1133-1135`, modify `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json` (entry 3 only), test `packages/core/src/__tests__/voice-drift.test.ts`, test `packages/core/src/__tests__/craft-note.test.ts` (create)

**Interfaces:**
- Consumes: `CRAFT_NOTE_CODE` (Task 4); `VOICE_DRIFT_CODE`.
- Produces: `export function foldOnce<T extends Observation>(observations: ReadonlyArray<T>, code: string): T[]`, and `foldVoiceDrift = (observations) => foldOnce(observations, VOICE_DRIFT_CODE)`, keeping its name and signature.

- [x] Write the failing tests in `craft-note.test.ts`:
  - `foldOnce` on `[craft-note-a issue local, continuity issue, craft-note issue]` with `"craft-note"` gives `[{ code: "craft-note", assessment: "observation" }` without `repairScope`, continuity unchanged`]`.
  - Folding voice drift and then craft note keeps one of each.
  - C-6, copied from `voice-drift.test.ts:46-75` with `craft-note`: after `reviewChapter`, an explicit `reviseDraft(…, "spot-fix", "Tighten the middle.")` hands an observation with code `craft-note` to the reviser, and a bare one makes no reviser request.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/craft-note.test.ts`; expect FAIL with `foldOnce is not a function`, and the C-6 test with `expected … to contain 'craft-note'`.
- [x] Implement:
  - `foldOnce`, the generalised body of `foldVoiceDrift`.
  - `auditChapter` returns `foldOnce(foldOnce(result.observations, VOICE_DRIFT_CODE), CRAFT_NOTE_CODE)`.
  - The full-audit prompts (not `RE_REVIEW_PROMPT`) end with the C-5 text. English, appended after one space: `Trace the opening pressure, decisive choice and changed end state. Find the strongest passage where cutting a beat would lose nothing, a promised story line stalls, dialogue becomes interchangeable, or narration explains what the scene already showed. Report it as at most one observation with code craft-note: cite the lines, the reader consequence and the smallest edit. Return no craft note if none is supported.` Chinese, appended directly: `梳理本章的开场压力、关键抉择和结尾状态变化。找出最明显的一处：删掉某个节拍也不损失什么、已承诺的故事线停滞、对白换人说也一样，或叙述在解释场景已经呈现的内容。最多报告一条代码为 craft-note 的观察：引用行号，说明对读者的影响和最小改法。没有证据支持时不报告 craft-note。`
  - Runner D-15 filter: `|| observation.code === VOICE_DRIFT_CODE || observation.code === CRAFT_NOTE_CODE`, with the comment updated.
- [x] Run `craft-note.test.ts`, `voice-drift.test.ts` and the G-4 gate tests. Graduate the four marked G-4 (b, c) tests. Planted violation: `auditChapter` without the craft fold makes both G-4 (c) tests fail; the craft text added to `RE_REVIEW_PROMPT` too makes `G-4b: a scoped re-review does not ask for one` fail. Revert.
- [x] D-8: `claude-code.flow.test.ts` "G-1: English prompts are unchanged" now fails on entry 3 only. In the fixture, insert the English C-5 text, after one space, directly behind `An empty observations array is valid.` in entry 3. `git diff` of the fixture must show only that insertion. Run `env -u … pnpm -C packages/cli exec vitest run src/__tests__/claude-code.flow.test.ts -t "English prompts"`; expect PASS. If any other entry differs, or the number of entries changes, stop: that is a new or changed model call.
- [x] Run `pnpm check`; expect PASS. Commit `feat: the auditor reports one craft note`.

### Task 12: Bare revise changes nothing without an open issue

**Depends on:** Task 2
**Rests on:** none
**Covers:** D-4, C-9, G-7
**Files:** modify `packages/core/src/pipeline/revise-mode.ts`, modify `packages/core/src/index.ts:414`, modify `packages/cli/src/commands/revise.ts:26,56-59`, modify `.claude/skills/inkos/SKILL.md:25,64`, modify `packages/cli/assets/skills/inkos/SKILL.md:25,64`, test `packages/core/src/__tests__/revise-mode.test.ts`, test `packages/cli/src/__tests__/revise-bare.test.ts` (create)

**Interfaces:**
- Consumes: `pickReviseMode`, `readStoredChapterContent` (`pipeline/revise-mode.ts`); `formatNotifyReviseBody` (`packages/cli/src/localization.ts:239`); `sendCommandNotification` (`packages/cli/src/notify-helper.ts`).
- Produces: `export function openIssues(observations: ReadonlyArray<Observation>, currentHash: string): Observation[]`, which is `pickReviseMode`'s filter and now used by it. `export async function reviseTarget(bookDir: string, index: ReadonlyArray<ChapterMeta>, chapterNumber?: number): Promise<{ chapterNumber: number; mode: ReviseMode; openIssues: number; current: Observation[]; stale: number } | undefined>`. `reviseModeForChapter` becomes `(await reviseTarget(…))?.mode ?? DEFAULT_REVISE_MODE`. Both new functions are exported from the core index.

- [x] Write the failing test cases in `revise-mode.test.ts` (core):
  - `reviseTarget` on a chapter with one current observation and one stale issue → `{ chapterNumber: 1, mode: DEFAULT_REVISE_MODE, openIssues: 0, current: [the observation], stale: 1 }`.
  - With one current local issue → `mode: "spot-fix", openIssues: 1`.
  - No index entry → `undefined`.
  - No chapter number → the latest chapter.
- [x] Write the failing test cases in `revise-bare.test.ts` (cli), with the mocks of Task 2 plus `vi.mock("../notify-helper.js", …)` recording `sendCommandNotification`:
  - `--json` bare, with two current observations → logs JSON equal to `{ chapterNumber: 1, changed: false, observations: [both] }` and makes no tool call.
  - One current observation and one stale issue → logs `"1 findings are for an earlier text and are not shown."` (ruling Q1) and makes no tool call.
  - `--notify` bare → one notification whose body equals `formatNotifyReviseBody("en", { chapterNumber: 1, changed: false, wordCount: 5, observationCount: 2 })`.
  - A book whose index has no entry for the chapter → the tool is called with `DEFAULT_REVISE_MODE`.
  - `--brief "x"` with no open issue → the tool is called.
- [x] Run both files; expect FAIL with `reviseTarget is not a function` (core) and, in cli, the `--json` case receiving a tool call (`calls` equal to `["rewrite"]`).
- [x] Implement. In `revise.ts`, when `opts.mode === undefined && !opts.brief?.trim()`, call `reviseTarget(state.bookDir(bookId), index, chapterNumber)`. If it is defined and `openIssues === 0`:
  - with `--json`, log `JSON.stringify({ chapterNumber, changed: false, observations: current }, null, 2)`;
  - otherwise log one line per current finding, `` `  ${code}: ${summary}` ``, then `"  No open issue: nothing revised. Use --mode or --brief to act on a finding."`, and when `stale > 0`, `` `  ${stale} findings are for an earlier text and are not shown.` `` (ruling Q1);
  - with `--notify`, send the revise notification as above, with the entry's `wordCount` and `current.length`;
  - then `return`, so the exit code is 0.
  Otherwise the mode is `opts.mode ?? target?.mode ?? DEFAULT_REVISE_MODE`, as today. The `--mode` help text becomes `Revise mode: spot-fix, polish, rewrite, rework, anti-detect (default: from the chapter's open issues; with none, nothing is revised unless --brief is given)`.
- [x] C-9, the same edit in both skill copies:
  - Line 25: replace the sentence from `Without \`--mode\`` to the end of the cell with `Without \`--mode\` and \`--brief\` the open issues pick spot-fix (all local) or rework (one structural); a chapter with no open issue is left unchanged and its saved findings are printed`.
  - Line 64: `- When the review lists a \`voice-drift\` or \`craft-note\` observation, tell the user and quote it. Suggest a revise with \`--brief\` naming the passage (for voice drift, also the guide rule), or \`--context\` for the next chapters. Neither note starts a revision on its own. Never revise on your own.`
- [x] Run both test files, the G-7 gate, `revise-mode.test.ts` (cli), `token-usage-skill-gate.test.ts` and `project-bootstrap.test.ts`. Graduate the three marked G-7 tests. Planted violation: skip the early exit, and they fail. Revert.
- [x] Run `pnpm check`; expect PASS. Commit `feat: bare revise changes nothing without issues`.

### Task 13: Token gate and trial run sheet

**Depends on:** Tasks 3–12
**Rests on:** row 3, row 4
**Covers:** D-1 (the plan as a whole), D-5, D-6 (done before the plan; nothing to build), D-9, C-10 (branch and merge rule, see Global constraints)
**Files:** create `.planning/plans/2026-12-13-narrative-audits-run.md`

**Interfaces:**
- Consumes: `token-usage-gate.flow.test.ts`; the layout of `.planning/plans/2026-12-11-german-style-guide-run.md`.
- Produces: the run sheet.

- [x] D-9: if `INKOS_TOKEN_FIXTURE` is set, run `env -u … INKOS_TOKEN_FIXTURE=$INKOS_TOKEN_FIXTURE pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/token-usage-gate.flow.test.ts`. If a writer or auditor ceiling is crossed, stop and write a "Blocks" entry with the measured characters against `Math.floor(0.8 * TODAY_CHARS.<role>)`. If it is not set, record "D-9 skipped: no fixture here; the operator runs it on their PC (ruling Q2)" in the wave result.
- [x] Write the run sheet in the layout of the 12-11 sheet, with placeholders `<project-dir>`, `<book-id>` and `<agg.py>` and nothing about the book's content:
  1. Before the first trial chapter: list and delete `story/runtime/chapter-NNNN.intent.md` for all five trial chapters; check that the outline's next-volume headings have the `Chapter N` / `Chapters N–M` form; check that the last rows of `story/state/chapter_summaries.json` have non-empty `chapterType` and `mood`; run the token gate command (ruling Q2) with `INKOS_TOKEN_FIXTURE=<snapshot>`.
  2. Per chapter: `inkos write next <book-id>`; record the total cost including any repair or correction, the cost per worker per call (from `<agg.py>`), whether a craft note came, whether the operator would act on it, and whether the opening retells the previous chapter's ending.
  3. Judge against the ch 18–22 baseline: more than about 10% per clean chapter breaks the spend guard; a craft note on nearly every chapter about trivia is noise; a retelling opening is a failure. Each comes from "A failure even if every check passes" in the spec.
- [x] Run `pnpm check`; expect PASS. Commit `docs: add the narrative-audits trial run sheet`.

## Later waves

None: one wave.

## Blocks

<!-- harness-check: plan ok d05532c2 spec c8dfb57c 2026-12-13 -->

## Result

Result: done
Goal gate: green: all 7 parts hold, no marker left in either gate file; planted violation: fails as expected (each part's violation was planted at its graduation: G-1 to G-4a in Tasks 3-7, G-4b/G-4c, G-5, G-6 and G-7 in Tasks 9-12, each reported XFAIL and removed; not planted a second time at the end)
Checks: `pnpm check` stages run by hand at 308086a9: passed. The one sandbox timing test in `claude-code-usage-ledger.test.ts` ("a killed silent run…") is left out by name, as for the whole build; every other test of that file ran.
Fallbacks fired: none
Blocks: none
Deviations from the plan:
- D-9 skipped: no fixture here; the operator runs it on their PC (ruling Q2). The run sheet carries the command.
- The per-task `pnpm check` of Tasks 9-13 was replaced by each task's own tests and the touched suites; the full check ran after Task 13 and again after the review fixes, both green.
- Task 1 gate setup repairs, found by the final review and recorded under the shared literals, G-2 and G-4: `EN_BOOK` id/title `story`/`Story`; G-2 writes `lastAppliedChapter: 1`; G-4 (b) uses `reviewFindings(null)`. None changes an assertion, case or input.
- Review fixes outside the tasks: `readPreviousChapterTail` also splits on single newlines when a chapter has no blank lines (`fix: split a tail on single newlines too`); the bare-revise exit moved to `reportNothingToRevise` in `packages/cli/src/commands/revise.ts`.
- The run sheet names the build branch `claude/project-thread-1cwoyu`, which continues `claude/project-thread-4etoiy` from Task 9.
Review: ready, 1 cycle (full, then re-review), rejected findings: "EN_BOOK difference not recorded" (re-review): it is recorded under the shared literals.
Known gaps: none
Needs the operator: run the D-9 token gate and the five trial chapters with `.planning/plans/2026-12-13-narrative-audits-run.md`; the PR to master merges only after you judge the trial chapters.
Questions about this build: a fresh session with this plan's path.
