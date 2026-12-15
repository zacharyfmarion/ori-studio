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
- [ ] Lint, typecheck, relevant tests; browser check on a real step
