# Title block: full width with no art

## Goal

Where the author sets both the title block's Model and Crease pattern to
None, the block draws no art, so its text column — the subtitle's rule, the
title's band, the credits and the description — runs from margin to margin
instead of stopping short of an empty square (Zach, 2026-12-11).

## Approach

- `TitleBlockLook` gains `art: boolean`: false only where both parts are the
  author's None (`titleBlockLook`). Auto that finds nothing keeps the square:
  the Pages view marks it as missing there.
- `titleBlockParts` reads the look's sizes and `art`; with no art the column
  is the block's width. The pattern's and model's boxes stay where they would
  stand; nothing is drawn in them.
- The column's width sets the room the words need, so `art` joins
  `titleBlockWordsKey`: choosing None for both (or choosing a part back)
  measures the words again and the flow's block grows or shrinks to them,
  through the existing reflow path. One part set to None alone changes
  nothing, as before.

## Affected Areas

- `apps/web/src/diagram/pages/titleBlockColumn.ts` (look)
- `apps/web/src/diagram/pages/titleBlockContent.ts` (look from the document)
- `apps/web/src/diagram/pages/titleBlockGeometry.ts` (column width)
- `apps/web/src/diagram/pages/titleBlockEdits.ts` (re-measure key)
- `apps/web/src/diagram/pages/diagramPageLayout.ts` (caller)
- Tests: `titleBlockGeometry.test.ts`, `titleBlockContent.test.ts`,
  `titleBlockReflow.test.ts`

## Checklist

- [x] `art` on the look, derived from the document
- [x] Column margin to margin with no art
- [x] Re-measure the words when `art` changes
- [x] Unit tests: geometry, look, layout and reflow
- [x] Verified in the browser (Pages view, both None)
- [x] Draft PR (#806)
