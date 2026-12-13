# InkOS long-form narrative quality per token

Audit of commit `7d955346` · 12 December 2026 · Standard book creation and `inkos write next`, including batch writes and subsequent revision

**Start with context selection, then use part of the savings to improve scene planning and review.** The largest recurring cost I found is that a large model window lets nearly the entire story history through to several workers. The most consequential quality risk is that the system can preserve an inaccurate summary or a character's unverified claim as evidence for future chapters. Raising output caps across the board would leave both problems intact.

The ranking weighs likely reader-visible improvement, recurrence and token spend. It is an engineering judgment. I did not generate a live book or measure reader preferences. Paths below are relative to `packages/core/src/` unless prefixed with `packages/`. Token estimates use InkOS's `llm/provider.ts:552–557` heuristic. They measure text supplied to the model, before caching, provider tokenization, tool retries or reasoning charges.

## What the normal path actually does

| Stage | Evidence and behavior |
|---|---|
| Foundation | `pipeline/runner.ts:563–626,659–725`, `agents/architect.ts:265–355`. The brief feeds a combined story frame and volume map, then rules and hooks, cast inventory, opening character cards, and a separately composed style guide. Initial hooks are deferred. |
| Plan and compose | `agents/planner.ts:51–110`, `pipeline/runner.ts:2152–2175,2409–2459`. The planner gets a first selection and previous prose. A second selection uses the generated memo. A cached plan can be reused when external context is empty. |
| Draft and settle | `agents/writer.ts:128–265`. The writer receives rules and style in system text, direction, memo and evidence in user text. An explicit length violation can trigger a rewrite. The settler then reads the resulting prose and produces a delta. |
| Review and persist | `pipeline/runner.ts:1600–1666,2111–2130`, `pipeline/chapter-review.ts:48–82`. One content audit returns observations with unchanged prose. A failed audit records `review-unavailable`. Unchanged prose reuses settlement. State validation and correction are separate from prose revision. |
| Revision | `pipeline/runner.ts:1122–1166,1242–1270`, `pipeline/re-review.ts:5–6`. A separately requested edit can use saved findings, revise passages or a chapter, update state and re-review changes and dependencies. Tone is part of the content audit. There is no independent tone call or automatic craft rewrite after every draft. |

## Measured prompt growth

I loaded the TypeScript source locally and exercised the prompt renderers with synthetic English inputs. Each prior chapter contributed one 400-character ASCII excerpt, the normal summary source ID, reason and protection flag. The table gives the difference from rendering zero summary entries. The audit column includes numbering and JSON escaping. All other story data is excluded.

| Complete selection | Planner | Writer | Settler controls | Audit evidence | Total estimated input |
|---|---:|---:|---:|---:|---:|
| Chapter 5, four rows | 570 | 569 | 567 | 600 | 2,306 |
| Chapter 50, 49 rows | 7,014 | 7,012 | 6,988 | 7,451 | 28,465 |

This is a controlled example of the complete-selection branch. Actual summaries, role cards, references and state determine when it switches branches. Keeping six comparable rows for each creative worker and none in routine settlement would cost roughly 2,600 input tokens for those rows at Chapter 50, before adding exceptional evidence. The approximately 25,900-token difference is illustrative. Savings from the overlapping changes below cannot be added together.

## Ranked changes

### 1. Give each worker a relevance budget · Context architecture

**Evidence.** `agents/composer.ts:319–391` uses `(contextWindowTokens - reservedOutputTokens) / 2` and selectors returning `request.candidates.map(...)`. With `llm/claude-code/constants.ts:5–6` and `llm/claude-code/client.ts:24–38`, the threshold is **68,000 estimated tokens**. Both planning and composition try this path. Even on overflow, `utils/memory-retrieval.ts:97–114` appends `...documents.filter((document) => !hitIds.has(document.id))` after the 200 search hits. `agents/composer.ts:394–424` then processes every group.

**Diagnosis.** While the history fits, chapter summaries, unresolved hooks, role cards and eligible facts compete with the current scene. Summaries arrive oldest first. At overflow the model must sift the backlog, potentially twice. A relevant alias or dormant promise can still lose to a recent lexical match. The half-window test measures capacity, not usefulness.

