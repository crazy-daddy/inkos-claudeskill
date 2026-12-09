# Manual acceptance run (goal gate part 7)

For the operator, on your own Windows machine, after wave 3 is built. About 30-60 minutes, most of it waiting. Your Claude login never leaves your machine.

Spec wording: "a chapter and a short story are written, and `inkos analytics` shows token usage. If the key leaked, the run fails at the first step with an auth error. The run log (`model-stream-progress` evidence) gives the longest silence per step, which the builder reports against `claudeCodeIdleTimeoutMs`." (If you chose "Usage log" under wave 3's Questions 3, the silence comes from `.inkos/claude-code-usage.jsonl`, step 9.)

## Steps

1. Get the build: in `C:\Users\Adrian\inkos`, `git fetch` and check out the branch `claude/project-thread-f2k6nj`, then `pnpm install`, `pnpm build`, and `cd packages/cli; npm link` (newer pnpm versions refuse `pnpm link --global`). `inkos --version` must work in a new terminal.
2. Check Claude Code: `claude --version`, then `claude` and `/status`: it must show your subscription login, not an API key.
3. Make a test project: `mkdir C:\inkos-accept; cd C:\inkos-accept; inkos init`. Check that `.claude\skills\inkos\SKILL.md` exists.
4. Plant a bad key in this terminal only: `$env:ANTHROPIC_API_KEY = "sk-invalid-on-purpose"`.
5. `inkos doctor`. Expect `[OK] LLM Provider: claude-code`, `[OK] Claude Code CLI: <version>`, a `[!!] Claude Code hint` about the key, and `[OK] API Connectivity`. The last line is a `Claude Code usage:` line.
6. `inkos up` and `inkos agent hi` must both refuse and name the `inkos` skill.
7. In the same terminal, `inkos book create --title "Acceptance" --genre other --lang en --target-chapters 3 --chapter-words 800`. Note the book id it prints.
8. Start `claude` in `C:\inkos-accept` (same terminal, so the bad key is still set) and say:
   - "Use the inkos skill to write the next chapter of acceptance."
   - When that is done: "Use the inkos skill to write a short English story: a lighthouse keeper finds a letter addressed to her future self."
   Claude should run `inkos write next …` and `inkos short run …` and report the results and the usage lines.
9. Back in the terminal: `inkos analytics acceptance` must show non-zero token usage for chapter 1. Open `.inkos\claude-code-usage.jsonl`: one line per command. Note each line's `steps`, `failedSteps`, `input`, `output`, and every `byStep.*.longestSilenceMs` above 180000 (within 2 minutes of the 5-minute limit).

## Pass

- Chapter 1 exists under `works\acceptance\source\chapters\`, and the short story's files exist.
- No step failed with an auth error (that would mean the bad key reached Claude).
- `inkos analytics` shows usage; the usage log has a line for each command above.
- No step came within 2 minutes of the 5-minute silence limit. If one did, the default limit is raised (spec decision 11, Q5).

## Send back

The usage log, the output of `inkos analytics acceptance`, and any error text. If something fails, also say which step. These manual-run checks from the plan's "Assumptions and fallbacks" table show up as failures here: text arriving in pieces (`stream_event` deltas), the re-prompt after a missing submit, tool-list changes during a review, and Opus behaving like the spike's Sonnet.
