# Simulated Steps: A Fold Is an Edge Only Once It Has Turned

## Goal

In a Diagram step shown as Simulated, a mountain or valley fold reads as the
paper's edge only once it is folded to 90°. Short of that it is drawn in the
aux pen (colour, width, dash, and hidden when the style hides aux creases), and
the aux creases that meet it run across it rather than stopping short of it.
It is still a fold, though: the paper bends along it, so it runs to both its
ends, where an aux crease lying flat on a face stops short of the outline
(Zach, 2026-12-15: no erode gap on these lines).

Beta feedback (2026-12-12): a barely folded Simulated step cut every grid line
at every fold, because erode (D8) treats every fold as the outline of the
layer an aux crease is drawn on, however little it is folded; and the folds
were drawn in the edge pen (`foldedModelPens`) while the paper was still all
but flat.

Both halves apply to Pose's live simulated view and to the picture the step
stores (Pose's save and the headless 0% capture), so the step on the page is
the step on the stage.

## Approach

One rule, stated once in the simulator package (`foldEdges.ts`): a fold is
the paper's edge once the dihedral between the two triangles beside it is
folded to an angle, measured from the frame's positions. Short of the angle the
fold's code is aux but it keeps a fold's ends, which never erode, and the
outline erode reads is the border plus the folds folded to the angle. A fold edge that cannot be measured (no two triangles, or
none with area) counts as folded, which is today's look.

"To" allows half a degree (`foldEdgeCosine`). A fold that rests at the angle
— a box's square corner, a 90° crease at 100%, a 180° crease at 50% — would
otherwise land on either side of it by rounding, and the GPU's float32 and the
scene's float64 could disagree about it, so the live view and the stored
picture would draw it differently.

Per vertex (the nodes, then the ends of the aux lines drawn on the paper) the
rule needs to know what would put it on the outline: a border edge (always),
or which folds meet it, or lie under it. That is built once per topology from
the same placement erode already uses — the vertex rule, and the drawn-on
lines' corner/side placement — so with every fold folded to the angle the flags
are exactly `edgeBoundaryFlags`. A vertex stated on the outline with nothing to
name (an aux crease laid over the faces of an imported FOLD) stays on it.

The three renderers read it:

- the scene producer (`meshToPaperScene`, option `foldEdgeAngle`): per-frame
  codes and flags in place of the static ones;
- the canvas-2D fallback: the same, per frame;
- the GPU edge pass (`RenderSettings.foldEdgeAngle`): the same tables in one
  float texture, and the same test in the vertex shader, so nothing is read
  back. Off, the shader takes today's path.

Only the Diagram turns it on, at a constant 90° (`diagramPaperStyle.ts`): the
Simulate workspace, inline simulation windows and exports keep drawing every
fold as an edge.

Calls made here, open to overturning: one angle for both halves, 90°, as a
code constant rather than a style setting; Diagram 3D steps are not changed;
a stored Simulated picture keeps its look until it is captured again (no style
key bump, which would label every simulated step "Lighting changed"); in facet
mode, an aux end stated on the outline with no fold to name stays eroded at any
angle.

Pose's Simulated view needs WebGL2, so the canvas-2D fallback is not reachable
from Pose today; it reads the option all the same, so the surface option means
one thing on every path.

### With the shortest aux crease (#863)

Main leaves out an aux crease under 0.75% of the sheet, judged on the whole
crease: each edge carries the run it is a piece of (`creaseRuns.ts`), found on
the flat sheet, where every fold is an edge, so a run stops at each fold, and
it is eroded at its crease's ends rather than its own. A fold short of the
angle is drawn in the aux pen, so both rules reach it:

- It is measured as one aux crease is, by its whole fold: `meshFoldRuns` joins
  the fold edges on one line, mountain or valley, into a run that never
  retreats (`foldRuns`). A fold's pieces are never left out for their own
  length, then, and it still runs to both its ends.
- An aux crease's run keeps its flat-sheet length, but each of its ends
  retreats only while the frame's outline holds that end: the crease's ends,
  not its piece's (`meshAuxCreases` states them as `auxRunEnds`;
  `foldEdgesInFrame` returns the frame's runs, and the shader asks
  `onOutline` about `a_endA`/`a_endB`).

Left as it is: across a fold short of the angle an aux crease is drawn
unbroken but measured on each side of the fold, so a stretch under 0.75% of
the sheet between two such folds, or past one, is left out though the line
carries on. Measuring it whole would mean joining runs across the frame's
bent folds every frame, on the GPU too.

## Affected Areas

- `packages/origami-simulator/src/foldEdges.ts` (new), `creaseRuns.ts` (fold
  runs, crease ends), `edgeBoundary.ts`, `paperScene.ts`,
  `webgl/meshRenderer.ts`, `index.ts`, and their tests.
- `apps/web/src/simulator/` — `simulatorSession.ts` (scene options),
  `SimulatorViewport.tsx` and `simulatorPalette.ts` (surface option),
  `canvas2dFrame.ts` (fallback), `renderModel.ts` (crease ends).
- `apps/web/src/diagram/pictures/diagramPaperStyle.ts` (the constant),
  `components/diagram/DiagramPoseSimulatedView.tsx`,
  `diagram/capture/useDiagramSimulatedPose.ts`,
  `store/workspaceStore/diagramPatternSources.ts` (the headless captures,
  moved there from `diagramCapture.ts` on main: the flat sheet at 0%, and,
  since #872, a step's saved shape for Copy view from).

## Checklist

- [x] The rule: fold tables, per-frame fold test, per-frame codes and erode
  flags; equal to `edgeBoundaryFlags` with every fold folded to the angle.
- [x] Half a degree of slack, so a fold resting at the angle reads the same in
  every renderer.
- [x] Scene producer option, with tests.
- [x] GPU edge pass: fold table texture, attribute, shader test; shader source
  test updated.
- [x] Canvas-2D fallback reads the same per-frame flags, with a test.
- [x] Diagram wiring: Pose view, Pose save, headless 0% capture.
- [x] Simulator and web tests, typecheck, lint; browser check of a Simulated
  step at a shallow and a deep fold; the diagram corpus.
- [x] Draft PR (#820).
- [x] Off costs nothing: the edge pass sends the rule's uniforms only when
  they change, so the 3D view's pinned WebGL call counts hold (CI caught 12
  extra calls a frame).
- [x] A fold short of the angle keeps a fold's ends: no erode gap, in the
  rule, the shader and the scene, with tests.
- [x] The headless 0% capture keeps the rule where main moved it
  (`simulateFlatFrom`, now `simulatedStillsFrom`), with a test that fails
  without it.
- [x] Merged with main's shortest aux crease (#863): a fold short of the angle
  is measured by its whole fold, and an aux crease's ends retreat per frame,
  in the scene, the shader and the fallback, with tests (the scene's fails
  with main's runs put back).
- [x] Merged with main's shared programs (#862): every mesh on a canvas draws
  with one pair of programs, so what the fold rule's uniforms hold is kept
  with the programs (`MeshPrograms.foldRule`), not with a mesh; two tests draw
  two meshes on one canvas, and both fail with a per-mesh cache.
- [x] Merged with main's Copy view on Simulated steps (#872): its new
  headless picture of a step's saved shape (`simulateShape`, beside the flat
  sheet's, both in `simulatedStillsFrom`) draws with the rule too, with a test.