**Change.** Start with the previous summary, current scene constraints, active cast, unresolved dependencies and explicit memo hook IDs. Reserve exact seed and latest-turn evidence for those hooks. Fill a trial allowance of 1,500–2,500 tokens of optional history with diverse BM25 hits, alias matches and a few distant arc matches. Retrieve more when a referenced entity or cause is unresolved. Pass the planner's selected IDs to composition, then retrieve the difference implied by its memo. Cache the candidate index by snapshot and source hashes. Keep the full archive available for lookup. Put one short list of immediate constraints and the required change adjacent to the drafting instruction.

**Spend.** Large recurring input reduction, especially late in a book. Fewer selector completions on overflow. No new model call on the usual path. Verify remote payoff recall before tightening the allowance.

### 2. Fix single-chapter outlines leaking future volumes · Context correctness

**Evidence.** `agents/architect-tool.ts:40–45` renders `Chapter 3` or `第3章` for a singleton. `utils/volume-sections.ts:10–31` recognizes only a numeric range and falls back to `if (!current) return [...sections]`. These candidates become protected at `agents/composer.ts:964–997`.

**Diagnosis.** I rendered two volumes covering chapters 1–2 and 3–4, then selected Chapter 3. In both languages singleton headings returned all six headings, including Volume 1. Range headings returned only Volume 2 and its range. Earlier chapters can likewise receive future reveals. Detailed outlines make the failure more expensive.

**Change.** Persist the architect's numeric spans and resolve the active volume from them. For legacy Markdown, parse anchored singleton and range forms in both languages and ignore incidental numbers in subtitles. Test both formats, mixed spans, chapter boundaries and missing coverage. Preserve global preamble and a compact end-state target.

**Spend.** Zero model cost. Removes unrelated outline input and may avoid selector calls. Output unchanged.

### 3. Make settlement read evidence once · State tracking and prompt deduplication

**Evidence.** `agents/writer.ts:416–440,590–610` passes the intent and nearly all selected context, then appends `baseline.text + buildTouchedFactsBlock(...)`. `agents/settler-prompts.ts:54–69,95–110` serializes facts and all hooks, then repeats touched subjects, predicates and objects. `state/state-projections.ts:19–34` retains live facts and the latest closed fact for each key without a live value.

**Diagnosis.** A selected fact may appear as narrative context, baseline and touched-fact reminder. The settler also reads creative directions and plans that its own system prompt says cannot establish events. In a synthetic case with 49 active facts for one named character and 40-character values, the baseline cost about 1,915 estimated tokens and the touched block another 1,329.

**Change.** Use chapter prose, canonical baseline, prior unresolved state notes and a short list of relevant IDs. Mark touched records inline or emit only their IDs. Keep a lookup for archived hook details and preserve stored fact indices. Drop broad outlines, prose guidance and summary history from ordinary settlement. Retain operator corrections and precise disambiguating evidence. Keep the validator's omission check.

**Spend.** Removes most of a context copy and duplicate fact text. Output neutral. The existing correction path already demonstrates receipt reuse in `agents/settler-correction.ts:70–88,118–146`.

### 4. Give the existing auditor a small craft assignment · Reviewer tuning

**Evidence.** `packages/cli/src/commands/write.ts:59–68`, `harness/builtin-profiles.ts:15–20` and `skills/activations.ts:75–80` select required long-writing guidance by default. Story review is recommended. `agents/continuity.ts:27–40,74–88,168–170` asks for a general audit and keeps the first `voice-drift*` as an observation. `packages/core/skills/inkos-long-writing/SKILL.md:18` reserves issues for noticeable contradictions. `agents/base.ts:110–153` provides detailed evidence and calculation tools.

**Diagnosis.** The skill already teaches causal scenes, visible change and rhythm. The audit gives no equally explicit task to locate the weakest scene. A fight can obey every stat rule while three exchanges accomplish the same thing. Tone review asks for one guide comparison. It cannot stand in for character differentiation, repeated structure or a missing turn. I found no hard-coded LitRPG weighting. The imbalance is in evidence, task specificity and what qualifies for repair.

**Change.** Replace generic audit wording with a compact instruction in the existing call.

> Trace the opening pressure, decisive choice and changed end state. Find the strongest passage where cutting a beat would lose nothing, a promised story line stalls, dialogue becomes interchangeable, or narration explains what the scene already showed. Cite the lines and the reader consequence. Suggest the smallest edit. Return no craft note if none is supported.

