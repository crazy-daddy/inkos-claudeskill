# InkOS Normal Multi-Chapter Book Pipeline: Narrative Quality per Token Audit

## Executive Summary

Across the standard multi-chapter book pipeline (`initBook` -> `Planner` -> `Composer` -> `Writer` -> `Settler` -> `ContinuityAuditor` -> `StateValidator` -> `Reviser`), narrative quality degrades and token spend balloons from three compounding architectural root causes:

1. **Broken Prompt Economics & Cache Invalidation:** Four separate dynamic mutations sit inside `systemPrompt` (including per-turn `workerBudget` counters and query-dependent FTS5 skill chunks), busting KV/prompt caches across turns and chapters. Meanwhile, `Composer`'s 50%-window threshold (~48k–84k tokens) dumps **100% of book history** into 4+ calls/chapter through Ch 50+, and `inkos-long-writing` injects ~3.3k–3.5k tokens of cross-phase skill docs into every `professionalGuidance: true` call—including `Composer`'s tiny index selectors.
2. **Craft-Blind Review & Unstructured Planning:** `inkos-story-review` (`review-matrix.md`) is **never activated** during `inkos write next` or `inkos auto`. `REVIEW_FINDING_CRITERIA` hard-codes numeric/ledger slips as always `issue` while locking pacing bloat, flat tension arcs, and repetition into non-actionable `observation`s. The recent `voice-drift` patch is narration-only, hard-capped to 1 non-blocking observation, and never fed forward to Chapter N+1.
3. **Asymmetric Context & Premature State Settlement:** `WriterAgent` receives **zero verbatim prose** from Chapter N-1 (while `Planner` receives the entire 3k-word body), `book_rules.md` is omitted from `Planner` and `Auditor`, `Settler` runs *inside* `WriterAgent` on the frontier prose model *before* review, and bare `inkos revise` has a live CLI bug that forces unintended whole-chapter rewrites on clean chapters.

**Quantified Impact (Clean Ch 25–50 Average):**
- **Direct Input Token Reduction:** **~20,000–38,000+ input tokens/chapter** saved (~1.0M–1.9M+ tokens over a 50-chapter book; **2M–4M+** on 100+ chapter books once semantic selectors engage).
- **Effective Cost Reduction with Prefix Caching + Model Tiering:** **~55–75% total API spend reduction** per chapter, while directly fixing pacing bloat, voice drift, chapter-to-chapter continuity, bluff/subtext tracking, and setup outline truncation.

---

## Ranked Recommendations (Story Quality Impact vs. Token Cost)

### Tier S — Highest Leverage (Major Quality Gains + Massive Token Savings)

---

#### 1. Fix Four System-Prompt Cache Busters & Enforce a 3-Tier Prompt-Caching Hierarchy
- **Category:** Prompt Caching / Cross-Cutting Architecture
- **Code Reference:**
  - `packages/core/src/agents/base.ts:234-263` (`prepareWorkerMessages`) & `packages/core/src/agents/base.ts:299-317` (`appendActivatedSkillGuidance`)
  - `packages/core/src/agents/writer-prompts.ts:17-37` (`buildWriterSystemPrompt`)
  - `packages/core/src/agent/worker-agent.ts:442-446` (`runWorkerAgentTool`) & `packages/core/src/agent/claude-code-worker.ts:382-386` (`workerPrompt`)
  ```ts
  // base.ts:234-237 — volatile request prepended at index 0 before static rules
  if (professionalGuidance === true && authorRequest?.trim())
    messages = [{ role: "system", content: [...].join("\n\n") }, ...messages];
  // worker-agent.ts:442-446 — mutates systemPrompt on EVERY tool turn!
  systemPrompt: [context.systemPrompt, "Complete the task...",
    JSON.stringify({ workerBudget: { response: modelTurns, maxResponses: maxResultTurns, ... } })
  ].join("\n\n")
  ```
- **Diagnosis:** Four separate volatile blocks mutate `systemPrompt` on every chapter or every tool turn: (a) `authorRequest` is prepended at index 0; (b) `lengthContract` (with per-chapter target overrides) sits *above* static `book_rules.md` and `style_guide.md`; (c) `hydrateActivatedSkillGuidance` runs FTS5 BM25 against the per-chapter `user` message and appends varying reference chunks into `system`; (d) `workerBudget.response` increments (`1 -> 2 -> 3`) inside `systemPrompt` on every turn of `Settler`, `ContinuityAuditor`, and `StateValidator`. Every multi-turn agent and consecutive chapter misses KV/prompt cache on its entire 14k–40k+ token prefix.
- **Proposed Fix:** Enforce a strict **Static-Before-Volatile 3-tier prefix order** across all workers:
  1. **Tier 0 (Book-Immutable System Prefix):** Role-scoped static skill + `book_rules.md` + `style_guide.md`.
  2. **Tier 1 (Chapter-Static Prefix):** Canonical selected context block (reused identically across Writer/Auditor/Reviser turns).
  3. **Tier 2 (Turn-Volatile Tail in `user` / `toolResult`):** Move `authorRequest`, `lengthContract`, FTS5 skill hits, `chapter_memo`, and `workerBudget` (put turn counts in `toolResult` as `claude-code-worker.ts:259` already does) out of `systemPrompt`.
- **Expected Impact:** Unlocks **75–85%+ KV-cache read hits** across multi-turn tool loops (`Settler`, `Auditor`, `StateValidator`) and across consecutive chapters within the 5m cache TTL (`spawn.ts:139`), cutting effective input cost by ~40–60% with zero quality loss.

---

