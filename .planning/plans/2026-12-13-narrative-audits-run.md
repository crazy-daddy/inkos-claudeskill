# Run sheet: narrative-audits trial, five more chapters

About 1 to 2 hours, mostly waiting. Work in PowerShell, logged in to Claude as usual, on the claude-code provider. Build branch: the narrative-audits work branch (this branch, or master once the PR is merged). The PR merges only after you have judged the trial chapters.

Placeholders: `<project-dir>` is the folder of your book project (where `inkos.json` is), `<book-id>` is the book's id, `<agg.py>` is your token-analysis script kept with the project files. The baseline is chapters 18 to 22, as recorded in the project's token-usage notes.

## Step 1. Get the build

In your inkos checkout:

```
git fetch origin
git checkout claude/project-thread-1cwoyu
git pull
pnpm install
pnpm build
```

Check: `pnpm build` ends without errors.

Report back if it fails: the last 20 lines.

## Step 2. Before the first trial chapter

In `<project-dir>`, in `works\<book-id>\source\story\`:

1. List and delete every saved `runtime\chapter-NNNN.intent.md` (four-digit number) for all five trial chapters. A saved plan makes the planner skip, so the new planner inputs would not be exercised.
   ```
   Get-ChildItem works\<book-id>\source\story\runtime\chapter-*.intent.md
   ```
   Delete the files whose number is one of the five trial chapters.
2. Check that the outline's next-volume headings have the form `Chapter N` or `Chapters N–M`.
3. Check that the last rows of `state\chapter_summaries.json` have a non-empty `chapterType` and `mood`.
4. Run the token gate, from your inkos checkout, with `<snapshot>` set to the snapshot of your book (ruling Q2):
   ```
   $env:INKOS_TOKEN_FIXTURE="<snapshot>"
   pnpm --filter @actalk/inkos-core exec vitest run src/__tests__/token-usage-gate.flow.test.ts
   ```
   If your shell sets a proxy, unset `HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY` and `http_proxy` for this command.

Report back if a check fails:
- A saved plan you could not delete, or an outline heading in another form: the heading.
- A last row without `chapterType` or `mood`: the row's chapter number.
- The gate crosses a writer or auditor ceiling: the measured characters against `Math.floor(0.8 * TODAY_CHARS.<role>)`. Stop there; do not write trial chapters.

## Step 3. Each trial chapter (five times)

```
inkos write next <book-id>
```

After each chapter, record in a table, one row per chapter:

1. Total cost, including any repair or correction call.
2. Cost per worker per call, from `<agg.py>` (planner, writer, length repair if any, settler, auditor, state validator, selector calls). This separates history growth (about +2% a chapter across chapters 18 to 22) from the change.
3. Whether a craft note came.
4. Whether you would act on the craft note (yes, no, no note).
5. Whether the chapter's opening retells the previous chapter's ending (yes or no).

If a revise or correction starts on its own, note it in the row.

## Step 4. Judge against the baseline

Each point comes from "A failure even if every check passes" in the spec.

| Result | Reading |
| --- | --- |
| A clean chapter costs more than about 10% over the chapters 18 to 22 baseline | The spend guard is broken. Report to the operator; no code change in this build. |
| A craft note on nearly every chapter, about trivia | Noise. The note is not worth its call share. |
| An opening that retells the previous chapter's ending | Failure, even if every check passes. |

Your own reading of the five chapters counts as well: say which you would keep.

Report back: the table from step 3, and a verdict per row above.

## Summary of what each step shows

| Risk or assumption | Step that shows it |
| --- | --- |
| Clean chapter cost stays about flat | 2 (gate), 3, 4 |
| No saved plan hides the new planner inputs | 2 |
| Craft note is useful, not noise | 3, 4 |
| Opening does not retell the previous ending | 3, 4 |
