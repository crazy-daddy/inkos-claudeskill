# Token usage analysis: InkOS engine sessions

Written 2026-12-09. Covers the engine sessions that wrote chapters 2–11 of *The Architect's Ledger*.

## Status

- Analysis only. No engine code has been changed.
- Everything below was measured from session logs. The prompt-building code has **not** been traced; the file names under "Where to change" come from a keyword search and need confirming.
- Open decision: whether to implement the prompt trimming (items 1–4).

## Data source

- Logs: `C:\Users\Adrian\.claude\projects\C--Users-Adrian--inkos-sessions-the-architect-s-ledger\*.jsonl` (144 files, one per engine worker call, all Opus 5.5, 09:18–17:32 UTC on 2026-12-09).
- Each file is one worker session: one large user prompt, then 2–6 API requests.
- Roles are identified by the first 12 characters of the system prompt:

| Role | System prompt starts with | Final tool |
|---|---|---|
| memo | `Compile the supplied governed context` | `submit_chapter_memo` |
| writer | `Write one chapter for the active` | `submit_chapter_draft` |
| projector | `Project only explicit chapter facts` | `submit_runtime_state_delta` |
| validator | `Validate the proposed factual projection` | `submit_state_validation` |
| auditor | `Audit this chapter against the activated review Skill` | `submit_chapter_review` |
| reviser | `Revise with the activated professional Skill` | `submit_chapter_edit_ranges`, then `submit_chapter_range_replacements` in a second session |

## Method

- Usage is taken from `message.usage` on assistant lines, deduplicated by `message.id` (one response is logged as several lines).
- "Cost units" are relative to one uncached input token: cache write at the one-hour tier 2×, cache read 0.1×, output 5×. All cache writes in these logs are at the one-hour tier.
- These are API price ratios. How a subscription login weighs them against its limits is not visible in the logs.
- Prompt sizes are in characters. Observed ratio is roughly 2.2–2.6 characters per token for these prompts.

## Totals

| | Tokens | Cost units | Share |
|---|---|---|---|
| Cache write (one-hour) | 9.26M | 18.5M | 76% |
| Cache read | 18.1M | 1.8M | 7% |
| Output | 0.82M | 4.1M | 17% |
| Uncached input | 814 | ~0 | 0% |

### By role

| Role | Sessions | Avg prompt chars | Avg cache write | Avg output | Share of cost |
|---|---|---|---|---|---|
| projector | 37 | 168K | 82K | 11.0K | 36% |
| auditor | 25 | 148K | 75K | 5.0K | 20% |
| validator | 36 | 111K | 48K | 1.6K | 17% |
| reviser | 26 | 130K | 55K | 1.1K | 13% |
| memo | 10 | 113K | 59K | 11.0K | 7% |
| writer | 10 | 117K | 60K | 9.4K | 7% |

Memo and writer together are 14%. The other 86% is the settle, audit and revise loop after the draft.

### By chapter

| Chapter | Cost units | projector / validator / auditor / reviser runs |
|---|---|---|
| 2 | 1.26M | 2 / 2 / 2 / 2 |
| 3 | 2.08M | 4 / 4 / 4 / 4 |
| 4 | 2.34M | 5 / 5 / 3 / 4 |
| 5 | 1.74M | 3 / 3 / 2 / 2 |
| 6 | 2.57M | 5 / 5 / 3 / 2 |
| 7 | 0.91M | 1 / 1 / 1 / 0 |
| 8 | 2.27M | 3 / 3 / 2 / 2 |
| 9 | 2.51M | 3 / 3 / 2 / 2 |
| 10 | 5.84M | 8 / 7 / 4 / 6 |
| 11 | 2.93M | 3 / 3 / 2 / 2 |

Chapter 7 (no revision) is the floor for one clean pass. Prompt size grows every chapter: the writer prompt went from 65K characters (chapter 2) to 171K (chapter 11), the projector from 99K to 264K.

## Findings

Numbers are from the last chapter-11 session of each role unless stated.

### A. Prompt bloat (low quality risk)

1. **Expired facts are sent to every role.** `runtime/current_state` holds 135 facts; 77 have a `validUntilChapter` that is a past chapter, not `current`. Example: ten historical versions of "Caleb Voss / mana reserve at chapter end". That is 45K characters per prompt. The block count grew 14 → 135 over ten chapters, about 7K characters per chapter, with no cap.
2. **The projector gets the state twice.** Once as 135 "Selected Context" blocks (79K characters) and again as the `## Settlement baseline` JSON (72K, of which facts are 60K and hooks 13K), in a 251K prompt. The baseline also includes the 77 expired facts (34K).
3. **The validator is sent unchanged records.** 139 of 181 targets have identical `before` and `after`. They take 133K of the 188K characters.
4. **Each fact block carries boilerplate.** `- Context N`, the `{"source":…,"protection":"protected"}` line and `- reason: Current-state fact selected for the current chapter task.` add 25K characters across 135 blocks.

Minor, same category:
- The chapter control instruction appears twice in the projector prompt (`## Chapter Control Inputs` and Context 1 detail), about 1.3K each.
- `story/outline/volume_map.md` (about 10K) includes volume 2, chapters 41–90.
- `story/author_intent.md` takes 19.7K in the writer prompt versus about 10K in the other roles, so it is probably included twice there. Not verified.