#### 2. Role-Scope Skill Hydration: Stop Broadcasting 3.5k-Token Cross-Phase Docs, Wire `inkos-story-review` Into `write next`, and Deliver `state-projection.md` to `Settler`
- **Category:** Skill Routing / Prompt Dilution / Token Bloat
- **Code Reference:**
  - `packages/core/src/agent/skill-tool.ts:228-261` (`hydrateActivatedSkillGuidance`, `loadLinkedSkillResources`)
  - `packages/cli/src/commands/write.ts:59` & `packages/cli/src/commands/auto.ts:75` vs. `packages/cli/src/commands/revise.ts:61`
  - `packages/core/src/agents/composer.ts:486-495` (`submitSelectedSources`) & `packages/core/src/agents/writer.ts:455` (`settle`)
  - `packages/core/src/agents/continuity.ts:81` (`auditChapter`)
  ```ts
  // skill-tool.ts:251 — loads ALL backticked references unconditionally for every worker
  const paths = [...new Set([...skill.body.matchAll(/(?:`|\]\()((?:references|examples)\/[^`\n)]+\.(?:md|txt))(?:`|\))/g)].map(match => match[1]!))];
  // write.ts:59 — omits { includeRecommended: true }, so inkos-story-review is NEVER loaded!
  const activatedSkills = await resolveCliProfileSkills(root, "longform-novel");
  ```
- **Diagnosis:**
  1. `loadLinkedSkillResources` unconditionally injects `inkos-long-writing/SKILL.md` (4.4k chars) + **all 3** linked references (`foundation-design.md`, `reader-contract-and-progression.md`, `state-projection.md`) + FTS5 hits = **~3,275–3,550 tokens** into `Architect`, `Planner`, `Writer`, `ContinuityAuditor`, `Reviser`, and even `ComposerAgent`'s index-selector calls (`submitSelectedSources` leaves `professionalGuidance: true`, burning up to ~34k tokens/chapter when selectors trigger).
  2. Conversely, `Settler` (`writer.ts:455`) and `StateValidator` pass `professionalGuidance: false`, so **`state-projection.md` (658 tok) never reaches Settler** while polluting 5+ agents that don't settle state.
  3. `write next` and `auto` never activate `inkos-story-review` (`review-matrix.md`) or `inkos-story-deslop`, so `ContinuityAuditor` runs blind to its own genre-calibrated pacing/arc/deslop rubric while reading book-setup and state-projection docs instead.
- **Proposed Fix:**
  1. Set `professionalGuidance: false` on `ComposerAgent.submitSelectedSources` (`composer.ts:494`) and `SemanticContextCompilerAgent` (`semantic-context-compiler.ts:37,62`).
  2. Replace flat skill broadcasting in `PipelineRunner.currentActivatedSkills` (`packages/core/src/pipeline/runner.ts:293-297`) and `loadLinkedSkillResources` with an explicit **role-to-resource map**:
     - `architect` -> `foundation-design.md` only
     - `style-guide` -> `inkos-style-guide/SKILL.md` only (drop forced `inkos-long-writing`)
     - `planner` / `writer` -> `reader-contract-and-progression.md` + `scene-dialogue-and-length-budget.md`
     - `auditor` -> `inkos-story-review` (`review-matrix.md`) + `inkos-story-deslop` (`semantic-cleanup.md`)
     - `settler` -> `state-projection.md` only (without craft body)
     - `reviser` -> editing excerpt + `inkos-story-deslop`
- **Expected Impact:** Saves **~5,000–7,500 tok/chapter** on early books (**~250k–375k tok over 50 chapters**) and **up to ~40k tok/chapter** once semantic selectors trigger, while immediately activating `review-matrix.md` and `semantic-cleanup.md` on every drafted chapter.

---

#### 3. Replace the 50%-Window Full-Context Dump (~84k Tok Cliff), Implement `volume_summaries.md`, and Prune `Settler` / `promptFacts` Bloat
- **Category:** Context Rot & Unbounded Scaling
- **Code Reference:**
  - `packages/core/src/agents/composer.ts:376-392` (`completeContextWithinBudget`)
  - `packages/core/src/state/state-projections.ts:19-35` (`promptFacts`)
  - `packages/core/src/agents/settler-prompts.ts:54-70` (`buildSettlementBaseline`) & `packages/core/src/agents/writer.ts:589-614` (`buildSettlerGovernedControlBlock`)
  - `packages/core/src/utils/memory-retrieval.ts:74` (`volume_summaries.md`)
  ```ts
  // composer.ts:382 — dumps 100% of book history up to ~83.6k tokens on 200k models!
  const contextAllowance = Math.floor((budget.contextWindowTokens - Math.max(0, budget.reservedOutputTokens)) / 2);
  // settler-prompts.ts:63 — sends ALL resolved/superseded hooks forever
  hooks: baseline.hooks,
  ```
- **Diagnosis:**
  - Through Chapter 40–70, total story artifacts sit at ~35k–55k tokens—still under `completeContextWithinBudget`'s 50% window ceiling (~48k–84k tok). `Composer` therefore silently disables selection and dumps **every historical summary, active + expired fact (`keptClosed` grows forever), unresolved hook, role card, and outline** into `Planner`, `Writer`, `Settler`, and `Auditor`.
  - `volume_summaries.md` is read by `memory-retrieval.ts:74`, formatted by `composer.ts:728`, and checked by `governed-context.ts:26`, **but nothing in the codebase ever writes or updates it**, leaving zero hierarchical memory compression at Ch 50–200.
  - `Settler` suffers **3x state duplication**: it gets `governedControlBlock` (full `selectedContext` including non-evidence `story_frame.md`, `volume_map.md`, `author_intent.md`, summaries, facts, hooks—risking outline leakage), THEN `buildSettlementBaseline` JSON (all facts + **all resolved/superseded hooks**), THEN `buildTouchedFactsBlock` re-serializing touched fact JSON a 3rd time.
- **Proposed Fix:**
  1. Cap `completeContextWithinBudget` to a tight narrative-attention ceiling (`Math.min(10_000, Math.floor(remaining / 4))` or `chapterNumber <= 8`), switching to deterministic tiered selection: always pin last `N=6–8` chapter summaries + BM25 top-K older summaries + active/memo-referenced hooks and roles.
  2. Implement automatic **volume-summary compaction** at volume boundaries (or every 15–20 chapters) writing `story/volume_summaries.md`.
  3. Expire `keptClosed` facts from `promptFacts` after a 3–5 chapter grace window (`chapter - fact.validUntilChapter <= 5`).
  4. Strip non-evidence planning docs (`story_frame`, `volume_map`, `author_intent`, `chapter_summaries`, `chapter_memo`) and duplicate `current_state`/`pending_hooks` from `Settler`'s `governedControlBlock`; filter `resolved`/`superseded` hooks out of `buildSettlementBaseline` (keep a tiny ID-only list if needed); replace `buildTouchedFactsBlock` with `touched: true` tags or an ID list.
- **Expected Impact:** Saves **~15,000–35,000+ tokens/chapter** at Ch 30–50 (**~50–70% context reduction**), eliminates outline-leakage `StateValidator` retries, and prevents Ch 50+ attention rot.

---

#### 4. Decouple `Settler` from `WriterAgent`, Reorder Pipeline to `Draft -> Pre-Check -> Review -> Settle`, Gate `StateValidator`, and Enable Model Tiering
- **Category:** Pipeline Architecture & Cost Tiering
- **Code Reference:**
  - `packages/core/src/agents/writer.ts:237-261` (`WriterAgent.writeChapter` Phase 2)
  - `packages/core/src/pipeline/runner.ts:1580-1670` (`_executeNextChapterLocked`)
  - `packages/core/src/models/project.ts:86-123` (`AgentLLMOverrideSchema`, `modelOverrides`)
  ```ts
  // writer.ts:242 — Settler runs INSIDE WriterAgent using Writer's frontier model/effort, BEFORE review!
  const settleResult = await this.settle({ book, bookDir, ... });
  // runner.ts:1601, 1645 — Review runs AFTER settlement; StateValidator runs unconditionally on every chapter
  const reviewResult = await reviewChapterDraft({ ... });
  const validator = new StateValidatorAgent(this.agentCtxFor("state-validator", bookId));
  ```
- **Diagnosis:**
  1. `Settler` is hard-coupled inside `WriterAgent.writeChapter` using `WriterAgent`'s `this.ctx`. Even though `project.ts:123` supports per-role `modelOverrides` (including `model` and `effort`), **you cannot route `settler` to a fast/cheap extraction model or `effort: "low"`** without downgrading creative prose drafting.
  2. Running `Settler` *before* `reviewChapterDraft` means any chapter flagged with an `issue` (or repaired) either commits broken facts into `current_state.json` or pays to settle twice.
  3. `StateValidatorAgent` (a 1–16 turn LLM loop with full chapter + truth snapshot) runs unconditionally on **100% of chapters**, even when Settler's delta is small, schema-clean, and untouched by any review issue.
- **Proposed Fix:**
  1. Extract `Settler` out of `WriterAgent.writeChapter` into its own `this.agentCtxFor("settler", bookId)` stage in `runner.ts`.
  2. Reorder `_executeNextChapterLocked` to: **Plan -> Draft -> Deterministic Pre-Checks -> `ContinuityAuditor` -> (Optional 1x local `spot-fix` auto-repair if `issue` with `repairScope === "local"`) -> `SettlerAgent` -> Deterministic Delta Invariant Check -> `StateValidatorAgent` (ONLY triggered on anomaly: expired active plot fact, large numeric delta, hook status conflict, or auditor continuity/knowledge finding)**.
  3. Recommend default tiering presets in `modelOverrides`: frontier model for `planner`, `writer`, `auditor`, `reviser`; fast/cheap model (or `effort: "low"`) for `composer`, `settler`, `state-validator`, `reviser-range-selector`.
- **Expected Impact:** Eliminates `StateValidator` on ~70–80% of clean chapters (~10k–25k tok/ch saved), prevents double-settlement on repaired drafts, prevents canon poisoning across `--count N` / `auto` runs, and cuts mechanical-extraction token cost by 3x–5x via model tiering.

---

### Tier A — Direct Prose Craft, Continuity & Narrative-Engine Fixes

---

#### 5. Rebalance `ContinuityAuditor` Rubric & Tooling Away from LitRPG Ledger Pedantry Toward Structural Craft
- **Category:** Reviewer Rubric & Mechanics Over-Indexing
- **Code Reference:**
  - `packages/core/src/agents/correction-severity.ts:4-9` (`BLOCKING_CASES`, `REVIEW_FINDING_CRITERIA`)
  - `packages/core/src/agents/review-tool.ts:23` (`SourcedReviewToolSchema`)
  - `packages/core/src/agents/base.ts:127-152` (`submitSourcedReview`)
  ```ts
  // correction-severity.ts:4,9 — embedded directly into the record_review_observation tool schema!
  export const BLOCKING_CASES = "a wrong number in a resource ledger; wrong ownership or location of something the plot depends on; a wrong statement of what a character knows; a wrong hook status";
  export const REVIEW_FINDING_CRITERIA = `issue: the text contradicts an established fact, the chapter's own text, a book rule or the chapter memo, and a reader would notice; ${BLOCKING_CASES} is always an issue. observation: anything else worth noting, including compatible readings and style alternatives. Only issues start a revision.`;
  ```
- **Diagnosis:** The tool schema itself forces arithmetic/ledger/ownership/clock slips to **always be `issue`** while classifying every craft defect not literally contradicting a rule (excessive combat/stat-sheet padding, missing chapter turn/reversal, unearned payoff, stagnant scheming, flat dialogue subtext, trope repetition) as `observation`—which cannot trigger revision. Combined with 3 literal-verification tools (`calculate_review_values`, `measure_review_quote`, `calculate_story_interval`) and a dedicated arithmetic paragraph in `base.ts:127`, the auditor behaves like a LitRPG spreadsheet accountant rather than a story editor.
- **Proposed Fix:**
  1. Add a typed `dimension` enum (`"continuity" | "pacing_bloat" | "arc_tension" | "voice_dialogue" | "repetition"`) to `record_review_observation` and update `REVIEW_FINDING_CRITERIA` so **structural craft failures** (no meaningful turn/exit-shift, >35–40% redundant recap/stat-block/filler combat padding, unearned resolution, or broken scene causality) qualify as `issue` (`repairScope: "structural"` or `"local"`).
  2. Reserve `BLOCKING_CASES` strictly for `StateValidatorAgent`; demote plot-inconsequential minor arithmetic/clock slips in prose review to `observation` unless plot-dependent.
  3. Attach the 3 calculation/measurement tools and `base.ts:127`'s arithmetic system block **only** when deterministic pre-checks detect numeric/ledger/calendar deltas in the draft.
- **Expected Impact:** Redirects ~30–50% of auditor attention and tool turns from trivial arithmetic to pacing, tension, and subtext; saves ~420 tok/turn in unused tool schemas/instructions on non-numeric chapters.

---

#### 6. Upgrade the `voice-drift` ("Tone") Patch to Cover Dialogue, 2-Tier Severity, Dedicated Source Isolation, and Ch N -> N+1 Guardrails
- **Category:** Tone / Voice Drift Evaluation
- **Code Reference:**
  - `packages/core/skills/inkos-long-writing/SKILL.md:18` (commit `9c42d209`)
  - `packages/core/src/agents/continuity.ts:27-41` (`VOICE_DRIFT_CODE`, `foldVoiceDrift`) & `packages/core/src/agents/continuity.ts:83-87`
  - `packages/core/src/pipeline/re-review.ts:34-43` (`alreadySeenFindings`) & `packages/core/src/agents/style-guide.ts:115` (`## Exemplars (provisional)`)
  ```ts
  // SKILL.md:18 — narration-only, capped to 1 observation, never an issue
  "When the governed context has a style guide, compare the narration with its rules and exemplars and report drift as at most one observation with code voice-drift that quotes the guide rule and the worst passage, never as an issue."
  // continuity.ts:34-38 — silently drops findings #2..N and strips repairScope
  if (!observation.code.startsWith(VOICE_DRIFT_CODE)) { result.push(observation); continue; }
  ```
