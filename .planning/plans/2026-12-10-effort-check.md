# `--effort` check (spec wave 3, first step)

Run on the operator's machine, where `claude` is logged in. Two short calls on the subscription; nothing is written to the book.

1. Levels the CLI accepts:

   ```
   claude --help | findstr /i effort      (Windows)
   claude --help | grep -i -A2 effort     (macOS/Linux)
   ```

2. The same prompt at low and high effort, with InkOS's flags (`-p`, `--setting-sources ""`, no tools):

   ```
   claude -p --setting-sources "" --tools "" --model opus --output-format json --effort low  "List three distinct reasons a lighthouse keeper might log the hour twice in one night. Think it through, then answer in three short lines."
   claude -p --setting-sources "" --tools "" --model opus --output-format json --effort high "List three distinct reasons a lighthouse keeper might log the hour twice in one night. Think it through, then answer in three short lines."
   ```

3. From each JSON result, note `usage.output_tokens`.

**Result:** effort takes effect when high ≥ 1.5 × low. Write the levels from step 1 and both numbers into the plan's Rulings; if it does not take effect, the plan drops Tasks 15–16 and gate part 3.4.
