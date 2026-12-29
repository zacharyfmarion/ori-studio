# Simulated steps: hidden lines, fold edges, folded layer order

## Goal

A diagram step shown as Simulated draws lines that its paper hides, leaves out
some of its black fold edges, and in a nearly flat fold shows layers through one
another. Three changes, for the live view in Pose and the saved picture alike:

1. **Lines.** A line on a buried layer never shows.
2. **Edges.** A fold or paper edge that shows is drawn.
3. **Folded layer order.** A setting, per step, off by default: where the finished
   flat fold stacks two layers, they are drawn in its order, whatever depths the
   simulation left them at.

Off, a picture is what depth says, now drawn without the faults of 1 and 2.

## Approach

### Causes

- Live, a panel's depth was mixed straight across the screen from its corners
  (`gl_Position.w = 1`). That sets the middle of a tilted panel too far back, so
  lines and layers behind it come through.
- In a saved picture the painter's tree allowed a line half a pen's width of ink
  past its paper and lifted every line off its layer by more than the gap between
  two folded layers.
- A drawn-on aux line that runs along a fold was painted over the fold's edge.

### Lines and edges

- Depth is a perspective eye's everywhere: `perspectiveDepth` live, `screenDepth`
  (`D·z / (D − z)`) in the saved picture.
- Whether a line shows is asked of the paper, never of the line's own depth: a line
  lies on the edge of what hides it as often as not. Look a hair to each side of the
  line's middle, at the paper it lies on there: of two panels on one side, the one on
  top, and past the edge of its paper, the layer that ends there. That side is hidden
  where other paper is over that layer, or nearer. The line's own panels hide nothing
  of it. The line is drawn, at its full width, wherever one of its sides shows.
- A panel seen edge on, reaching less than a quarter of a pixel off the line, says
  nothing of a line that has a wider one.
- A saved picture that keeps no hidden faces works this out exactly
  (`shownPaper.ts`): the visible piece of each triangle, the visible stretch of
  each line. The painter's tree stays for a 3D folded figure, for an SVG that keeps
  its hidden faces, and where there is too much paper to work it out. A PNG of a
  simulation, which has none to keep, is worked out too.
- The live view asks the same at each pixel (`webgl/seenPaper.ts`). It draws the
  frame's paper once beforehand, for the triangle that shows at each pixel, and a
  pixel of a line looks up the four pixels round the line's middle.
- An aux piece along a fold or a paper edge is left out, and aux lines are drawn
  before the others.
- The other lines of a saved picture go far to near: of two in different pens within
  4 px of each other, the nearer goes over the other. That distance asks nothing of
  the pens, so a picture stays good when they change.
- All of this is the simulator's own, so the Simulate workspace, an inline window and
  what they export are drawn by it too. Layers drawn flat, 3D folded figures and fold
  videos keep the rule they had.

### The order's rule

At a point of the picture, of the layers there: leave out each one that another
layer there covers in the finished fold, then the nearest shows. One layer covers
another when the fold stacks them and the eye sees both from the same side: the
upper one from above, the lower one from below. Layers seen from different sides
are part way through a fold and are left to depth, and so is a ring of layers each
over the next.

While the fold is still open the finished order is not true of the paper yet. The
layer that will be on top can still be far below the other, and nothing has gone
through anything. So a pair counts only while its two faces already lie the way the
fold stacks them, or have only slipped through each other: the upper one is above the
lower, or below it by less than half the larger one's size, and by less the more the
two still stand open to each other. A face is judged by its largest triangle. That is
`alreadyStacked`, in `foldedOrder.ts` for the saved picture and picking, and again in
GLSL in `webgl/paperTable.ts`. Every other pair is left to depth.

Tried on 90 designs, posed from 20 % to 100 %. Below 60 % folded, paper painted in
front of what is nearer fell from about 0.9 % of the model to under 0.1 %. In a tangle
that is half open, some of it is left either way: a pair that has gone through can lie
as far below as one that has yet to come round.

### Where the order comes from

- The step's creases folded flat by the kernel, in the order the step would be
  shown in Folded flat: its own layer order if it records one, else the solution
  its flat pose was left on, else the first.
