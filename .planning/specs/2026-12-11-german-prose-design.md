# German prose support — design

## Goal (verbatim)

Original request (Operator, 2026-12-11 16:27 UTC):

> check how much effort it would be to expand IncOS to be able to write in German as well. My assumption is that it shouldn't be too difficult, because even with the prompts being English, if the writer is explicitly told to write in German, we shouldn't have to translate all prompts.

Answer to "should the story bible and state files be in German too?" (Operator, 2026-12-11 16:31 UTC):

> Yes, all the internal saving files should also be in German then, like Story Bible, the characterizations probably as well, the summaries might also make sense. As for the EPUB, as of now, that's pretty much irrelevant. I only wanted to be able to write a short novel for my kids, and as they can't read yet, it's basically for me to read, so just markdown files are completely okay for that.

Answer to "which kind of book: 1 the normal book pipeline, 2 the short-fiction chain?" (Operator, 2026-12-11 16:33 UTC):

> 1

Asked: "Q1 - accept any language code, test only German? Q2 - will you do one real chapter on your machine?" plus the listed calls (Operator, 2026-12-11 16:37 UTC):

> Sounds good. And Q1, yes, it's basically free, so go for it. And Q2, yes, I will. I'll write at least one chapter, maybe if the book reads well. I'll even continue it for my kids.

## After the build

- The operator runs `inkos book create --title … --prose-lang de --chapter-words 800 --target-chapters 10 --brief brief.md` and then `inkos write next`. The foundation (story bible, characters, outline), the chapter memos, the chapters, the chapter summaries and the runtime state are written in German. The operator reads the chapters as markdown under the book's chapter folder.
- Any other language code works the same way (`--prose-lang fr`), untested.
- `inkos book update <id> --prose-lang de` sets it on an existing English-based book; chapters already written stay as they are.
- English and Chinese books behave exactly as today.
- **Stays impossible:** German in the short-fiction chain (`inkos short …`), in Studio's forms, in epub metadata, and in section headings the engine itself renders (for example `## Characters`). Translating an existing book is still `translate`, unchanged.

## Non-goals

- No third value in the `language` enum (`"zh" | "en"`); no change to the ~300 `=== "en"` / `"zh"` branches in `packages/`.
- No translated prompts and no German copies of the craft skills.
- Short fiction, script/storyboard, interactive film, play, Studio UI, epub/export language tags: untouched.
- No kids'-book profile or genre; tone comes from the brief.
- **Failure even if every check passes:** a German book where any stored model-written file (foundation, memo, chapter, summary, state) comes out in English because a step was not told the language; or the reviewer/state-validator rejecting correct German chapters because a quote was translated; or an English book's prompts changing.

## Constraints

- Keep the fork mergeable with upstream Narcooo/inkos: additive, optional field; small edits in shared files.
- Tests use the fake `claude` (`packages/core/src/__tests__/fixtures/fake-claude.mjs`, harness `packages/cli/src/__tests__/helpers/fake-claude.ts`); the operator's OAuth login never goes into cloud sessions; the real run is the operator's.
- `pnpm check` (scripts/check.mjs) must stay green.
- `BookConfigSchema` is `.strict()` (`packages/core/src/models/book.ts:22`): the new field must be declared there or every `book.json` holding it fails to parse.

## Approaches

- **A. One central output-language line (picked by the operator, 16:35 UTC).** Every `write next`/`revise`/`book create` step except the chapter-length request already passes through `prepareWorkerMessages` (`packages/core/src/agents/base.ts:188`; BaseAgent `chat`/`submitStructured` call it at `packages/core/src/agents/base.ts:86`); add the line there for books with a prose language, swap the six hard-coded "in English" sentences for the book's language, make word counting Unicode-aware. ~8 files.
- B. Edit each agent's prompt. Precise per step, 20+ edits, easy to miss one (silent English).
- C. Write English, translate at the end with the translation module. Cheapest in tokens, no engine change; stiff prose, lost wordplay and names, no German to review while writing. Rejected.

## Design

Ids: `D-n` are the operator's decisions, `C-n` are my calls.

- **D-1 Scope: the normal book pipeline.** `book create` / `write next` / `auto` / `revise` and their steps (architect, planner, composer, writer, continuity audit, reviser, settler, state validator, chapter-length request, `style import`). Not the short-fiction chain.
- **D-2 Everything the model writes is in the prose language.** Foundation (story bible, characters, outline), memos, chapters, summaries, runtime state facts, review findings. Prompts stay English.
- **D-3 Approach A.**
- **D-4 Any language code is accepted;** only German is tested.
- **D-5 The operator does a real run** of one chapter on their machine, from a run sheet.
- **D-6 Epub/export language is out of scope;** markdown output is enough.

