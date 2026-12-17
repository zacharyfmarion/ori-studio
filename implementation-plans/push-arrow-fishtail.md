# Push arrow: Lang's fishtail; pulled sinks and reverse folds drawn Kamiya's way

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
  `shade` mark, as Kato and Kamiya shade a sink's point, and push it with a
  solid black arrow, as Kamiya does (Zach, 2026-12-16: follow the Origami
  House and Kamiya books' conventions there): the app's own Solid Arrow
  (Zach, 2026-12-17: one solid arrow in the app, not a look of the push
  arrow's).
- A reverse fold pulled from Fold draws no push, as Kamiya draws one (Zach,
  2026-12-16: "follow how kamiya does it"); its line and fold arrow say the
  move. A pulled squash keeps its push, the fishtail, beside its creases and
  arrow (Zach, 2026-12-16, shown both: he kept the push).
- The fishtail stays the app's push: Fold's picture, Annotate's tool, and
  every pulled push but a sink's.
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

### The solid arrow (sinks)

- Kamiya pushes a sink with the "Push paper in" of the key of *Works of
  Satoshi Kamiya*: a filled triangular head on a short, thick, square-tailed
  shaft. Measured from the 300 dpi key: 5.6 mm long, head 4.2 mm wide and
  3.05 mm long, shaft 2.45 mm thick.
- The app already draws that arrow: Annotate's **Solid Arrow** tool (15d), a
  white arrow that is Narrow, has a Square tail and is filled Black. The
  first build drew a sink's push as a third look of the push arrow instead
  (`look: 'solid'`, Kamiya's outline as measured), which left two arrows
  called Solid in the app. Zach merged them (2026-12-17): a pulled sink lays
  the Solid Arrow, and the push arrow's Shape is Fishtail or Straight.
- `sinkArrowOf` lays it pointing the way the engine's push comes, its tip
  4 ink (1.3 mm) short of the point pushed, as a fishtail's is, and laid
  straight back from there by `DIAGRAM_SINK_ARROW_INK.length`, 18.4 ink:
  6.1 mm at a card's frame. A white arrow shorter than its head and a shaft
  1.5 necks long (21.6 ink for the narrow one) draws the same shape smaller,
  so this one is drawn at 85%: its head 4.2 mm wide, as Kamiya's is, its
  shaft 1.8 mm thick against his 2.45, the Solid Arrow's own proportions.
- From then on it is an ordinary Solid Arrow: Edit Path shapes and lengthens
  it, and its length is in the picture's units, as any white arrow's is. A
  picture drawn larger or smaller than its card draws it longer or shorter:
  5.1 to 6.4 mm across the sinks in the fold files on disk, exported at 60 mm,
  where the fixed-size solid look was 5.6 mm in every one.
- Kamiya's key draws the hollow fishtail for "Open up", not for a push, so the
  two looks stay apart in the Origami House convention.
- Only a sink's push is the Solid Arrow (`solidPush` on the step's action).
  Every other pulled push, a squash's among them, is the fishtail, as the Fold
  pane and Annotate's Push Arrow tool lay it.

### Reverse folds and squashes pulled from Fold

- Kamiya draws neither with a push. His key's "Basic Folding Skills" draws an
  inside reverse fold and three squashes (a petal fold among them) by their
  creases and a curved fold arrow, and so do his model steps (the raccoon
  dog's "open and squash" and its inside reverse folds, the lion's "open the
  layers and flatten", the little bird's inside reverse folds). His solid
  arrow is for paper pushed in: sinks, a darkened area pushed in, crimps
  pressed from both sides, and shaping. One "open and squash" (the lion's)
  adds a small solid arrow over a shaded strip, an exception.
- `foldStepAction` drops the engine's push from an inside or outside reverse
  fold that has a fold arrow, and keeps its line and arrow. One the engine
  gives no fold arrow keeps its push, so no step is left without one. The
  engine gives an outside reverse fold no push already.
- A squash keeps the engine's push, the fishtail, beside its creases and
  arrow. The first build dropped it too; shown the squash with and without
  (QA, 2026-12-16), Zach kept the push and took the reverse folds without.
- Kamiya's fold arrow for both starts in a small loop at its tail; the app
  has no such arrow, so the pulled step keeps the app's fold arrow.
- The Fold pane is unchanged: it keeps the push as the fishtail, the app's
  push.

### Saved diagrams

- A push arrow's look is `look?: 'fishtail'`. Every push arrow laid from now
  on has one, written by `createAnnotation` or the Fold pull. One without it —
  every push arrow saved before — draws as it did: the straight arrow with a
  V cleft, stretched tail to tip. This is the pattern `constantHead` set for
  fold arrows. This change's first builds wrote `fishtail: true`; the reader
  takes that as `look: 'fishtail'`, and nothing writes it. Its earlier builds
  wrote a sink's push as `look: 'solid'`; the reader makes that the Solid
  Arrow it is now (`sinkArrowOf`), and nothing writes it either.
- A **Shape** choice in the Layers inspector (Fishtail / Straight) changes
  one arrow: the deliberate way to bring an old arrow to the new look.
  Choosing a look lays the tail at that look's length behind the point it
  pushes.
- The Push Arrow tool's window offers the same **Shape** (Zach, 2026-12-17:
  most people will use one shape throughout). It is a preference
  (`diagramAnnotatePushShape`, kept in local storage like the Star tool's
  fill): Fishtail until Straight is chosen, then Straight for every push the
  tool lays, stretched along the drag with no look. Fishtail, the default,
  comes first, in the window and the Layers row (QA, 2026-12-17). Each
  option shows the arrow it draws, in the window, the Layers row and the
  rail's tool icon; the Layers list shows each push in its own shape.
  `diagram annotation added` counts a push by its `shape`. Pushes pulled
  from Fold stay fishtails whatever the preference (Zach, 2026-12-17: "Keep
  fishtails").
- An older build reads a push arrow with a look as a newer build's mark and
  carries it verbatim (the file's rule for an unknown field); a look this
  build does not know is carried the same way.
- A step pulled from Fold keeps its marks. Nothing is captured on open, and
  Refresh runs only when asked (`captureQueue.ts`). A capture of a step whose
  Fold step changed swaps its Fold marks for the capture's own, as today, so
  the new arrow and a sink's shade arrive only with a capture the author asks
  for. A link's status reads the state digests, not the marks, so nothing is
  marked out of date.
- The narrow white arrow stays sized by the straight push (`DIAGRAM_PUSH_INK`).
- Proof: `npm run diagram-corpus` reports no step changed (saved data,
  status and paper; it draws no marks), and the 23 saved steps with push
  arrows in the external corpus draw pixel-identical to `main` (2026-12-17).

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
  the shade's edge is where it sinks and the push says the move, and marks
  its push for the Solid Arrow (`solidPush`), which `foldStepMarks` lays
  (`sinkArrowOf`).
  Every other pulled push keeps the fishtail. A sink the engine gives no push
  keeps its line and arrow, so no step loses all its marks. An unsink keeps the engine's picture. The Fold pane is unchanged: it
  has no shade, so its preview keeps the line that shows the depth.

## Affected Areas

- `apps/web/src/lib/stepDiagram/`: `diagramInk.ts`, `stepDiagramGeometry.ts`,
  `stepDiagramModel.ts`, `DiagramPrimitives.tsx`, `markReach.ts`
- `apps/web/src/lib/tiledOutline.ts` (new)
- `apps/web/src/diagram/annotate/`: `annotationModel.ts`,
  `annotationPrimitives.tsx`, `annotationHit.ts`, `useStepAnnotations.ts`
- `apps/web/src/diagram/document/`: `diagramDocument.ts`, `diagramFile.ts`
- `apps/web/src/components/diagram/`: `DiagramLayers.tsx`,
  `DiagramAnnotateToolGlyph.tsx`, `DiagramAnnotateCanvas.tsx`,
  `DiagramPushShapeControl.tsx` (new), `DiagramAnnotateToolParameters.tsx`,
  `DiagramAnnotateRail.tsx`
- `apps/web/src/diagram/annotate/pushShape.ts` (new), `annotateTools.ts`,
  `annotateToolParameters.ts`, `useAnnotateCanvas.ts`,
  `annotationEventKind.ts`; `apps/web/src/store/settingsStore.ts`,
  `apps/web/src/lib/storage.ts`
- `apps/web/src/components/fold/canvas/FoldActionLayer.tsx`
- `apps/web/src/diagram/fold/`: `foldStepPicture.ts`, `foldStepMarkPlan.ts`,
  `foldRunCapture.ts`, `foldSunkArea.ts` (new)
- `apps/web/public/locales/*/panels.json`, analytics

## Checklist

- [x] Fishtail outline and its ink sizes; one drawn-shape function for the
      painter, the hit test and the reach
- [x] Look field (first `fishtail`, now `look`): document type, file read and write, compiled primitive
- [x] `createAnnotation` lays it; tip drag moves it, tail drag turns it
- [x] Layers **Fishtail** toggle, with its analytics event (now the **Shape** choice)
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
- [x] Kamiya's solid push for pulled sinks (Zach, 2026-12-16): its ink
      sizes from his key, outline, filled painter, reach and hit; `look`
      replaces `fishtail` in the file (the first builds' `fishtail: true`
      still reads); Layers **Shape** choice with `shape` analytics; i18n;
      tests; every sink re-rendered
- [x] Pulled sinks draw only the push and the shade, no line and no fold
      arrow (QA, 2026-12-16); every sink re-rendered before and after
- [x] Pulled squashes and reverse folds draw no push, as Kamiya's key and
      steps do (Zach, 2026-12-16); every pulled push solid; unit and
      real-engine tests; the squashes and reverse folds in the fold files on
      disk re-rendered before and after, beside Kamiya's
- [x] Pulled squashes keep their push, the fishtail (QA, 2026-12-16: Zach
      kept it); reverse folds stay without one; only a sink's push is solid;
      unit and real-engine tests; the squashes re-rendered against the
      first render
- [x] One solid arrow (Zach, 2026-12-17): a pulled sink lays Annotate's
      Solid Arrow (`sinkArrowOf`), not a solid look of the push arrow; Shape
      is Fishtail / Straight; the earlier builds' `look: 'solid'` reads as the
      Solid Arrow; i18n; tests; every sink re-rendered before and after
- [x] Shape in the Push Arrow tool's window, remembered (Zach, 2026-12-17):
      a preference kept in local storage, Fishtail until Straight is
      chosen; icons beside the words in the window and the Layers row, the
      rail's icon and the list's in the push's shape; `shape` on
      `diagram annotation added`; i18n; tests
- [x] Fishtail, the default, first in the Shape choice (QA, 2026-12-17);
      pulled pushes stay fishtails whatever the preference (Zach,
      2026-12-17)
