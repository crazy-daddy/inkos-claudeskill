# Record: state rework and review cycle

## Replaced operator entries

### Plan written (2026-12-10)

- **This plan builds:** wave A (spec wave 2): note-level slips no longer trigger a repair; a repair can only change the records it was asked to fix and is re-checked on those alone; the settler sees the existing facts the chapter touches; `write sync --brief` works. Wave B (spec wave 3): leaner, scoped re-reviews after a revise; issue/observation criteria and `repairScope` (auto-picks spot-fix vs rework); `settler` and `reviser-selection` model keys; per-role effort and bigger auditor/validator caps on claude-code.
- **Goal gate:** spec wave 2 parts 1–7 and wave 3 parts 1–7. Differs: (1) wave 2 part 6 is tested at the runner with the setting `--brief` already produces (`write.ts:320`), not through the CLI; (2) wave 3 part 2 is two tests, of which "the dependent line reaches the re-review" already holds today; the red one is the scope instruction naming dependent lines; (3) wave 3 part 6 checks 16384 on the call that reaches `claude`: the reviewer doubles its cap internally (`base.ts:~185`), so the auditor passes 8192.
- **Deviations:**
  - A repair may add new records but cannot change or drop a record nobody corrected; the host reverts such edits (this is what makes wave 2 part 7 hold). Goal check holds: wave 1 part 1 (a repair that renames the disputed record) still flags.
  - Notes reach the next **new** chapter's settle (write path). Sync replays and revises save notes but do not pass them on.
  - Reviews keep notes as they keep flags (else `write sync`'s review erases them before chapter n+1).
- **Assumptions checked:** 4 of 5 rows still open; the `DEFAULT_REVISE_MODE` row held (`revise.ts:25` passes it as the commander default, the CLI can replace it).
- **Questions:** none (both answered, see Rulings)
- **Next:** start `harness:build` with this plan's path (precondition met: ea35e6d is in cc at 7b73b9a).

### Wave A built (2026-12-10)

- **Held:** the engine part of wave A is built and pushed, but it is not yet merged into your cc branch: two token-size checks on your book snapshot now fail, and only you can relax them.
  - yes (recommended): raise the limits so the new checks fit (see Decide 1); I merge into cc and go on with wave B.
  - otherwise: pick Decide 1's other option first.
- **Works now (engine branch only):** small slips the validator calls notes no longer trigger a repair; they are saved with the chapter and shown to the next chapter's settler. A repair can only change the records it was asked to fix, and the re-check reads only those. The settler sees the existing facts the chapter mentions. `write sync --brief` reaches the settler.
- **Goal gate:** spec wave 2 parts 1-7 all green (part 6 at the runner, as planned). Wave 3 parts not started (wave B).
- **Decide:**
  1. The fact sweep repeats every touched fact in full (about 10,000 characters, roughly 2,500 tokens, on the snapshot chapter; projector prompt now 0.664 of the old size, limit 0.65). The severity sentence puts the validator 2 characters over its 0.41 limit (0.410). Recommended: raise the projector limit to 0.67 and the validator to 0.42, and retire wave 1's "prompt sizes unchanged" check (its job ended with wave 1, like the golden you retired). Other option: list touched facts by id only (the full facts are already in the baseline just above; projector then 0.627), which changes gate part 2.5's wording check to ids, plus the validator limit to 0.411.
- **Approve:** nothing.
- **Confirm:**
  - Gate part 2.1 (note after a repair) has the second check name B by an id the model was not shown: the re-check after a repair lists only what the repair touched, so B (untouched) is absent. Spec parts 2.1 and 2.4 pull against each other here; the real validator can still raise a note on B only if it is in the list. First-check notes on untouched records are kept now, which covers the case in practice.
  - Notes from the first check survive a repair (the re-check would never repeat them). You will see them in `inkos review` and they reach the next chapter.
  - The re-check always lists the records the corrections named, even if the repair left them unchanged (otherwise an unchanged disputed record passed silently).
- **Blocked:** Task 8 (merge into cc): fixture token checks red as in Decide 1. Wave B (Tasks 9-17) depends on it.
- **Review:** wave review "not ready" (3 critical, 4 major); after two fix cycles all code findings are closed; open only Decide 1, the 2.1 confirm item and the records (now written). The review found 7 mechanisms I had not listed.
- **Next:** answer Decide 1 and the Confirm items; then `harness:build` continues at Task 8 with this plan's path.
