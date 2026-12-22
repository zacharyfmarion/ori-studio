# Repeat Arrow: Harbin's repeat symbol in Annotate

## Goal

A diagrammer can mark a step "repeat this", as published diagrams do, without
writing it out: a short arrow with a wide open head and a stroke across its
stem for each time the step is repeated. Asked for in the feedback channel
("Repeat arrow symbol in diagram workspace … like the one that represents
repeat in the fold workspace"), and by a second user.

The convention is Robert Harbin's, as Lang's *Origami Diagramming
Conventions* describes it (Figure 22): "a short arrow with a wide cleft
arrowhead and one or more lines across the stem". One line repeats the step
once, two twice, and so on (Lang draws up to ten, and notes the method begins
to break down past four or five). The arrow points to where the step is
repeated.

## Approach

### The mark

- A new annotation kind, `repeat-arrow`, shaped `straight` as the pleat and
  push arrows are: dragged from its tail (`from`) to its tip (`to`).
- An optional `repeats` (a whole number, 1–10; unsaid is 1): how many times
  the step is repeated, one stroke across the stem for each.
- Drawn in the arrow's pen, stroked: a straight stem from tail to tip; at the
  tip an open V head (each side 45° off the stem, mitred sharp at the tip);
  and `repeats` strokes square across the stem near the tail, as wide as the
  head. Print sizes in ink (`DIAGRAM_REPEAT_INK`); the whole glyph is drawn
  smaller on an arrow too short for it, as a short push arrow is.
- Not shapeable, no arrowhead option (its head is part of the glyph), no
  colour, no text, no ends behind a flap in v1 (as a push arrow). Flip turns
  it over as it does a push arrow; Flip arc does not apply.
- File format: `repeats` is the kind's one field. A whole number past ten is a
  newer build's (the mark kept verbatim); one that is not whole, or below one,
  is damage (the mark dropped). A build without the kind keeps the mark
  verbatim already, so no file version change.
- One geometry function (`repeatArrowShape`) decides what is drawn; the SVG
  painter, the canvas hit test and a mark's reach on a page all take it from
  there.

### The tool

- **Repeat Arrow** in the rail's Arrows group, after Solid Arrow; key
  **Shift+R**, the Fold workspace's Repeat key (the two scopes are never live
  together).
- Its icon is the Fold workspace's repeat glyph (`FoldKindMark kind="repeat"`):
  one concept, one icon.
- Drag toward where the step is repeated. The count is set in the Layers
  pane's **Repeats** row (1–10), as a pleat arrow's Kinks and equal divisions'
  parts are; the tool window holds creation defaults only.

### Instrumentation

- `diagram annotation added` with `mark: repeat_arrow` (snap `none`, as any
  arrow).
- `diagram mark styled` with `option: repeats` and the count it became,
  bucketed `1`/`2`/`3+`, when the Repeats row changes it: whether more than
  one repeat is used.

### Out of scope

- A Fold step pulled into the Diagram as a Repeat keeps its callout words; it
  could draw this arrow instead, which needs a place to point it.
- Lang's alternative for many repeats — a leader to a box of the step range —
  can already be drawn with the Callout tool.

## Affected Areas

- `apps/web/src/diagram/document/diagramDocument.ts`, `diagramFile.ts`: the
  kind, `repeats`, reading and writing.
- `apps/web/src/lib/stepDiagram/`: `stepDiagramModel.ts` (the primitive),
  `diagramInk.ts` (`DIAGRAM_REPEAT_INK`), `stepDiagramGeometry.ts`
  (`repeatArrowShape`, `repeatArrowDrawn`), `DiagramPrimitives.tsx` (paint),
  `markReach.ts` (reach).
- `apps/web/src/diagram/annotate/`: `annotationModel.ts` (shape, per-kind
  answers, `repeatCount`), `annotationPrimitives.tsx` (compile),
  `annotationHit.ts`, `annotateTools.ts` (rail, key, name, help),
  `annotateSnap.ts`, `pictureSnap.ts`, `transformGrips.ts`,
  `applyAnnotationEdit.ts`, `annotationEventKind.ts`,
  `useStepAnnotations.ts` (`setRepeats`).
- `apps/web/src/components/diagram/`: `DiagramAnnotateToolGlyph.tsx`,
  `DiagramLayers.tsx` (Repeats row), `DiagramAnnotateCanvas.tsx` (selection
  wash).
- `apps/web/src/cp-workspace/references/`: `fold/foldSymbolFade.ts`,
  `referenceFinderStepInModel.ts` (exhaustive primitive switches).
- `apps/web/src/keyboard/shortcuts.ts`, `apps/web/src/i18n/shortcutLabels.ts`,
  `apps/web/src/diagram/actions/diagramShortcuts.ts`.
- `apps/web/src/analytics/` and `docs/analytics.md`.
- Locale catalogs (`panels`, `tools`) for all eight languages.

## Checklist

- [x] `repeat-arrow` kind and `repeats`, file read/write with damage and newer-build rules
- [x] Primitive, ink sizes, geometry (`repeatArrowShape`) with unit tests
- [x] Paint (`DiagramPrimitives`) and reach (`markReach`)
- [x] Model: per-kind answers, compile, hit test, selection wash
- [x] Rail entry, Fold's repeat glyph, Shift+R, name and help
- [x] Layers Repeats row and `setRepeats`
- [x] Analytics (`repeat_arrow`, `repeats` option) and `docs/analytics.md`
- [x] i18n extract, eight locales, stamp, check
- [x] Lint, typecheck, web tests
- [x] `npm run diagram-corpus`: no existing step changes
- [x] Browser check: draw, set Repeats, move, flip, delete; a page and its PDF (the PDF through the real writer, `diagramPdf.wasm.test.ts`)
