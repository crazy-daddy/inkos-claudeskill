# Style guide and voice drift: record

### Plan written (2026-12-11)

- **This plan builds:** two waves. Wave 1 (4 tasks): the goal gate, `composeStyleGuide`, the guide at `book create`, and the refresh plus the `style import` backup in the engine (no CLI command yet). Wave 2 (planned after wave 1): `inkos style refresh`, draft recovery, the writer/settler filter, the writer line, voice drift in review, the skill texts and the German wiring.
- **Goal gate:** 4 parts. G-1 and G-2 check one fixed sentence of the outline instead of "a line of `style-guide-outline.md`" (the file does not exist yet when the gate is written). G-4 sends `voice-drift` and `voice-drift-2` (see Questions). Otherwise no part differs.
- **Deviations:**
  - Found: the spec says references of `inkos-long-writing` load only on demand. They don't: every writer, auditor and reviser call searches all files of that skill against its prompt. I put a test outline there and it showed up in the draft and review requests. Fix: put the outline in a new skill, `inkos-style-guide`, that only the style-guide call activates (tested the same way: no leak). The goal check still holds: no other request carries the outline.
  - Found: a review cannot report the same code twice (a second `voice-drift` replaces the first), so "two voice-drift findings" can't happen. A model that wants two writes `voice-drift-2`. Fix: treat every code starting with `voice-drift` as voice drift, keep the first, and save it as `voice-drift`.
- **Assumptions checked:** 5 of 7 held (word count, staging files, capability binding, the long-writing skill reaching the auditor, the German file not on the base yet). The compaction row and the German merge row need the build.
- **Questions:** answered 18:06 UTC (both recommended; see Rulings).
- **Next:** start `harness:build` with this plan's path.

## Wave 1 (moved 2026-12-11, when wave 2 was planned)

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

### Wave 1 tasks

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

### Wave 1 result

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

### Settled blocks

- Gate check: `check_gate.py` cannot run, the project's tests run on vitest, not pytest. Graduation is judged on the vitest runs (XFAIL, then XPASS, planted violation, unmarked pass).
