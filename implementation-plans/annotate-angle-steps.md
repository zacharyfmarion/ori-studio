# Annotate: Shift steps a line's angle

## Goal

A diagrammer drawing a line in Annotate should not have to guess its angle
(a user's report, 2026-12-14: "snap lines to 22.5 by holding CTRL or Shift …
otherwise you really gotta guess the angles", "and also extending existing
creases"). Holding Shift while a line is drawn, or while Select drags a
line's end, holds the line to the angles a diagram is drawn in, and lands its
end exactly where it meets a line or a point. Zach approved the proposal and
its prototype (artifact "Annotate Shift snapping") on 2026-12-14.

## Approach

**Shift, not Ctrl.** ⌘ (Ctrl elsewhere) already means "put it down anywhere,
without snapping" in Annotate (`isPrimaryModifier`), and Shift already means
angle steps there: right angles open in 45° steps, Edit Path's nodes move at
45° and its handles turn in 15° steps, an eye and a transform box turn in 15°
steps. Shift was unused by the Line tool.

**The directions** (pure, `diagram/annotate/angleSteps.ts`), from the line's
start — its other end when Select drags an end:

- Every 22.5° from the paper: a sixteenth of a turn, as Edit's Angle
  Restricted Line divides it by default. Measured from the paper's own axes
  as the picture draws it, so the steps turn with the step's Rotation:
  a crease pattern or a flat fold (a linked pattern's or a Fold step's) is
  drawn mirrored first and then turned clockwise by its stored turn
  (`creasePatternScene`, `flatScenePicture`, `foldScenePattern`), and a mirror
  maps the 22.5° directions onto themselves, so the steps are the stored turn
  plus k × 22.5°. A picture with no paper frame to read — taken through a
  camera (3D, Simulated, a flat fold drawn in perspective), an upload, a
  References card (its sheet is upright already), a Defox snapshot — steps
  from the page's own axes.
- Straight on: both ways along any line the start lies on — the picture's
  lines (the faces an x-ray's window shows, inside one), and lines drawn on
  it — whatever their angle. This extends a crease, runs along one, and works
  on a 3D picture, where 22.5° on the page is not 22.5° on the paper. A line
  within 1° of a step replaces that step, so the end follows the line exactly.
- With Select, the line's own direction: dragging an end lengthens or
  shortens the line along itself.

The direction nearest the pointer's is taken.

**The landing.** The end is the pointer projected onto that direction. It
lands exactly where the direction meets something within the snap radius
along it: a line of the picture or a drawn line (crossed), or a point of
either lying on it — the targets ordinary snapping offers, by its rules
(`pictureSnap.ts`: x-ray windows, division points, kinds ranked on a tie),
with the line in hand counted as a drawn line. With nothing that near, it
stays on the direction where the pointer is. ⌘ (Ctrl) with Shift keeps the
steps and lands on nothing; so does the Step pane's Snap switch off. The
target mark shown is the one ordinary snapping shows.

**Nothing new on screen.** No angle readout, no new control. The Line tool's
window gains two lines: "Shift-drag to draw it in 22.5° steps, or straight on
from a line it starts at." and "With Select, Shift-drag a line's end to
lengthen or shorten it along itself." A finger gets no keys, as now.

Calls made without asking (in the proposal): arrows unchanged (drawn where
they are drawn, decision 9); a fixed 22.5° rather than Edit's Angle system
setting, which belongs to an Edit tool; no touch equivalent yet.

**Analytics.** `diagram annotation added` gains `angle` (`step` /
`straight_on`) on a line drawn with Shift: whether the steps are used, and
which. A Select drag sends no event today and gains none.

Known limit: a Fold step's flat picture is Fold's view turned by the step's
turn; a Fold sequence rotated by an exact angle that is not a multiple of
22.5° turns its paper off the steps. Straight on still follows its lines.

## Affected Areas

- `apps/web/src/diagram/annotate/angleSteps.ts` (new) and its test: which
  kinds take steps, the paper's turn, the directions, the landing
- `apps/web/src/diagram/annotate/pictureSnap.ts`: the candidates a snap
  chooses from, and the lines through a point, shared with the steps
- `apps/web/src/diagram/annotate/useAnnotateCanvas.ts`: Shift in
  `placeInHand` for a line drawn and a line's end dragged; the event's `angle`
  (`annotationEventKind.ts` names it)
- `apps/web/src/diagram/annotate/annotateTools.ts`: the Line tool's window
- `apps/web/src/analytics/` and `docs/analytics.md`: the `angle` property
- `apps/web/public/locales/*/panels.json`: the two new lines
- `DiagramAnnotateCanvas.test.tsx`: Shift drawn, landing, ⌘+Shift and the
  Select end drag through the canvas, with the events they count

## Checklist

- [x] Candidates and lines-through split out of `pictureSnapTarget`, behaviour unchanged
- [x] `angleSteps.ts`: the paper's turn, the directions, the landing; unit tests
- [x] Canvas: Shift on a line drawn and on a line's end dragged; key changes re-run
- [x] Tool window lines, i18n extract, translations, stamp, check
- [x] Analytics `angle` property and its docs row
- [x] Lint, typecheck, the web tests
- [x] Browser: the example crane — a level line from a corner landing on a crease, a 22.5° step landing on a drawn line, straight on along an odd edge of a 3D picture and on past its end, a turned step, Select end drag, Cmd+Shift
- [x] Draft PR

### QA round 1 (Zach, 2026-12-15)

- [x] Merge main: the Line tool's Axiom 2 mode (#812). Locating by Axiom 2,
  the axiom gives the line its way, so Shift steps nothing there and the tool
  window shows only ⌘'s key
- [x] A line's ends by a click each, as well as by a drag: a click puts the
  first end down (shown as a pick, "Click where it ends."), the line follows
  the pointer from it — Shift's steps and ⌘ as for a drag — and the next click
  puts the other end down, one undo step. A click on the first end again,
  Escape, or another tool lets it go. A press dragged after the first click
  runs from the first end to where it is let go, as Axiom 2's ends do. The
  first end is held beside Axiom 2's in the pick hook, and the canvas's guided
  draw becomes the Line tool's ends in either mode
- [x] Help "Drag along the crease, or click each end."; Shift's key "Hold
  Shift…" (it holds the line between clicks too); both re-translated
- [x] Analytics: `ends` (`drag`/`clicks`) on a Line tool line
- [x] Tests, lint, typecheck; browser: two clicks, a Shift click at a step,
  Escape, a plain drag, and Axiom 2's two clicks, on the example crane
- [ ] Steps relative to the paper under Spread layers: under discussion (see
  "Open: steps under Spread layers" below)

## Notes from the browser check

The browser pane's drag sends no modifier keys, so the Shift drags were sent
as pointer events from a page script; the snapping, the landing, the drawing
and the undo are the app's own. On the example crane:

- Step 6 (flat, turned 315°): from the left corner, level, ends on the centre
  line's crossing at exactly 0° (2.35° where the same drag without Shift let
  go); a −22.5° step ends on the left dashed line (3.8 × 10⁻⁷ off it); ⌘+Shift
  keeps 0° and lands on nothing; Select's Shift drag of that line's end keeps
  it level and lands it on the right dashed line.
- Step 6 turned to 325°: the same level drag comes out at 10°.
- Step 5 (Simulated, 3D): from a corner along an edge at 55.884°, the end on
  the edge though the pointer was 0.02 off it; from the edge's lower end, on
  past it at 55.884°.

Straight on is one of the ways and the nearest wins, as in the prototype: with
the edge 11° from both its neighbouring steps, a pointer 6.8° off the edge and
4.8° off the 67.5° step took the step. The draft shows which way it took.

Two clicks (QA round 1), step 6: the first click on the top corner snapped to
it and showed as a pick; the line followed the pointer; the second click put
it down from (0.5, 0) to where it was clicked. With Shift held (sent as a
pointer event, as above) the following line sat at exactly 112.5° with the
pointer at 113.96°, on the crossing where that way meets the left dashed
line, and a real Shift-click put the line down there. Escape let the first
end go; a plain drag still drew end to end; Axiom 2's two clicks put the
crease on its guide at x = 0.5.

## Open: steps under Spread layers

Steps are measured from one turn per picture: the step's Rotation for a flat
fold or a crease pattern (`paperTurnOf`), the page for 3D. Under Spread layers
each face is drawn by its own map, and every kind skews: Affine moves each
face part way toward its place on the sheet and skews it about an axis,
Default maps each triangle on its own, and Depth steps each corner by the
depth of the layers round it, so a layer whose corners lie at different
depths is skewed too. Each face's paper directions then turn differently; a
3D view does the same through each face's tilt. Even unspread, a flap folded
over a crease off the 22.5° grid shows the paper's grid turned (over a 30°
crease, 15° off the sheet's steps). The start alone does not say which face to measure from: a
vertex has several. The way the line goes does: around the start every way
runs onto one face, the one drawn on top just past it. Proposed: each face
offers its paper's 22.5° directions, mapped onto the picture (`StepFaces`
keeps each face's ring on the paper and as drawn), only inside its own wedge
around the start; nearest still wins. Flat folds keep faces today; 3D and
Simulated pictures do not, and would keep today's screen steps. Awaiting
Zach's call before any of it is built.

