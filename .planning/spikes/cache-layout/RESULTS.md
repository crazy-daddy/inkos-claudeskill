# `claude -p` prompt-cache spike

- Claude Code **2.1.340**, model `haiku`, run 2026-12-09, runs within a test back to back.
- Flags on every run: `-p --model haiku --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands`, `--output-format json` (T3b: `--input-format stream-json --output-format stream-json --verbose`). Prompt sent on stdin.
- Stable texts: ~120,000 chars (~48.6k tokens) of deterministic templated prose ("Paragraph N: The market in Ashford opened on…"), built by `run_spike.py`. Each test uses its **own** text (seeds 1–5) so one test cannot warm the next; T1 = `stable.txt`, T4 = `stable2.txt`.
- Every run was a single API call (`usage.iterations` length 1) and replied `OK`.
- Raw usage objects: `results.json`.

| Test | Run | input | cache write 5m | cache write 1h | cache read |
|---|---|---:|---:|---:|---:|
| T1 system-prompt file | A | 2 | 0 | 48,703 | 0 |
| | B | 2 | 0 | 865 | 47,838 |
| T2 stable at start of user msg | A | 2 | 0 | 48,896 | 0 |
| | B | 2 | 0 | 48,896 | 0 |
| T3 appended tail, one block | A | 2 | 0 | 48,852 | 0 |
| | B | 2 | 0 | 48,863 | 0 |
| T3b appended tail, two blocks (stream-json) | A | 2 | 0 | 48,634 | 0 |
| | B | 2 | 0 | 678 | 47,966 |
| T4 system-prompt file, `CLAUDE_CODE_PROMPT_CACHE_TTL=5m` | A | 2 | 48,590 | 0 | 0 |
| | B | 2 | 865 | 0 | 47,725 |

## Verdicts

- **T1 — hit.** B reads the whole stable system prompt (47.8k) from cache; only ~865 tokens after it (user turn plus what Claude Code adds to it) are rewritten.
- **T2 — miss, confirmed.** Changing the task text at the end of the same block rewrites the full 48.9k; with a short system prompt there is no earlier cacheable prefix to fall back on.
- **T3 — miss.** Appending to the same text block does not reuse A's entry: B rewrites everything (48.9k). A prefix inside one block is not found.
- **T3b — hit.** With the tail as a separate second text block, B reads 48.0k of A's prefix from cache and writes only 678.
- **T4 — 5m tier confirmed, still hits.** With the env var, writes are billed as `ephemeral_5m` (default runs use `ephemeral_1h`); B reads 47.7k from cache.

## Side notes

- Default `claude -p` writes on the **1-hour** tier (all non-T4 runs show `ephemeral_1h`, 0 on 5m).
- In the hit cases B reads slightly less than A wrote (≈670–870 tokens short): the content after the stable part is rewritten each run, as expected.
- A first attempt used random word salad as filler; Haiku refused it (`API Error … [bio]` AUP block) and the CLI made a second call, muddying the numbers. That data was discarded and the text replaced with templated everyday prose.
