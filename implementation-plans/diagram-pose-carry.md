# Diagram: a step starts where the step before left the paper

## Goal

A report on Discord: every linked step comes out turned its own way, so a
diagrammer importing a crease pattern per step types the same turn into every
step (Bodo's Betta: 205 steps). Each step is folded holding face 1 of its own
crease pattern still, and face 1 is a different piece of paper in each step's
pattern.

Zach, 2026-11-30, after a replay of real diagrams ("Yes, build it"): a step
that starts a flat fold starts in the pose that keeps the paper that did not
move where the step before left it, Turn Over and Rotate cards between them
applied. Only when a step starts its flat pose: Refresh, Relink and every Pose
verb keep the step's own pose, and turning a step later turns no other step.

The replay (artifact `65Nv3EsHnoH3NqFyM8fM7y`): the carried pose is the
author's exactly for 803 of 858 steps of nine published Defox diagrams; on
Zach's crane, chipmunk and heart it draws the picture he chose for 31 of 33
steps (11 of them the other side of a symmetric model, the same picture);
Bodo's Betta stays steady with 2 ambiguous steps in 205. A miss is one move,
the other side up or a 45° or 90° turn, and the next step carries from the
fix.

## Approach

- **Pure rule** (`diagram/capture/poseCarry.ts`, no store, no kernel):
  - The step before's page: each face's map from the paper to its posed,
    unspread picture, read from the stored picture's faces on the paper
    (`DiagramPaperFaces`, kept on every flat capture since Revision 2).
  - The new fold: each face's map from the paper to the unturned picture,
    from the kernel's paper scene, the paper centred on its box as
    `flatPaperFaces` keeps it, so both steps name the paper alike.
  - A 48 × 48 grid over the paper: each sample's page orientation before
    (cards applied) and its face's map now imply a pose; the pose most
    samples agree on, to 1°, is carried. It is not carried when the two
    papers differ in size (0.5%) or it keeps less than 30% of the paper
    where it was.
  - The pose as a render: the side the fold was read on with the turn, or,
    when the carried pose mirrors, the other side — the kernel's rear pass
    mirrors the fold left to right — turned to match.
  - `poseCarryFor(diagram, stepId)`: the step right before (the turns
    between collected), when its picture is a flat fold with faces on the
    paper; nothing otherwise (a crease pattern, 3D, simulated, an upload, a
    References step, an unknown turn between).
- **Where it applies**: a flat pose a step starts afresh — not its own pose,
  not one it remembers, not an enlarged step's run pose (`firstLinkPose`):
  - Link Pattern… shown Folded, a new link only;
  - Show as Folded, outside Pose and in it, for a step with no folded pose;
  - Import steps: each crease pattern from the one prepared before it, the
    first from the step the import lands after.

  Duplicate as Folded asks for none: its step before is the step it copies,
  shown as a crease pattern or simulated (a copy of a flat fold shown Folded
  is a plain duplicate), so there is no flat page to carry from.
- **Capture**: `captureStep` and `poseLinkedStep` take an optional carry.
  Folding flat, they fold the side asked, work the carried pose out from
  that fold, fold the other side when the carry turns it over, and draw at
  the carried turn. One undo step, as every capture is.
- **Analytics**: `diagram pose carried` once per fresh flat start offered a
  step before, with `via` and `result` (`carried` or why not) and the kept
  share bucketed: whether the carry lands, and how often it is changed
  after (`diagram picture posed` on the same steps).

## Affected Areas

- `apps/web/src/diagram/capture/poseCarry.ts` (new), its tests and a
  real-kernel test.
- `apps/web/src/diagram/capture/captureFolded.ts` (`captureStep`),
  `linkedPose.ts`, `poseController.ts`, `captureSession.ts`.
- `apps/web/src/diagram/capture/stepCaptureActions.ts` (link, Show as),
  `poseCarryTracking.ts`, `store/workspaceStore/diagramCapture.ts`.
- `apps/web/src/diagram/import/prepareCp.ts`, `importJob.ts`.
- `apps/web/src/analytics/`, `docs/analytics.md`.

## Checklist

- [x] `poseCarry.ts`: page and fold maps, the vote, the render, `poseCarryFor`; unit tests.
- [x] Real kernel: the rear pass mirrors x; a carried step reproduces the step before's page when face 1 moves.
- [x] `captureStep` carries a fresh flat pose; test with the fake runtime.
- [x] `poseLinkedStep`: Show as Folded in Pose carries; test.
- [x] Link and Show as ask for the carry only for a fresh flat pose.
- [x] Import: each crease pattern carries from the step prepared before it.
- [x] Analytics event and `docs/analytics.md`.
- [x] Bodo's Betta, files 002–041, through the app's import: 40 of 40 poses
  as the replay predicted, beside the same import on main (artifact
  `JFftGhYELk4wiskA2EjL1b`). The crane keeps its poses: they are its own.
- [x] Lint, typecheck, tests, i18n.