- **C-1 New optional field `proseLanguage?: string` on `BookConfigSchema`** (`packages/core/src/models/book.ts`), a BCP-47 code such as `"de"`. A book with it set must have `language: "en"`: it uses the English prompts, English headings and `en_words` length counting. The schema accepts the field only as a string of 2-35 chars; the CLI does the real validation (C-6). No other strict schema copies `BookConfig`. Node 22's ICU names languages in English (`de` → German, `fr` → French).
- **C-2 New module `packages/core/src/utils/prose-language.ts`:**
  - `proseLanguageName(code: string): string | undefined` — `new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(Intl.getCanonicalLocales(code)[0])`; `undefined` for an invalid or unknown code (catches the `RangeError`).
  - `outputLanguageDirective(name: string): string` — returns exactly: `Output language: write all prose, names, titles, notes, summaries, findings and every other text you produce in ${name}. Quote supplied text exactly as written; never translate a quotation.`
  - `targetLanguageName(book: Pick<BookConfig, "language" | "proseLanguage">): string` — `proseLanguageName(book.proseLanguage)` when set, else `"English"` for `en`, `"Chinese"` for `zh`.
- **C-3 Injection point: `prepareWorkerMessages`** (`packages/core/src/agents/base.ts:188`). The claude-code provider puts all system messages into `--system-prompt` (text path `packages/core/src/llm/claude-code/messages.ts:27`, structured path `packages/core/src/agent/claude-code-worker.ts:382`). Direct `runWorkerAgentTool` callers in agent-session and request-delivery flows (`packages/core/src/agent/*`) are outside the CLI pipeline and stay untouched. It already receives `bookId` and `projectRoot`. When both are present and a new option `outputLanguage` is not `false`, it loads `new StateManager(projectRoot).loadBookConfig(bookId)` (ENOENT or a parse error → no line, as for a non-book work) and, when `proseLanguage` is set, prepends one `{ role: "system", content: outputLanguageDirective(name) }` message. Books without `proseLanguage` get nothing, so English and Chinese prompts are byte-identical to today. The option is passed as a new trailing parameter `options?: { outputLanguage?: false }`.
- **C-4 Callers outside `prepareWorkerMessages`:**
  - `packages/core/src/agents/chapter-length-request.ts:11` calls `runWorkerAgentTool` directly; it gets the same system message from a small exported helper `proseLanguageSystemMessages(context): Promise<LLMMessage[]>` in `base.ts` that `prepareWorkerMessages` also uses.
  - `packages/core/src/translation/llm-model.ts:34,44` passes `{ outputLanguage: false }`: translation names its own target language.
  - `style import`: the CLI goes through `createGenerateStyleGuideTool` (`packages/cli/src/commands/style.ts:34`) to `PipelineRunner.generateStyleGuide` (`packages/core/src/pipeline/runner.ts:1648`), which already loads the book config and calls `compileStyleGuide` (`packages/core/src/agents/style-guide.ts:7`). `compileStyleGuide`'s input gains `proseLanguage?: string`; `generateStyleGuide` passes `book.proseLanguage`; `compileStyleGuide` prepends `outputLanguageDirective(proseLanguageName(code))` when it is set. Studio's direct call (`packages/studio/src/api/server.ts:5995`) is left as is.
