# Step numbers before the caption, or hidden

## Goal

A diagram's step numbers can be shown three ways, chosen once for the whole
diagram in the Page pane's **Step numbers** dropdown:

1. **On their own**, as today: at the box's corner or by the drawing on a flow
   page (`DiagramPageSetup.stepNumbers`), at the cell's corner on a grid.
2. **Before the caption**: the number runs into the caption's first line, bold,
   at the caption's size, with a colon before the text — "**102:** Change the
   viewing angle." (the feedback's mock-up). A step with no caption shows its
   number alone where the caption goes.
3. **Hidden**: no number is drawn.

Requested on Discord (2026-12-12): "options to move the step count
consistently … I like having it in front of the normal text … an option to
fully hide the step count would be appreciated too". Zach: "Step count can
either be hidden, or be right before the description text and bolded".

## Approach

### Storage: a second page setting

- New page setting `stepNumberDisplay: 'apart' | 'caption' | 'hidden'`
  (`PAGE_SETTINGS`: default `apart`, legacy `apart`), on both layouts. Every
  diagram saved before it reads `apart` and draws exactly as today.
- `stepNumbers` (`box` | `ink`) keeps its meaning: where a number that stands
  apart goes on a flow page. It is kept while numbers are shown another way,
  so a hand-moved number's offset keeps the spot it is measured from: Hidden
  and back puts every number where it was.
- One setting with four values was rejected: from Before text back to a
  rule other than the one before, a hand-moved number's offset would apply from
  a spot it was never measured from.
- A newer build's value is read as the default and written back, as every
  page enum is (`diagramFile.ts`).
- Not part of a page's signature (as `stepNumbers` and captions are not):
  switching keeps every held flow page as packed. Re-pack makes room.

### The dropdown

One **Step numbers** row, moved from the flow-only Packing section into Layout
so a grid offers it too (my call: a grid had no step-number control at all).

