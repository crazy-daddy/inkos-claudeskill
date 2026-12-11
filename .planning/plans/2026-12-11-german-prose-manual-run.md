Superseded for the combined trial by 2026-12-11-german-style-guide-run.md.

# Run sheet: a German book on your PC

For you, Adrian. About 30 to 60 minutes, mostly waiting. Work in `C:\Users\Adrian\inkos`, in PowerShell, logged in to Claude as usual. Use the branch `claude/project-thread-az55si` (the build branch).

Not covered here, on purpose: forecasts, Studio artifacts and image review, and epub or other export. Markdown files are all you check.

## Step 1. Get the build

```
cd C:\Users\Adrian\inkos
git fetch origin
git checkout claude/project-thread-az55si
git pull
pnpm install
pnpm build
```

Check: `pnpm build` ends without errors. If not, report the last 20 lines.

## Step 2. Replace the project's skill copy

`inkos init` copies the skill into a project only when it has none, so your old copy stays. Overwrite it. In the folder of your inkos project (where `inkos.json` is):

```
Copy-Item C:\Users\Adrian\inkos\packages\cli\assets\skills\inkos\SKILL.md .claude\skills\inkos\SKILL.md -Force
```

Check: `Select-String "prose-lang" .claude\skills\inkos\SKILL.md` finds a line.

## Step 3. Create the book

Put your book spec in a file, for example `brief.md`, then:

```
inkos book create --title "<your title>" --genre children --platform other --prose-lang de --chapter-words 950 --target-chapters 16 --brief brief.md
```

Use `--prose-lang de` exactly. Note the book id it prints (called `<id>` below). Book files are in `works\<id>\source\`.

Checks, in `works\<id>\source\story\`:

1. `author_intent.md` is your brief, unchanged.
2. The story bible and outline are German: `outline\story_frame.md`, `outline\volume_map.md`, `book_rules.md`.
3. The character files in `roles\` are German (names are yours, descriptions German).
4. `works\<id>\source\book.json` holds `"proseLanguage": "de"`.

Report back if a check fails:
- A foundation file is empty, or `create` stops with a parse error: tell me the file and the last output lines. (Assumption 2: the model's output goes in through structured tools, so no heading parser should matter. Empty file means that is false.)
- A foundation file is English: tell me which file. (Assumption 4: one German instruction line is enough among English prompts. If false, the next spec adds wording per step. Open risk: directive adherence.)

## Step 4. Write chapter 1

```
inkos write next <id>
```

Takes several minutes. Check the command's last lines: chapter 1 written, review passed, and a `Claude Code usage:` line.

Checks:
1. `works\<id>\source\chapters\0001_*.md` is German, about 950 words (anything from 800 to 1100 is fine).
2. The chapter memo is German: `story\runtime\chapter-0001.intent.md` (its memo text).
3. `story\chapter_summaries.md` has a German entry for chapter 1.
4. `story\current_state.md` and `story\pending_hooks.md` are German. The JSON files in `story\state\` use English keys by design; the text values in them are German.
5. Review passed: the output shows no failed review and the chapter is not marked for revision (`inkos status <id> --chapters`).

Report back if a check fails:
- Any model-written file in English: which file and which step (memo, chapter, summary, state). Open risk: directive adherence, assumption 4.
- Review failed or flagged a chapter that reads correctly: paste the review notes (`inkos review <id>`). Assumption 3: nothing on the English path rejects German prose. A failure on good German means that is false. Open risk: review of German prose.
- Quoted text from your brief that was translated, or a state file refused: paste the lines.

## Step 5. Write chapter 2

```
inkos write next <id>
```

Chapter 2 reads chapter 1's summary and state, so check that it continues from them (same names, same facts).

Checks: the same as step 4 for `0002_*.md`, plus: `chapter_summaries.md` now has two German entries, and `current_state.md` reflects chapter 2.

Report back the same way as step 4.

## Step 6. Which English is expected

These are engine-written and stay English by design (Stays impossible: section headings the engine renders itself). Do not report them:
- Section headings such as `## Characters` or the headers in `current_state.md`, `pending_hooks.md`, `chapter_summaries.md`.
- Field names, ids and keys in the JSON files under `story\state\`.
- CLI messages and the `Claude Code usage:` line.

Report back: English text under such a heading is a failure (directive adherence). Headings the model had to keep missing or renamed, so a file lost its structure (for example the chapter has no title line, or a summary table broke) is the headings-kept risk: tell me the file and what changed. Open risk: headings kept; it shows in steps 4 and 5.

## Summary of what each step shows

| Risk or assumption | Step that shows it |
| --- | --- |
| Directive adherence (assumption 4) | 3, 4, 5 |
| Headings kept | 4, 5, 6 |
| Review of German prose (assumption 3) | 4, 5 |
| Assumption 2 (no heading parser depends on model output) | 3, 4 |
