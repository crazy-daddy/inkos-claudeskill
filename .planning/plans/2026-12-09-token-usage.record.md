# Token usage cut: record

Finished entries of the plan's "For the operator" section, oldest first.

### Plan written (2026-12-09)

- **This plan builds:** wave 1 creates both branches, writes gate parts 1, 2, 4 and 6 against today's code, and builds E1 (expired facts out of the projector baseline, the composer candidates and so the writer prompt), measured on your book. Left after it: E2–E6 and the lean pass (gate part 3), then C1–C4 and the `agg.py` update. Those are planned in one more short session after wave 1, as the planning rules require a wave end after Build step 1.
- **Goal gate:** 6 parts (5 is your manual run). Where they differ from the spec's wording:
  - Parts 1–3 need the fixture, so they are skipped when `INKOS_TOKEN_FIXTURE` is unset, as the spec says. The builder must run them with it set at every wave end.
  - Part 1's E4 checks are written only for duplicates Task 2 actually finds on your book. The others are reported as "not one".
  - Part 4's skill check looks for two exact sentences that this plan fixes (Task 3).
  - Part 6 is a script (`scripts/check-engine-branch.mjs`) on the cc branch, run at each wave end and by the reviewer. It is not part of `pnpm check`, because your local clone may lack the engine branch.
- **Deviations:**
  - Upstream 21bc2d2 has no `pnpm check` (`scripts/check.mjs` is a fork file). The engine branch's check is upstream's own build, typecheck, test and test:flows, all green on 21bc2d2 today. The cc branch keeps `pnpm check`, which runs the engine tests too after the merge.
  - The gate helper (`__tests__/helpers/gate.ts`) exists only in the fork. The engine branch gets a byte-identical copy, so the later merge is clean.
- **Assumptions checked:** the fixture numbers hold (snapshot 10: 135 facts, 58 active, 77 expired, 75 on a live key, 2 closed keys, both `validUntilChapter` 9; snapshot 11: 155/63/92, 20 facts from chapter 11; hooks 25 → 26). None of the spec's six fallback rows can be settled before the build or your run, so all stay open.
- **Questions:** none.
- **Next:** start `harness:build` with this plan's path. Tell that session it may push both `claude/token-usage-engine` and `claude/token-usage-cc`, because a build session usually gets only one branch.
