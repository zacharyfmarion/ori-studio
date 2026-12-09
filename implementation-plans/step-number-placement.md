# Step number placement by ink

## Goal

1. On flow pages, every step number sits a fixed gap from its step's **actual
   ink** (what is drawn, not the picture's frame or the ink's bounding box), at
   the drawing's top left. The gap may fall inside the picture's frame. Grid
   pages keep today's placement, so their numbers stay lined up.
2. No saved diagram changes. The rule reaches new diagrams; a saved diagram
   keeps today's placement unless its owner switches it.

Zach's question (2026-12-08): numbers are placed by a rule on every draw and a
hand move is saved as an offset from that spot — so doesn't changing the rule
break them? **Yes.** Change the rule for everyone and every number moves, and
hand-moved numbers keep their offset from a spot that has moved, so they land
where nobody put them. That is why the rule is chosen per diagram below.

Evidence, measured on `Whale_bodo_haag.osf` (a third-party design: never a
fixture, renders kept private) with a throwaway probe:
private comparison page https://claude.ai/artifact/29BgTA5oo13Uyx8UzpeCBG.

| Diagram | Steps | Gap today | With the rule below |
| --- | --- | --- | --- |
| Whale (flow) | 38 | 0.3–23.4 mm, median 2.9 | 5.0 mm on every step (G = 5; 2, 4 and 6 also tried) |
| Whale · Fold sequence (grid 2 × 3) | 55 | 3.2–26.5 mm, median 7.0 | 2.0 mm, every step (not adopted: grid keeps today's placement) |

Gap = how far the number's box (advance width × figure height) can grow
before it meets ink, on an 8 px/mm raster (±0.13 mm).

## Approach

### Today

- Flow: `stepPartsInBox` (`pages/flowPacking.ts`) puts the number at its box's
  top left (`box.x`, `box.y + STEP_NUMBER_ASCENT_MM`) and the picture
  `NUMBER_ROOM_MM` (5 mm) below it, centred. The box is sized from the
  picture's frame (`pictureExtent`), so a close-up or a drawing with an empty
  top-left corner leaves the number far from anything drawn, and a drawing that
  fills its frame leaves it nearly touching.
- Grid: `diagramPageLayout.ts`, the cell's corner plus `STEP_NUMBER_INSET_MM`,
  `STEP_NUMBER_BASELINE_MM`.
- Hand moves: `DiagramStepPlace` offsets (tenths of a mm) from the automatic
  spot, applied in `placeCell` (`pages/pagePlacement.ts`); the Step pane shows
  them as X/Y from home.

### The rule (`ink`)

1. Anchor: the leftmost ink in the **top half** of the step's ink box. The
   number's left edge goes there.
2. Start the number with its box G = 5 mm above the highest ink. Zach,
   2026-12-08: "Lets do 5", after finding 2 mm too close and comparing 4, 5
   and 6 mm on the comparison page. 2026-12-09, after #782 merged: 4 mm
   (`pack-10`), changed in place because 5 had reached only the web, that
   day, and no release.
3. Lower it until its box, grown by G, meets ink.

Step 3 always stops inside the top half: the anchor's ink lies under the number.
Tried and rejected on the same two diagrams (crops on the comparison page):

- Corner of the ink's bounding box: 2.0–21.8 mm; steps 22 and 26 stay over
  21 mm because the drawing leaves that corner empty.
- Leftmost ink anywhere: grid step 15's arrow tail sweeps out low on the left
  and puts the number 18.3 mm from anything.
- Sliding diagonally in from the corner: numbers end up inside the drawing on
  flow steps 19–22 and 26.

### What counts as ink (as built)

Read from the picture's own markup, the SVG a page draws it with
(`cellPicture`), by `pages/pictureInk.ts`: geometry, not pixels, so the same on
every platform, in every export and in Node. Reading the markup rather than
each source's geometry means one reader covers every kind of picture, and what
is read is exactly what prints.

- A filled shape is its outline; a stroke is a band half its pen either side of
  its line. Paper painted white is ink as much as a black line.
- Each region is clipped by the clip paths it is drawn under (a close-up's
  window), each taken as its convex hull.
- Text is the box its characters fill at its size; a nested `<svg>` (an upload
  or a fixed picture) is its box: nothing finer is read of either.
- Dashes read as solid, a mask as nothing.

On the Whale's 38 pictures it lands within 0.11 mm of the pixel prototype, in
1–9 ms a picture; `pagePictures.ts` caches each step's answer.

Not ink: the caption, the flow path, turn glyphs between steps, the number
itself. An empty picture falls back to today's spot.

### Saving it: the diagram's rule, not number positions (decided)

Zach, 2026-12-08: "Yes, rule per diagram".


- A page setting `stepNumbers: 'box' | 'ink'` in `PAGE_SETTINGS`
  (`document/pageSettings.ts`): `default: 'ink'`, `legacy: 'box'`. Every
  diagram saved before this ships reads `'box'` and draws exactly as today.
  This is the evolution policy (`diagram-document-evolution.md`): a number's
  place is layout, so it never moves in a saved diagram without consent.
- Hand moves stay offsets, from the spot the diagram's rule gives. The Step pane
  is unchanged.
- A later change to the rule is a new value (`'ink-2'`), never an edit to
  `'ink'`. No new golden test: the existing page goldens
  (`placeGolden.test.ts`) are pinned to `'box'` (`pageLayouts.fixtures.ts`),
  so they prove the legacy draw unchanged; `'ink'` is held by property tests
  (`stepNumberPages.test.ts`: every flow number the gap from its page's ink,
  every packed box holding its number) and the before/after corpus.
- Under `'ink'` a number follows its drawing: edit the step, refold, change a
  pen, and it stays G from the new ink, hand offsets riding along.
- Rejected: saving each number's resolved position. It
  stops following its drawing (step edits, refolds, paper size, re-packs, look
  changes leave it too close, overlapping or floating); keeping it right means
  recomputing it after each of those, so it becomes a cache, plus a flag to tell
  hand-placed numbers from computed ones.

### Flow packing

- Under `'ink'` the number's place is known from the picture before packing, so
  a step's box is the union of its picture frame, number box and caption: no
  fixed `NUMBER_ROOM_MM`. A number that drops into empty picture costs no room;
  one above ink at the frame's top costs G plus its figure height (about
  9.4 mm at G = 5, against today's 5). On the Whale, 21 of 38 numbers sit
  higher than today's 5 mm room, by up to 4.6 mm.
- `PACKER_VERSION` (`pages/flowArrangement.ts`) to `pack-8` for new
  arrangements; a `'box'` diagram packs exactly as `pack-7` (test).
- Held pages never move. A `'box'` diagram is untouched; switching one to
  `'ink'` is covered below.
- As built: the packer asks each step where its number lands at its reference
  scale (`PackStep.numberAt`: its x, the ink it stands over, its height over
  that ink) and takes the room over the picture as linear in the drawing's
  scale k, `max(0, over + above − contact·k)`, since the gap and the figures
  stay fixed in mm while only the drawing scales; the width it needs is
  `2(x·k + width) − picture width`. Once packed, the layout measures the exact
  room at print scale and grows the box to hold it (`asMeasured`). Each packed
  step stores its room as `numberRoom` (mm); an arrangement without it reads as
  today's `NUMBER_ROOM_MM`.

### Grid (decided)

Zach, 2026-12-08: "For grid id actually like to keep it pretty much as is so
all the numbers line up (so use the view box not the ink)".

- Grid pages keep today's spot under every value of the setting: the cell's
  corner plus `STEP_NUMBER_INSET_MM`, `STEP_NUMBER_BASELINE_MM`, so every row's
  numbers share one line. The ink rule is for flow pages only.
- Read as "unchanged"; if he meant the corner of each picture's frame instead,
  that is a small follow-up, not a change to this plan.
- Considered and not adopted (comparison page, "Grid rows"): each number by its
  drawing (14 of the Fold sequence's 28 rows uneven, 10 of them by only
  0.5–4.3 mm), one line per row at the highest ink spot (4 numbers float
  9.5–25 mm above their drawings), and one line when nearly level.
- Flow pages keep each number by its drawing: their steps follow the curving
  path rather than a row line.

### Exports

The PDF draws the composed page, so it follows. The step-files export places
its number itself (`export/stepFiles.ts`, `numberAt`): route it through the same
function.

### Switching an existing diagram

- A Page pane control (`components/diagram/`, beside the packing settings),
  on flow layouts only: numbers at the box corner / by the drawing. One undo
  step.
- The page layout stays as it is (proposed, by convention; Zach's go-ahead
  covers it). `flowArrangement.ts`: a held step keeps its box, whatever of its
  own outgrows the box is drawn past it, and only a re-pack moves anything;
  `PACKER_VERSION`: never re-pack unasked. So a number that needs more room
  than its box keeps draws past it, and Re-pack All Pages (same pane) makes
  room. On the Whale at 5 mm, nothing overlaps without a re-pack (the 5 mm
  renders are exactly this case).
- Hand-moved numbers stay where they are: each number offset is rewritten
  against the new spot (`offset' = oldHome + offset − newHome`). As built:
  `pages/stepNumberSwitch.ts` lays the diagram out under both rules with the
  page fonts (loaded first, only when a number was moved) and the store commits
  the setting and the rewritten offsets as one undo step
  (`setDiagramStepNumbers`).
- Under `'ink'` a number moves with its picture when a hand moves the picture
  (it is placed by that picture's ink); its own offset applies from there.
- Analytics: the existing `diagram page setup changed` event
  (`trackDiagramPageSetupChanged`) gains the setting in its `setting` enum and
  the choice as an enum detail; no positions.
- i18n: control label and choices in all locales.

### Known limits (as built)

- The packer's room is a linear estimate at the reference scale; the layout
  corrects it at print scale by growing the box, which a held page does too.
- A step pinned and held is packed with the fixed 5 mm room.
- A number by a narrow drawing can poke past its box's right edge.
- Text widths inside a picture are read as estimates (a box its characters
  fill), not glyph outlines.
- Switching `'ink'` to `'box'` on a held page can rarely put a corner number
  over its picture's top until the page is re-packed: a `pack-8` box may keep
  less than 5 mm over its picture where the number dropped into empty paper.

## Affected Areas

- `apps/web/src/diagram/pages/`: `flowPacking.ts`, `diagramPageLayout.ts`,
  `pagePictures.ts`, `pagePlacement.ts`, `flowArrangement.ts`, a new
  `stepNumberPlace.ts` (the rule) and the ink outline beside `pagePictures.ts`
- `apps/web/src/diagram/zoom/zoomEdge.ts`, `zoom/zoomContent.ts`,
  `annotate/pictureGeometry.ts` (ink sources, read only)
- `apps/web/src/diagram/document/pageSettings.ts`, `diagramDocument.ts`,
  `diagramFile.ts` (the setting, its order, its legacy reading)
- `apps/web/src/diagram/export/stepFiles.ts`
- `apps/web/src/components/diagram/` Page pane control, `analytics/trackDiagram.ts`,
  `public/locales/*`
- `implementation-plans/diagram-document-evolution.md` (record the setting)

## Checklist

- [x] Measure today's gaps on the Whale, flow and grid
- [x] Prototype the rule (throwaway probe), compare variants, publish the private comparison page
- [x] Zach: save the rule per diagram, not each number's position (2026-12-08)
- [x] Render the grid row options (by its drawing / one line per row / one line when nearly level) on the comparison page
- [x] Zach: grid rows — grid pages keep today's placement (2026-12-08)
- [x] Render 4, 5 and 6 mm gaps on the comparison page (Zach: 2 mm too close)
- [x] Zach: the gap — 5 mm (2026-12-08); 4 mm (2026-12-09)
- [x] Zach: go-ahead to build, migration by the Page pane alone ("page pane is enough", 2026-12-08)
- [x] Ink outline from the picture's markup, with unit tests (square, rising shape, low arrow tail, close-up arc, upload, empty)
- [x] The rule as a pure function, with unit tests
- [x] `stepNumbers` page setting: table entry, file write order, legacy read test
- [x] Flow packing with each number's room under `'ink'`; `numberRoom` stored; `pack-8`; `'box'` unchanged (page goldens pinned to `'box'`)
- [x] Grid placement unchanged under every value (test)
- [x] Step-files export through the same function (cropped files)
- [x] Page pane switch: offsets kept, one undo, analytics, i18n
- [x] Property tests on whole pages instead of a golden per value (`stepNumberPages.test.ts`)
- [x] `npm run diagram-corpus` before the PR: 0 of 420 steps changed; its 38 file-level changes are each a first save writing `"stepNumbers":"box"` (20 bytes), as §3 of `diagram-document-evolution.md` asks
- [x] Before/after page for Zach, the Whale saved, switched and re-packed by the branch's own code (private): https://claude.ai/artifact/EMvQnZV9oVbJL5JBzwUwYW
- [x] Browser check (Pages view, Page pane): the switch keeps every held page, is one undo step, repaints; Re-pack All Pages stamps `pack-8` with every step's `numberRoom`; two undos restore the saved diagram
- [x] Record the setting in `diagram-document-evolution.md`
- [x] Zach (QA): Step numbers is a dropdown, as the pane's other choices are; it works before a diagram exists, as every page setting does
- [x] Zach (QA): a number placed inside its picture's box could not be picked or dragged once a part was selected, since the picture's click area lay over it. A press now finds the parts top first, as the page paints them — number, caption, picture (`partAt`) — on the first click into a step and in how the part click areas stack