- For the live view, `PoseController.foldedOrder()` folds it as one of the step's
  captures (after any that is running), keeps it for as long as the creases and the
  order are the same, and answers why there is none: the creases fold in 3D, the fold
  has no order, or it could not be folded.
- For a step given another's view with no simulator up, the capture folds it itself
  (see "Copy view from").
- The answer is faces on the unfolded paper, which way each looks, and the pairs
  that are stacked. The simulator's worker matches its own triangles to them by
  position (`foldedOrderMatch.ts`); a triangle that matches none is left to depth.

### Live view

`MeshRenderer.setFoldedOrder` (`webgl/orderedDraw.ts`). With an order set, the paper
goes face by face, both for the look beforehand and on the frame:

- Each side of each face has the triangles that can cover it as one run of an element
  buffer. They are drawn into one bit of the stencil buffer, all but those of a pair
  that does not count yet, and the face is painted only where its bit is clear. Eight
  sides share a round, or seven where layers cover each other in a ring.
- In a ring, a last pass paints the nearest.
- The lines come after all the paper. A line on a layer that does not show there goes
  through what can lie over that layer, since what covers it can itself be behind what
  shows.
- With no order set, none of this runs.
- Pins, Pull and picking take the layer the picture shows.

The edge shader passes a line's kind on as a plain `float`. As a `flat int` it cost a
rewrite of the indices of every draw on a Mac (WebGL and Metal read a flat value from
different corners), which was 1.7 s for the first ordered frame of a 921-face design.

### Saved picture

`meshToPaperScene`'s `foldedOrder`. A saved picture is drawn from the worker's
model, in the order the view shows it in, so the two are one picture.

### The setting

- `foldedOrder?: true` on the step's simulated render, written only when on. An
  older build keeps the step as one it does not know.
- It is remembered with the render when the step is shown another way, and kept by
  Reset, a save, Refresh and Duplicate.
- A switch in the Step pane's Pose section, above Light: **Folded layer order**.
- Turned on, the switch shows on at once, the order is folded, the view redraws in
  it, and the picture and the setting are saved as one undo step. With no order it
  goes back off and the row says why. An order that comes while paper is pulled is
  saved with what the hand did, once it lets go.
- A step opened with the setting on shows its saved picture until its order is
  folded, so nothing can be saved without it. If its creases have no order any more,
  the view opens by depth, the row says why, and the setting stays.
- An order that could not be read, a fold stopped or failed, is not the creases'
  fault: the switch shows off and can be pressed again. The step keeps its setting
  until something else is saved, and that save is by depth with the setting off, so
  a picture and its setting always agree.
- Leaving Pose before the first fold has answered leaves the setting as it was.
- A step opened again as it is left waits for that save, and reads its order after it.
- Flipping it moves nothing, so a step's marks and its enlarged frame stay in step
  with the new picture (`repaintedOnly` in `annotationCarry.ts`).
- Refused for creases that fold in 3D or have no order, and disabled while the view
  cannot draw and in a read-only diagram, which still draws a step in its order.

### Choosing the order

- A fold can have more than one order. **Edit…**, before the switch and there only
  while it is on, opens the Layer order dialog on the one the step is drawn in, and
  the row's note says what the step records ("Chosen order", "2 constraints").
- Apply keeps the step Simulated: the same positions, fold, pins and view, drawn
  again in the new order, as one undo step ("Change layer order"). Its Folded pose is
  in that order too. An order that cannot be drawn changes nothing and says so.
- The dialog has no Rotate and no Hold still: a Simulated step is turned by its view.
- The live view stays as it stands, a fold or a pin not saved yet included, and is
  given the new order. It keeps the orders it read last, so an undo or a redo of an
  Apply shows at once.
- What the live view saves meanwhile goes in too. A save made in the old order is
  drawn again in the step's order now, and an Apply goes on the step as a save under
  the open dialog left it.
- A step it was opened on Simulated stays so, whatever its switch does meanwhile: off
  by the time of the Apply, it keeps the order for when it is on. Pose left, the dialog
  no longer opens, and an Apply already pressed still lands.
- Review… on such a step works the same way in Pose. Elsewhere it brings the step back
  Folded, as before.

