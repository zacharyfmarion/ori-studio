# Diagram: Copy view and Turn Model on Simulated steps

## Goal

Zach, 2026-12-27: "currently copy view / pose from doesn't seem to work for
simulated views. Also there is not the same rotate tool in diagram pose view
that the computed 3d states has."

A step shown as **Simulated** gets the two things a step shown in 3D has in
Pose:

- **Copy view from**, in the Step pane, one step or several at once.
- **Turn Model**: the button in the Pose bar, the three rings on the model with
  the floor under it, and the Step pane's three angles.

### Why neither was there

Both were left out on purpose, when their features were built, because of what
Simulated lacked:

- **Copy view.** `diagram-copy-step-view.md`'s follow-ups: "Simulated steps: a
  new camera means re-drawing from the simulator." A step's picture is stored,
  and nothing could draw a simulated one again at another camera unless the step
  was open in Pose. The match by shared paper (`paperVote.ts`) could not carry a
  view there either: a simulated model bends everywhere at once, so at two fold
  percents no two faces agree on one rotation. Measured on two real patterns at
  0–95 %, the best agreement kept 6–21 % of the paper, under the 30 % it needs.
- **Turn Model.** `pose-floor-rotation.md` L5: asked 2026-12-08, "Leave it for
  later". The rings and the floor are placed from the camera each frame was
  drawn with and from the mesh the view draws. The simulator's worker drew its
  frames without saying their camera, and its positions never left the GPU.

## Approach

### A. Copy view

**The rule: the paper is seen from the same side**, as between two 3D steps. The
simulator holds nothing still, so the model swings round as it folds, about a pin
or about nothing, and one camera shows two simulations from two sides: 14 to 41°
apart between neighbouring real steps. How the model turned is found from the
paper and taken out of the view (`simulatedPoseCarry.ts`):

- **The same places on the paper are read in both models**: the 2,304 samples a
  3D step's faces are voted at, each found in the triangle it lies in
  (`simulator/sheetSamples.ts`). They are places on the sheet, not nodes of the
  mesh, so two patterns creased and triangulated apart compare.
- **Where 60 % of the paper still fits together as one piece in both**, within 5 %
  of the model's size, that piece says how the model turned, and it is shown just
  as the source shows it. A flap folded over turns nothing.
- **Where less does, all the paper says**: the rotation that lays the whole model
  closest to where the source has it, leaning 1 % toward no turn. A sheet folded
  in half and shut lies on the flat sheet as well after a quarter turn about its
  fold as before one, so without the lean the least bend would swing the view up to
  90°. With it, a real neighbour comes within 2° of the closest fit.
- **Papers of two sizes are refused**, as between two 3D steps.
- **Each step is matched straight with the one chosen**, not passed along the steps
  between: the fit says as much of two steps far apart as of two neighbours, and
  passed along each would add its own error.

The step takes the source's yaw, pitch and orientation with that turn taken out and
the turn and rotate symbols between the two applied (`carriedCamera`, which the 3D
carry shares), its own zoom kept. Its fold percent, shape, pins and pull stay its
own. The source's light goes with its view, as a 3D step's does. Between Simulated
steps only, as every other way of showing a step copies from its own kind.

*First built as the source's camera copied as it is*, on the belief that every
simulation is held in its sheet's own axes. Zach's QA, 2026-12-27: "i tried copying
the view … and it seems like its a different angle." The fit had been measured
beforehand, 0.3–14° between neighbouring fold percents, and taken for a view the
source never showed. It is the model's own swing, which one camera leaves in.

**Reading a model** starts the pattern's engine and the simulator, about 0.2 s a
step, so a row merely shown reads none: a Simulated step is read when Apply is
pressed, and the row says what it can tell without. The step copied from needs a
model as the one copied onto does. One folded part way that keeps none, as in every
file saved before a step kept its shape, says "Open step 3 in Pose to copy its view".

**Drawing it.** The step keeps the solver's shape since
`diagram-simulated-pose-save-on-done.md`, and its key names the sheet it belongs
to. A new worker call, `shapeScene(fold, shape, options)`, beside `flatScene`:
the sheet prepared as a load prepares it, the shape checked by its key and put on
it, and drawn as `sessionCapture` draws it. No session and no solver, so it needs
no WebGL.

- A step set to its folded layer order is drawn in it, and stays set to it
  (`simulated-folded-order.md`).
- A step with no shape at 0 % is its flat sheet, as today.
- A step above 0 % with no shape (saved by an earlier version, or too large to
  keep), or with a shape another build's mesh made, can't be drawn without
  folding it again: Copy view says to pose it again first, and changes nothing.

**The step open in Pose** with its simulator up takes the view live: the camera
moves, what the view shows is saved with the light, one undo step, "Apply view".
The stored route would put the stored shape back under a fold not saved yet. So
only a pattern that is gone holds Apply there: what the step has stored does not
matter. While the simulator waits on Fold Again, the row says to fold the step
again first.

**Several steps** go through the capture queue, as 3D steps do, each drawn from
its own shape. A step that has to be opened in Pose first is left as it is and
named once, in the batch's own words.

### B. Turn Model

**Each frame says its camera.** The worker already computes it to draw with
(`renderGpuFrame`); it goes with the bitmap, from a tick and from a camera, a
settings and a pins redraw.

**The paper's positions come with the framing's measure.** The camera frames the
shape by reading it a few times a second and once at rest (`followFit`). A host
that asks for them at load (`sendMeasured`) gets those same positions with that
frame, so there is no new GPU read. A paper put somewhere at once, by a reset or a
restored shape, is measured again with its next frame. Simulate and the inline
windows do not ask, and nothing changes for them. From them, on the main thread:

