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

