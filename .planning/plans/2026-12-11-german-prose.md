# German prose support implementation plan

**Spec:** `.planning/specs/2026-12-11-german-prose-design.md` (the builder reads both)
**Approach:** A book gets an optional `proseLanguage` (BCP-47) next to `language: "en"`. One output-language system message is inserted at the end of `prepareWorkerMessages`, so every book-pipeline step that already passes through it is told the language; the chapter-length request and `style import` get the same line by hand, the six hard-coded "English" sentences name the book's language, `en_words` counts Unicode letters, and `book create --prose-lang <code>` sets it. English and Chinese books keep byte-identical prompts.

## For the operator

### Plan written (2026-12-11)

- **This plan builds:** after it, `inkos book create … --prose-lang de` makes a German book whose foundation, memos, chapters, summaries and state are asked for in German, and German words count correctly. One wave, 9 tasks; your 2-chapter run on your PC comes after, from the run sheet Task 9 writes.
- **Goal gate:** 5 parts. Three differ slightly from the spec's wording, all stricter or forced by today's code:
  - G-1 and G-5 check every model step (G-5: all four foundation stages), not just "the messages" or "the architect invocation".
  - G-2's English snapshot replaces the temporary project path with `<root>` if that path shows up in the messages (it changes every run). I checked G-1's prompts: they hold no such path, so G-1 compares raw bytes.
  - G-3's "It's a café." = 3 already holds today, so it is proven by a different planted break (dropping the apostrophe rule gives 4).
- **Deviations:**
  - The `inkos` skill's create example already passes `--genre <label> --platform other` (C-9 asks to add them). Task 9 only adds the "Writing in another language" paragraph. The goal still holds: the skill names `--prose-lang de` and both flags.
- **Assumptions checked:** 1 of 5 could be checked here and held: `write next` on the gate fake runs exactly 5 steps (memo, draft, settlement, review, validation), with identical system prompts across two runs. The other 4 need your real run and carry over.
- **Questions:** none.
- **Next:** start `harness:build` with this plan's path.

## Rulings

- 2026-12-11 17:04 UTC, operator (spec approval): upstream mergeability is a soft tie-breaker only; the real book is 16 chapters of ~950 words.

## Goal gate

Every gate test here uses the vitest form in `helpers/gate.ts` (core and cli copies): `gateTest` for an unmarked test, `markedGateTest` for a marked one (the marker), and one `gateAssertions(() => expect(observed).toEqual(expected))` zone per test. `DIRECTIVE_DE` in the tests is the literal string below, written out in the test file (not imported, so the tests can be written before the module exists):

`Output language: write all prose, names, titles, notes, summaries, findings and every other text you produce in German. Quote supplied text exactly as written; never translate a quotation. Keep supplied ids, codes, keys, subjects, predicates, tool names and field names exactly as given, and keep section headings, markers and delimiters that the requested output format specifies exactly as specified.`

### G-1 Every model step of a German chapter is told German

- Spec wording: "In `packages/cli/src/__tests__/claude-code.flow.test.ts`, set up a book as part 1 of the existing gate does, with `proseLanguage: "de"` in its `book.json`, then run `inkos write next <id>` with the same fake script as part 1 (it runs memo, draft, settlement, review and state validation). Then: the run produced chapter 1; the fake log has ≥ 4 invocations; every invocation's `--system-prompt` argv value contains the exact string from `outputLanguageDirective("German")`; no invocation's `--system-prompt` or stdin lines contain the word `English` (regex `\bEnglish\b`; today the only book-pipeline occurrences are the six C-5 sentences). Run the same flow on an English book without `proseLanguage`: every invocation's `--system-prompt` is byte-identical to the one recorded from the same run before the change."
- Runs through: built here: the `proseLanguage` field on `BookConfigSchema`; written by Task 2. Baseline fixture recorded by Task 1.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, new `describe("german prose goal gate, G-1")` with two projects from `setupGateProject(GATE_WRITE_SCRIPT, { proseLanguage: "de" })` and `setupGateProject(GATE_WRITE_SCRIPT)`, each running `write next gate`. Tests: `G-1: the German run writes chapter 1` (`{ exists: chapterFiles.some(f => /^0001_.*\.md$/.test(f)) }` equals `{ exists: true }`); `G-1: the German run makes at least 4 claude steps` (`{ atLeastFour: log.length >= 4 }` equals `{ atLeastFour: true }`); `G-1: every German step's system prompt holds the directive` (`{ steps: log.length >= 1, missing: log.filter(i => !(argValue(i.argv, "--system-prompt") ?? "").includes(DIRECTIVE_DE)).length }` equals `{ steps: true, missing: 0 }`); `G-1: no German step mentions English` (`{ steps: log.length >= 1, english: log.flatMap((i, n) => [argValue(i.argv, "--system-prompt") ?? "", ...i.stdinLines.map(l => JSON.stringify(l))].filter(t => /\bEnglish\b/.test(t)).map(() => n)) }` equals `{ steps: true, english: [] }`); `G-1: English prompts are unchanged` (`log.map(i => argValue(i.argv, "--system-prompt"))` of the English run equals the parsed fixture `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json`).
- Fails today with:
  - `G-1: the German run writes chapter 1`: holds today (written unmarked in Task 2)
  - `G-1: the German run makes at least 4 claude steps`: holds today (written unmarked in Task 2)
  - `G-1: every German step's system prompt holds the directive`: holds today (graduated in Task 2; was `expected { steps: true, missing: 5 } to deeply equal { steps: true, missing: +0 }`; violation: insert removed from prepareWorkerMessages)
  - `G-1: no German step mentions English`: holds today (graduated in Task 5; was `expected { steps: true, english: [ 4 ] } to deeply equal { steps: true, english: [] }`; violation: "Respond in English." restored at state-validator.ts:150)
  - `G-1: English prompts are unchanged`: holds today (written unmarked in Task 2; violation: directive inserted for every book fails it)
