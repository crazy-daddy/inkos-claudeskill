# Style guide and voice drift: record

### Plan written (2026-12-11)

- **This plan builds:** two waves. Wave 1 (4 tasks): the goal gate, `composeStyleGuide`, the guide at `book create`, and the refresh plus the `style import` backup in the engine (no CLI command yet). Wave 2 (planned after wave 1): `inkos style refresh`, draft recovery, the writer/settler filter, the writer line, voice drift in review, the skill texts and the German wiring.
- **Goal gate:** 4 parts. G-1 and G-2 check one fixed sentence of the outline instead of "a line of `style-guide-outline.md`" (the file does not exist yet when the gate is written). G-4 sends `voice-drift` and `voice-drift-2` (see Questions). Otherwise no part differs.
- **Deviations:**
  - Found: the spec says references of `inkos-long-writing` load only on demand. They don't: every writer, auditor and reviser call searches all files of that skill against its prompt. I put a test outline there and it showed up in the draft and review requests. Fix: put the outline in a new skill, `inkos-style-guide`, that only the style-guide call activates (tested the same way: no leak). The goal check still holds: no other request carries the outline.
  - Found: a review cannot report the same code twice (a second `voice-drift` replaces the first), so "two voice-drift findings" can't happen. A model that wants two writes `voice-drift-2`. Fix: treat every code starting with `voice-drift` as voice drift, keep the first, and save it as `voice-drift`.
- **Assumptions checked:** 5 of 7 held (word count, staging files, capability binding, the long-writing skill reaching the auditor, the German file not on the base yet). The compaction row and the German merge row need the build.
- **Questions:** answered 18:06 UTC (both recommended; see Rulings).
- **Next:** start `harness:build` with this plan's path.

