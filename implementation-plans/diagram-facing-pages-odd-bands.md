# Facing pages: every page that hands the ribbon on takes odd bands

## Goal

On Facing pages (print), the ribbon on every page but the last leaves where the
next page picks it up: over the spine from a left page, off the outer edge at
the page turn from a right page. Zach, 2026-12-09, at 13 steps per page: page 2
"doesn't make sense … if you were to lay it out like a print book then the flow
ribbons don't connect". Stacked pages (PDF) were fine, since a stacked page can
leave by either side of its foot.

## Root cause

- In a spread every page reads from its left edge to its right edge. A left
  page starts at step 1 or comes in at its outer edge over a page turn, and
  leaves over the spine. A right page comes in over the spine at its foot and
  reads up, or starts at step 1 as the first page, and leaves at its outer edge.
- The packer's first band always reads left to right and the bands alternate,
  so only an odd band count ends the last band at the right edge.
- The layout asked for odd counts only on pages that leave over the spine
  (`handsOver: plan.exit === 'spine'`), from `diagram-flow-pages.md`
  Decision 4 (2026-10-11): right pages "take whichever row count prints
  largest". The page-turn handover added on 2026-10-14 (`handoverHeight`,
  `runsOffAtTurn`) only runs the lane off the outer edge when a right page's
  last band already reads out to it. With an even count the last band ends by
  the spine and the lane stops at its last picture there. Auto picks one where
  it packs larger: in the headless probe, four bands for square steps at 13–16
  a page on a first page on the right, and at 16 a page on page 2.
- The tests let it through: the page-turn cases `return` or `continue` where
  the lane did not run off, and one turn-placement case was built on it.

## Approach

- `handsLaneOn(plan)` in `flowLane.ts`: the lane leaves the page in a spread,
  over the spine or at a page turn. The packing call
  (`arrangeFlowPages`) and the pagination's rows (`paginate`) both read it,
  so one predicate answers "odd bands here".
- `PACKER_VERSION` becomes `pack-10`.
- The page signature does not change. The side and `last` already say which
  right pages hand the lane on, and the signature format stays frozen, so
  every saved page holds as it was saved (`diagram-document-evolution.md`).
  A saved facing-pages diagram with an even-banded right page keeps it until
  Re-pack Page, Re-pack All Pages, or an edit that re-packs the page (Steps
  per page, a step added or removed on it).
- Such a held page still draws as before: the turn placement for a last band
  that runs away from the outer edge stays, and its test now builds that page
  from a held arrangement.

## Affected Areas

- `apps/web/src/diagram/pages/flowLane.ts` (`handsLaneOn`, docs)
- `apps/web/src/diagram/pages/diagramPageLayout.ts` (the packing call)
- `apps/web/src/diagram/pages/pagePlan.ts` (rows of a page that hands on)
- `apps/web/src/diagram/pages/flowPacking.ts`, `pageSignature.ts` (docs)
- `apps/web/src/components/diagram/DiagramPagePacking.tsx` (docs: why Bands
  offers odd counts)
- `apps/web/src/diagram/pages/flowArrangement.ts` (`pack-10`)
- Tests: `flowLane.test.ts`, `pagePlan.test.ts`, `diagramPageLayout.test.ts`

## Checklist

- [x] Reproduce headless: 5–16 steps a page, either first side. Every
      dead end was a right page with a page after it and an even band count.
- [x] `handsLaneOn` in the packing call and the pagination.
- [x] Tests: a `handsLaneOn` case; the page-turn lane tests assert the lane
      runs off the outer edge on every right page with a page after it (they
      fail on the old rule); pagination rows; the held even-banded page.
- [x] Diagram tests, lint, typecheck, format.
- [x] Diagram corpus: 0 of 420 steps changed.
- [x] Browser: the example crane on Facing pages at 13 a page, page 1 left.
      Before, page 2 took four bands and its last ended at the spine, top
      left; after, five, the last running off the outer edge at the top,
      where page 3 picks it up.
- [ ] Draft PR.
