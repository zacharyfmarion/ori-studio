# Push arrow: Lang's fishtail, in Fold and pulled steps, sinks shaded

## Goal

- Draw the push arrow as Zach's books draw it (his pick, 2026-12-16, from
  Lang's *Origami Design Secrets* p. 620, Kato's *Origami Nature Study* and the
  Singing Cardinal): a short hollow arrow, its head about as wide as it is
  long, a waisted shaft that flares into two sharp tail points, and a
  straight-sided notch between them. Lang's proportions, traced from his
  example.
- Use it wherever a push is drawn: Annotate's Push Arrow tool, Fold's picture
  of a step (flat and 3D), and the steps pulled from Fold into the Diagram.
- On a sink pulled from Fold, shade the area the sink pushes in with a
  `shade` mark, as Kato and Kamiya shade a sink's point.
- Saved diagrams draw exactly as before. No saved mark changes its look, no
  step is marked out of date, and nothing is captured again unless the
  author asks.

## Approach

### The shape

- Sizes in ink (`DIAGRAM_FISHTAIL_PUSH_INK`): 20.3 long; a head 7.6 long and
  15 wide; a neck 5.1 wide; tail points 15 apart; a notch 2.65 deep with
  straight sides. Each side of the shaft is a quadratic from the neck through
  (4.83, 2.04), measured from the tail, to its tail point. At an annotation's
  ink (0.331 mm) it prints 6.7 × 5.0 mm. Its outline is in the arrow pen,
  hollow, mitred to 10, as on the comparison sheet the choice was made from.
- A fixed print size, as a book's push is: `to` is the point it pushes, and
  its tip stops 4 ink (1.3 mm) short of it, pointing the way `from` → `to`
  runs, so it points at the paper without touching it (Zach, 2026-12-16), as
  Kato's and Kamiya's pushes do. About 0.7 mm of clear paper is left between
  its outline and the edges where a corner is pushed. `from` is read only for
  its direction, as a right angle's `to` is. A new one is laid with `from`
  its length and the gap behind `to` on the canvas, so its tail grip sits on
  its tail. Dragging the point moves the arrow whole, and dragging the tail
  turns it about the point, as a right angle's corner and arm do.

### Saved diagrams

- Every push arrow laid from now on carries `fishtail: true`, written by
  `createAnnotation`, so the tool and Fold's marks both get it. It is only
  ever written true. One without it — every push arrow saved before — draws as
  it did: the straight arrow with a V cleft, stretched tail to tip. This is
  the pattern `constantHead` set for fold arrows.
- A **Fishtail** toggle in the Layers inspector switches one arrow either way:
  the deliberate way to bring an old arrow to the new look. Turning it on lays
  the tail at the arrow's length behind the tip.
- An older build reads a fishtail arrow as a newer build's mark and carries it
  verbatim (the file's rule for an unknown field).
- A step pulled from Fold keeps its marks. Nothing is captured on open, and
  Refresh runs only when asked (`captureQueue.ts`). A capture of a step whose
  Fold step changed swaps its Fold marks for the capture's own, as today, so
  the new arrow and a sink's shade arrive only with a capture the author asks
  for. A link's status reads the state digests, not the marks, so nothing is
  marked out of date.
- The narrow white arrow stays sized by the straight push (`DIAGRAM_PUSH_INK`).
- Proof: `npm run diagram-corpus` reports no step changed.

### Fold

- `FoldActionLayer` draws the engine's push as the fishtail: pushing
  `toward`, its tip stood off it, and its way from `at`, at the arrow's own length, not stretched
  across the engine's `at`–`toward` distance. A 3D picture's placed push is
  drawn the same way.
- A fishtail is a glyph of a fixed size, as an arrowhead is, so it is sized
  with the view's arrowheads (`pushArrowDrawn`): the Fold pane draws its
  arrowheads larger than print (`foldActionMarks`), and its fishtail by as
  much, so the two keep the proportion they print at, whatever the paper
  style's pens and however far the camera zooms. A page and Annotate draw
  both at print size.

### Sinks shaded

- `foldSunkArea.ts` (new, pure): for an open or closed sink, the area it
  pushes in. Each cell of the parent state's scene whose top face, as the
  viewer sees it from the side shown, is one of the faces that move, clipped to
  the tip's side of the sink line (the side the engine's push comes from).
  Their outline (`lib/tiledOutline.ts`, new, pure: shared edges cancel, an
  edge met mid-way by a neighbour's corner is split there, a hole is joined to
  its ring by a cut) gives one polygon per part, for the front and the back.