Estimated effect of 1–4 at chapter-11 size: about 45% of the projector prompt, 70% of the validator's, 25–30% of the others; roughly a third of total cost. The saving grows with chapter count.

### B. Caching

5. **One-hour cache tier.** Every session finishes in about two minutes. The five-minute tier costs 1.25× instead of 2×, which would cut about 28% of the total alone. Which setting controls the tier for the SDK worker has not been checked.
6. **Retries never hit the cache.**
   - A projector retry inserts `## Reconciliation observations` near the top, so the common prefix with the previous attempt is about 55 characters.
   - The second reviser session shares 98–99% of its prompt with the first (it only appends `editableRanges`) but still writes 70–80K tokens fresh.
   - The only cross-session hit was a byte-identical projector rerun (chapter 10, 16:33: 22K written, first request read from cache).
   - Likely cause: the prompt is one text block, and cache entries match at block boundaries. Fix direction: stable context first, volatile parts last, and stable context as its own content block. Whether the SDK input allows that needs checking.
7. **Roles cannot share a cache.** Memo, writer, projector, auditor and reviser carry about 194 identical context sources in the same chapter, but each role has its own system prompt and tool set, which come before the messages in the cache prefix. Sharing would need a common system prompt and tool set with the role instruction moved to the end. Largest lever, largest redesign.

### C. Loop and output

8. **Every small revision triggers a full rerun.** A reviser pass outputs about 600–2,000 tokens. It is followed by a full re-projection (about 110K written, 13K output), validation and usually an audit. Per chapter on average: 3.7 projector, 3.6 validator, 2.5 auditor and 2.6 reviser sessions for one memo and one writer. A lean projector variant already ran three times (chapter 3 at 11:44, chapter 4 at 11:46, chapter 6 at 12:47; 43–64K prompts with no context blocks), so a narrower rerun looks feasible.
9. **The projector produces half of all output tokens** (406K, versus 94K for the writer).
   - `expire_chapter_fact` (329 calls) takes the full subject, predicate and object text of the old fact, not an id.
   - Most changes are an expire plus a record of the same subject and predicate.
   - Tool receipts echo each input back in full (633K result characters for 476K input characters), which later requests in the session reread.
10. **One extra request after the final submit tool.** Sessions with a single submit (memo, writer, reviser, validator) make two requests; the second rereads the whole prompt to say it is done. Ending on the tool result saves a few percent.

## Suggested order

| Step | Items | Rough saving | Quality risk |
|---|---|---|---|
| 1 | 3, 2, 4 | 15–20% | Very low: removes duplicates and wrapper text |
| 2 | 1 | 10–15%, growing | Low: keep chapter summaries; consider keeping the latest closed version per subject |
| 3 | 5 | up to 28% | None, if the setting exists |
| 4 | 10, 9 | 5–10% | Low |
| 5 | 6 | depends on retry rate | None |
| 6 | 8 | large in heavy chapters (chapter 10) | Medium: needs a rule for when a rerun can be skipped or narrowed |
| 7 | 7 | largest | Medium: redesign |

Savings are estimates and overlap; they do not add up.

## Where to change

Unverified. Keyword search in `C:\Users\Adrian\inkos\inkos-claudeskill\packages\core\src` for the prompt markers found these:

- `agents/composer.ts` — likely builds "Selected Context".
- `agents/state-validator.ts` — validator targets.
- `agent/claude-code-worker.ts`, `agent/worker-agent.ts` — SDK worker, response budget, final tool.
- `state/state-projections.ts`, `state/state-reducer.ts`, `models/runtime-state.ts` — fact validity (`validUntilChapter`).
- `agents/writer.ts`, `agents/continuity.ts`, `utils/source-text.ts` — also matched.

## Reproducing

Scripts are in this folder. Run with Python 3 in PowerShell with `$env:PYTHONIOENCODING='utf-8'`.

| Script | What it does |
|---|---|
| `agg.py` | Parses the logs, prints totals per project and per role, writes `agg.pkl` (needed by the others). Run first. |
| `ctx.py` | Context-source share per role and a per-session timeline (role, chapter, prompt size, state size, requests, tokens). |
| `deep.py` | Cost by chapter and role, prefix reuse between same-role sessions, validator unchanged targets, projector tool volumes. |
| `outline.py <role> [index] [--json]` | Dumps one prompt to `prompt_<role>.txt` and prints its outline. |
| `exp.py` | Counts expired facts in `prompt_projector.txt` (run `outline.py projector` first). |
| `peek.py <file.jsonl> [chars]` | Line-by-line view of one log. |

To re-measure after a change, write a new chapter, rerun `agg.py` and `ctx.py`, and compare per-role average prompt size and cache-write tokens against the tables above for the same chapter number.

## Other sessions

The interactive Claude Code sessions in `C--Users-Adrian-inkos-books` cost about 7.9M units, roughly a third of the engine total. Most of it is one 233-request session (35M cache-read tokens) rereading its own growing context. Not analyzed further.
