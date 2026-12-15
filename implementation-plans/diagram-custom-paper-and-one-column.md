# Custom paper size and a one-column grid

## Goal

Two asks from a diagrammer's feedback (Discord, 2026-12-12), both in the
Diagram's Page pane:

1. **Columns down to 1.** A grid page's Columns stepper stops at 2. A single
   column, one step to a row across the page, should be a choice.
2. **A custom paper size.** Size offers A4, A5, B5 (JIS) and US Letter. The
   author wants to type a width and a height.

Neither may move a page of a diagram already saved, in this build or an older
one that opens a file this build wrote.

## Approach

### One column

`PAGE_COLUMNS_RANGE` becomes 1–5. Nothing in the grid's layout needs a second
column: a cell is the printable width over the columns, its picture centred
in it (`diagramPageLayout.ts`), as a flow page cut into one column is laid out
already (`flowShape` starts at one column). An older build reads `columns: 1`
as a number past its range, a newer build's: shown as 2 and written back as 1
(`diagramFile.ts`, rule 2). No signature changes: a grid page is not packed.

### Custom size

- **The model.** `DiagramPaperSize` gains `custom`, and the page setup a new
  setting, `customSize: { widthMm, heightMm }`, 100–1000 mm a side
  (`PAPER_SIDE_MM_RANGE`). A custom size is a paper size like the others: its
  two sides, which Orientation turns as it turns A4. `paperSheet` reads the
  sheet a setup names, upright (its shorter side across, whatever order the
  file gives them), and `printPaper` turns it, one path for every size.
- **Why a word and a separate setting**, not an object in `size`: an older
  build reads a word it does not know as a newer build's and carries it; an
  object where it reads a word is damage, which it would replace with A4 on
  save. Its unknown `customSize` field is carried too.
- **Every setting is said.** `customSize` is in `PAGE_SETTINGS`, default and
  legacy A4's sides, and written with every diagram. Under a named size it
  is kept and draws nothing. No file before it could say `custom`, so its
  legacy value draws no page a saved file drew.
- **Choosing Custom starts from the sheet the page has.** Choosing it from A4
  landscape gives a 210 × 297 custom size, still landscape: the pages do not
  move until a side is typed (as Word and InDesign start a custom size from
  the current page). Choosing a named size again goes back to it, orientation
  kept; choosing Custom later starts from that size again. Undo brings back
  a custom size given up.
- **Width and Height are the printed page's.** The rows show the sheet as it
  prints, across and down. A width typed past the height turns the page to
  Landscape, as Word does; Orientation turns a custom sheet as it turns any
  other, so its sides swap places in the rows. A square keeps the orientation
  it had. 0.1 mm steps, so US Letter's 215.9 mm survives Custom.
- **Signatures sign the sheet.** A page is packed for its sheet, not the
  word that chose it, so a custom sheet with a named size's sides signs as
  that size (`sheetSize`): Custom chosen from A4 re-packs nothing, and no
  step placed by hand goes home. Any other custom sheet signs as `custom`
  with an entry for its sides, appended only then, so every page signed
  before keeps its signature (`pageSignature.ts`, "an entry appended only
  under a setting no page was ever saved with keeps the format"). The first
  build signed the word, and choosing Custom from A4 sent the crane's
  hand-placed steps home; the browser check caught it.
- **Everything else keyed on size and orientation** reads the sheet's sides:
  the title block's words key (in memory only, so free to change), and the
  Pages view's framing (below).
- **Ranges.** 100 mm at least, so the widest margin (30 mm) still leaves
  40 mm to print on; 1000 mm at most, past A1's long side. Pictures on screen
  are capped by the preview cache, and the PDF is vector.

### The Page pane

Size gains Custom, last. While it is chosen, Width (mm) and Height (mm) rows
stand under Size, above Orientation; nothing above them moves when they
appear. The export dialog's one-line summary says "Custom", and its preview
line already says the sheet's millimetres.

### The Pages view frames the sheet its pages are laid out on

The view framed new paper when the page setup changed, but the pages lay out
a moment later (`useDiagramPages` keeps the last on screen until the next are
ready), so the frame was taken from the sheet before: typing a custom width
of 350 mm framed the A4 page it had been, and the wider page ran under the
sidebar. Orientation and the named sizes had the same race on `main`; a
typed side only makes it easy to hit. The view's key now carries the
laid-out pages' sheet, so it frames once they land, and `DiagramPanel`'s
`fitKey` is the diagram alone. The camera kept for a return from Pose or
Annotate is kept under that key too, so new paper while away frames afresh,
as before.

### Analytics

`diagram page setup changed` gains `paper_width` and `paper_height`, and a
`paper_size` property on `size` (an enum, never a measurement), so Custom's
use can be told from the four named sizes. One column needs no event of its
own: it is the Columns stepper's existing `columns` count.

## Affected Areas

- `apps/web/src/diagram/document/` — `diagramDocument.ts` (type, range,
  normalizer, equality), `pageSettings.ts` (the new setting),
  `diagramFile.ts` (reading a newer build's custom size, writing it whole).
- `apps/web/src/diagram/pages/` — `printPaper.ts` (the sheet, the edits that
  choose a size and type a side), `pageSignature.ts`, `titleBlockEdits.ts`,
  `pageSetupLabels.ts`, `pagePlan.ts` (its `Pick`), `useDiagramPageSetup.ts`.
- `apps/web/src/components/panels/` — `DiagramPagePanel.tsx` (the rows),
  `DiagramPanel.tsx` (the fit key).
- `apps/web/src/diagram/pages/usePagesView.ts` — the view's key, from the
  laid-out sheet.
- `apps/web/src/analytics/` and `docs/analytics.md`.
- Locales: three new keys in `panels`, all 8 languages.
- `implementation-plans/diagram-workspace.md` — the file contract's page line.

## Checklist

- [x] Columns 1–5: range, comments, the file contract
- [x] `custom` size and `customSize` in the model, the settings table and the file
- [x] `paperSheet` / `printPaper` and the two edits, unit tested
- [x] Signatures sign the sheet: a named size's sides sign as it; an entry only for another custom sheet; title block key and fit key on the sheet's sides
- [x] Page pane: Custom in Size, Width and Height rows, Columns down to 1
- [x] Analytics: `paper_width`, `paper_height`, `paper_size`; docs
- [x] i18n: extract, translate 8 locales, stamp, check
- [x] Tests: file round trip and a newer build's custom size; layout of a one-column grid and of the smallest sheet at the widest margin; the pane
- [x] Lint, typecheck, the relevant vitest directories; `npm run diagram-corpus`
- [x] The Pages view frames the laid-out sheet, tested; a custom sheet's PDF page size through the real writer
- [x] Browser: a one-column grid page, a custom sheet, the export dialog's paper line, the view framed on each sheet
