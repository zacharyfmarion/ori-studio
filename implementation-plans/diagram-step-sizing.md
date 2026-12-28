# Diagram step sizing

## Goal

Steps that show the same paper print at the same size, and an enlarged step
prints about as large as the steps around it. Root-caused on a real flow
diagram, a whale of 38 steps (not committed):

1. Steps 1–7, all the starting square, printed at two sizes: an arrow reaching
   past the paper made Fit each find a smaller scale for that step, and its
   run.
2. Step 26 printed far larger than step 25 beside it, for the same reason the
   other way round.
3. Enlarged step 37 printed about twice the paper of whole-model steps 36 and
   38: Fill grew it until it touched its room's edges, and those long, flat
   views stopped at half the room's height.
4. Selected, an enlarged step with marks showed a box far wider than its
   drawing (step 17 beside step 16, which has none): any mark made an
   enlarged step measure as its whole window.

## Approach

- A flow step's reference scale is fitted by its paper alone (`frameFit`);
  its box is still packed with its marks at that scale. A grid keeps fitting
  with marks: its cell is all a picture has.
- An enlarged step is measured by its content and what of its marks lies
  inside its window (`marksInWindow`, `PlacedAnnotations.inkBounds`), in the
  layout's measure (`layoutPicture`) and the painter (`cellPicture`) alike.
  That was the intent on 2026-10-07 ("by its content and its marks clipped to
  its window"), defeated by the marks' measure starting from the window's own
  corners (`annotationReach`'s `includeFrame`). Step-file export goes through
  the same two functions. A page that holds its saved arrangement keeps each
  box's place, size and scale and re-places the drawing in it, top and
  centred, as it does for any picture whose measure changes: on the whale's
  saved pages 8 of 10 enlarged drawings (every one with marks) move up under
  their numbers, which stood at the old window's corner.
- Fill: a run of enlarged steps prints at the size at which their paper is,
  on average, as large as the paper of the nearest step that is not enlarged
  on each side of the run (`likeNeighbours` in `zoomScales`), or as large as
  every room holds where that is smaller, still held to 1–6 times the area it
  enlarges. A Size is unchanged. On a page that holds its saved arrangement a
  step switched to Fill fills its kept box, as before: held pages never
  re-pack, and its neighbours there are not all laid out when it is.
- An enlarge arrow is never lifted onto a step's number, picture or caption
  it stood clear of where the layout put it (`placedZoomArrows`). The lift
  assumed the arrow stood in the gutter between the two pictures; on a flow
  page the lane can stand it over one's width, just above it, and the whale's
  page 2, arranged afresh, did (13 → 14): lifted, it stood on 13's tail. The
  check ran only on pages with a step placed by hand.
- Packer `pack-9` (main's `pack-8` is step numbers by the drawing).
- Fill's help text and read-out say the new rule, in every locale.

## Affected Areas

- `apps/web/src/diagram/pages/diagramPageLayout.ts`: `frameFit`, `cellFit`,
  `zoomScales` (`printedArea`, `likeNeighbours`).
- `apps/web/src/diagram/pages/pagePictures.ts`: `marksInWindow`, and
  `layoutPicture` and `cellPicture` for enlarged steps.
- `apps/web/src/diagram/annotate/annotationPrimitives.tsx`: `marksReach`.
- `apps/web/src/diagram/annotate/paintAnnotations.ts`:
  `PlacedAnnotations.inkBounds`.
- `apps/web/src/diagram/pages/zoomArrows.ts`: `placedZoomArrows`.
- `apps/web/src/diagram/pages/flowArrangement.ts`: `PACKER_VERSION`.
- `apps/web/src/components/diagram/DiagramZoomRows.tsx` and
  `apps/web/public/locales/*/panels.json`: Fill's copy.
- Tests: `diagramPageLayout.test.ts`, `zoomPages.test.ts`,
  `pagePictures.test.ts`, `composeDiagramPage.test.ts`, `placeGolden.test.ts`,
  `stepNumberPages.test.ts`, `zoom/__fixtures__/zoomGolden.json`.

## Checklist

- [x] Root-cause the whale's sizes (steps 1–7, 25–26, 37, 16–17)
- [x] Flow steps fitted by their paper (`frameFit`), boxes packed with their marks
- [x] Merge main (`pack-8`, step numbers); this branch packs as `pack-9`
- [x] Enlarged steps measured and painted by their content and the marks inside the window
- [x] Fill sized by the steps either side of its run, capped by its room, held to 1–6× the area
- [x] Fill's help text and read-out in every locale
- [x] An enlarge arrow never lifted onto a step it stood clear of
- [x] Tests: flat neighbours, room cap, a marked close-up measured as its paper; the enlarged-step golden re-recorded after reading its diff
- [x] Whale before (main) and after, kept out of the repo
- [x] Diagram corpus: 0 of 420 steps changed; 9 problems already broken before
- [x] Browser check on the dev server: step 17's box on the saved page and after Re-pack, beside main's
- [x] Draft PR
