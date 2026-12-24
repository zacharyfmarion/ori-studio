# Step file model sizes

## Goal

A diagram's step files (Export, one file for each step) let the author choose
how large the model is drawn. Until now every file was drawn at the one scale
at which the largest step fits, so a sheet folded in half again and again shrank
to a corner of its file, and nothing in the dialog said so or offered another
way.

## Approach

- **Model size**, three choices (2026-12-24, replacing the earlier decision to
  match the pages with no setting):
  - **Fill** (the default): each step as large as its file's box holds it, an
    enlarged step included.
  - **True to scale**: one scale for every step, the largest they all hold at.
    A preliminary fold is a quarter of the starting square's area.
  - **Match diagram**: the pages' own rule (`scaleRuns`): one scale from step to
    step while it can, zooming in once the model has grown much smaller.
    Applied to the file's own box, so not the pages' exact sizes: those also
    change to pack a page, which would read as jumps between separate files.
- One function for all three: `stepScales` measures the largest scale each
  picture holds its box at, its marks counted, and `MODEL_SCALES` picks from
  those. A picture that does not hold at the scale it is given is held to the
  largest at which it does, and the scales are found again.
- The switch that makes every file one size is now "Same canvas for every step":
  "Same size for every step" read as the model's size.
- A picture with no paper scale (an upload, a view in perspective) fills its box
  in all three, as on the pages. An enlarged step keeps its page's enlargement
  except in Fill.
- `diagram exported` gains `model_size`.

## Affected Areas

- `apps/web/src/diagram/export/`: `stepFiles.ts`, `stepFileGeometry.ts`,
  `diagramExportSettings.ts`, `useDiagramExport.ts`.
- `apps/web/src/components/diagram/DiagramExportOptions.tsx` and
  `apps/web/public/locales/*/dialogs.json`.
- `apps/web/src/analytics/trackDiagram.ts`, `docs/analytics.md`.

## Checklist

- [x] The three sizes in `stepScales`, remembered with the export's settings
- [x] The choice in the dialog, in every locale
- [x] Analytics property
- [x] Tests: each size on a halving sheet, on one canvas and cropped
- [x] Lint, typecheck, export and picture unit tests, i18n check
- [x] The example crane compared in all three, in the app
