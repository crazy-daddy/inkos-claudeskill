---
name: inkos
description: Run the InkOS novel engine from Claude Code. Use when the user asks to write, continue, review, revise, export or check a book or story in an InkOS project (a folder with inkos.json).
---

# InkOS from Claude Code

InkOS writes books through its own pipeline: planner, writer, state settlement and continuity review. Each step runs as one `claude -p` on the user's Claude subscription. Your job is to pick the `inkos` command, run it, and report what it saved.

## Setup

- `inkos` must be on PATH: `npm install -g @actalk/inkos`, or `pnpm link --global` in `packages/cli` of a checkout. `inkos --version` checks it.
- Run every command in the project folder, the one holding `inkos.json`.
- `inkos doctor` must show `LLM Provider: claude-code` and `Claude Code CLI` as `[OK]`.

## Which command

| The user asks for | Run |
| --- | --- |
| the next chapter of a book | `inkos write next <book-id>` |
| the next N chapters | `inkos write next <book-id> --count <N>` |
| all chapters up to chapter N | `inkos auto <book-id> <N>` |
| the next chapter, with guidance | `inkos write next <book-id> --context "<guidance>"` |
| a new book | `inkos book create --title "<title>" --genre <genre> --lang en` |
| a revision of a chapter | `inkos revise <book-id> <chapter> --mode <spot-fix, polish, rewrite, rework or anti-detect>` |
| the review notes | `inkos review <book-id>` |
| progress | `inkos status <book-id> --chapters` |
| a short story | `inkos short run --direction "<direction>" --lang en` |
| an export | `inkos export <book-id> --format epub` |
| token usage per chapter | `inkos analytics <book-id>` |

Leave out `<book-id>` when the project has one book. Add `--json` when you need to read the result yourself.

## Running

- `write next`, `auto`, `revise` and `short run` take minutes per chapter. Run them in the background, wait for them to finish, then report from what the command printed: chapter number, title, length and review observations. Read a chapter file under `works/<book-id>/source/chapters/` only when the user asks for the text.
- Every command that used Claude ends with a line starting `Claude Code usage:` (on stderr when you passed `--json`). Pass it on to the user.
- If a command fails with `CLAUDE_CODE_USAGE_LIMIT`, stop and tell the user; do not retry. If it fails with `CLAUDE_CODE_NOT_SUBSCRIPTION`, tell the user to remove the API key it names; never work around it.
- Never claim a chapter was written unless the command's output says so.

## Never

- Never start `inkos up` or Studio's daemon. Unattended runs are not allowed on the subscription.
- Never wrap inkos commands in a loop, `/loop`, cron, a scheduled task or any other repeated invocation. One request from the user starts one command; for more chapters use `--count` or `auto`.
- Never use `inkos agent`, `inkos interact` or `inkos tui`. They are disabled for claude-code projects; you are the chat.