- **C-5 Hard-coded "English" sentences** take the target language: `packages/core/src/agents/architect.ts:66,69,217,221` and `packages/core/src/agents/state-validator.ts:59,150` use `targetLanguageName(book)` (state-validator receives it through its existing `language` parameter's caller, which has the book). For books without `proseLanguage` the text is byte-identical to today ("English").
- **C-6 CLI** (`packages/cli/src/commands/book.ts`):
  - `book create --prose-lang <code>`: rejected with a clear error when `proseLanguageName` returns `undefined`, or when `--lang zh` is given with it. Sets `language: "en"` and `proseLanguage: <canonical code>`.
  - `book update --prose-lang <code>`: same validation; refused on a `zh` book ("prose language needs an English-based book"); warns "chapters already written stay in their language". `--prose-lang off` removes the field.
  - `book update` with no flags prints `Prose language: German (de)` when set.
- **C-7 Word counting** uses Unicode letters: `packages/core/src/utils/length-metrics.ts` `en_words` regex becomes `/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu`; the same change in `packages/core/src/utils/source-text.ts:65`. English counts change only for words with non-ASCII letters inside them ("naïve" 2→1) and words with a curly apostrophe ("It’s" 2→1); both are corrections.
- **C-8 Engine-rendered headings stay English.** What the model writes under them follows C-3.
- **C-9 The `inkos` Claude Code skill** (`packages/cli/assets/skills/inkos/SKILL.md`, and the repo copy `.claude/skills/inkos/SKILL.md`, kept identical) gets a short "Writing in another language" paragraph: `--prose-lang de`, choose `--chapter-words`/`--target-chapters` (create defaults are 3000 words and 200 chapters), German costs more tokens per word.
- **C-10 Run sheet** `.planning/plans/2026-12-11-german-prose-manual-run.md`: create a tiny German book (2-3 chapter target, 600 words), write one chapter, check foundation, chapter, summary and state files are German and the review passed.

## Goal gate

- **G-1 Every model step of a German chapter is told German.** built here (the `--prose-lang` flag on `book update`; runs through `write next` and the fake `claude`, which exist today). In `packages/cli/src/__tests__/claude-code.flow.test.ts`, set up a book as part 1 of the existing gate does, run `inkos book update <id> --prose-lang de`, then `inkos write next <id>` with the same fake script as part 1. Then: the run produced chapter 1; the fake log has ≥ 4 invocations; every invocation's `--system-prompt` argv value contains the exact string from `outputLanguageDirective("German")`; no invocation's `--system-prompt` or stdin lines contain `in English`. Run the same flow on an English book without `--prose-lang`: no invocation contains `Output language:`. Planted violation: remove the prepend in `prepareWorkerMessages` (the first assertion fails); or leave `packages/core/src/agents/state-validator.ts:150` saying "Respond in English." when a state-validation step runs (the second fails).
- **G-2 The foundation is asked for in German.** exists today (`ArchitectAgent`; core test that captures the messages sent, either with a stub `LLMClient` or through the mocked-fetch route of `packages/core/src/__tests__/pi-stream.test.ts:485`). Given a temp project holding `book.json` for a book `{ language: "en", proseLanguage: "de" }` and an agent context with that `projectRoot` and `bookId` (the directive comes from `book.json`, as on the real `book create` path where `book.json` is saved first, `packages/core/src/pipeline/runner.ts:362`), when the architect builds a foundation from a brief, then the messages it sends contain `outputLanguageDirective("German")` and the word `German` where today they say `English`, and contain no `in English`. For `{ language: "en" }` the messages are byte-identical to today's (snapshot taken before the change). Planted violation: leave `packages/core/src/agents/architect.ts:66` unchanged (the "no `in English`" assertion fails).
- **G-3 German words count correctly.** exists today (`countChapterLength` in `packages/core/src/utils/length-metrics.ts`). `countChapterLength("Das Mädchen öffnete die Tür, größer als gedacht.", "en_words")` returns 8 (returns 11 today). `countChapterLength("It's a café.", "en_words")` returns 3. Planted violation: restore the `[A-Za-z0-9]` class (returns 11).
- **G-4 Any language code, bad codes refused.** built here (`proseLanguageName`, the CLI flag). `proseLanguageName("de")` = `"German"`, `proseLanguageName("fr")` = `"French"`, `proseLanguageName("xx-nonsense!")` = `undefined`; `inkos book update <id> --prose-lang "xx-nonsense!"` exits non-zero and leaves `book.json` unchanged. Planted violation: return the raw code when DisplayNames has no name (the `undefined` assertion fails).

## Build step 0

None.

## Build step 1

Demonstration: `outputLanguageDirective` + the prepend in `prepareWorkerMessages`, shown on the writer step of one `write next` on a `de` book with the fake (the commonest kind). Kinds of case: (a) agents that reach the model through `prepareWorkerMessages` (architect, planner, composer, writer, continuity, reviser, settler, state validator, import-context: ~9); (b) direct `runWorkerAgentTool` callers in the book pipeline (chapter-length request: 1); (c) callers outside the book (style import: 1); (d) opt-out (translation: 1). Second demonstration: the chapter-length request (kind b).

## Assumptions and fallbacks

| Assumption | The builder notices it is false when | Then |
| --- | --- | --- |
| `write next` with the part 1 fake script makes ≥ 4 invocations (its comment lists 5) | G-1 sees fewer | assert on the invocations there are, at least writer and state validator; no behaviour change |
| Loading `book.json` once per call is cheap | the full check slows by more than 10% | cache per `(projectRoot, bookId)` for the process; no behaviour change |
<!-- harness-check: spec ok 741b68ad 2026-12-11 -->