- Planted violation: remove the insert in `prepareWorkerMessages` (the directive test fails); restore "Respond in English." at `packages/core/src/agents/state-validator.ts:150` (the English test fails); insert the directive also for books without `proseLanguage` (the unchanged test fails).
- Differs from the spec wording: the directive and English checks also require at least one invocation, so an empty log cannot pass them; otherwise no.

### G-2 The foundation is asked for in German

- Spec wording: "Given a temp project holding `book.json` for a book `{ language: "en", proseLanguage: "de" }` and an agent context with that `projectRoot` and `bookId` (the directive comes from `book.json`, as on the real `book create` path where `book.json` is saved first, `packages/core/src/pipeline/runner.ts:362`), when the architect builds a foundation from a brief, then the messages it sends contain `outputLanguageDirective("German")` and the word `German` where today they say `English`, and contain no `in English`. For `{ language: "en" }` the messages are byte-identical to today's (snapshot taken before the change)."
- Runs through: exists today (`ArchitectAgent.generateFoundation`, the mocked `fetchWithProxy` route of `packages/core/src/__tests__/pi-stream.test.ts:478-512`).
- Test: `packages/core/src/__tests__/german-prose.gate.test.ts`. Setup: `vi.mock("../utils/proxy-fetch.js")` returning the four foundation submissions of `pi-stream.test.ts:478-500` through `fixtureToolCalls` (`./tool-call-fixtures.js`), recording every request body's `messages`; a temp root with `book.json` written raw (`JSON.stringify`) at `new StateManager(root).bookDir(id) + "/book.json"`; `new ArchitectAgent({ client, model, projectRoot: root, bookId: id }).generateFoundation(book, "A girl finds a lost key.")` with `book` cast `as BookConfig`. Tests: `G-2: every foundation request holds the directive` (`requests.map(r => r.messages.some(m => m.role === "system" && m.content.includes(DIRECTIVE_DE)))` equals `requests.map(() => true)`); `G-2: the foundation sentences name German` (`{ override: all.includes("All submitted foundation content, character names, place names, and prose must be in German."), user: all.includes("Write everything in German.") }` equals both true, `all` = every message content of every request joined with `\n`); `G-2: no foundation request says in English` (`{ inEnglish: all.includes("in English") }` equals `{ inEnglish: false }`); `G-2: English foundation requests are unchanged` (the English run's `requests.map(r => r.messages)`, temp root replaced by `<root>`, equals `packages/core/src/__tests__/fixtures/german-prose-architect-en-messages.json`).
- Fails today with:
  - `G-2: every foundation request holds the directive`: holds today (graduated in Task 2; was `expected [ false, false, false, false ] to deeply equal [ true, true, true, true ]`; violation: insert removed from prepareWorkerMessages)
  - `G-2: the foundation sentences name German`: holds today (graduated in Task 6; was `expected { override: false, user: false } to deeply equal { override: true, user: true }`; violation: architect.ts override sentence left English)
  - `G-2: no foundation request says in English`: holds today (graduated in Task 6; was `expected { inEnglish: true } to deeply equal { inEnglish: false }`; violation: architect.ts override sentence left English)
  - `G-2: English foundation requests are unchanged`: holds today
- Planted violation: leave `packages/core/src/agents/architect.ts:66` unchanged (the "in English" test fails); for the unchanged test, change "Write everything in English." to "Write everything in  English." (it fails).
- Differs from the spec wording: checks the directive in every request, not only somewhere in the messages; the English snapshot replaces the temp root with `<root>` if it occurs.

### G-3 German words count correctly

- Spec wording: "`countChapterLength("Das Mädchen öffnete die Tür, größer als gedacht.", "en_words")` returns 8 (returns 11 today). `countChapterLength("It's a café.", "en_words")` returns 3."
- Runs through: exists today (`countChapterLength` in `packages/core/src/utils/length-metrics.ts`).
- Test: `packages/core/src/__tests__/german-prose.gate.test.ts`: `G-3: a German sentence counts 8 words` (`{ count: countChapterLength("Das Mädchen öffnete die Tür, größer als gedacht.", "en_words") }` equals `{ count: 8 }`); `G-3: It's a café counts 3 words` (same form, `{ count: 3 }`).
- Fails today with:
  - `G-3: a German sentence counts 8 words`: holds today (graduated in Task 4; was `expected { count: 11 } to deeply equal { count: 8 }`; violation: `[A-Za-z0-9]` class restored)
  - `G-3: It's a café counts 3 words`: holds today
- Planted violation: restore the `[A-Za-z0-9]` class (the German test returns 11); drop the `(?:['’]W+)?` group (the café test returns 4).
- Differs from the spec wording: the café test holds today, so its planted violation is the dropped apostrophe group, not the restored class.

### G-4 Any language code, bad codes refused

