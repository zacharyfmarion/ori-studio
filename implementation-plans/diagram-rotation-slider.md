# Diagram: a Rotation slider that stops where the model stands straight

## Goal

Bodo's report: Rotate turned a step 15° at a time, and the Rotation field took
any angle but left him to find it. The design page (artifact
`XFfPLAtJW1CstkTm6Nt2GB`) proposed a slider, which Zach had suggested in his
reply; Zach, 2026-11-30, "Yes, add it" (to PR #721, beside the bar removal
and the pose carry).

The Step pane's Rotation row becomes a slider:

- Drag the thumb and the picture turns with it, drawn as it will be
  committed; letting go commits the turn as one undo step.
- Ticks under the track mark the turns that stand one of the fold's long
  edges vertical or horizontal, and the thumb settles on them as it passes
  (within 3°). Taller ticks mark where Upright stands a symmetric fold.
  Hold Option to turn freely.
- The number beside it takes a typed angle; the arrow keys move a degree,
  with Shift 15°.

## Approach

- **Range.** −180° to 180°, 0 in the middle, so a small turn either way
  stays near the middle of the track. The stored turn stays in [0°, 360°);
  the row shows it in (−180°, 180°], and a typed 307° is −53°.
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
  was set: `turned_by` = `stop`, `drag`, `key` or `typed`.
- **Stored turns** keep a thousandth of a degree through one wrap every turn
  verb shares (`storedTurnOf`): a free drag's 15.2° was saved
  15.199999999999989.

## Affected Areas

- `apps/web/src/diagram/capture/rotationStops.ts`, `stepTurn.ts` (new) and their tests.
- `apps/web/src/components/diagram/DiagramStepRotationRow.tsx` and its module (new);
  `DiagramStepPose.tsx`.
- `apps/web/src/components/ui/Slider.tsx`, `GestureSlider.tsx`: a fill from 0.
- `apps/web/src/diagram/capture/poseController.ts`, `captureSession.ts`, `linkedPose.ts`,
  `useDiagramLinkedPose.ts`.
- `apps/web/src/diagram/fold/useDiagramFoldStepPose.ts`, `foldStepActions.ts`.
- `apps/web/src/components/diagram/DiagramStepDetail.tsx`, `DiagramSpreadView.tsx` (the live view's turn).
- `apps/web/src/analytics/`, `docs/analytics.md`, locales.

## Checklist

- [x] `rotationStops.ts`: straight and upright stops, a held fold's measure; unit tests.
- [x] Slider fill from 0; `DiagramStepRotationRow`: ticks, snap, Option, keys, typed angle; tests.
- [x] Linked step: preview and commit a turn, the held fold for old spread captures; tests.
- [x] Fold step: preview and commit a turn (queued); the Step pane test.
- [x] Stage: the live view and the picture show the previewed turn.
- [x] `turned_by` on `diagram picture posed`; `docs/analytics.md`.
- [x] Strings in all 8 locales; lint, typecheck, tests, i18n.
- [x] In the app, on the example crane: a drag previewed and committed once, snapping, Option, keys,
  a typed 307°, undo with the slider focused; an old affine step's stops from the held fold; a Default
  spread's live view; a crease pattern; the Pages view's inspector. Not in the app: a Fold step (the
  crane has none).