Include the last three to five chapter types, moods and actual changes. Flag repeated sentence openings, repeated long phrases and near-identical paragraph patterns locally. Send at most two candidate spans as line IDs, excluding recurring interface text and intentional refrains. Let the reviewer judge them. Preserve one guide-backed tone observation with the strongest evidence. Keep subjective preferences advisory. A missed explicit memo beat can use the existing issue path.

**Spend.** Trial budget of 150–300 added input tokens and at most one short additional craft note, with its normal evidence receipt. No additional full-chapter pass. Track how often editors accept the suggested edit.

### 5. Separate world facts, claims and character knowledge · Memory integrity

**Evidence.** `agents/settler-tool.ts:34–39` accepts `subject, predicate, object`. `state/state-reducer.ts:164–189` closes prior values by subject and predicate. `agents/writer.ts:455` sets `professionalGuidance:false` for settlement, so the linked `packages/core/skills/inkos-long-writing/references/state-projection.md` cannot be relied on there. `agents/settler-prompts.ts:17–19` distinguishes intentions from completed events.

**Diagnosis.** “The guard says the vault is empty” may be true as speech and false as world state. Free text can express the distinction, but nothing prevents a claim from closing a verified fact or becoming knowledge available to every viewpoint. Earlier minor state notes reach settlement after drafting via `pipeline/runner.ts:1593` and `agents/writer.ts:429`.

**Change.** Add a short explicit rule to settlement and validation. Record speech as an attributed claim unless independently established. For disputed information only, add a kind, holder or audience, and source chapter/line. Include kind and holder in replacement identity throughout reduction, replay and correction. Treat old rows as legacy evidence. Pin the active viewpoint's knowledge and relevant unresolved warnings before drafting. Keep author-only truth separate from what a character may say or act on. Test a lie, conflicting witnesses, later discovery and correction.

**Spend.** Small additional state output for contested claims and bounded input for relevant witnesses. No new call. High leverage for intrigue and long-delayed reveals.

### 6. Validate the summary that becomes future memory · State and planning

**Evidence.** `agents/settler-tool.ts:24–32,51–57,129–145` requests `postSettlement` plus a chapter summary. `agents/state-validator.ts:15–45,211–244` compares facts and hooks. The summary is absent from these targets. `state/state-reducer.ts:48–58,205–215` checks chapter identity and duplicates. `utils/memory-retrieval.ts:187–202` indexes characters, mood and chapter type, but `agents/composer.ts:712–719` renders only `[summary.title, summary.events, summary.stateChanges, summary.hookActivity]`.

**Diagnosis.** Accurate state and a misleading recap can coexist. A planned betrayal may enter a recap as completed. The writing worker also loses useful signals about scene mix and emotional progression. The normal persisted delta omits the separate change account.

**Change.** Replace the redundant change account with one concise, evidence-linked decision and consequence inside the summary. Derive the title from the saved draft. Validate the summary's new claims against the chapter during the existing projection check, including corrections. Allow a summary-only correction. Surface recent type, mood and lasting change in a short table. Record durable changes in a speaker's voice only when the story establishes them.

**Spend.** One compact summary added to validator input. Fewer repeated output fields. Reuse those fields for finding 4. No new review pass.

### 7. Route skill references by task and number candidates once · Prompt deduplication

**Evidence.** `agents/base.ts:226–264,294–310` defaults to full professional guidance. `agent/skill-tool.ts:221–259` loads every literal linked file with `loadLinkedSkillResources(activation.skill)`. I verified all three links load. The long-writing body is about 1,061 estimated tokens, foundation design 620, progression 792 and projection 658. `agents/composer.ts:404–418,428–450,474–497` supplies IDs in candidates and again in `candidateIndex`.

**Diagnosis.** A selector returning integers can receive about 3,131 tokens of method text before optional retrieval. The worker doing actual projection opts out. A synthetic 100-candidate state selection added about 1,692 tokens for its second index alone. The semantic compressor also inherits the general method at `agents/semantic-context-compiler.ts:37–76`.

**Change.** Split required shared rules from explicit per-worker resources. Use task-only selection and compression, passing the actual task and authority constraints explicitly. Preserve project overrides. Number candidates inline and map ordinals to source IDs in host code. Retain the integer schema and bounds. Keep foundation guidance for setup, progression for planning and drafting, and the essential knowledge rules for projection. Place stable method text before changing book data where the provider supports prefix reuse.

**Spend.** Roughly 1,278 removable linked-reference tokens per creative call that only needs progression. Larger conditional gains for selectors. No added output. Treat cache hits as a separately measured benefit.

