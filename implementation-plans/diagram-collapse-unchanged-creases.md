# Diagram: a collapse marks only the creases it folds

## Goal

A collapse pulled into the Diagram from Fold (Import CP or the Collapse tool)
draws mountain and valley lines on the creases it folds, and none on a crease
the step before already folds the same way. Today it draws some of those again:
on the step reported, four of the seven lines were already folded.

The same holds when the step is shown as a crease pattern, where an import
draws every fold on the sheet as its own.

## Cause

`stepFoldedCreases` compares the two states crease by crease, and asks whether
**one** crease of the state before covers all of a crease of the state after.
The two patterns are often cut differently. A precrease that met a fold partway
cut it in two; the collapse drops the precrease, the fold comes back whole, no
single piece covers it, and it counts as new.

Reading a crease as one unit has three more effects, all in local files:

- a crease only partly folded before is drawn over its whole length;
- a crease that crosses folds of the state before is placed by the one face at
  its middle, so its ends land off the paper;
- a crease folded the other way takes its letter from whichever of the two
  faces beside it comes first, not from the one the viewer sees.

The crease-pattern view goes by the step the engine says made a crease. An
import is a whole pattern, so every crease of it is dated as the import's.

## Approach

**One comparison, by stretches.** `uncoveredStretches` (`foldCreaseCoverage.ts`)
says what is left of a crease where none of a set of others lies along it, from
the union of all of them. Both views use it:

- **Folded.** `stepFoldedCreases` keeps, of each fold the step lands, the
  stretches the state before does not fold the same way. It cuts them at the
  folds that cross them, places each piece by its own face, and letters it by
  the face the viewer sees. The other steps drawn by this reader (rabbit ear,
  petal, squash, swivel, crimp) get the same reading.
- **Crease pattern.** `collapseCreases` dates a collapse's creases by the same
  comparison: only what it folds is the step's, and a fold the state before had
  is of that state. One that is new for part of its length is cut there. Where
  either state is 3D, a fold is the same one only at the same angle, which the
  state's 3D picture already carries for every edge. Angles come back rounded:
  in the local files the same fold's differ by under 1e-9°, and different ones
  by 5° or more, so within 0.1° is the same.

  A crease lying flat is never the instruction. In an import it is a line of the
  pattern, not a fold to make; after the Collapse tool it is one the step opens,
  which the folded view has never drawn a line on either. The flat lines that
  tool adds are crease marks, which the engine dates, so they stay the step's.

**How close is the same crease.** An imported pattern can draw a crease a
little away from where the steps before folded it. Over 58,807 unchanged folds
in 271 local Fold files, all but 28 match to 1e-8 of the sheet; those 28, in
one import, are up to 6e-4 off. The nearest crease that is really another one
is 4.6e-3 away. So a fold within 1e-3 of the sheet, less than a line is wide, is
the same one. A line shorter than that is a speck and is not drawn: three in
the same files, the next shortest being 1.8e-3.

**Not in the engine.** Dating an import's creases in the engine, as the
Collapse tool does, would also fix the crease-pattern view, but it dates a
crease whole where part of it is new, and the dates also decide how later steps
are worded and re-seated. The Fold workspace's own crease-pattern pane and step
pages therefore still show an import's whole pattern as its step's.

**Steps already in a diagram** keep the lines they were captured with, and read
Up to date, because the state they show has not changed. Show as, to Crease
Pattern and back to Folded, captures one again by the new rule, and leaves the
author's own annotations as they were.

## Affected Areas

- `apps/web/src/diagram/fold/foldCreaseCoverage.ts`: the comparison, and a
  collapse's creases dated by it.
- `apps/web/src/diagram/fold/foldStepMarkPlan.ts`: the folded view's reader.
- `apps/web/src/diagram/fold/foldStepCapture.ts`, `foldStepPicture.ts`: the
  crease-pattern view.
- Tests beside each, and over the real engine in `foldStepMarks.wasm.test.ts`
  and `foldStep3d.wasm.test.ts`.

## Checklist

- [x] Reproduce, and find the cause on the reported file
- [x] Baseline: audit every collapse in the local Fold files
- [x] Folded view: the comparison by stretches
- [x] Folded view: placement and letters, piece by piece
- [x] Crease-pattern view, flat and 3D
- [x] Unit tests, and tests over the real engine
- [x] Audit again, and compare the other steps drawn by this reader
- [x] Browser check, before and after
- [x] Lint, typecheck, tests, diagram corpus; draft PR