- Spec wording: "`proseLanguageName("de")` = `"German"`, `proseLanguageName("fr")` = `"French"`, `proseLanguageName("xx-nonsense!")` = `undefined`; `inkos book create --title X --prose-lang "xx-nonsense!"`, `--prose-lang zh` and `--prose-lang ko` each exit non-zero before any fake invocation and create no book directory."
- Runs through: built here: `proseLanguageName` (Task 2), the `--prose-lang` flag (Task 8).
- Test: core part in `packages/core/src/__tests__/german-prose.gate.test.ts`: `G-4: de is German`, `G-4: fr is French`, `G-4: a nonsense code has no name` (`{ name: proseLanguageName(code) }` equals `{ name: "German" }` / `{ name: "French" }` / `{ name: undefined }`). CLI part in `packages/cli/src/__tests__/claude-code.flow.test.ts`: `G-4: book create refuses xx-nonsense!`, `G-4: book create refuses zh`, `G-4: book create refuses ko`, each `{ nonZero: exitedNonZero(code), invocations: readFakeLog(logPath).length - before, bookDir: existsSync(join(root, "works", "x")) }` equals `{ nonZero: true, invocations: 0, bookDir: false }`.
- Fails today with:
  - `G-4: de is German`: holds today (graduated in Task 2; was red on the stub returning undefined)
  - `G-4: fr is French`: holds today (graduated in Task 2; was red on the stub returning undefined)
  - `G-4: a nonsense code has no name`: holds today (written in Task 2, XPASS on the stub; violation: catch returns the raw code gives `{ name: 'xx-nonsense!' }`)
  - `G-4: book create refuses xx-nonsense!`: holds today (written unmarked in Task 8; violation: validation skipped gives `bookDir: true`)
  - `G-4: book create refuses zh`: holds today (written unmarked in Task 8; violation: validation skipped gives `invocations: 1, bookDir: true`)
  - `G-4: book create refuses ko`: holds today (written unmarked in Task 8; violation: validation skipped gives `invocations: 1, bookDir: true`)
- Planted violation: return the raw code when DisplayNames has no name (the nonsense test fails); skip the CLI validation (the three CLI tests fail: the fake is invoked and `works/x` is created).
- Differs from the spec wording: no.

### G-5 `book create --prose-lang de` asks the architect in German

