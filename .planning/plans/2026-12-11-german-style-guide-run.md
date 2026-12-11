# Run sheet: a German book with a style guide, one combined run

About 45 to 90 minutes, mostly waiting. Work in PowerShell, logged in to Claude as usual. This sheet replaces the German prose sheet for the trial and folds it in. Build branch: `claude/project-thread-6iyvj0` (this branch, or master once the PR is merged).

Not covered here, on purpose: forecasts, Studio artifacts and image review, and epub or other export. Markdown files are all you check.

## Step 1. Get the build

In your inkos checkout:

```
git fetch origin
git checkout claude/project-thread-6iyvj0
git pull
pnpm install
pnpm build
```

If the PR is merged, check out master instead.

Check: `pnpm build` ends without errors.

Report back if it fails: the last 20 lines.

## Step 2. Replace the project's skill copy

`inkos init` copies the skill into a project only when it has none, so an old copy stays. Overwrite it. In the folder of your book project (where `inkos.json` is):

```
Copy-Item <inkos checkout>\packages\cli\assets\skills\inkos\SKILL.md <book project>\.claude\skills\inkos\SKILL.md -Force
```

Check: `Select-String "style refresh" .claude\skills\inkos\SKILL.md` finds a line.

Report back if it finds nothing: the output of `Get-Item .claude\skills\inkos\SKILL.md` (path and time).

## Step 3. Create the German book

Put your book spec in a file, for example `brief.md`, then in the book project:

```
inkos book create --title "<your title>" --genre children --platform other --prose-lang de --chapter-words 950 --target-chapters 16 --brief brief.md
```

Use `--prose-lang de` exactly. Note the book id it prints (called `<id>` below). Book files are in `works\<id>\source\`.

Checks, in `works\<id>\source\story\`:

1. `author_intent.md` is your brief, unchanged.
2. The story bible and outline are German: `outline\story_frame.md`, `outline\volume_map.md`, `book_rules.md`.
3. The character files in `roles\` are German (names are yours, descriptions German).
4. `works\<id>\source\book.json` holds `"proseLanguage": "de"`.
5. `style_guide.md` exists, has the seven English headings with German text under them, has `## Exemplars (provisional)` with German passages, and is at most about 1,200 words. A cap warning in the output is a report, not a failure.

Report back if a check fails:
- A foundation file is empty, or `create` stops with a parse error: the file and the last output lines.
- A foundation file is English: which file.
- No `style_guide.md`: paste the warning line from the output (it names `inkos style refresh`).
- A guide in English, or headings translated or missing: paste the guide.

## Step 4. Read and edit the guide with Claude

Before chapter 1, open `story\style_guide.md` together with Claude in the book project. Go through it, change what does not sound like your book, and save. Keep a copy of the edited text or note the rules you changed; step 7 compares against it.

Check: the file is saved with your edits and still has the seven English headings.

Report back if: a rule in the guide contradicts your brief, or the guide is too long to work through.

## Step 5. Write chapter 1

```
inkos write next <id>
```

Takes several minutes. Check the command's last lines: chapter 1 written, review passed, and a `Claude Code usage:` line.

Checks:
1. `works\<id>\source\chapters\0001_*.md` is German, about 950 words (800 to 1100 is fine).
2. The chapter memo is German: `story\runtime\chapter-0001.intent.md`.
3. `story\chapter_summaries.md` has a German entry for chapter 1.
4. `story\current_state.md` and `story\pending_hooks.md` are German. The JSON files in `story\state\` use English keys by design; the text values are German.
5. Review passed: no failed review, and the chapter is not marked for revision (`inkos status <id> --chapters`).
6. The review lists at most one `voice-drift` observation, and none of them started a revise.

Report back if a check fails:
- Any model-written file in English: which file and which step (memo, chapter, summary, state).
- Review failed or flagged a chapter that reads correctly: paste the notes (`inkos review <id>`).
- Quoted text from your brief that was translated, or a state file refused: paste the lines.
- More than one `voice-drift` observation, or a revise that started on its own: paste the output.

## Step 6. Write chapter 2

```
inkos write next <id>
```

Chapter 2 reads chapter 1's summary and state, so check that it continues from them (same names, same facts).

Checks: the same as step 5 for `0002_*.md` (except the `voice-drift` check), plus: `chapter_summaries.md` has two German entries, and `current_state.md` reflects chapter 2.

Report back the same way as step 5.

## Step 7. Refresh the guide from the good chapters

Between chapters only, because a refresh discards the saved draft of an interrupted chapter.

```
inkos style refresh <id> --chapters 1-2
```

The output has `Style guide refreshed for "<id>" from chapters 1, 2`, then `Guide: works/<id>/source/story/style_guide.md` and `Backup: <path>`.

Checks:
1. The command prints `Guide:` and `Backup:`.
2. The backup holds the guide from step 4, with your edits.
3. The new guide is German with the seven English headings.
4. Every exemplar is a sentence that is in chapter 1 or 2 word for word (quote marks may differ).
5. Compare the new guide with the backup: the rules you set in step 4 are still there.

Report back if a check fails:
- `STYLE_GUIDE_EXEMPLAR_UNQUOTED`: paste the guide the error names.
- Rules from step 4 that the refresh dropped: which ones.

## Step 8. Which English is expected

These are engine-written and stay English by design. Do not report them:
- Section headings such as `## Characters` or the headers in `current_state.md`, `pending_hooks.md`, `chapter_summaries.md`.
- The seven headings of `style_guide.md`, by design.
- Field names, ids and keys in the JSON files under `story\state\`.
- CLI messages and the `Claude Code usage:` line.

Report back: English text under such a heading is a failure. Headings the model kept missing or renamed, so that a file lost its structure (the chapter has no title line, or a summary table broke): tell me the file and what changed.

## Step 9. Optional: the existing English book

```
inkos style refresh <old-id> --chapters <the good chapters>
```

Use the chapter numbers you like, for example `1-3,7`. The hand-written guide is in the backup the command prints.

Check: the new guide reads like the book, and the backup holds your old guide.

Report back if: rules from the hand-written guide are missing and you want them back.

## Summary of what each step shows

| Risk or assumption | Step that shows it |
| --- | --- |
| Directive adherence (prose language) | 3, 5, 6 |
| Headings kept | 5, 6, 8 |
| Review of German prose | 5, 6 |
| No heading parser depends on model output | 3, 5 |
| Guide in German | 3, 7 |
| Exemplars are real quotes | 7 |
| Voice drift is only a note | 5, 6 |
