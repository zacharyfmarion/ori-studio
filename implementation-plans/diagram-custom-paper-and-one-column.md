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

Then, from QA on the first build (2026-12-15):

3. **A grid's rows stop at 6 however tall the sheet** ("doesn't really make
   sense if you have really really tall custom paper"). The limits were
   A4's.
4. **On narrow paper the header looks bad**: the title cut to "Dragon
   Precreas…", the model over the band, the note cut. Make it responsive.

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

### Columns and rows the sheet has room for

The steppers offer as many as fit at A4 portrait's narrowest column and
shortest row (42 × 49.5 mm, `GRID_PITCH_MM`), never fewer than A4's 5 × 6
(`gridLimits`): every named size upright still offers 5 × 6, A4 turned offers
7 columns, a metre-tall strip 20 rows, and the largest sheet 23 × 20 — the
ranges' new ends, which the file reads as before (a count past them is a
newer build's). The ranges live in `pageRanges.ts`, beside the custom
sides', so the pagination reads them without the document model.

An edit of the paper — a size, a custom side, the orientation — brings the
counts down to what the new sheet offers in the same undo step
(`heldToGrid`), so the pane never shows a count past its stepper's end. A
count typed into a file past the sheet's offer is laid out as it says; the
steppers bring it down.

### The title block on narrow paper

The art gives way to the words, in three steps (`titleBlockParts`):

1. **Beside, as before**, while the column it leaves is at least 60 mm
   (`COLUMN_BESIDE_ART_MM`). Every named size at every margin, both ways
   up, stays here; at the default margin nothing changes at all. A5 with a
   margin past 16 mm is the one named case where step 2 can bind.
2. **Beside, narrower**: the art is drawn no wider than keeps the column at
   60 mm, while that leaves it at least 20 mm (`ART_LEAST_MM`): sheets about
   108–140 mm across at the default margin.