### 8. Remove the second memo and repeated evidence · Prompt deduplication

**Evidence.** `agents/composer.ts:613–629,734–746` inserts `runtime/chapter_memo`. `agents/writer.ts:531–557` excludes direction and style, then emits both `briefNarrative` and `contextSections`. `utils/narrative-control.ts:17–29,47–66` prints both bodies. A 2,000-character marker memo appeared twice. Removing the context entry saved about **540 input tokens**.

**Diagnosis.** Repetition gives an early plan extra weight over the actual preceding scene. Referenced hooks can also repeat as generic hooks and summary excerpts. The writer repeats the target and anti-padding rule at `agents/writer-prompts.ts:47–50` and `agents/writer.ts:616–632`.

**Change.** Filter the memo from the writer's generic entries only. Preserve thread IDs and the auditor's memo. Render each hook once by ID, linking to already-present summary rows while preserving unique notes. Group identical source reasons and protection labels in a heading. Keep one final length block with bounds. Snapshot the final system and user messages in both languages and assert one occurrence per source marker.

**Spend.** Saves one memo, redundant labels and overlapping evidence per chapter. Output unchanged. The existing style-guide exclusion and planner seed deduplication should stay.

### 9. Give the prose writer the previous scene's ending · Narrative continuity

**Evidence.** `utils/planning-materials.ts:21–48` names the function `readPreviousEndingExcerpt` but executes `return body` after stripping the title. `agents/planner.ts:73–87` adds the whole previous chapter to the planner's local package. `pipeline/runner.ts:2160–2175` hands a newly composed package to the writer.

**Diagnosis.** The planner gets every paragraph. The writer has no guaranteed verbatim handoff for the last speaker, physical position, unfinished gesture or syntax. Summaries preserve events more readily than cadence.

**Change.** Provide both workers a shared tail ending on a scene or paragraph boundary. Trial 300–500 tokens, plus the last known location, action and unresolved question if needed. Retrieve earlier passages on demand for explicit callbacks or ambiguous scene boundaries. Direct the writer to continue the consequence without recapping the tail.

**Spend.** For a previous chapter of P tokens and a tail of T tokens, combined input changes by about `2T − P` before exceptional retrieval. Output neutral.

### 10. Plan to the actual length and protect the scene turn · Planning and repair

**Evidence.** `agents/planner.ts:90–99` plans for `input.book.chapterWordCount`. `pipeline/runner.ts:1555–1573` resolves word overrides and author bounds after planning. `agents/planner-tool.ts:3–7` asks for a free-form Markdown body. `agents/writer.ts:196–231` invokes `reviseChapter(..., "rewrite", ...)` with a length-only context for hard misses.

**Diagnosis.** An ambitious plan for the default length can force a shorter requested chapter to squeeze out the turn or aftermath. The repair can regenerate all prose without the ordinary memo, style guide or book-rule context.

**Change.** Resolve the chapter length once before planning. Pass the same contract to both workers. Replace free-form elaboration with a few scene lines covering pressure, choice, consequence and approximate share of space. Name which noncombat objective advances when the brief calls for it. For small hard misses use the existing range-edit machinery on one expendable or underdeveloped beat, with style and protected facts. Recount deterministically and fall back to a full repair only when necessary.

**Spend.** Neutral planning input, potentially shorter memo output. A local replacement saves most of a chapter's output when a repair is needed. Do not trigger repair for a soft target alone.

### 11. Expand the foundation where the story needs depth · Setup decomposition

**Evidence.** `agents/architect.ts:273–345` uses `Math.min(8192, ...)` with `recoverOutputLimit:true` for frame plus all volumes, provider default for details, 2,048 for cast inventory and 8,192 for opening cards of about 80–120 English words each. `agent/claude-code-worker.ts:502–524` permits one doubled retry on an explicit output-limit failure without submission. `agents/architect-tool.ts:9–35` asks for a “brief, readable plan” and checks contiguous coverage.

**Diagnosis.** I found no run evidence proving silent truncation. The contract itself rewards concise coverage. For an explicitly requested 200-entry plan, the first cap allows at most about 41 tokens per entry before the frame, schema overhead and thinking. A broad volume-level plan has much more room. Valid chapter ranges say little about causal depth. The cast index sees generated material at `agents/architect.ts:327–334` and can miss a brief-mandated character omitted from the outline.

