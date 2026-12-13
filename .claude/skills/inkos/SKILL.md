---
name: inkos
description: Run the InkOS novel engine from Claude Code. Use when the user asks to write, continue, review, revise, export or check a book or story in an InkOS project (a folder with inkos.json).
---

# InkOS from Claude Code

InkOS writes books through its own pipeline: planner, writer, state settlement and continuity review. Each step runs as one `claude -p` on the user's Claude subscription. Your job is to pick the `inkos` command, run it, and report what it saved.

## Setup

- `inkos` must be on PATH: `npm install -g @actalk/inkos`, or `npm link` in `packages/cli` of a checkout. `inkos --version` checks it.
- Run every command in the project folder, the one holding `inkos.json`.
- `inkos doctor` must show `LLM Provider: claude-code` and `Claude Code CLI` as `[OK]`.

## Which command

| The user asks for | Run |
| --- | --- |
| the next chapter of a book | `inkos write next <book-id>` |
| the next N chapters | `inkos write next <book-id> --count <N>` |
| all chapters up to chapter N | `inkos auto <book-id> <N>` |
| the next chapter, with guidance | `inkos write next <book-id> --context "<guidance>"` |
| a new book | see "Starting a book from a brief and inspirations" below |
| a revision of a chapter | `inkos revise <book-id> <chapter> --mode spot-fix --brief "<brief>"` for a passage; pass `--mode <spot-fix, polish, rewrite, rework or anti-detect>`. Without `--mode` and `--brief` the open issues pick spot-fix (all local) or rework (one structural); a chapter with no open issue is left unchanged and its saved findings are printed |
| the review notes | `inkos review <book-id>` |
| progress | `inkos status <book-id> --chapters` |
| a short story | `inkos short run --direction "<direction>" --lang en` |
| an export | `inkos export <book-id> --format epub` |
| a new style guide from good chapters | `inkos style refresh <book-id> --chapters 1-3,7` |
| token usage per chapter | `inkos analytics <book-id>` |

Leave out `<book-id>` when the project has one book. Add `--json` when you need to read the result yourself.

## Starting a book from a brief and inspirations

`book create --brief` takes one file, and its text is saved as `story/author_intent.md`, which every chapter reads. InkOS has no CLI command that attaches reference books. So you do the reading and hand InkOS a compact, copy-free brief. Go step by step and show the user each result before the next step.

1. Ask for the brief and the inspiration files (or notes about them). Read them.
2. Write `inspiration-digest.md` in the project folder. For each source, name what to borrow in abstract terms: tone, pacing, structure, point of view, themes, how a trope works. Add a "do not reuse" list: names, places, distinctive plot events, invented terms, signature lines. Never quote their prose.
3. Write `brief-final.md`: the user's brief first, then the digest folded in as direction ("pacing like X: short chapters, cliffhanger endings"), not as source names. Keep it under about 2,000 words. Get the user's OK.
4. Create the book: `inkos book create --title "<title>" --genre <free-text label> --platform other --lang en --target-chapters <N> --chapter-words <N> --brief brief-final.md`. Genre and platform are free text; the defaults are Chinese web-novel ones, so always pass both.
5. The style guide `story/style_guide.md` is written at book creation. Go through it with the user and edit it. After the first good chapters, offer `inkos style refresh <book-id> --chapters 1-3`. `inkos style import <sample.txt>` still replaces it from a prose sample.
6. Walk the user through the foundation under `works/<book-id>/source/story/`: `author_intent.md`, `style_guide.md`, `outline/story_frame.md`, `outline/volume_map.md`, `book_rules.md`, `roles/`. Edit what they want changed. When you change `book_rules.md`, make the same change in `book_rules.json`, because the code reads the JSON.
7. Write one chapter: `inkos write next <book-id>`. Review it with the user, then steer with `story/current_focus.md` (next 1-3 chapters) or `--context`, and only then go on with `--count` or `auto`.

## Writing in another language

For a book whose prose is not English or Chinese, add `--prose-lang de` (any language written with spaces between words) to `book create`, together with `--genre <label> --platform other`. Story bible, characters, chapter memos, chapters, summaries and state are then written in that language; the prompts stay English.

- Choose `--chapter-words` and `--target-chapters` yourself; the create defaults are 3000 words and 200 chapters.
- The language is set at create only. `book update` cannot change it, and `zh`, `ja`, `ko` and `th` are refused.
- German costs more tokens per word than English.
- The style guide is written in the prose language, with its seven headings in English.
- Headings the engine writes itself (for example `## Characters`) stay English.

## Running

- `write next`, `auto`, `revise` and `short run` take minutes per chapter. Run them in the background, wait for them to finish, then report from what the command printed: chapter number, title, length and review observations. Read a chapter file under `works/<book-id>/source/chapters/` only when the user asks for the text.
- Gather every change the user wants for a chapter into one `inkos revise` call, with all of them in the instruction text.
- After a revise, report the audit notes and ask the user before running another revise for minor notes.
- Every command that used Claude ends with a line starting `Claude Code usage:` (on stderr when you passed `--json`). Pass it on to the user.
- If a command fails with `CLAUDE_CODE_USAGE_LIMIT`, stop and tell the user; do not retry. If it fails with `CLAUDE_CODE_NOT_SUBSCRIPTION`, tell the user to remove the API key it names; never work around it.
- When the review lists a `voice-drift` or `craft-note` observation, tell the user and quote it. Suggest a revise with `--brief` naming the passage (for voice drift, also the guide rule), or `--context` for the next chapters. Neither note starts a revision on its own. Never revise on your own.
- After `book create`, check that `story/style_guide.md` exists. When it does not, tell the user; the warning names `inkos style refresh`.
- After `inkos style refresh`, show the user the changes against the backup it printed, so dropped rules are seen.
- Run `inkos style refresh` only between chapters, because it discards the saved draft of an interrupted chapter.
- Never claim a chapter was written unless the command's output says so.

## Revise briefs

Name the passage, the fact to change and what must stay. Prefer spot-fix for issues marked local; use rework for structural ones.

## Never

- Never start `inkos up` or Studio's daemon. Unattended runs are not allowed on the subscription.
- Never wrap inkos commands in a loop, `/loop`, cron, a scheduled task or any other repeated invocation. One request from the user starts one command; for more chapters use `--count` or `auto`.
- Never use `inkos agent`, `inkos interact` or `inkos tui`. They are disabled for claude-code projects; you are the chat.