- **the floor**: Fold's (`paperFloorSource`), at the paper's lowest point along
  the room's up. A turn moves it at once and exactly. A fold moves it as the
  camera's framing moves, eased, so it does not step from measure to measure.
- **what covers a far half of a ring**: the same test as the 3D view's
  (`paperCoverage`), on those positions.

**The floor is Turn Model's here**: it comes and goes with the rings, where the 3D
view always lays it. A 3D step holds a face on the table; a simulation holds
nothing, and people tip its camera past the poles to show it the way up a step
wants, which puts the table over the model: 7 of 64 cameras found on Simulated
steps in real diagrams were, and none of 61 on 3D steps. A floor over the model
says nothing until the model is being turned on it. So with Turn Model off, the
Simulated view looks as it did.

**The rings** are `usePoseTurn`'s, unchanged but for two things they read of the
mesh, which become a small model the view hands in (`PoseTurnModel`): the radius
the frame is sized by, and the coverage test. A simulated model's radius is each
frame's own, as the camera eases to the shape.

**Around it**, as in 3D: Turn Model after Set Upright in the Pose bar, the angles
in the Step pane, Escape puts a ring back and then puts Turn Model down, Set
Upright starts the count again, and the hint says what a drag does.

- **On a phone** the button is one more in the Pose bar, which would wrap onto a
  third row on a screen 390 to 412 px wide. The fold slider is 96 px there, not
  120, and the bar keeps its two. A screen of 375 px or less had three already.
- **With Pin or Pull in hand** the rings stay up and take a press near them, as
  the view cube does; any other press is the tool's. The cursor is the open hand
  over a ring, and the tool's elsewhere.
- **Fingers.** This is the first canvas with both a host gesture and tools. The
  viewport counts the fingers down before it offers the rings a press, so two
  fingers are a pinch wherever they land: a ring in hand goes back, and no tool is
  handed the second finger.
- **Escape** puts a ring in hand back, then puts Orbit in the hand, then turns Turn
  Model off, then leaves Pose.
- **A turn is saved as an orbit is here**: once, as Pose is left, with everything
  else the view shows, or with a pin or a pull, which save once the paper rests.
  Nothing new is stored: it is the camera's orientation.
- **Counting it.** `diagram picture posed` stays one event a save, `simulate`, and
  says in `input` what turned the model when Turn Model did. A 3D step's turn is a
  save of its own, and so an action of its own (`turn_model`).

### Not in this plan

- Copying a view between a 3D step and a Simulated one. The model can lean
  differently in the two, as a 3D step holds a face on the table and a simulation
  holds nothing. The fit above could say by how much.
- A pattern drawn turned in Edit between the two steps: the paper is matched by its
  place on the sheet, as 3D steps' is.

## Affected Areas

- `apps/web/src/simulator/`: `simulatorSession.ts` (`shapeScene`, `shapeSamples`,
  `sessionSamples`, frames with their camera, measured positions),
  `sheetSamples.ts`, `useSimulatorRuntime.ts`,
  `SimulatorViewport.tsx` (fingers counted before the host's gesture, its cursor).
- `apps/web/src/diagram/capture/`: the copy-view modules (`stepViewCarry`,
  `simulatedPoseCarry`, `spatialPoseCarry`, `applyView`, `stepViewModels`,
  `copyViewSources`, `passedStepViews`, `stepsGivenView`, `batchCopyViewStart`,
  `applyViewToSteps`), `captureFolded.ts`, `linkedPose.ts`,
  `poseController.ts`, `openLinkedPose.ts`, `useDiagramSimulatedPose.ts`,
  `usePoseTurn.ts`, and `useSimulatedPoseRoom.ts`, the floor and the rings on the
  simulated view.
- `apps/web/src/diagram/actions/`: `diagramCopyViewActions.ts`,
  `diagramLinkedPoseActions.ts`.
- `apps/web/src/store/workspaceStore/`: `diagramPatternSources.ts`,
  `diagramCapture.ts`, `diagramState.ts`.
- `apps/web/src/components/diagram/`: `DiagramStepPose.tsx`,
  `DiagramPoseSimulatedView.tsx`, `DiagramStepDetail.tsx`.
- `apps/web/src/paper3d/turn/`: `turnRingsSource.ts`, `turnRings.ts`,
  `useTurnRings.ts`; `paper3d/rotationFit.ts` (`rotationOnto`);
  `apps/web/src/lib/pointerGesture.ts`.
- Analytics (`diagram view copied`, `turn_model`), `docs/analytics.md`, the
  locale catalogs.

## Checklist

### A. Copy view

- [x] `shapeScene` in the worker, with tests against `sessionCapture`.
- [x] The capture path draws a stored shape at a new camera; `needs-pose` when it
      can't.
- [x] The carry, the reads and the passing on for Simulated.
- [x] The step open in Pose takes the view live, as one undo step.
- [x] The row, its words and reasons, one step and several.
- [x] The view matched by the paper: samples of both models, the fit, a source that
      keeps no model.
- [x] Analytics and docs.

### B. Turn Model

- [x] Frames carry their camera; a host that asks gets the measured positions.
- [x] The floor under a simulated model.
- [x] The rings, the angles, the button, Escape and Set Upright.
- [x] Pinches with a finger on a ring, and the cursor over one.
- [x] Analytics and docs.

### Both

- [x] Translations, `i18n:check`.
- [x] Tests, typecheck, lint.
- [x] The diagram corpus: no step's picture changes.
- [x] In the browser: copy to one step, to several, onto an open step with an
      unsaved fold; undo; a ring, a field, Escape, Set Upright, Pin and Pull with
      the rings up, the floor through a fold; saved and reopened.