3. **Two columns under the title** (Zach, QA round 2: "two colums under
   the title, left col is the credits, one per row, and right col is the
   crease pattern + model"): narrower still, the subtitle, the band and the
   note run the block's whole width, the title whole at its full size.
   Between the band and the note stand the art's square, at the block's
   right, and the credits, one to a row, in the column left of it
   (`creditsColumn`, `underTitle`). The square is half the block less the
   gap, or the band's share, whichever is less; its top is the first
   credit's, and it is as tall as it is wide or as the block's foot leaves it
   once the note has its first line (`setTitleBlock`). The art is drawn in
   it after the words (`layoutTitleBlock`), smaller where it is shorter. The
   note starts under the lower of the two.
   - A label or a value wider than the credits' column is set smaller, down
     to half its size, then cut with "…"; each line on its own, so a long
     value keeps a full-size label, and a value set smaller hangs as far
     under its label as one at full size (`creditStack`).
   - The words are scaled as beside the art: as small as keeps the note's
     first line, down to half, where the block is short. The art gives way
     to them; a note that prints no line at all shows no "…" either, and a
     cut note is not tagged (Zach, 2026-10-15).
   - The flow's block grows for the art as it grows for the words
     (`titleBlockRoom` holds it, up to half the page).
   - Where the square is under 20 mm, across or once the words are set, the
     art is left out, the block prints exactly as one with no art, and the
     Pages view's cut tag says "The crease pattern doesn't fit" / "The model
     doesn't fit".

   The switch from step 2 is where the art beside would fall under 20 mm,
   as before: 108 mm across at the default margin keeps it beside, the
   crease pattern 20.5 mm wide, and 107 mm gets two columns, the pattern
   31.4 mm wide. Two columns draw the pattern larger up to 126 mm across;
   of the named sizes, only A5 upright at the 30 mm margin would change.
   Whether the columns should start sooner is Zach's call; until then every
   named size keeps the art beside at every margin.

### A model with no crease pattern

With the crease pattern set to None, or none to be found, the model stood in
the pattern's place at the bottom right of the art's room: below the title
and the credits, beside the note (Zach, QA round 3: "if there is no
crease pattern and we are just showing the model, its still weirdly
positioned in the bottom"). It now stands where the pattern itself stands, at
the top right of the art's room, its picture at the top of its box
(`modelRoom`): beside the band where the art stands beside the words, level
with the first credit in two columns under the title. It keeps its own size
(H-4 in `diagram-title-block.md`), and the band ends where it did (H-Q2).
Centred in the room, or on the pattern's square, it lined up with nothing.
At its largest size it fills the band's share, so nothing moves there; with
a pattern drawn, nothing changes at all.

The Pages view's tag for a missing pattern had the room above the model. It
now takes the largest strip the model leaves above, under or beside itself
in the art's room right of the words (`squareMark`): under it, on A4.

### The model on a full-width band

QA round 4: with the crease pattern set to None, the band runs the block's
width and the model stands over its right end, edged in white (Zach picked
the third of three mockups: "I like the one with the white outline the
most"). Only the author's None does this (`TitleBlockLook.modelOnly`,
`artAt` `band`); a pattern asked for and not found keeps its square, the
model at the top right and the tag, so that the Pages view can still say
what is missing.

- **Where it stands.** Its right edge as far in from the band's end as the
  title starts from the band's start, centred on the band's height, or as
  near that as keeps it in the block (`modelOnBand` in the column): on A4,
  the default model is taller than the band and the subtitle's row, so its
  top is the block's top. It keeps its own size (H-4).
- **The words** stay where they stood beside the art, so a model hanging
  under the band reaches none of them. The title's room ends at the model's
  box; a long title wraps there. The subtitle's rule ends a rule gap short
  of the model where the model reaches up into its row, and runs to the
  band's end otherwise.
- **The white edge** (`whiteEdge.ts`, `MODEL_EDGE_MM` 0.9 mm). The band is
  the paper's darker side unless its author chose a colour, so a model
  folded from that paper would show nothing on it but its lines. Our own
  painters' pictures (a folded scene, a step diagram) are drawn again under
  themselves in white, every fill and stroke white and 1.8 mm wide, round
  at joins and ends, dashes made whole, ids renamed. An upload's drawing,
  or a fold with no layer order, is not ours to trace: what it paints is
  grown 0.9 mm by a filter (`feMorphology` on its alpha) and filled white,
  so it is edged along its own outline too, and a photo with no
  transparency along its frame. The PDF writer draws that filter as a
  bitmap at four times the page's scale (krilla-svg's `filter_scale`). A
  white card at the frame was tried first: on the example crane, an
  uploaded SVG, it cut a white hole in the band.
- **Measured again.** `modelOnly` is in the words key, so choosing None for
  the pattern, or a pattern again, re-measures the block's words: beside the
  art the band's width changes.
- **Narrow paper** (QA round 5, Zach, 2026-12-16: "show the model filling
  the area in the right column next to the credits (same as we do when we
  are showing a crease pattern) instead of putting the design in the
  header"). Where the art would stand under the title, the band stays on
  the column and the words stand as they do with a pattern drawn: the
  credits one to a row, the note under the two. The model alone takes the
  art's room beside them (`modelAloneIn`): the whole room at the default
  Model size and over, as the pattern and the model fill it at theirs;
  smaller in proportion under that, at the room's top right, so the slider
  still shrinks it. No white edge: it stands on the paper. Where the room is
  too small, it is cut and tagged as the pattern and the model are; round 4
  stood it on the band there instead.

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
- `apps/web/src/diagram/document/pageRanges.ts` — the sides', columns' and
  rows' ranges and the grid's pitch.
- `apps/web/src/diagram/pages/` — `printPaper.ts` (`gridLimits`,
  `heldToGrid`), `titleBlockGeometry.ts` (the three arrangements and the
  band, `layoutTitleBlock`, the room), `titleBlockColumn.ts` (`wordsFoot`,
  the credits one to a row, `creditStack`, the model on the band),
  `titleBlockContent.ts` (the art's room, the cut tag, a model with no
  pattern and the tag beside it, `modelOnly`), `titleBlockEdits.ts` (the
  words key), `composeDiagramPage.ts` (the white edge), `diagramPages.ts`,
  `diagramPageLayout.ts`.
- `apps/web/src/diagram/pictures/whiteEdge.ts` — a picture traced in white.
- `apps/web/src/components/diagram/DiagramTitleBlockOverlay.tsx` — the tag's
  words.
- Locales: three new keys in `panels`, then two more for the cut art, all 8
  languages.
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
- [x] QA round 1: the grid's columns and rows scale with the sheet (`gridLimits`), paper edits bring them down in the same undo step; tested in the pane
- [x] QA round 1: the title block on narrow paper — column held at 60 mm, then the art under the words, grown for in the flow, left out and tagged on a grid; named sizes unchanged, tested
- [x] QA round 1: i18n for the two cut-art reasons; the audit renders before and after; browser check on 100 × 1000 and 100 × 300
- [x] QA round 2: two columns under the title — credits one to a row beside the art, long labels and values set smaller then cut, the note under both, its first line kept; tests, renders of 22 conditions, browser check on 100 × 300
- [ ] QA round 2: where the two columns start (Zach's call)
- [x] QA round 3: a model with no crease pattern at the art's top right, the missing pattern's tag in the largest strip it leaves; tests, renders of 12 conditions, browser check on A4 and 100 × 300
- [x] QA round 4: the pattern None stands the model on a full-width band, edged in white (traced, or its silhouette grown for an upload); words kept beside on wide paper, across and under the model on narrow; tests
- [x] QA round 4: renders against the mockup, browser check on A4 and 100 × 300, `npm run diagram-corpus`
- [x] QA round 5: on narrow paper the pattern None keeps the two columns, the model alone filling the art's room; tests
- [x] QA round 5: renders of the narrow cases, browser check on 100 × 300, `npm run diagram-corpus`