**Change.** Keep the staged pipeline. Request one binding world constraint, its price, and a character who can exploit it for each major source of conflict. Require each volume's irreversible decision, fallout and changed options. Preserve named brief requirements in cast selection. Give principals a concrete contradiction, private knowledge and speech distinction within the existing card length. Expand just the opening arc or a weak volume from the compact spine. When the user requires every chapter up front, batch by volume and validate the joined span. Log per-stage cap, completion usage, stop reason, accepted ranges and retries before increasing caps.

**Spend.** Typically neutral for the existing passes. Selective expansion adds setup input and output once per affected arc. A full requested detailed outline costs more output. Avoid a mandatory extra worldbuilding pass for every book.

### 12. Share a compact rules and voice contract · Authority and style

**Evidence.** `agents/architect.ts:151–155` saves both `book_rules.md` and `book_rules.json`. `agents/writer-prompts.ts:17–26,60–69` renders structured locks alongside the Markdown and full guide. Prohibitions are inside `if (!protagonist) return ""`. The ordinary composer list at `agents/composer.ts:631–651,734–746` includes the guide but no dedicated book rules. Existing-chapter review adds Markdown rules at `pipeline/runner.ts:2383–2396`. The guide's 1,200-word or 2,000-character cap is advisory at `agents/style-guide.ts:62–63` and `pipeline/runner.ts:694–725`.

**Diagnosis.** The writer, planner and first auditor may have different evidence for what constitutes a violation. A JSON-only prohibition can disappear without a protagonist. Long guides spend tokens on absent speakers. Guide creation can also fail while the book continues.

**Change.** Build one versioned view of hard rules with source IDs, including independent prohibitions, POV and relevant exceptions. Preserve unique Markdown rules and flag conflicts. Supply the same view to planning, writing, review and repair. Give planning just the voice constraints that affect scene design. Give drafting and review the narrator, active voices and one or two exact exemplars. Keep the full approved guide available and report missing coverage honestly.

**Spend.** Modest added input for rules in planning and first review, offset by shorter guide views and removal of overlapping rule text. No recurring generation call.

### 13. Distinguish an explicit rewrite from a default revision · Revision policy

**Evidence.** `packages/cli/src/commands/revise.ts:56–72` supplies a fallback instruction and computed mode. `pipeline/revise-mode.ts:14–18` returns `DEFAULT_REVISE_MODE`, defined as `"rewrite"` at `agents/reviser.ts:27`. `harness/tools/longform-production.ts:310` forwards the instruction. `pipeline/runner.ts:1127–1166` treats nonempty direction or rewrite mode as explicit.

**Diagnosis.** A bare revision can rewrite a chapter with no current issue, including when the only note concerns tone. This is a separate user-invoked operation. The cost includes new prose, settlement and review.

**Change.** Carry flags for an author-supplied brief and explicitly selected mode. For an unqualified request, reuse hash-matched issues, refresh a missing or stale audit once, and return the current findings if no issue warrants repair. Retain explicit creative rewrites and directed voice fixes. Document the default behavior change.

**Spend.** Avoids full output and follow-up calls on clean chapters. A stale audit may add one review. No change to ordinary chapter generation.

## Verification and rollout

Five targeted Vitest suites passed, **58 tests** in total. They were `writer-prompts`, `volume-sections`, `state-projections`, `style-guide-gate.flow` and `review-cycle-gate.flow` under `packages/core/src/__tests__/`. The duplicate memo and singleton-volume reproductions were separate local probes against source. Passing existing tests does not cover those cases.

1. **Freeze prompt evidence.** Capture final messages and tool schemas in fixtures for chapters 5, 50 and 100. Record estimated tokens by source and worker, duplicate spans, retrieved IDs and actual provider usage separately for fresh input, cache reads, cache creation, output and retries. Preserve source IDs for review citations.
2. **Ship deterministic fixes first.** Test singleton volumes, memo count, typed-ID stability, missing protagonist and length overrides. Compare complete and reduced retrieval against a fixture with an alias, closed fact, old promise, intentional lie, secret witness and delayed reveal.
3. **Run a paired story trial.** Use the same saved checkpoint, model, effort, brief and target length. Include an action-heavy sequence, an intrigue sequence and a quiet aftermath. Blind readers to the variant. Score scene necessity, distinct dialogue, earned turns, information boundaries and ending pressure. Track missed binding constraints and supported versus dismissed findings. Compare total tokens per accepted chapter including retries and revisions. Reject a cheaper configuration that loses a required payoff or leaks a secret.
