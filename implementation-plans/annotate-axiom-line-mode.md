# Annotate: the Line tool locates a line by Axiom 2

## Goal

A diagrammer drawing a crease that folds one point onto another (Huzita–Justin
Axiom 2) has to guess its ends today, or build a construction by hand to find
them (Discord feedback, 2026-12-12: "rn i can only basically guess or make a
construction to find the actual points"). Zach (2026-12-14): construct lines
from axioms as the Fold workspace does, starting with Axiom 2, as a second
mode of the Line tool, toggled in its tool window. In that mode the two
presses pick the points to bring together, the canvas shows the line that
folds one onto the other — the whole line, across the stage — and the line's
two ends are then put down along it, snapping as the Snap setting says.

## Approach

### The mode

- A preference beside the line type and the circle mode (never a mark's
  property): `diagramAnnotateLineMode`, `'free' | 'axiom-2'` — Fold's line
  mode ids — stored under `diagram-annotate-line-mode`, Free by default.
- The Line tool's window gains a parameter, as the circle tools have Draw
  circle: **Locate line** — Fold's word for the same choice — a segmented
  control of **Free line** and **Axiom 2**, each with Fold's own line-mode
  glyph (one concept, one icon) and a tooltip naming it in full ("Axiom 2:
  point onto point - The line that folds one point onto another."). Fold's
  line-mode labels and descriptions move out of its tool catalog into
  `fold/tools/foldLineModes.ts` (the catalog re-exports them), so both
  workspaces read one source; the glyphs move to `FoldLineModeGlyph.tsx`,
  which takes a size.
- The rail's Line tooltip and the window's instructions follow the mode.

### Axiom 2, press by press

1. **The point to move** (Fold's words: "Click the point to move.") — snapped
   as the Angle Bisector's points are; ⌘ (Ctrl) puts it down freely.
2. **Where it should land** ("Click where it should land."). While the
   pointer looks for it, the line it would make is shown (feedback at every
   pick). The first point again is refused in the window ("It would land on
   itself."), keeping the first pick.
3. **The line's ends.** The line that folds one onto the other — the
   perpendicular bisector of the two points — is drawn across the stage,
   dashed, as the bisector's midline between parallel lines is (the same
   look for the same thing: a line ends are aimed along; that midline now
   runs across the stage too, where it ran two frames' length). The two
   points stay marked. Then either gesture puts the line down, as Edit's
   drawing tools take both: a **drag** along it from one end to the other,
   or **two clicks**, the first end shown and the line following the
   pointer until the second ("Click where it ends."). A second click on the
   first end lets it go again.
   - **Each end lies on the line.** With Snap on and ⌘ not held, an end
     snaps to the nearest point *on the line* within the snap radius of the
     pointer's foot on it: a point of the picture or of an annotation that
     lies on the line (within 1e-3 of the frame, past the rounding a stored
     picture carries, landing on the point itself), or where the line
     crosses a line of the picture, its paper's edge, or a drawn line —
     inside an x-ray's window, the edges it shows rather than the faces it
     takes away, as every snap there reads it. Otherwise the end is the
     pointer's foot on the line, held within the step's reach along it.
   - One undo step ("Add annotation"), the line selected, in the rail's line
     type and colour; the picks start again.
4. **Escape** takes back the last of: the first end, where it lands, the
   point to move; then the ladder goes on as it does for the bisector.

### On the folded paper (QA round 1, 2026-12-15)

Zach, on a flat fold with Spread layers on: the line "is not actually
bringing those two points together on paper and respecting the spread where
it shifts layers". The first build worked Axiom 2 on the picture as drawn.
Under Spread layers each layer is drawn moved by its own amount, so the two
points picked are not where they lie on the folded paper, and the line
halfway between them as drawn is not the fold that lays one on the other
(on the example crane, about 6% of the frame off on step 8, 1–2% on steps
19 and 26). And the fold through several layers is drawn on each of them
where the spread puts it, so it steps at their edges, as the picture's own
creases do. With Spread layers off the picture is the paper, and the line
was already right.

So, as the Fold workspace reads a spread state (`FoldPaneSpreadMap`):

- **Each point picked is taken off the spread**: to where it lies on the
  folded paper, on the layer drawn on top where it was picked — the frontmost
  layer whose drawn ring holds it (`offSpread`, as an enlarged step's frame
  lands). The window's refusal reads the paper too: two points one on top of
  the other on the folded paper are one point ("It would land on itself.").
- **The line is worked on the paper**: the two points' perpendicular
  bisector there.
- **The guide is drawn where the picture draws that line**: on each face it
  crosses, through that face's spread (`faceSpreadPieces`), only where the
  face shows — so it steps where the layers do. Past the paper it runs on
  straight, out to the step's reach, from the outermost end the paper shows
  at each side; where it leaves the paper and comes back (between two
  flaps) the stretch between is drawn straight from where it leaves to where
  it comes back. What runs off the paper is drawn only where the picture
  shows no paper: the spread can draw another layer over the place the line
  leaves the paper (the crane's C capture does), and a guide drawn there
  would read as a crease of that layer. A guide is drawn as runs of straight
  pieces (a polyline per unbroken run), so its dashes flow along each run.
- **The ends are put down on the guide as drawn**, snapping to what lies on
  it as before (points of the picture and of annotations on it, and where it
  crosses a line).
- **The line drawn between the two ends is straight** (Zach, 2026-12-15):
  an ordinary line, exact where both ends are on one layer; where they are
  on two, it cuts across the step between them.
- A picture drawn as the paper lies — no spread, or no faces to read (an
  upload, a 3D or Simulated view, References, a capture from before faces
  were kept, a crease pattern) — is its own paper: a point is where it is
  drawn, and the guide is the one straight line, now held to the step's
  reach (as its ends always were).

### Where it lives

- `diagram/annotate/pointOntoPoint.ts` (pure): the Axiom 2 line of two
  points, its picks as a small state machine (step, pick, unpick, guide).
- `diagram/annotate/pictureSnap.ts`: `guideSnapTarget`, the snap target on a
  line, sharing the ranking of `pictureSnapTarget` (one rule for which
  target wins); `annotateSnap.ts`: `placeOnGuide`, as `placePoint`.
- `usePickTool` holds the Axiom 2 picks with the bisector's and the mark's:
  their preview, the window's progress, Escape. Its preview's `midline`
  becomes `guide`, the line the ends are aimed along, whichever tool made it.
- `useAnnotateCanvas`: once the guide stands, a press starts the ordinary
  draw gesture with the guide on it, so the drag, its draft, snapping, undo
  and the event are the Line tool's own; a click arms the first end.
- `diagram/annotate/foldedPaper.ts` (round 1): the folded paper under a
  step's picture — where a point of it lies on the paper, and where the
  picture draws a line of the paper (`lineThroughSpread`, in the stored
  scene's px) — in the marks' units. `pictureGeometry.ts`'s `DrawnGuide`,
  the guide as drawn, and the foot, distance and crossings on it that
  `guideSnapTarget` and `placeOnGuide` read. `zoomImprint.ts` gains
  `faceSpreadPieces` (`faceSpreadSegments` with where along the line each
  piece is) and `pointToPicture`.

### Analytics

- `diagram annotation added` for a line drawn with the Line tool gains
  `line_mode` (`free`/`axiom_2`); its `mark` stays the line's kind, so the
  history reads on (15a), and `snap` is its ends', as for any line.
- `diagram line mode changed` (`mode`: `free`/`axiom_2`), as the circle
  mode's change is counted. No geometry, ever.

## Affected Areas

- `apps/web/src/diagram/annotate/`: `lineMode.ts` (new), `pointOntoPoint.ts`
  (new), `pictureSnap.ts`, `annotateSnap.ts`, `usePickTool.ts`,
  `pickProgress.ts`, `annotateTools.ts`, `annotateToolParameters.ts`,
  `useAnnotateToolHint.ts`, `useAnnotateCanvas.ts`
- `apps/web/src/components/diagram/`: `DiagramAnnotateToolParameters.tsx`,
  `DiagramAnnotateRail.tsx`, `DiagramAnnotateCanvas.tsx` (+ module CSS)
- `apps/web/src/components/fold/`: `FoldLineModeGlyph.tsx` (moved out of
  `FoldToolGlyph.tsx`); `apps/web/src/fold/tools/foldLineModes.ts` (moved out
  of `foldToolCatalog.ts`: the shared line-mode labels)
- `apps/web/src/store/settingsStore.ts`, `apps/web/src/lib/storage.ts`
- `apps/web/src/analytics/` and `docs/analytics.md`
- Locales (`public/locales/*`), tests beside each module

## Checklist

- [x] Preference, storage key, setter and its event; settings tests
- [x] `pointOntoPoint.ts`: the line, the picks; unit tests
- [x] `guideSnapTarget` / `placeOnGuide`: points on the line, crossings,
      x-ray windows, reach; unit tests
- [x] `usePickTool`: Axiom 2 picks, hover guide, armed end, Escape; `guide`
- [x] Canvas: the guided draw gesture (drag and two clicks), commit, reset;
      `line_mode` on the event
- [x] Tool window: Locate line control with Fold's glyphs; instructions and
      keys per mode; rail tooltip
- [x] Shared line-mode labels (`fold/tools/foldLineModes.ts`) and
      `FoldLineModeGlyph`
- [x] Canvas integration tests (drag, two clicks, refusal, Escape, snap off)
- [x] i18n extract, 8 locales, stamp, check
- [x] Analytics doc rows
- [x] Lint, typecheck, relevant tests; browser check on a real step
- [x] Round 1: picks off the spread, the line on the paper, the guide drawn
      through the spread (`foldedPaper.ts`, `DrawnGuide`); unit tests on a
      Default spread fold and the crane's affine and depth captures
- [x] Round 1: canvas draws the guide as runs; canvas tests; browser check
      on the crane's spread steps (step 8: the crease lands on the front
      layer's edge midpoints, the guide maps back onto the paper's line to
      1e-15; under 0.6 ms a hover on the 52-face steps)