- Spec wording: "In the same flow test file, `inkos book create --title Test --genre children --platform other --prose-lang de --brief <file>` with a fake script that submits a foundation. Then: `book.json` holds `"proseLanguage": "de"` and `"language": "en"`; the architect invocation's `--system-prompt` contains `outputLanguageDirective("German")` and no `\bEnglish\b`."
- Runs through: built here: the `--prose-lang` flag; written by Task 8.
- Test: `packages/cli/src/__tests__/claude-code.flow.test.ts`, `describe("german prose goal gate, G-5")`, fake script `GATE_CREATE_SCRIPT` (Task 8). `foundation` = invocations whose `firstTool` starts with `submit_foundation_`. Tests: `G-5: book.json is German on an English base` (`{ proseLanguage: saved.proseLanguage, language: saved.language }` equals `{ proseLanguage: "de", language: "en" }`, `saved` = parsed `works/test/source/book.json`); `G-5: the architect is told German` (`{ stages: foundation.length >= 1, missing: foundation.filter(i => !sys(i).includes(DIRECTIVE_DE)).length }` equals `{ stages: true, missing: 0 }`); `G-5: the architect is not told English` (`{ stages: foundation.length >= 1, english: foundation.filter(i => /\bEnglish\b/.test(sys(i))).length }` equals `{ stages: true, english: 0 }`). `sys(i)` = `argValue(i.argv, "--system-prompt") ?? ""`.
- Fails today with:
  - `G-5: book.json is German on an English base`: holds today (graduated in Task 8; was `{ proseLanguage: undefined, language: undefined }` vs `{ proseLanguage: "de", language: "en" }`; violation: proseLanguage dropped from createBookFoundationTool's book)
  - `G-5: the architect is told German`: holds today (graduated in Task 8; was `stages: false`; violation: as above)
  - `G-5: the architect is not told English`: holds today (graduated in Task 8; was `stages: false`; violation: as above)
- Planted violation: drop `proseLanguage` from `createBookFoundationTool`'s `BookConfig` (the `book.json` test fails).
- Differs from the spec wording: checks all four foundation stages, not one architect invocation, and requires at least one.

## Global constraints

- Tests use the fake `claude` (`packages/core/src/__tests__/fixtures/fake-claude.mjs`, harness `packages/cli/src/__tests__/helpers/fake-claude.ts`); no real `claude`, no OAuth login, no network.
- `pnpm check` (scripts/check.mjs) must stay green at the end of every task; run it at the end of Task 9 in full. It strips proxy variables itself; run single test files with the proxy variables unset (`env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy …`).
- CLI flow tests run the built CLI (`packages/cli/dist/index.js`): run `pnpm build` before them.
- Books without `proseLanguage` (English and Chinese) get byte-identical prompts.
- `BookConfigSchema` stays `.strict()`; the new field is `z.string().min(2).max(35).optional()`, no `refine`.
- Mergeability with upstream Narcooo/inkos is a soft tie-breaker: additive optional fields, small edits in shared files.
- Publishing features (forecasts, Studio artifact review, image review, epub/export) are not designed for or tested.
- Swallowed errors carry a comment (`CONTRIBUTING.md:59`); commits use `<type>: <description>` (`CONTRIBUTING.md:34`).

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| `write next` with the part 1 fake script runs memo, draft, settlement, review and state validation | G-1 sees fewer than 5 invocations | extend the fake script until all five steps run; no weakening of G-1 |
| Model output is submitted through structured tools, so no engine parser depends on headings the model writes | the operator's run leaves a foundation or state file empty | stop: report which parser and step |
| No deterministic check on the `en` branch rejects German prose | the operator's run fails review on a chapter that reads correctly | stop: report the check |
| The model writes German when told so in one system line among English prompts | the operator's run shows English text in a model-written file | stop: report the step; the next spec adds per-step wording |
| Loading `book.json` once per call is cheap | the full check slows by more than 10% | cache per `(projectRoot, bookId)` for the process; no behaviour change |

Row 1 checked 2026-12-11 on commit 3ef652e: `write next gate` made 5 invocations (memo, draft, settlement, review, validation); two runs gave identical system prompts with no temp path in them; "English" appeared only in the validation step's "Respond in English.".

## Review focus

- On the context-window path (`client._piModel.contextWindow` set, which the claude-code client sets) the directive is inserted after compilation, so the compiler can neither drop nor reorder it. Test in Task 2 (`prepareWorkerMessages` with a window).
- A `bookId` whose `book.json` is missing (a short-fiction work) gets no directive and no error. Test in Task 2.
- A Chinese book (`language: "zh"`, no `proseLanguage`) gets the same messages as before. Test in Task 2.
- `--prose-lang DE` and `--prose-lang de-AT` save the canonical code (`de`, `de-AT`). Test in Task 8.
- `book update --lang zh` on a German book is refused and `book.json` is unchanged. Test in Task 8.

## Tasks

### Task 1: Goal gate

**Depends on:** none
**Rests on:** row 1 (5 invocations)
**Covers:** G-2, G-3; baseline for G-1
**Files:** create `packages/core/src/__tests__/german-prose.gate.test.ts`, create `packages/core/src/__tests__/fixtures/german-prose-architect-en-messages.json`, create `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json`

**Interfaces:**
- Consumes: `ArchitectAgent` (`packages/core/src/agents/architect.ts`), `countChapterLength` (`packages/core/src/utils/length-metrics.ts`), `fixtureToolCalls` (`packages/core/src/__tests__/tool-call-fixtures.ts`), `StateManager.bookDir`, `gateTest`/`markedGateTest`/`gateAssertions` (`packages/core/src/__tests__/helpers/gate.ts`), `setupGateProject`, `GATE_WRITE_SCRIPT`, `readFakeLog`, `argValue` (cli flow test and helper).
- Produces: `DIRECTIVE_DE` constant in `german-prose.gate.test.ts` (the literal under "Goal gate"); the two fixtures.

- [x] Record the G-1 baseline on the code as it is: a throwaway, uncommitted test that runs `setupGateProject(GATE_WRITE_SCRIPT)` + `write next gate` and writes `log.map(i => argValue(i.argv, "--system-prompt"))` as JSON to `packages/cli/src/__tests__/fixtures/german-prose-en-system-prompts.json`. Run it twice; the two outputs must be identical (5 strings). Delete the throwaway test.
- [x] Write the G-2 setup and its English run first, and record `requests.map(r => r.messages)` (temp root replaced by `<root>` wherever it occurs) to `packages/core/src/__tests__/fixtures/german-prose-architect-en-messages.json`; run twice, the outputs must be identical. The English `book.json` is the German one without `proseLanguage`.
- [x] Spec: "then the messages it sends contain `outputLanguageDirective("German")` and the word `German` where today they say `English`, and contain no `in English`. For `{ language: "en" }` the messages are byte-identical to today's (snapshot taken before the change)." Write the four G-2 gate tests as under "Goal gate"; the first three are `markedGateTest`, the unchanged test is `gateTest`.
- [x] Spec: "`countChapterLength("Das Mädchen öffnete die Tür, größer als gedacht.", "en_words")` returns 8 (returns 11 today). `countChapterLength("It's a café.", "en_words")` returns 3." Write `G-3: a German sentence counts 8 words` as `markedGateTest` and `G-3: It's a café counts 3 words` as `gateTest`.
- [x] Run `env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/german-prose.gate.test.ts`; expect PASS, the marked tests red inside their zones. Record each marked test's failing line under "Fails today with" (G-3 German: `count: 11`).
- [x] Verify the unmarked tests: change "Write everything in English." to "Write everything in  English." in `architect.ts:69`, the unchanged G-2 test fails; drop `(?:'[A-Za-z0-9]+)?` from `length-metrics.ts`, the café test fails (4). Revert both.
- [x] Commit `test: german prose goal gate G-2, G-3 and baselines`.

### Task 2: Build step 1: prose language field, module and the insert

**Depends on:** Task 1
**Rests on:** row 1, row 5
**Covers:** D-1, D-2, D-3, D-4, C-1 (schemas), C-2, C-3, G-1, G-4 (core part)
**Files:** modify `packages/core/src/models/book.ts:22-37`, modify `packages/core/src/interaction/action-envelope.ts:35-44`, create `packages/core/src/utils/prose-language.ts`, modify `packages/core/src/index.ts` (exports), modify `packages/core/src/agents/base.ts:186-278`, modify `packages/cli/src/__tests__/claude-code.flow.test.ts`, test `packages/core/src/__tests__/german-prose.gate.test.ts`, test `packages/core/src/__tests__/prose-language.test.ts`

**Interfaces:**
- Consumes: `StateManager.loadBookConfig(bookId): Promise<BookConfig>` (`packages/core/src/state/manager.ts:376`), `prepareWorkerMessages` (`packages/core/src/agents/base.ts:186`).
- Produces:
  - `BookConfig.proseLanguage?: string`; `CreateBookActionPayloadSchema` field `proseLanguage?: string` (same zod type).
  - In `packages/core/src/utils/prose-language.ts`: `proseLanguageScriptSupported(code: string): boolean` (assumes a valid code; callers check `proseLanguageName` first); `proseLanguageName(code: string): string | undefined`; `outputLanguageDirective(name: string): string`; `targetLanguageName(book: Pick<BookConfig, "language" | "proseLanguage">): string`.
  - In `packages/core/src/agents/base.ts`: `loadProseLanguageName(context: { readonly projectRoot?: string; readonly bookId?: string }): Promise<string | undefined>`; `proseLanguageSystemMessages(context: { readonly projectRoot?: string; readonly bookId?: string }): Promise<LLMMessage[]>`.
  - All six exported from `@actalk/inkos-core`.
  - In the cli flow test: `setupGateProject(script?: FakeScriptEntry[], book?: { proseLanguage?: string }): Promise<GateProject>` and `setupGateBook(root: string, book?: { proseLanguage?: string })`, the field spread into the saved `BookConfig`; `DIRECTIVE_DE` constant.

- [x] Add `proseLanguage: z.string().min(2).max(35).optional()` to `BookConfigSchema` after `language`, and the same to `CreateBookActionPayloadSchema` after `language`. No `refine`.
- [x] Spec G-1 (quoted under "Goal gate", whole sentence). Write the five G-1 gate tests in the cli flow test as under "Goal gate". `G-1: the German run writes chapter 1`, `… at least 4 claude steps` and `English prompts are unchanged` are `gateTest` (they hold once the field exists); `every German step's system prompt holds the directive` and `no German step mentions English` are `markedGateTest`.
- [x] Run `pnpm build && env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy pnpm --filter @actalk/inkos exec vitest run src/__tests__/claude-code.flow.test.ts -t "G-1"`; expect PASS with both marked tests red inside their zones; record their lines.
- [x] Spec G-4: "`proseLanguageName("de")` = `"German"`, `proseLanguageName("fr")` = `"French"`, `proseLanguageName("xx-nonsense!")` = `undefined`". Create `prose-language.ts` with the four signatures as stubs (`proseLanguageName` returns `undefined`, `outputLanguageDirective` returns `""`, `proseLanguageScriptSupported` returns `true`, `targetLanguageName` returns `"English"`); write the three G-4 core gate tests in `german-prose.gate.test.ts` as `markedGateTest`; run the core gate file; de and fr red inside their zones, the nonsense test XPASSes, so make it `gateTest` now.
- [x] Implement the four functions exactly as spec C-2 says (script list `Hani`, `Hans`, `Hant`, `Jpan`, `Kore`, `Hang`, `Thai`, `Laoo`, `Mymr`, `Khmr`, `Tibt`; `Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(Intl.getCanonicalLocales(code)[0])` with a commented `catch` of `RangeError` returning `undefined`; the directive text as under "Goal gate" with `${name}`; `targetLanguageName` throws `Error("Unknown prose language code <code> in book.json")`). Graduate de and fr (remove the marker only). Planted violation for nonsense: return the raw code; the test fails; revert.
- [x] Write `prose-language.test.ts`: `outputLanguageDirective("German") === DIRECTIVE_DE`; `proseLanguageScriptSupported` true for `de`, `fr`, `ru`, false for `zh`, `zh-TW`, `ja`, `ko`, `th`; `targetLanguageName({language:"en"})` = `"English"`, `({language:"zh"})` = `"Chinese"`, `({language:"en",proseLanguage:"de"})` = `"German"`, `({language:"en",proseLanguage:"xx"})` throws `Unknown prose language code xx in book.json`; `loadProseLanguageName` on a temp root: no `bookId` → `undefined`; missing `book.json` → `undefined`; `de` book → `"German"`; `{language:"zh",proseLanguage:"de"}` throws `prose language needs an English-based book`; `BookConfigSchema.strip().parse` of a German `book.json` keeps `proseLanguage`.
- [x] Write in `prose-language.test.ts` the `prepareWorkerMessages` tests, with a stub client `{ defaults: { maxTokens: 1024 } }` (no `_piModel`) and with `_piModel: { contextWindow: 200_000 }`, `professionalGuidance: false`: for a `de` book, input `[system A, system B, user U]` returns the directive as a separate system message directly after B and before U, on both paths; input `[user U]` returns the directive first; for a `zh` book and for a missing `book.json` the result equals the result with no `bookId`; on the window path the `current-work` fragment holds `"proseLanguage":"de"` right after `"language":"en"` and, for an English book, no `proseLanguage` key.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/prose-language.test.ts`; expect FAIL (functions missing in `base.ts`).
- [x] Implement in `base.ts`: `loadProseLanguageName` (as spec C-2: `StateManager.loadBookConfig`, ENOENT → `undefined` with a comment, other errors propagate, the two throws); `proseLanguageSystemMessages` (`[{ role: "system", content: outputLanguageDirective(name) }]` or `[]`); in `prepareWorkerMessages`, load once at the start, put `proseLanguage: <code>` after `language` in the `current-work` JSON only when set, and as the last step on both return paths insert the messages after the last system message preceding the first non-system message (at index 0 when the first message is not a system message). An internal helper returning `{ code, name } | undefined` may serve both; no new parameter.
- [x] Run `prose-language.test.ts`; expect PASS. Rebuild and run the G-1 tests: the directive test XPASSes, so graduate it (remove the marker only); `no German step mentions English` stays red inside its zone (the validator's "Respond in English."). Run the core gate file: `G-2: every foundation request holds the directive` XPASSes; graduate it.
- [x] Planted violations: remove the insert, the G-1 directive test fails; insert also without `proseLanguage`, `G-1: English prompts are unchanged` fails. Revert.
- [x] Run `pnpm typecheck` and `pnpm --filter @actalk/inkos-core test`; expect PASS.
- [x] Commit (split per CONTRIBUTING: field + module, base.ts insert, tests).

### Task 3: Chapter-length request gets the directive (Build step 1, second case)

**Depends on:** Task 2
**Rests on:** none
**Covers:** C-4 (chapter-length request)
**Files:** modify `packages/core/src/agents/chapter-length-request.ts:11-14`, test `packages/core/src/__tests__/chapter-length-request.flow.test.ts`

**Interfaces:**
- Consumes: `proseLanguageSystemMessages(context)` (Task 2), `resolveChapterLengthRequest(ctx, input)` (exists).

- [x] Write the failing test `the chapter-length request tells a German book its language` in `chapter-length-request.flow.test.ts`, using the local HTTP server and `createLLMClient` setup of the existing test: temp root, `new StateManager(root).saveBookConfig("de-book", { …, language: "en", proseLanguage: "de" })`, `ctx = { client, model: "fixture", projectRoot: root, bookId: "de-book" }`. Assert `requests[0].messages.filter(m => m.role === "system").map(m => m.content)` contains `outputLanguageDirective("German")` and that the first system message is still the length instruction; for an English book, the request's messages equal those without `bookId`.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/chapter-length-request.flow.test.ts`; expect FAIL with the directive missing from the system contents (`toContain` fails).
- [x] Insert `...await proseLanguageSystemMessages(ctx)` directly after the existing system message in the messages passed to `runWorkerAgentTool`.
- [x] Run the same command; expect PASS. Commit `feat: chapter-length request follows the prose language`.

### Task 4: Unicode word counting

**Depends on:** Task 1
**Rests on:** none
**Covers:** C-7, G-3
**Files:** modify `packages/core/src/utils/length-metrics.ts:24-26`, test `packages/core/src/__tests__/length-metrics.test.ts`

**Interfaces:**
- Consumes: `countChapterLength(content, countingMode)` (exists; signature unchanged).

- [x] Write the failing test `counts words with non-ASCII letters and curly apostrophes` in `length-metrics.test.ts`: `en_words` counts `"It's a café."` 3, `"他走了。"` 0, `"Привет мир"` 2, `"rock'n'roll"` 2, `"naïve"` 1, `"It’s"` 1, `"He looked at the sky."` 5; `zh_chars` of `"他抬头看天。"` still 6.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/length-metrics.test.ts src/__tests__/german-prose.gate.test.ts`; expect FAIL with `expected 2 to be 1` (`naïve`), and G-3 German still red inside its zone.
- [x] Replace the `en_words` pattern with spec C-7's: `W = (?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{M}\p{N}])` matched as `W+(?:['’]W+)?`, flags `gu`.
- [x] Run the same command; expect PASS except `G-3: a German sentence counts 8 words` XPASS: graduate it (remove the marker only). Planted violation: restore `[A-Za-z0-9]`; the German test fails (11); revert.
- [x] Run `pnpm --filter @actalk/inkos-core test`; an English test whose expected count changes only because of a non-ASCII letter or a curly apostrophe gets its new value with a comment naming C-7; any other change is a block. Commit `fix: count words with non-ASCII letters (C-7)`.

### Task 5: State validator names the book's language

**Depends on:** Task 2
**Rests on:** row 1
**Covers:** C-5 (state validator), G-1 (English claim)
**Files:** modify `packages/core/src/agents/state-validator.ts:58-60,150`, test `packages/core/src/__tests__/prose-language.test.ts`

**Interfaces:**
- Consumes: `loadProseLanguageName(this.ctx)` (Task 2).

- [x] Write the failing test `the state validator answers in the book's language` in `prose-language.test.ts`: a `StateValidatorAgent` on a client from the local HTTP server and `createLLMClient` pattern of `chapter-length-request.flow.test.ts` (it records each request's messages and answers `submit_state_validation`), for a `de` book (ctx with `projectRoot` and `bookId`), `validate(...)` with `language: "en"` on both paths (with and without `authorityContext.projection`): the system message holds `Respond in German.` and no `Respond in English.`; for an English book it holds `Respond in English.`. Use the call shapes of an existing `StateValidatorAgent` test (search `__tests__` for `new StateValidatorAgent`).
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/prose-language.test.ts -t "state validator"`; expect FAIL with `Respond in German.` not found.
- [x] On both `en` branches use `Respond in ${(await loadProseLanguageName(this.ctx)) ?? "English"}.`; the `zh` branch, the `language` parameter and every caller stay as they are.
- [x] Run it; expect PASS. Rebuild and run the cli G-1 tests: `G-1: no German step mentions English` XPASSes; graduate it (remove the marker only). Planted violation: restore "Respond in English." at line 150; it fails; revert. Commit `feat: state validator follows the prose language`.

### Task 6: Architect names the book's language

**Depends on:** Task 2
**Rests on:** none
**Covers:** C-5 (architect), G-2
**Files:** modify `packages/core/src/agents/architect.ts:66,69,217,221`, test `packages/core/src/__tests__/german-prose.gate.test.ts`

**Interfaces:**
- Consumes: `targetLanguageName(book)` (Task 2).

- [x] Write the failing test `the import foundation names the book's language` as a plain `it` in `german-prose.gate.test.ts` (it has the G-2 fetch mock): the architect's import path (the method holding lines 205-230) on a `de` book: the system prompt ends with `ALL output MUST be written in German.` and the user message holds `Write everything in German.`.
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/german-prose.gate.test.ts`; expect FAIL with `ALL output MUST be written in German.` not found, the two remaining G-2 marked tests red inside their zones.
- [x] Replace `English` with `${targetLanguageName(book)}` in the four sentences; nothing else in those strings changes.
- [x] Run the same file; expect PASS with `G-2: the foundation sentences name German` and `G-2: no foundation request says in English` XPASS: graduate both (remove the marker only); `G-2: English foundation requests are unchanged` still passes. Planted violation: leave line 66 unchanged; the "in English" test fails; revert. Commit `feat: architect follows the prose language`.

### Task 7: Style import in the prose language

**Depends on:** Task 2
**Rests on:** none
**Covers:** C-4 (style import), C-11
**Files:** modify `packages/core/src/agents/style-guide.ts:7-35`, modify `packages/core/src/pipeline/runner.ts:1648-1663`, test `packages/core/src/__tests__/prose-language.test.ts`

**Interfaces:**
- Consumes: `proseLanguageName`, `outputLanguageDirective` (Task 2); `compileStyleGuide(input)`, `PipelineRunner.generateStyleGuide(bookId, referenceText, sourceName?)` (exist).
- Produces: `compileStyleGuide` input field `readonly proseLanguage?: string`.

- [x] Write the failing tests in `prose-language.test.ts`, with a client from the local HTTP server pattern of `chapter-length-request.flow.test.ts` that records messages and answers with Markdown text: `compileStyleGuide({ …, language: "en", proseLanguage: "de" })` sends `outputLanguageDirective("German")` as the first message (role `system`); without `proseLanguage` the messages equal today's (compare with a call on the code before the change, recorded in the test as the call without the field); `proseLanguage: "xx"` throws `Unknown prose language code xx in book.json`; `PipelineRunner.generateStyleGuide` on a temp project with a `de` book sends the directive (construct the runner as an existing core test does; search `new PipelineRunner(`).
- [x] Run `env -u … pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/prose-language.test.ts -t "style"`; expect FAIL with the directive missing from the first message.
- [x] Add `proseLanguage` to the input; when set, prepend `{ role: "system", content: outputLanguageDirective(name) }` to the messages given to `prepareWorkerMessages`, `name` from `proseLanguageName`, throwing the error above when `undefined`. Above the field, a one-line comment: every caller passes the book's `proseLanguage` (spec C-11). In `generateStyleGuide`, pass `proseLanguage: book.proseLanguage`. Studio's direct call stays as is.
- [x] Run it; expect PASS. Commit `feat: style import follows the prose language`.

### Task 8: CLI `--prose-lang` on book create, guard on book update

**Depends on:** Task 2
**Rests on:** none
**Covers:** C-1 (tool params), C-6, D-4, D-7, G-4 (CLI part), G-5
**Files:** create `packages/cli/src/prose-language-option.ts`, modify `packages/cli/src/commands/book.ts:33-198`, modify `packages/core/src/harness/tools/longform-production.ts:23-34,136-152`, test `packages/cli/src/__tests__/prose-language-option.test.ts`, test `packages/cli/src/__tests__/claude-code.flow.test.ts`

**Interfaces:**
- Consumes: `proseLanguageName`, `proseLanguageScriptSupported` (Task 2); `setupGateProject`, `exitedNonZero`, `readFakeLog`, `firstTool`, `DIRECTIVE_DE` (cli flow test).
- Produces: `validateProseLanguageOption(code: string, lang?: string): { code: string; name: string }` in `packages/cli/src/prose-language-option.ts`, throwing `Error` with the messages below; `BookCreateParams.proseLanguage` (`Type.Optional(Type.String({ minLength: 2, maxLength: 35 }))`); `GATE_CREATE_SCRIPT: FakeScriptEntry[]` in the flow test.

- [x] Write `GATE_CREATE_SCRIPT`: one entry per tool `submit_foundation_outline`, `submit_foundation_details`, `submit_foundation_cast_index`, `submit_foundation_cast_documents`, with the args of `packages/core/src/__tests__/pi-stream.test.ts:493-496` (outline with both volumes, `targetChapters` 3 passed as `--target-chapters 3`), each a single tool call.
- [x] Spec G-5 (quoted under "Goal gate"). Write the G-5 describe and its three tests as `markedGateTest`: `inkos book create --title Test --genre children --platform other --prose-lang de --target-chapters 3 --chapter-words 950 --brief brief.md`; the exit code is not asserted. Rebuild; run `-t "G-5"`; expect PASS with all three red inside their zones (today the option is unknown: no `book.json` and no invocation, so `stages` is false). Reading a missing `book.json` gives `saved = {}`, not an error. Record the lines.
- [x] Spec G-4: "`inkos book create --title X --prose-lang "xx-nonsense!"`, `--prose-lang zh` and `--prose-lang ko` each exit non-zero before any fake invocation and create no book directory." Write the three CLI G-4 tests as `gateTest` (they hold today because the option is unknown).
- [x] Write `prose-language-option.test.ts`: `validateProseLanguageOption("de")` = `{ code: "de", name: "German" }`; `("DE")` → code `de`; `("de-AT")` → code `de-AT`; `("xx-nonsense!")` throws `Unknown language code "xx-nonsense!" for --prose-lang.`; `("zh")` throws a message containing `use --lang zh for Chinese`; `("ko")` throws `--prose-lang ko (Korean) is not supported: word counts need a language written with spaces between words.`; `("de", "zh")` throws `--prose-lang cannot be combined with --lang zh.`. Run; expect FAIL (module missing).
- [x] Implement `validateProseLanguageOption` (code = `Intl.getCanonicalLocales(code)[0]` after the name check; the `zh` hint for codes whose canonical form is `zh` or starts with `zh-`).
- [x] In `book create`: option `--prose-lang <code>` ("Write prose, story bible and state in this language (BCP-47, e.g. de); prompts stay English"); validate first in the action, before `findProjectRoot` and any file access; when set, `language: "en"` and `proseLanguage: <code>` on `book`, in `actionPayload.createBook` and in `parameters`. In `createBookFoundationTool`, add `BookCreateParams.proseLanguage` and spread `proseLanguage: payload?.proseLanguage ?? params.proseLanguage ?? existing?.proseLanguage` into `book` only when defined.
- [x] In `book update`: `--lang zh` on a book with `proseLanguage` exits non-zero with `this book's prose language is German; create a new book instead` (name from `proseLanguageName`) and leaves `book.json` unchanged; no flags prints `  Prose language: German (de)` after the Genre line when set. Write the two tests in the flow test first (on `setupGateProject(undefined, { proseLanguage: "de" })`, `book update gate --lang zh` and `book update gate`), see them fail, then implement.
- [x] Rebuild; run `prose-language-option.test.ts` and the flow test with `-t "G-4|G-5|book update"`; expect PASS with the three G-5 tests XPASS: graduate them (remove the marker only). Planted violations: skip the validation, the three CLI G-4 tests fail; drop `proseLanguage` from the tool's `book`, the `book.json` test fails. Revert.
- [x] Commit `feat: book create --prose-lang`.

### Task 9: Skill paragraph, run sheet and full check

**Depends on:** Tasks 3-8
**Rests on:** rows 2-4 (the run sheet shows them)
**Covers:** C-8, C-9, C-10, D-5, D-6, D-8
**Files:** modify `packages/cli/assets/skills/inkos/SKILL.md`, modify `.claude/skills/inkos/SKILL.md`, create `.planning/plans/2026-12-11-german-prose-manual-run.md`

**Interfaces:**
- Consumes: the CLI flag of Task 8.

- [x] Add to both skill copies (kept identical) a short "Writing in another language" section: pass `--prose-lang de` to `book create`, together with the existing `--genre`/`--platform other`; choose `--chapter-words` and `--target-chapters` (create defaults 3000 and 200); the language is set at create only; German costs more tokens per word; engine-written headings stay English.
- [x] Write the run sheet (C-10): replace the project's skill copy with the new one; the create command of the spec's "After the build" with the operator's book spec as `--brief`, `--chapter-words 950 --target-chapters 16`; `inkos write next` twice; checks: story bible, character files, chapter memos, both chapters, summaries and state are German; review passed; which lines are engine-written English (C-8); then the three open risks (directive adherence, headings kept, review of German prose), each tied to the step that shows it, and assumption rows 2-4 with what to report. State that forecasts, Studio artifacts and epub are out of scope (D-6, D-8).
- [x] Verify: `cmp packages/cli/assets/skills/inkos/SKILL.md .claude/skills/inkos/SKILL.md` exits 0; `pnpm check` exits 0 (record the duration against row 5: more than 10% over the last full run is that row's fallback); `grep -rn "markedGateTest" packages/*/src/__tests__/german-prose.gate.test.ts packages/cli/src/__tests__/claude-code.flow.test.ts | grep -i "G-[1-5]"` prints nothing.
- [x] Commit `docs: german prose skill paragraph and run sheet`.

## Later waves

None: one wave.

## Blocks

- The harness gate check (`check_gate.py`, pytest plugin) cannot run: this project's tests run on vitest. The gate was judged from the vitest logs instead (see Result).
<!-- harness-check: plan ok f840286e spec a1a374f9 2026-12-11 -->

## Result

```
Result: done
Goal gate: green (G-1..G-5, 21 gate tests, no marker left); planted violation: fails as expected (every part red with GateRed, judged by the vitest logs, then removed)
Checks: pnpm check: passed (6m42s at 50e8fa1; baseline 6m18s, +6%, under row 5's 10%)
Fallbacks fired: none (row 1 held: 5 invocations)
Blocks: harness gate check cannot run (vitest, not pytest)
Deviations from the plan: Task 1/2 gate setup: G-2 book.json dates changed to ISO datetimes (setup repair; prepareWorkerMessages now parses book.json); prepareWorkerMessages current-work test uses default professionalGuidance (the work fragment exists only with guidance on); chapter-length directive computed before the sync callback (no inline await possible); no separate checkpoint review (the full review stood in); tasks-per-session limit of 8 exceeded by one to finish the single wave; the G-4 CLI planted violation now also needs the create_book tool check skipped (fix 50e8fa1 adds a second guard); run sheet book.json path corrected to works\<id>\source\book.json.
Review: ready, 1 cycle + re-review of fix 50e8fa1 (ready), rejected findings: none
Known gaps:
- packages/core/src/harness/tools/longform-production.ts:137: special ISO codes DisplayNames names (e.g. zxx, "No linguistic content") are accepted; unlikely, cheap, dropped.
- packages/core/src/agents/base.ts:196: a book.json that fails BookConfigSchema now stops every model step for that book (spec C-2: other errors propagate); CLI paths already parse it strictly first.
- Mechanism (observable): --prose-lang zh refusal reads "--prose-lang zh (Chinese) is not supported: use --lang zh for Chinese."
Needs the operator: the real 2-chapter run from .planning/plans/2026-12-11-german-prose-manual-run.md
```
