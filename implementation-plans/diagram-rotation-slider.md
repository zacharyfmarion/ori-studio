# Diagram: a Rotation slider that stops where the model stands straight

## Goal

Bodo's report: Rotate turned a step 15° at a time, and the Rotation field took
any angle but left him to find it. The design page (artifact
`XFfPLAtJW1CstkTm6Nt2GB`) proposed a slider, which Zach had suggested in his
reply; Zach, 2026-11-30, "Yes, add it" (to PR #721, beside the pose carry).
The Pose bar under the picture stays, its Rotate Left and Right with it: the
"view" Zach agreed was useless was the View menu (2026-12-02), not this PR's.

The Step pane's Rotation row becomes a slider:

- Drag the thumb and the picture turns with it, drawn as it will be
  committed; letting go commits the turn as one undo step.
- Ticks on the track mark the turns that stand one of the fold's long edges
  vertical or horizontal, and a drag snaps to one near it. Strong ticks mark
  where Upright stands a symmetric fold.
- The readout opens a field for a typed angle; the arrow keys move a degree,
  with Shift 15°.

Zach, 2026-12-02: the row is styled as the Fold angle's in Fold's hint
window — the first build's slider was too narrow and its number too wide —
and runs from 0° to 360°. So it is that row: the shared `SliderRow` with
detents and an exact readout.

## Approach

- **The row** is `SliderRow`, as the Fold angle's: ticks drawn on the
  track (`detents`), a snap within a sixtieth of the track (6° of a turn, as
  the Fold angle's 3° of its 180°), the readout a button that opens a field
  for an exact value (`exact`), Shift for 15° (`bigStep`). No Option to turn
  freely: the Fold angle has none, and a typed angle is any angle.
- **Look** (Zach, 2026-12-02: the box "still feels wider than it needs to
  be", and the ticks' bars are "visually unappealing… maybe more subtle").
  A stop is a dot inside the track, not a bar across it: muted past the
  thumb, a hole in the fill once the thumb has passed it, the strong one the
  same dot, stronger. (Its name on hover is no easier to reach than the bar's
  was: in Chromium the range input takes the pointer a thumb's height across,
  over all but the box's bottom edge. Not checked in WebKit.) The readout's box is as wide as the widest text its own
  row shows (`exact.widest`): "359.9°" here, "179.99°" for the Fold angle,
  where it was a fixed width for both. The field holds a tenth of a degree,
  as the readout shows and a typed turn keeps; closed as it opened, it sets
  nothing, so a finer stop stays put.
- **Range.** 0° to 360°, as the step stores its turn. A typed or
  Shift-stepped turn past either end comes round from the other (`wrap`, a
  `SliderRow` option for a turn): a typed −90° is 270°. A drag stops at the
  ends, and one let go at 360° is 0°.
- **Stops** (`diagram/capture/rotationStops.ts`, pure). Measured on the
  fold, not its drawing: a flat fold's faces on the unspread posed picture
  (`paperFaces`), whose edge directions, weighted by length, give the
  strongest few directions (within 1°, each at least a fifth of the
  strongest, at most three); each stands straight four ways. A crease
  pattern's own lines, which no spread moves. A flat fold's mirror axes
  (`mirrorAxes`, the same measure Upright uses) give the upright turns.
  A capture with a spread but no faces on the paper (made before they were
  kept — most of the example crane's steps) is read on the fold its Pose
  holds, as Upright reads its axes (`foldTurnMeasure`): held once the slider
  is about to be used (the pointer over it, or the focus in it), never as
  Pose opens, where it would keep the step's first verb waiting on a
  capture. A Fold step holds no fold: such a step has no stops.
  A capture keeps its faces to a fixed step (`storedSceneStep`, a 40,000th
  of the sheet as drawn), so a symmetric fold's kept points mirror onto
  each other to within that step, not to the kernel's millionth: the mirror
  test allows the step, read back from the faces (`keptStep`), or a turned
  capture would lose its Upright stops (a kite kept at 10°; 312 of 359
  turns). A stop that near a whole turn is 0°, the track's ends, and a
  straight stop within a twentieth of a degree of an upright one is it.
- **Preview**, as a spread's slider does (Phase 13): each move draws the
  step's picture at that turn from what the pose already holds, with no
  call to the kernel; the commit is the existing `rotate-to` verb, queued
  behind a capture still running, the newest turn winning; the preview comes
  down once it lands.
  - A linked step: `previewTurn` / `commitTurn` on the pose controller,
    drawn from the held fold (`heldFlatPicture`), a crease pattern from its
    creases (`captureCreasePattern`).
  - A Fold step: its drag state draws with the turn (`foldStepPicture`).
  - A Default spread's live view takes the previewed turn; its stored
    picture and its marks' ghost, drawn for the stored turn, wait for the
    turn to land, as under a spread's drag.
- **Where.** The Step pane's Pose section, for a linked step and a Fold
  step alike. The Pages view's inspector shows the same row, but its page
  has no preview to show: the picture turns when the thumb is let go.
- **Analytics.** `diagram picture posed` for `rotate_to` says how the turn
  was set: `turned_by` = `stop` (on a tick), `slider` (elsewhere, dragged or
  stepped) or `typed`.
- **Stored turns** keep a thousandth of a degree through one wrap every turn
  verb shares (`storedTurnOf`): a free drag's 15.2° was saved
  15.199999999999989.

## Affected Areas

- `apps/web/src/diagram/capture/rotationStops.ts`, `stepTurn.ts` (new) and their tests.
- `apps/web/src/components/diagram/DiagramStepRotationRow.tsx` and its module (new);
  `DiagramStepPose.tsx`.
- `apps/web/src/components/ui/fieldRows/SliderRow.tsx`: `wrap`, for a turn.
- `apps/web/src/diagram/capture/poseController.ts`, `captureSession.ts`, `linkedPose.ts`,
  `useDiagramLinkedPose.ts`.
- `apps/web/src/diagram/fold/useDiagramFoldStepPose.ts`, `foldStepActions.ts`.
- `apps/web/src/components/diagram/DiagramStepDetail.tsx`, `DiagramSpreadView.tsx` (the live view's turn).
- `apps/web/src/analytics/`, `docs/analytics.md`, locales.

## Checklist

- [x] `rotationStops.ts`: straight and upright stops, a held fold's measure; unit tests.
- [x] `DiagramStepRotationRow` on `SliderRow` (2026-12-02): ticks, snap, keys, typed angle, 0°–360°; `wrap`; tests.
- [x] Linked step: preview and commit a turn, the held fold for old spread captures; tests.
- [x] Fold step: preview and commit a turn (queued); the Step pane test.
- [x] Stage: the live view and the picture show the previewed turn.
- [x] `turned_by` on `diagram picture posed`; `docs/analytics.md`.
- [x] Strings in all 8 locales; lint, typecheck, tests, i18n.
- [x] Look (2026-12-02): dots for ticks, the box sized to its row (`exact.widest`), the field to a
  tenth; the Rotation and Fold angle rows shot before and after, dark and light.
- [x] Stops on a turned capture's kept faces (2026-12-02): the mirror test allows the kept step, a
  whole turn is 0°; unit tests at 10° and 160°, and the crane's step 6 turned to 160° in the app.
- [x] In the app, on the example crane: a drag previewed and committed once, snapping, keys (Shift
  coming round past 360°), a typed 307°, undo with the slider focused; an old affine step's stops from the held fold; a Default
  spread's live view; a crease pattern; the Pages view's inspector. Not in the app: a Fold step (the
  crane has none).
