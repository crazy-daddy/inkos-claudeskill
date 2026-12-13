# Seed: a CLI command that re-reviews one chapter

- Source: planning of `.planning/specs/2026-12-13-narrative-audits-design.md` (D-4, bare revise), operator answer to plan Q1, 2026-12-13.
- Idea: `inkos review <book-id>` only shows saved findings. No CLI command runs a fresh review of one chapter, so findings that a later edit made stale can't be refreshed without a revise. A command such as `inkos review <book-id> <chapter> --run` (one auditor call, saving its findings on the current text) would close that gap.
- Why it might matter: the bare revise now prints findings and changes nothing. Stale findings are counted but hidden, so the operator has no cheap way to get current ones before deciding on a `--mode` or `--brief` revise.
- Where it fits: the later multi-spec rework that the operator decides on after the trial chapters (operator, 2026-12-13).
