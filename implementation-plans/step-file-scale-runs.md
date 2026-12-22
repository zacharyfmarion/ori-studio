# Step files sized like the pages

## Goal

A diagram's step files (Export, one file for each step) draw the model at the
size its pages would: one scale from step to step while it can, zooming in once
the model has grown much smaller. Until now every file was drawn at the one
scale at which the largest step fits, so a sheet folded in half again and again
shrank to a corner of its file, with "Same size for every step" on or off.

## Approach

- `stepScales` gives each paper picture its fit in the file's box, as before,
  and passes the fits through the pages' own `scaleRuns` instead of taking the
  smallest of them. No second rule.
- The fits count a picture's marks, as a grid page's do: the box is all the
  room a file has. A flow page fits by the paper alone, because its boxes grow
  to hold the marks; a file cannot, and would cut them.
- A picture that does not hold at its run's scale is held to the largest at
  which it does, and the runs are found again.
- Unchanged: the canvas, cropping, uploads and 3D captures (each fits its box),
  and enlarged steps (as large as their page prints them).
- No setting to keep one scale: matching the pages is the decision
  (2026-12-22).

## Affected Areas

- `apps/web/src/diagram/export/stepFiles.ts`: `stepScales`; `mmPerUnit` is now
  each file's.
- `apps/web/src/components/diagram/DiagramExportOptions.tsx` and
  `apps/web/public/locales/*/dialogs.json`: the help text.
- `apps/web/src/diagram/export/stepFiles.test.ts`.

## Checklist

- [x] Step files through `scaleRuns`
- [x] Help text in every locale
- [x] Tests: a halving sheet zooms, one small step between larger ones does not
- [x] Lint, typecheck, export and picture unit tests, i18n check
- [x] Before and after files compared
- [x] Draft PR