- `foldStepAction` puts it on the step's action, `actionSeenIn` carries it
  with the rest of a run's marks (front and back swapped by a map that turns
  the paper over), and `foldStepMarks` lays each polygon as a `shade` (Auto
  colour), first, under the step's other marks, tagged as Fold's own. A
  polygon of more than 64 corners, or one that closes no area, is not laid.
- A pulled open or closed sink draws only its push and its shade (QA,
  2026-12-16): `foldStepAction` drops the engine's line and fold arrow, since
  the shade's edge is where it sinks and the push says the move. A sink the
  engine gives no push keeps its line and arrow, so no step loses all its
  marks. An unsink keeps the engine's picture. The Fold pane is unchanged: it
  has no shade, so its preview keeps the line that shows the depth.

## Affected Areas

- `apps/web/src/lib/stepDiagram/`: `diagramInk.ts`, `stepDiagramGeometry.ts`,
  `stepDiagramModel.ts`, `DiagramPrimitives.tsx`, `markReach.ts`
- `apps/web/src/lib/tiledOutline.ts` (new)
- `apps/web/src/diagram/annotate/`: `annotationModel.ts`,
  `annotationPrimitives.tsx`, `annotationHit.ts`, `useStepAnnotations.ts`
- `apps/web/src/diagram/document/`: `diagramDocument.ts`, `diagramFile.ts`
- `apps/web/src/components/diagram/`: `DiagramLayers.tsx`,
  `DiagramAnnotateToolGlyph.tsx`, `DiagramAnnotateCanvas.tsx`
- `apps/web/src/components/fold/canvas/FoldActionLayer.tsx`
- `apps/web/src/diagram/fold/`: `foldStepPicture.ts`, `foldStepMarkPlan.ts`,
  `foldRunCapture.ts`, `foldSunkArea.ts` (new)
- `apps/web/public/locales/*/panels.json`, analytics

## Checklist

- [x] Fishtail outline and its ink sizes; one drawn-shape function for the
      painter, the hit test and the reach
- [x] `fishtail` field: document type, file read and write, compiled primitive
- [x] `createAnnotation` lays it; tip drag moves it, tail drag turns it
- [x] Layers **Fishtail** toggle, with its analytics event
- [x] Tool glyph redrawn as the fishtail
- [x] Fold's picture draws the fishtail at its own length, flat and 3D
- [x] Pulled steps lay the fishtail at its length behind the engine's tip
- [x] Sunk area: cells, clip, outline, both sides; shade marks on pulled sinks
- [x] Unit tests: outline, file round trip, legacy arrow unchanged, end moves,
      outline of tiles, sunk area, pulled sink marks
- [x] i18n extract, translations, stamp, check
- [x] lint, typecheck, tests; diagram corpus (no step changed)
- [x] Browser: Fold's sink picture (reverse folds and squashes draw their push
      through the same layer, which a unit test pins); a pulled sink step; an
      old diagram's push arrow unchanged, and its Fishtail switch, with undo
- [x] Draft PR (#826)
- [x] The tip stands off the point it pushes (QA, 2026-12-16): in the shared
      shape, so Fold, pulled steps, Annotate, the hit test and the reach agree;
      every sink in the fold files on disk rendered in six paper settings
- [x] Pulled sinks draw only the push and the shade, no line and no fold
      arrow (QA, 2026-12-16); every sink re-rendered before and after