### Copy view from

The setting is no part of a view: a step given another's keeps its own, as it keeps
its fold and its positions.

- With the step's simulator up, that turns and saves, in the order it draws in.
- With none, the picture is drawn again from the positions the step keeps
  (`recaptureSimulated`), whether one step is given the view or several. One that is
  set to its folded order has its creases folded flat first, by the capture
  (`readFoldedOrder` in `captureFolded.ts`): a run that shows and can be stopped, like
  a flat fold's. With the setting off, and for a flat sheet, nothing is folded.
- With no order, it is drawn by depth and stays set, as in Pose. A layer order of its
  own that cannot be drawn leaves the step its picture, as it does a flat fold's. So
  does a fold that is stopped or fails.
- A layer order of its own that it is drawn in stays as it was, but for what the step
  says needs a look: that is what drawing it found (`layerOrderDrawnIn`), as on a flat
  fold. One flagged when it could not be checked in time is not once it is drawn. A
  save in Pose does the same.

### Steps saved before

A step keeps the picture an earlier build drew until it is opened in Pose. Leaving
Pose then draws it again and, where it comes out otherwise, saves it, as one undo step,
though nothing was moved. A step at 0 %, a bitmap and a read-only diagram are left as
they are.

### Not in scope

- Folds the solver closes a little past flat, with the setting off.
- Layers that share one depth, as in a fold closed perfectly flat, with the setting
  off: which of them hides a line is not known then.
- The setting in the Simulate workspace and in inline windows, and 3D folded figures.

## Affected Areas

- `packages/origami-simulator/src/`: `shownPaper.ts`, `foldedOrder.ts`,
  `orderedMesh.ts`, `tiledOutline.ts`, `boxGrid.ts`, `edgeBeside.ts`, `paperScene.ts`,
  `projectedMesh.ts`, `bsp.ts`, `coplanarRuns.ts`, `auxOverlay.ts`, `lineDrawOrder.ts`,
  `picking.ts`, `webgl/camera.ts`, `webgl/seenPaper.ts`, `webgl/paperTable.ts`,
  `webgl/orderedDraw.ts`, `webgl/viewGlsl.ts`, `webgl/meshRenderer.ts`,
  `webgl/webglSolver.ts`. It takes `@oristudio/layer-spread`, for `visibleFragments`.
- `apps/web/src/simulator/`: `simulatorSession.ts`, `useSimulatorRuntime.ts`,
  `foldedOrderMatch.ts`, with `lib/paperFaceLookup.ts`.
- `apps/web/src/diagram/`: the document, its file reader and writer, the pose
  controller, `linkedPose.ts`, `captureFolded.ts`, `applyViewToSteps.ts`,
  `captureQueue.ts`, `useDiagramSimulatedPose.ts`, `stepFoldedOrder.ts`, the row's hook,
  `annotationCarry.ts`, `pictures/lighting.ts`.
- `apps/web/src/store/workspaceStore/diagramCapture.ts`: a capture that only reads, in a
  read-only diagram, and a simulated one that folds.
- `apps/web/src/components/`: the row, `DiagramStepPose.tsx`, and a toggle that refuses
  a press where it stands (`ToggleRow`'s `refused`).
- `apps/web/src/paperExport/`: which scene a PNG is drawn from, and the count of hidden
  faces left out.
- Locales, analytics, `docs/analytics.md`.

## Checklist

- [x] True depth live and in the saved picture
- [x] Saved picture worked out: faces, lines, outlines
- [x] Aux lines along folds, and their place in the drawing order
- [x] The order's rule in the saved picture
- [x] The order's rule in the live view, with picking and the pins' tint
- [x] Depth decides where the fold is still open
- [x] Lines looked up on the paper, live and in the saved picture
- [x] The kernel's order read in Pose and matched in the worker
- [x] The setting in the document and the file
- [x] The switch, its words in every language, its event
- [x] Edit… beside it, which keeps the step Simulated
- [x] Copy view from, with the step's simulator up and without
- [x] Live view against the saved picture, in the app
- [x] Simulate, and its exports, in the app
- [x] `npm run diagram-corpus`
- [x] Review