- Flow: At corner · By drawing · Before text · Hidden.
- Grid: At corner · Before text · Hidden (a grid's apart number is always at
  its cell's corner).
- "Before text", not "Before caption": the Pages view calls a step's caption
  its Text (Number · Picture · Text), and no UI string says caption.
- At corner / By drawing on a flow page set `apart` and the rule, the rule's
  hand offsets rewritten as today (`stepNumberSwitch.ts`, laid out as numbers
  apart whatever shows now); Before text and Hidden set the display alone and
  keep every offset. One undo step each.
- The row is its own component (`DiagramStepNumbersRow`), so the panel only
  places it.
- A selected Number part is let go when the number stops standing apart,
  by the dropdown or by an undo or redo, as a selected annotation is let go
  when it leaves its step: a step keeps no selected part it does not have.

### Setting the run-in

- `TextSetter.paragraph` takes an optional bold run-in: set in the bold faces
  before the first paragraph's text, a space between, and broken with it
  (`setText.ts`), so a long caption wraps under it and a narrow one can put the
  number on a line of its own. Its runs carry `weight: 700`; the composer
  writes that weight on their `<tspan>` (the PDF's usvg reads it per span).
- `setCaption` and every caption measure (packing, held pages, grid cells,
  caption grips, step files) pass the step's run-in, so heights and line
  counts include it.

### Layout

- `LayoutCell.numberAt` is null when the number does not stand apart, and the
  cell has no Number part: no hit box, no Layers row, no drag target, nothing
  in the frame's box, nothing for turn glyphs or enlarge arrows to keep clear
  of. Its caption's run-in is on `LayoutCell.text.runIn`.
- Flow packing (`PackStep.noNumber`): no room over the picture and no number
  width; the packed room (0) is stored, so a held page keeps it.
  `PACKER_VERSION` `pack-12`; diagrams with numbers apart pack exactly as
  `pack-11`.
- Held flow pages keep their boxes and their stored room over each picture:
  the number leaves it empty (Hidden) or joins the caption, which draws past
  its box until a re-pack if the run-in costs it a line.
- Grid cells keep their geometry, the room over each picture included.

### Step files

The export dialog offers the same four choices for its step files, in the Page
pane's words and order (Zach, 2026-12-24, in place of a Number switch that left
how it printed to the diagram). `stepFileNumber.ts` has the rules:

- The files print numbers as the diagram's pages do until the dialog is told
  otherwise. What it is told is remembered for the next export, whatever that
  diagram's pages do; picking what the pages do is remembered as following them.
  A remembered switch reads as following when it was on, and as Hidden when off.
- All four are offered on either layout. Before text needs a text to go before,
  so it is offered only while the files print their instructions. With them off,
  such a number stands apart where the pages' rule puts one, and goes before the
  text again when they are back.
- At corner is the canvas's corner, or a cropped file's drawing's. By drawing is
  the flow pages' placement (`stepNumberPlace.ts`), kept inside a same-size
  canvas's clear space.
- At corner and By drawing keep the same room over the picture on a same-size
  canvas, so switching between them never resizes it; Before text and Hidden
  keep none.

### Analytics and i18n

- `diagram page setup changed` (`step_numbers`) gains `caption` and `hidden`
  as `step_numbers` choices.
- `diagram exported`: `number` says the choice a ZIP's files print, where it
  was `shown` or `hidden` until 2026-12-24.
- New labels and the rewritten help in every locale.

## Affected Areas

- `apps/web/src/diagram/document/`: `diagramDocument.ts`, `pageSettings.ts`,
  `diagramFile.ts`, `stepPlace.ts`
- `apps/web/src/diagram/pages/`: `setText.ts`, `fontTextSetter.ts`,
  `estimateTextSetter.ts`, `captionMeasure.ts`, `diagramPageLayout.ts`,
  `flowPacking.ts`, `flowArrangement.ts`, `pagePlacement.ts`,
  `composeDiagramPage.ts`, `diagramPages.ts`, `stepNumberSwitch.ts`,
  `useDiagramPageSetup.ts`, `usePageLayers.ts`, `zoomArrows.ts`, a new
  `stepNumberDisplay.ts`
- `apps/web/src/diagram/export/`: `stepFiles.ts`, `stepFileNumber.ts`,
  `stepFileGeometry.ts`, `diagramExportSettings.ts`
- `apps/web/src/components/diagram/DiagramPagePacking.tsx`,
  `DiagramPagesPlacement.tsx`, `components/panels/DiagramPagePanel.tsx`
- `apps/web/src/store/workspaceStore/` (the step-numbers action)
- `apps/web/src/analytics/trackDiagram.ts`, `public/locales/*`
- `implementation-plans/diagram-document-evolution.md` (record the setting)

## Checklist

- [x] `stepNumberDisplay` page setting: table entry, file enum, normalize, equality, read/write tests
- [x] Bold run-in in the paragraph setter (both setters), with unit tests
- [x] Composer writes a run's weight; caption run-in through every caption measure
- [x] Layout: no Number part when the number does not stand apart (grid and flow), with tests
- [x] Flow packing without a number's room; `pack-12`; held pages keep their room (tests)
- [x] Hit testing, Layers rows, drag targets, glyph/arrow obstacles without a Number part
- [x] Step files follow the display
- [x] The export dialog's own choice of the four for its step files (2026-12-24)
- [x] Page pane dropdown in Layout for both layouts; store action one undo step; selection let go
- [x] Analytics enum, i18n in all locales
- [x] Record the setting in `diagram-document-evolution.md`
- [x] Lint, typecheck, relevant vitest; `npm run diagram-corpus` (no picture or layout changed: the one step
      listed is the aux probe, which answers both ways on the base commit itself; every file's first save
      gains `"stepNumberDisplay":"apart"`)
- [x] Browser check: flow and grid, each choice, undo, re-pack; the example crane's PDF through the real
      writer, byte-identical to `main` at the default
