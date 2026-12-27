# Leave tiny aux creases out of folded figures

## Goal

An auxiliary crease too short to read as a line is not drawn on a folded
figure. Before, it was left as a dot: the gap at each end of an aux crease eats
almost all of it.

The rule, chosen by Zach from side-by-side renders (2026-12-24):

- An aux crease is left out when the crease itself, on its own layer and as it
  is drawn (after the gap at each end), is shorter than **0.75% of the sheet**.
- What covers it does not count. The visible end of a longer crease stays, and
  a crease that is itself too short goes even where a flap covers part of it.
- A crease that wraps round a fold is judged on each layer by itself.
- It holds wherever a folded figure is drawn: Edit's canvas and its 3D window,
  the simulator, Fold, the Diagram's views, pages and exports, and pictures
  already stored in a file.
- Crease patterns and References steps are not folded figures and keep every
  line. So do lines a user draws over a picture in the aux pen.

There is no setting: one constant, `MIN_AUX_CREASE`. A crease on a grid is often
exactly that long, and is drawn: one may fall 0.005% of the sheet short, which
is more than a stored picture's rounding takes off it.

## Approach

### One crease, however many pieces it is drawn in

A crease reaches a painter in pieces: cut at every crossing, at every triangle
of a mesh, and wherever another layer covers it. The length that counts is the
crease's, so the pieces have to be put back together first. What a stored
picture says of a piece (`PaperLineItem.whole`) is the stretch it was cut from,
which may be a piece itself. That stays as it was: snapping, marks and erode
read it.

`lib/paper/wholeCreases.ts` puts the stretches together, in two parts:

- `creaseJoins` finds where one stretch goes on into the next: the end on its
  own layer that carries on straightest, within 15 degrees, because paper that
  bends bends its creases. This costs the most and is the same in every pose of
  a figure.
- `joinedCreases` only adds up lengths. A live spread finds its joins once and
  measures them on every frame.

`withWholeCreases` does both for a picture, once per scene. Erode reads the
same crease, so the gap is now even at the ends of a crease on a spread, a
stored 3D picture or a simulation, and a short piece beside the outline keeps
what the gap leaves of it.

A figure drawn as a mesh carries the answer per edge (`auxRuns`,
`packages/origami-simulator/src/creaseRuns.ts`): how far the crease goes on past
each end, and which of its ends retreat. It is found on the unfolded sheet. In
space the layers of a stack lie on each other and positions cannot tell them
apart.

A scene made from a simulated mesh carries it on, on each line
(`PaperLineItem.run`), and so does one made from a live spread. Their pieces do
not line up on the page: paper that bends turns a crease between two pieces, or
takes the next one out of sight, and a spread draws its layers apart. It is held
in memory only and never written to a file.

### Judged as drawn, by the painter

The gap is the style's, a share of the sheet, and the style can change after a
picture is stored. So the rule sits in the painters, never in what a capture
writes: `drawsAuxCrease` in the simulator package, asked by

- the edge shader and the canvas-2D fallback;
- `figureDrawsLine` for everything painted from a scene: pictures, pages,
  exports, Edit's canvas, a live spread, an x-ray.

`paperSceneSvgBody` takes a required `foldedFigure`, so a caller that places a
scene itself says what it is of. A picture measured by its figure is a folded
one.

Annotate reads the same answer (`diagram/pictures/auxLinesDrawn.ts`): a crease
the picture does not draw is nothing to snap to, and nothing a mark can hide.

A face's own outline drawn in the aux pen is not judged: it is only used where
no run of the face's edges retreats.

### Read whole, before anything is cut away

An enlarged step's window, a mark along a crease and an x-ray each leave some
of a picture out. The creases are read off all of it first, and a scene cut
down afterwards keeps them (`sceneCutTo`, `statingCreases`).

### Pictures already in a file

No key is added to a stored picture: an older build reads a step with a key it
does not know as a newer build's and will not edit it.

A picture stored with only what shows can end a crease where paper covers the
rest of it, or where the rest goes out of sight round a bend. So an end that is
not on the outline is believed only in plain view: a line reaches it and joins
no other there, no edge of paper passes there, and no face is painted over the
line. Any other leaves the crease's length unknown, and it counts as long and is
drawn.

A capture made from now on reads its own picture back as a painter will, and
states the creases that would be misread (`withCreasesStated`), in the `whole` a
line already has. It decides nothing about their length: the gap may change.

Known limits, both in pictures kept with only what shows (a captured layer
spread, a captured 3D view):

- One stored before this keeps a short crease whose rest was covered, until the
  step is captured again.
- A short crease with an end inside its layer, on no outline, stays drawn when
  that end is under paper or at another layer's edge: a stated crease cannot say
  it goes no farther. The live views know, and leave it out.

### Seen in 3D

A 3D view measures a crease as it is seen, as it does the gap. A short one can
come and go as the view turns.

## Affected Areas

- `packages/origami-simulator/src`: `creaseRuns.ts` (new), `edgeBoundary.ts`,
  `paperScene.ts`, `webgl/meshRenderer.ts`
- `apps/web/src/lib/paper`: `wholeCreases.ts` (new), `paperSvg.ts`
- `apps/web/src/cp-workspace`: `folded/foldedFlatAux.ts`,
  `folded/foldedCreaseRuns.ts`, `adapters/cpFoldedToScene.ts`
- `apps/web/src/layer-spread`: `preparedInk.ts`, `connectedScene.ts`,
  `spreadGeometry.ts`
- `apps/web/src/paper3d`: `folded3dCreaseRuns.ts` (new), the two meshes and
  their payload
- `apps/web/src/simulator`: the canvas-2D fallback and the worker's payload
- `apps/web/src/diagram`: the step painter, captures, x-rays, snapping and lines
  under marks

No new strings, settings or analytics events: nothing here is a control.

## Checklist

- [x] Constant, predicate and run helpers in the simulator package
- [x] Vector painter, and every caller of `paperSceneSvgBody` says what it draws
- [x] Canvas painters
- [x] Spread layers, live and captured
- [x] Simulator mesh runs, shader, canvas-2D fallback
- [x] 3D figure runs, skins mesh and material mesh
- [x] Pictures already in a file
- [x] Annotate's snapping and lines under marks
- [x] Paper that bends: long creases in short pieces, live and stored
- [x] Tests on made-up models
- [x] Before/after comparison and diagram corpus
- [x] Live views checked in the browser