- **Diagnosis:** The recent `9c42d209` tone patch has five blind spots: (1) checks *narration only*, missing dialogue homogenization across characters despite `style_guide.md`'s `## Voices` section; (2) `foldVoiceDrift` collapses multi-scene voice collapse to 1 toothless `observation` with no `repairScope`; (3) **zero Ch N -> Ch N+1 feedback loop**—unlike `looseEndsBlock` (`runner.ts:1593`), Chapter N-1's `voice-drift` is never passed to Chapter N's writer, so drift compounds silently in multi-chapter runs; (4) `style_guide.md` is buried inside the monolithic `governed-context` JSON string, and non-exact codes (`tone-drift`, `register-shift`) bypass `foldVoiceDrift` and `runner.ts:1135`; (5) `alreadySeenFindings` suppresses `voice-drift` on re-review even when an explicit revise was asked to fix voice, and provisional exemplars (`## Exemplars (provisional)`) anchor reviews to synthetic LLM prose until manually refreshed.
- **Proposed Fix:**
  1. Pass `style_guide.md` as its own named source (`sourceId: "style-guide"`) to `ContinuityAuditor` and check **both narration register/rhythm AND character dialogue distinctness (`## Voices`)**.
  2. Introduce a 2-tier voice rubric: localized `voice-drift` (`observation` -> automatically forwarded as a 2-line ~40-token `"Voice guardrail from Ch N-1"` into **Chapter N+1's Writer prompt**, stopping cumulative drift at zero extra LLM calls) vs. pervasive `voice-collapse` (`issue` with `repairScope`, triggering repair).
  3. Exclude `voice-drift` from `alreadySeenFindings` when the revise instruction targets voice/style, and surface a CLI nudge after Ch 3 if `## Exemplars (provisional)` is still present.
- **Expected Impact:** Stops multi-chapter voice decay for **~40 tokens/chapter** (0 extra LLM calls on clean/mild chapters) while catching severe POV/dialogue collapse.

---

#### 7. Upgrade Free-Form `ChapterMemo` Into a Structured Scene-Beat Contract + Pre-Draft Gate (and Fix Context-Stripped Length Repair)
- **Category:** Structural Beat Planning vs. Prose Drafting
- **Code Reference:**
  - `packages/core/src/agents/planner-tool.ts:3-7` (`ChapterMemoToolSchema`)
  - `packages/core/src/agents/writer.ts:198-229` (`WriterAgent.writeChapter` length repair)
  ```ts
  // planner-tool.ts:3-7 — unstructured Markdown body allows bloated synopses or flat arcs
  export const ChapterMemoToolSchema = Type.Object({ goal: Type.String(...), body: Type.String(...), threadRefs: Type.Array(...) });
  // writer.ts:202-211 — length miss triggers full "rewrite" AND strips style_guide, book_rules, roles, state!
  const repaired = await new ReviserAgent(this.ctx).reviseChapter(bookDir, creativeSubmission.content, chapterNumber, [], "rewrite", book.genre, {
    ... contextPackage: { chapter: chapterNumber, selectedContext: [{ source: "length-check", ... }] }
  });
  ```
- **Diagnosis:**
  1. Free-form `ChapterMemo.body` does not enforce scene-type variety, resistance/conflict, a turn/reversal, or an exit shift. In practice, planners either write verbose beat-by-beat synopses (choking prose spontaneity by Ch 26) or loose goals that `Writer` pads with generic combat/stat-sheet filler to meet `chapterWordCount`.
  2. When a draft misses `minChapterLength`/`maxChapterLength`, `writer.ts:202-222` invokes a **full-chapter `"rewrite"`** (violating `scene-dialogue-and-length-budget.md:13`) while **stripping `contextPackage` down to a single `"length-check"` string**—dropping `style_guide.md`, `book_rules.md`, role cards, and `current_state` right before settlement.
- **Proposed Fix:**
  1. Upgrade `ChapterMemoToolSchema` (still 1 Planner call, ~400–600 output tok) to a compact structured beat contract: `{ goal, scenes: [{ sceneType: "scheme"|"confrontation"|"discovery"|"combat"|"dialogue"|"aftermath", budgetPct, povObjective, resistance, turn, exitShift, subtextOrBluff? }], threadRefs, endingHook }`.
  2. Run a **0-token deterministic Pre-Draft Gate** before calling `WriterAgent`: reject/re-plan the cheap 500-token memo if any scene lacks `resistance`/`turn`/`exitShift`, `budgetPct` deviates outside 90–110%, or the dominant `sceneType` repeats the prior 2 chapters (blocking 3-in-a-row combat/stat-pad chapters upstream).
  3. Fix `writer.ts:202-222` to pass the real `input.contextPackage` (preserving `style_guide.md` + `book_rules.md`) and use `"spot-fix"` when length deviation is <=20%.
- **Expected Impact:** Prevents flat tension arcs and combat/pacing bloat *before* burning 3,000-word draft + review + rewrite tokens; eliminates voice-destroying contextless length rewrites.

---

#### 8. Give `WriterAgent` & Post-Draft `Auditor` a True ~800-Word Chapter N-1 Ending Excerpt (Fixing Both Writer Blindness & Full-Chapter Bloat)
- **Category:** Immediate Continuity Routing / Token Savings
- **Code Reference:**
  - `packages/core/src/utils/planning-materials.ts:21-48` (`readPreviousEndingExcerpt`)
  - `packages/core/src/agents/composer.ts:599-749` (`collectSelectedContext`)
  - `packages/core/src/pipeline/runner.ts:1601-1612` (`reviewChapterDraft`) vs. `packages/core/src/pipeline/runner.ts:2351-2370` (`withPreviousChapterContext`)
  ```ts
  // planning-materials.ts:39-47 — returns the ENTIRE Chapter N-1 body despite its name!
  const body = markdown.split("\n").slice(1).join("\n").trim();
  if (!body) return undefined;
  return body;
  ```
- **Diagnosis:** `readPreviousEndingExcerpt` actually returns the **entire** Chapter N-1 body (~2,500–4,000 tokens). `PlannerAgent` receives all 4,000 tokens (right beside Ch N-1's summary), yet **`WriterAgent` and post-draft `reviewChapterDraft` receive ZERO verbatim prose from Chapter N-1** (while manual `inkos review` / `inkos revise` inject the entire Ch N-1 body). Consequently, `WriterAgent` loses immediate scene cadence, dialogue momentum, emotional residue, and exact physical/temporal handoffs, while post-draft review misses cross-chapter transition breaks and repeated opening hooks.
- **Proposed Fix:**
  - Slice `readPreviousEndingExcerpt` on paragraph boundaries to the **trailing ~600–800 words (~800–1,000 tokens)** + the **opening ~120 words** (for opening-pattern contrast).
  - Inject that compact tail consistently into `PlannerAgent`, `WriterAgent` (immediately before `Chapter Memo`, labeled as handoff continuity), and post-draft `reviewChapterDraft` (and use the same tail instead of the full Ch N-1 body in `withPreviousChapterContext` during scoped re-reviews).
- **Expected Impact:** **Net savings of ~2,000–3,500 tokens/chapter** on Planner + Re-review (**~100k–175k tok over 50 chapters**) while dramatically improving chapter-to-chapter prose continuity and catching transition/opening-hook breaks during `write next`.

---

#### 9. Insert Zero-Token Deterministic Pre-Checks + a Rolling Craft Ledger Before LLM Review
- **Category:** Deterministic Pre-Checks & Cross-Chapter Repetition Detection
- **Code Reference:**
  - `packages/core/src/pipeline/chapter-review.ts:48-53` (`reviewChapterDraft`)
  - `packages/core/src/agents/composer.ts:711-718` (`summaryEntries`)
  ```ts
  // chapter-review.ts:48-53 — ZERO prose/pacing/repetition checks before launching multi-turn LLM auditor
  const content = params.output.content;
  params.assertNotEmpty(content);
  const wordCount = countChapterLength(content, params.lengthSpec.countingMode);
  modelReview = await params.auditor.auditChapter(...);
  ```
- **Diagnosis:** Only `assertNotEmpty` and `countChapterLength` run before the expensive multi-turn `ContinuityAuditor`. Neither Planner, Writer, nor Auditor sees cross-chapter prose patterns (repeated 4-grams/crutch phrases, recycled opening/closing templates, stat-box/table token %, dialogue ratio, or 4 straight combat chapters). LLMs are poor at statistical counting across chapters, so repetition and LitRPG stat-bloat slip through undetected.
- **Proposed Fix:**
  1. Persist a lightweight deterministic **`story/state/craft_ledger.json`** (0 LLM tokens, updated on chapter save) tracking a rolling window of the last 6–8 chapters: opening/closing sentence templates, `sceneType` tags, dialogue %, Markdown table/bracketed-system-box %, sentence-length std-dev, and top repeated 4-grams (en) / 6-char phrases (zh).
  2. Run `runChapterPreChecks(content, { craftLedger, bookRules, styleGuide, memo })` before `ContinuityAuditor`, checking: (a) intra- and cross-chapter n-gram / opening-line repetition, (b) stat-box/table density & dialogue share outliers, (c) POV pronoun drift outside quotes & `book_rules.prohibitions` lexical hits, (d) `memo.threadRefs` entity coverage.
  3. Inject a compact ~150-token `<precheck_signals>` JSON block into `ContinuityAuditor` (and the rolling scene-type/opening digest into `PlannerAgent`).
- **Expected Impact:** **0 LLM tokens** to compute; surfaces hard quantitative evidence for stat-sheet bloat, trope/phrase repetition, and POV leaks, cutting exploratory auditor tool turns.

---

#### 10. Add Epistemic / Truth-vs-Bluff Layers to `CurrentStateFact` & Unfreeze Chapter 0 Role Cards
- **Category:** Hidden-State / Dramatic-Irony Tracking & Character Registry Rot
- **Code Reference:**
  - `packages/core/src/models/runtime-state.ts:58-65` (`CurrentStateFactSchema`)
  - `packages/core/src/state/state-reducer.ts:170-189` (`applyFactOps`)
  - `packages/core/src/agents/architect.ts:335-345` (`generateFoundationInStages`)
  ```ts
  // state-reducer.ts:178-182 — auto-expires prior fact on (subject, predicate) match!
  if (active(candidate) && candidate.subject === fact.subject && candidate.predicate === fact.predicate) {
    candidate.validUntilChapter = Math.max(0, delta.chapter - 1);
  }
  ```
- **Diagnosis:**
  1. `CurrentStateFact` is a flat `(subject, predicate, object)` triple with no epistemic scope, and `applyFactOps` auto-expires any prior fact matching `(subject, predicate)`. When a protagonist runs a bluff, hides true strength/identity, or characters hold asymmetric beliefs, `Settler` either **overwrites objective truth with the bluff** or invents fragmented ad-hoc predicates that break lookup.
  2. Role cards (`story/roles/*.md`) are generated once at Chapter 0 with *"present motive, knowledge, relationship pressure and limits"* and are **never updated** by the pipeline. By Chapter 50, `Composer` still feeds frozen Chapter 0 motives, dead relationships, and outdated knowledge boundaries into every agent, contradicting `current_state.json`.
- **Proposed Fix:**
  1. Extend `CurrentStateFactSchema` with optional epistemic fields: `truthLayer?: "objective" | "cover_bluff" | "character_belief"`, `holder?: string`, `knownBy?: string[]`; key auto-expiration on `(subject, predicate, truthLayer, holder)` and render `Objective Truth` vs. `Active Bluffs & Information Asymmetries` as separate prompt subsections.
  2. Keep `story/roles/*.md` strictly for **durable identity & voice** (core wound, speech register, tics, permanent traits) and render mutable character motives/knowledge/relationships dynamically from `current_state.json` (plus optional volume-boundary role-card refresh).
- **Expected Impact:** Eliminates Ch 0 vs. Ch 50 character contradictions and preserves scheming/bluff/dramatic-irony threads across 50+ chapters at negligible token overhead (~15–25 tokens per active bluff fact).

---

### Tier B — Setup Decomposition, Truncation & Live Pipeline Bugs

---

#### 11. Fix CLI `inkos revise` Fallback Instruction & `"rewrite"` Default Bug That Bypasses the Issue-Only Guard
- **Category:** Revision Loop Bug / Accidental Full-Chapter Rewrites
- **Code Reference:**
  - `packages/cli/src/commands/revise.ts:57-68`
  - `packages/core/src/pipeline/revise-mode.ts:14-19` (`pickReviseMode`) & `packages/core/src/agents/reviser.ts:27` (`DEFAULT_REVISE_MODE`)
  - `packages/core/src/pipeline/runner.ts:1127-1166` (`_reviseDraftMetered`)
  ```ts
  // revise.ts:68 — synthesizes non-empty instruction even when --brief is omitted!
  instruction: opts.brief?.trim() || "Revise the chapter from its persisted observations and Work authority.",
  // runner.ts:1127-1130 — both non-empty externalContext AND mode === "rewrite" make no-op guard unreachable!
  const explicitRevisionRequested = Boolean(effectiveExternalContext?.trim()) || editScope?.targetText !== undefined || mode === "rewrite" || mode === "rework";
  ```
- **Diagnosis:** Running bare `inkos revise <book>` (no `--brief`, no `--mode`) on a clean or observation-only chapter (e.g., only `voice-drift`) triggers **both** `pickReviseMode -> "rewrite"` AND `revise.ts:68`'s synthetic `instruction` string. That forces `explicitRevisionRequested = true`, making the issue-only no-op guard at `runner.ts:1154-1166` completely unreachable from the CLI and executing an unintended **whole-chapter `"rewrite"` + full settle + validate + re-review** (5–8 LLM calls, ~30k–60k+ tokens). Also, when `!explicitRevisionRequested`, `runner.ts:1138-1148` runs a full duplicate `ContinuityAuditor` pass ignoring cached observations already matching `currentReviewHash`.
- **Proposed Fix:**
  1. Make `instruction` optional in `ReviseChapterParams` (`longform-production.ts:58`) and pass `opts.brief?.trim()` (`undefined` when omitted) from `revise.ts:68`.
  2. In `revise-mode.ts:14-19`, return `"none"` (short-circuit) when `open.length === 0` and no explicit `--brief`/`--mode` is provided, instead of falling back to `"rewrite"`.
  3. In `runner.ts:1138-1148`, reuse cached observations from `chapterMeta.observations` when they already match `currentReviewHash`.
- **Expected Impact:** Eliminates 100% of accidental whole-chapter rewrites (~30k–60k tok saved per incident) and saves 1 full duplicate review (~10k–15k tok) per non-explicit `revise`.

---

#### 12. Decompose `initBook` Call 1 (`story_frame` vs. `volume_map`), Fix Broken `recoverOutputLimit` on Mid-Tool-Call Truncation, and Enrich Cast Cards
- **Category:** Setup Output Ceiling & Cascading Flattening
- **Code Reference:**
  - `packages/core/src/agents/architect.ts:273-345` (`generateFoundationInStages`)
  - `packages/core/src/agent/pi-stream.ts:338-348` (`observeModelStream`)
  - `packages/core/src/agents/architect-tool.ts:79-91` (`FoundationCastIndexToolSchema`, `foundationCastDocumentsToolSchema`)
  ```ts
  // architect.ts:290 — packs BOTH storyFrame AND 200-chapter volumeMap into one 8192-token cap
  { maxTokens: Math.min(8192, this.ctx.client.defaults.maxTokens), recoverOutputLimit: true }
  // pi-stream.ts:344 — partialTool is ALWAYS true on mid-tool truncation, making recoverOutputLimit dead on HTTP!
  if (retry && !partialTool && (!visible || budget.requiresToolResult) && budget.next > budget.current) {
  ```
- **Diagnosis:**
  1. Call 1 packs `storyFrame` AND all volumes covering `targetChapters` (default `200`) into a single `8192`-token output ceiling (which adaptive thinking tokens also consume on `claude-code`), causing rushed 1-sentence volume summaries across 200 chapters or mid-JSON truncation.
  2. On HTTP/Pi providers, `recoverOutputLimit: true` is **broken on mid-tool-call truncation**: `verifyStreamedToolArguments` adds truncated tool calls to `discardedToolOutputs`, setting `partialTool = true` and suppressing the retry branch at `pi-stream.ts:344`.
  3. Call 3 (`submit_foundation_cast_index`) has no upper bound on cast size, and Call 4 batches all opening role cards into one `8192`-token call *without* `recoverOutputLimit`, asking for `80–120 words` that omit speech register, verbal tics, sample dialogue, and public-facade vs. hidden-motive subtext—forcing Call 5 (`composeStyleGuide`) to invent `## Voices` out of thin air.
- **Proposed Fix:**
  1. Split Call 1 into **(1a) `submit_story_frame`** (world invariants, economic/power rules, central engine, ending destination; 8,192 cap) and **(1b) `submit_volume_map`** (arc beats + detailed Vol 1 cadence; 16,384–32,768 cap scaled to `targetChapters`).
  2. Fix `pi-stream.ts:344`: allow `increase_output_budget` retry when `budget.requiresToolResult && budget.next > budget.current` even if `partialTool` is true.
  3. Cap opening cast (`major <= 5`, `minor <= 8`), generate major cards separately (or in batches of 4–5 with `recoverOutputLimit: true`) using a structured template: `Public facade | Hidden motive | Knowledge boundary | Speech register & 2 sample lines`. Pass explicit `maxTokens` + `recoverOutputLimit: true` to Call 2 (`submit_foundation_details`) and Call 5 (`composeStyleGuide`), and localize `## 外部指令` in `architect.ts:55`.
- **Expected Impact:** Eliminates setup truncation crashes and discarded 8k-token retries, replaces thin 1-line 200-chapter outlines with real arc structure, and gives `style_guide.md` and Ch 1+ Writer real character voices from Chapter 1.

---

#### 13. Wire `book_rules` Into Planner & Auditor, Stop Copying Raw `--brief` Into Protected `author_intent.md`, and Seed Chapter-0 Baseline Facts & Arc-Tagged Hooks
- **Category:** Setup Artifacts Cascading Downstream
- **Code Reference:**
  - `packages/core/src/agents/composer.ts:631-697` (`collectSelectedContext` — omits `book_rules.md`)
  - `packages/core/src/agents/writer-prompts.ts:22-24` & `packages/core/src/agents/writer-prompts.ts:60-69` (`protagonistContract`)
  - `packages/core/src/pipeline/runner.ts:580-612` (`initBook` copies raw `--brief` into `protected` `author_intent.md`)
  - `packages/core/src/state/runtime-state-store.ts:53` (`facts: []`) & `packages/core/src/agents/architect-tool.ts:71-76`
  ```ts
  // writer-prompts.ts:60-69 — drops bookRules.prohibitions when protagonist is omitted; duplicates book_rules.md!
  if (!protagonist) return "";
  // runtime-state-store.ts:53 — Chapter 1 begins with zero structured facts
  currentState: CurrentStateStateSchema.parse({ chapter: 0, facts: [] })
  ```
- **Diagnosis:**
  1. `readBookRules` is ONLY called in `writer.ts`, and `Composer` omits `book_rules.md`. **`PlannerAgent` plans chapters blind to prohibitions/POV, and `ContinuityAuditor` cannot enforce book rules** despite being told to flag contradictions against *"a book rule"*. Meanwhile `WriterAgent` pays twice (for both `book_rules.json` contracts and `book_rules.md` prose), and `genreLock`/`allowedDeviations`/`fanficMode` have zero runtime consumers.
  2. `initBook` copies the raw `--brief` (up to ~2,000 words) verbatim into `story/author_intent.md`, marked `protection: "protected"` forever—injecting 1,000–2,500 redundant tokens alongside the distilled foundation into every agent of every chapter.
  3. Chapter 1 starts with `currentState.facts = []`, and `FoundationDetailsToolSchema.pendingHooks` omits `paysOffInArc`/`dependsOn`, setting all setup hooks to `deferred` at Ch 0 so they flood early chapters indiscriminately.
- **Proposed Fix:**
  1. Include compact `book_rules` authority in `Planner` and `Auditor` (one single authoritative representation; remove JSON/prose duplication in `writer-prompts.ts`, fix `prohibitions` rendering when `protagonist` is unset, and drop unused `genreLock`/`allowedDeviations` unless wired to Auditor).
  2. Keep raw `--brief` archival in `story/brief.md` only; have `ArchitectAgent` distill a concise 150–300 token `author_intent.md` (non-negotiable locks/proportions/tone).
  3. Emit Chapter-0 `initialFacts` (starting location, counts, initial asymmetries) and `paysOffInArc`/`dependsOn` on setup hooks in Call 2.
- **Expected Impact:** Saves **~1,000–2,500 `protected` tokens/call** (**~200k–500k+ tok over 50–100 chapters**), aligns Planner/Writer/Auditor on one rule contract, and stops Chapter 1 baseline-fact drift and hook flooding.

---

### Tier C — High-ROI Token Deduplication, Context Ordering & Protocol Cleanup

---

#### 14. Eliminate Verbatim `ChapterMemo` Duplication in Writer, Compact `renderNarrativeSelectedContext`, Fix "Lost-in-the-Middle" Ordering, and Wire Dead Anti-Repetition Trails
- **Category:** Duplication / Attention Ordering / Wrapper Bloat
- **Code Reference:**
  - `packages/core/src/agents/writer.ts:531-555` (`buildGovernedUserPrompt`)
  - `packages/core/src/utils/narrative-control.ts:49-64` (`renderNarrativeSelectedContext`)
  - `packages/core/src/state/state-reducer.ts:193-196` (`applyFactOps` sort by `predicate`)
  - `packages/core/src/utils/governed-context.ts:28-33` (`recent_titles`, `recent_mood_type_trail`)
  ```ts
  // writer.ts:531-533 — forgets to filter "runtime/chapter_memo" (rendered verbatim TWICE!)
  const otherEntries = params.contextPackage.selectedContext.filter((entry) =>
    !DIRECTION_SOURCES.has(entry.source) && entry.source !== STYLE_GUIDE_SOURCE,
  );
  // narrative-control.ts:57-61 — 154–169 chars of JSON + identical static reason per entry!
  `### ${heading} ${index + 1}`, JSON.stringify({ source: entry.source, protection: entry.protection }), `- ${reasonLabel}: ${entry.reason}`
  ```
- **Diagnosis:**
  1. `WriterAgent.buildGovernedUserPrompt` renders the full 7-section `ChapterMemo` at line 551, then renders `runtime/chapter_memo` a **2nd time verbatim** inside `## Selected Context` at line 554 (~500–1,200 wasted tokens/chapter).
  2. `renderNarrativeSelectedContext` wraps every non-state entry in ~40 tokens of unused `protection` JSON and repeated generic `- reason:` boilerplate (~60–85 entries x 3–4 calls/ch = **~5.4k–8.4k wasted tokens/chapter** by Ch 30–50).
  3. `buildGovernedUserPrompt` puts `briefNarrative` *above* the massive historical context dump (lost-in-the-middle), `applyFactOps` sorts facts by `predicate` instead of grouping by `subject`, and `recent_titles` / `recent_mood_type_trail` (expected by `governed-context.ts:28-33`) are **dead code** never emitted by `Composer`.
- **Proposed Fix:**
  1. Filter `entry.source !== "runtime/chapter_memo"` in `writer.ts:532`.
  2. Group selected context under clean section headers (`### Chapter Summaries`, `### Pending Hooks`, `### Roles`) as compact `- [<source>] <excerpt>` lines, dropping `protection` and generic `reason` strings.
  3. Group `current_state` facts by `subject`, emit `recent_titles` (last 10) and `recent_mood_type_trail` (last 8) in `composer.ts`, and reorder `buildGovernedUserPrompt` from **Static Background -> Active State & Roles -> Immediate Handoff (`previous_chapter_ending` + anti-repetition trails) -> Binding Task (`userDirection`, `briefNarrative`, `externalContext`, `length`)** so immediate scene directives sit in the high-attention recency zone.
- **Expected Impact:** Saves **~6,000–9,500 tokens/chapter** (**~300k–475k tok over 50 chapters**) and sharpens writer adherence to scene beats, character state, and title/mood diversity.

---

#### 15. Eliminate Mandatory Turn-2 Readback Tax, Double-Context `spot-fix` Range Selection, and Unconditional Settlement on Wording-Only Revisions
- **Category:** Loop & Protocol Token Efficiency
- **Code Reference:**
  - `packages/core/src/agent/worker-agent.ts:389-392` & `packages/core/src/agent/claude-code-worker.ts:233-236` (`WORKER_RESULT_READBACK_REQUIRED`)
  - `packages/core/src/pipeline/runner.ts:1243-1273` (`settleRevisedChapter` on `polish`/`anti-detect`)
  - `packages/core/src/agents/reviser-selection.ts:17-27` (`ReviserRangeSelector.selectRanges`) & `packages/core/src/agents/continuity.ts:121-134` (`pre-edit` full-chapter copy)
  ```ts
  // worker-agent.ts:389-392 — forces mandatory 2nd full-context turn whenever >=1 supporting tool fires
  if (lastSupportingTurn === modelTurns) throw Object.assign(new Error(JSON.stringify({ code: "WORKER_RESULT_READBACK_REQUIRED", ... })));
  ```
- **Diagnosis:**
  1. `WORKER_RESULT_READBACK_REQUIRED` forces every `ContinuityAuditor`, `Settler`, and non-clean `StateValidator` call to execute at least **2 full-context turns** (replaying 15k–40k tokens).
  2. Wording-only revisions (`polish`, `anti-detect`) still run `settleRevisedChapter` (Settler + StateValidator = 2–6 LLM steps) + full-previous-chapter re-review.
  3. `spot-fix` sends the entire `governed-context` twice (`selectRanges` then `submit_chapter_range_replacements`), and full-chapter re-reviews pass the entire `chapter-N@pre-edit` instead of using the repo's existing `priorReviewLines()` diff helper (`source-text.ts:45-56`).
- **Proposed Fix:**
  1. Allow single-turn `submit_chapter_review` with inline `observations` + host line-range resolution (`resolveObservationSources`), falling back to Turn 2 **only** when a quote/line-range fails host verification.
  2. Skip `settleRevisedChapter` on `polish`/`anti-detect` (or gate on a deterministic proper-noun + number diff check against `before`).
  3. Pass only the numbered chapter + observations/instruction to `ReviserRangeSelector.selectRanges` (omitting `governed-context`), and use `priorReviewLines()` in `continuity.ts:134`.
- **Expected Impact:** Cuts review/revise token spend by **~40–60%** per chapter/revision with zero loss of source-verification rigor.

---

#### 16. Fix `currentVolumeSections` Single-Chapter Regex Bug, FTS5 Non-Pruning `OR` Fallback, Lossy Summary Compression, Double Selection, and Overlapping Rule Echoes
- **Category:** Retrieval Correctness & Residual Cleanup
- **Code Reference:**
  - `packages/core/src/utils/volume-sections.ts:11-32` (`currentVolumeSections`) vs. `packages/core/src/agents/architect-tool.ts:43-45`
  - `packages/core/src/utils/memory-retrieval.ts:97-108` (`allCandidates` appends all non-matching docs) & `packages/core/src/retrieval/local-search.ts:253-256`
  - `packages/core/src/models/runtime-state.ts:39-48` (`ChapterSummaryRowSchema`) & `packages/core/src/agents/composer.ts:714-716`
  - `packages/core/src/agents/planner.ts:67-72` + `packages/core/src/pipeline/runner.ts:2411-2426` (double selection); `packages/core/src/agents/writer-prompts.ts:47-51` vs. `packages/core/src/agents/writer.ts:616-632` & `packages/core/src/agents/settler-prompts.ts:18` vs. `packages/core/src/agents/settler-tool.ts:44`
  ```ts
  // volume-sections.ts:11 — fails on single-chapter headings ("### Chapter 5" / "### 第5章") and dumps ALL volumes!
  const CHAPTER_RANGE = /(\d+)\s*[–—-]\s*(\d+)/;
  // memory-retrieval.ts:102-108 — defeats FTS5 pruning by appending every non-hit anyway!
  const allCandidates: SearchHit[] = [...hits, ...documents.filter(d => !hitIds.has(d.id)).map(d => ({ ...d, score: -1_000_000 }))];
  ```
- **Diagnosis:**
  1. Single-chapter `volume_map.md` headings fail `CHAPTER_RANGE`, causing `currentVolumeSections` to return **all 50–200 sections**.
  2. `retrieveMemorySelection` joins query terms with `OR` and then appends every non-matching document with `score: -1_000_000`, so FTS5 does **zero** pre-filtering at Ch 100+.
  3. `ChapterSummaryRow` captures no relational/emotional subtext, and `composer.ts:714` even strips `characters`, `mood`, and `chapterType` from rendered summaries.
  4. `Planner` and `Composer` rebuild `memory.db` and run full context selection **twice** per chapter; `Planner` also loads `style_guide.md` and `brief.md` needlessly, and identical rules repeat across `SKILL.md`, `writer-prompts.ts`, `writer.ts`, `review-tool.ts`, `settler-prompts.ts`, and `settler-tool.ts` (~450–800 tok/ch).
- **Proposed Fix:** Match single-chapter headings in `volume-sections.ts`; cap non-recent memory candidates to FTS5 top-K (e.g., top 20 summaries + all active hooks + pinned recent 6–8); add optional 1-line `subtextOrDynamics` to `ChapterSummaryRow` and keep `characters`+`mood` on recent summaries; let `Composer.composeChapter` reuse `Planner`'s loaded candidates/static selections; exclude `style_guide.md` and redundant `brief.md` from `Planner`; deduplicate overlapping rule echoes into one authoritative layer each.
- **Expected Impact:** Bounds Ch 100+ memory selection to O(1), halves Composer overhead, saves **~1,000–2,200 tok/chapter** (**~50k–110k tok over 50 chapters**), and preserves interpersonal/emotional causality in summaries.

---

## Coverage Matrix: Target Narrative Failure Modes

| Narrative Failure Mode | Caught Today? | Root Cause in Current Pipeline | Highest-Leverage Fix |
| :--- | :--- | :--- | :--- |
| **Pacing bloat** (excessive combat / stat-sheet padding vs. scheming & plot) | **No** | Free-form `ChapterMemo` has no scene-type/budget schema; `inkos-story-review` unactivated in `write next`; `REVIEW_FINDING_CRITERIA` excludes pacing from `issue`. | Structured beat memo + 0-tok Pre-Draft Gate (#7); deterministic stat-box/dialogue density pre-check (#9); activate `review-matrix.md` + craft `issue` criteria (#2, #5). |
| **Voice drift** (POV flattening, dialogue homogenization) | **Weakly (narration-only, toothless)** | `SKILL.md:18` checks narration only; `foldVoiceDrift` hard-caps to 1 `observation`; no Ch N->N+1 guardrail; length repair strips `style_guide.md`. | Isolated `style-guide` source checking narration + `## Voices`; 40-tok Ch N-1 drift guardrail into Ch N+1; `voice-collapse` issue tier (#6); preserve `style_guide.md` on length repair (#7). |
| **Trope / phrase / beat repetition** across chapters | **No** | Writer & post-draft Auditor never see prior chapter prose; summaries strip mood/type; `recent_titles`/`recent_mood_type_trail` are dead code; no n-gram ledger. | Rolling Craft Ledger + deterministic n-gram/opening-line/scene-type pre-check (#9); wire `recent_titles`/`recent_mood_type_trail` (#14); 800-word Ch N-1 excerpt (#8). |
| **Flat chapter tension arcs** (missing turn/reversal, weak hooks) | **Rarely (observation-only)** | Unconstrained `ChapterMemo.body` does not require `resistance`/`turn`/`exitShift`; Auditor lacks `review-matrix.md` and cannot flag flat arcs as `issue`. | Schema-enforced per-scene `resistance` + `turn` + `exitShift` gated pre-draft (#7); promote missing turn/unearned resolution to `structural` `issue` (#2, #5). |
| **Truth-vs-bluff / dramatic irony loss** | **No** | Flat `(subject, predicate, object)` auto-expires ground truth on bluff; role cards freeze at Ch 0 forever. | Epistemic `truthLayer`/`holder`/`knownBy` on `CurrentStateFact` + separate static voice vs. dynamic character state (#10). |

---

## Suggested Implementation Roadmap

- **Phase 1 (Quick Wins — ~1–2 days, immediate ROI & live bug fixes):** #1 (fix 4 system-prompt cache busters), #2 (role-scope skills + `professionalGuidance: false` on Composer + activate `inkos-story-review` in `write next`), #11 (fix `inkos revise` fallback bug & reuse cached review), #14 (remove duplicate `runtime/chapter_memo`, compact `renderNarrativeSelectedContext`, reorder prompt), #8 (800-word Ch N-1 excerpt routed to Writer & Auditor), #13 (`book_rules` into Planner/Auditor, stop copying raw `--brief` into `author_intent.md`).
- **Phase 2 (Craft & Anti-Rot Core — ~2–4 days):** #3 (tighter `completeContextWithinBudget` cap, `volume_summaries.md` compaction, lean `Settler`), #5 & #6 (rebalanced craft-aware `ContinuityAuditor` rubric + 2-tier `voice-drift`/dialogue check + Ch N->N+1 guardrail), #7 (structured `ChapterMemo` beat contract + Pre-Draft Gate + fix length repair), #9 (0-token deterministic Pre-Checks + Rolling Craft Ledger).
- **Phase 3 (Deep Scaling & Architecture — ~3–5 days):** #4 (decouple `Settler` after review, gate `StateValidator`, enable `modelOverrides` tiering), #10 (epistemic truth-vs-bluff state + unfrozen role cards), #12 (decompose `initBook` Call 1 + fix `pi-stream.ts` `recoverOutputLimit` + voice-rich cast cards), #15 & #16 (single-turn review option, wording-only revise skip, single-chapter volume regex, FTS5 top-K cap).
