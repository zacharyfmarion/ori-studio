# X-ray windows inside close-ups

## Goal

A close-up whose area takes in an x-ray's window shows that window inside it,
larger, on every surface: the Annotate canvas, a step card, an enlarged step's
card, and a page (the Pages view, print, the PDF, the one-sheet SVG and a ZIP's
step files). Today every close-up paints the picture plain, the flap the window
removed included, because Revision 3 decided R3-20 B ("A later",
`implementation-plans/diagram-revision-3.md`). Zach's report
(`origami-designer/test_files/diagrams/bugs/x-ray-issue.osf`, 2026-12-08): a
window three layers deep, and a close-up over it at twice the size that shows
the top layer instead. This builds R3-20 A.

## Approach

- **One painter, handed down.** Every surface but the canvas already hands
  `paintAnnotations` an `XRayPainter` (`xray/xrayPaint.ts`). A close-up's inside
  paints the step's other marks through a nested `paintAnnotations` call at
  `scale` times the frame; it now hands that call the same painter. The
  window's place is then the close-up's frame, its pens at their print weight,
  as every other mark in a close-up is, and it lands under the marks and over
  the picture painted again.
- **The canvas** compiles each close-up's marks itself (`useCloseUpInsides`).
  It now also draws each window from that drawing, through `xrayInsides`, the
  code that draws the canvas's own windows, and `DiagramCloseUpInsides` lays
  them between the picture and the marks, unnamed as the marks there are: a
  press finds the close-up, not what it shows.
- **Only windows the area takes in.** A close-up draws again only the x-rays
  whose window, rim and all, meets its area (`closeUpMarks`): any other would
  be painted only for the ring to clip it away, which on a page is markup in
  the PDF for nothing.
- **Unchanged:** Pose (a close-up there is its rings, R3-19 A); a picture with
  no layers (no painter, so no window, R3-18b A); hit-testing and snapping (a
  close-up's inside is never pressed).

## Affected Areas

- `apps/web/src/diagram/annotate/paintAnnotations.ts` — close-up insides take
  the x-ray painter.
- `apps/web/src/diagram/annotate/annotationPrimitives.tsx` — `closeUpMarks`
  keeps only the windows a close-up's area takes in.
- `apps/web/src/diagram/annotate/useCloseUpInsides.ts`,
  `apps/web/src/components/diagram/DiagramCloseUpInsides.tsx`,
  `apps/web/src/components/diagram/DiagramAnnotateCanvas.tsx` — the canvas.
- `apps/web/src/components/diagram/DiagramXRayInsides.tsx` — windows drawn
  unnamed inside a close-up.
- `apps/web/src/diagram/xray/xrayPaint.ts` — its docs.
- Tests: `xraySurfaces.test.ts` (R3-20 A on every surface, an enlarged step's
  included), `xray.surfaces.tsx` (each surface's close-ups read apart from the
  picture's own windows), `xray.cases.ts` (its note on `crane-marks`),
  `xrayGolden.test.ts` and its fixture (each close-up's windows recorded),
  `diagramSheet.test.ts` (window count), `DiagramAnnotateCanvas.test.tsx`.
- `implementation-plans/diagram-revision-3.md` — R3-20 reopened to A.

## Checklist

- [x] Close-up insides on the paint path draw the windows their area takes in.
- [x] The canvas draws them too, between the picture and the marks.
- [x] Tests: R3-20 A on the canvas, a card, a page and an enlarged step; the
      golden re-recorded after looking at what changed (only `crane-marks`);
      Pose unchanged.
- [x] Browser: Zach's file before and after on the canvas, a card and a page.
- [x] Lint, typecheck, the touched test directories; `npm run diagram-corpus`
      (0 of 420 steps changed).
- [x] R3-20 recorded as reopened to A in the Revision 3 plan.
- [x] Draft PR.
