# Constant arrowhead size for Diagram arrows

## Goal

In Diagram ▸ Annotate, a fold arrow's head shrinks when the arrow is short:
it is capped at 26% of the arrow's chord (a path arrow's, of its length), so
every arrow shorter than about 11 mm at print size draws a smaller head. Give
valley, mountain, fold-and-unfold and pleat arrows a **Constant Arrowhead
Size** option that keeps the head the pen's full size however short the
arrow is.

- On for every arrow drawn from now on.
- Off for every arrow already saved: a design opened after this change draws
  exactly as it did. The option is a field that is only ever written `true`,
  so an arrow saved before it, with no field, reads as off.

## Approach

**Model.** `constantHead?: true` on an annotation of the four kinds
(`carriesConstantHead`). `createAnnotation` lays it on every new arrow of
those kinds, so the Annotate tools and the Fold step's marks
(`foldStepMarks`) get it. Marks lifted from a References card are built
apart (`referencesCardMarks`) and stay without it, so lifting a card stays
invisible. `cleanAnnotation` drops it from any other kind and any value but
`true`; carry and flip keep it.

**File.** `constantHead` joins the four kinds' known fields. Absent is off;
`true` round-trips; a non-boolean is damage and drops the mark; the field on
another kind marks the mark as a newer build's and carries it verbatim. An
older build reads a flagged arrow as a newer build's mark (kept, not drawn) —
the usual forward-compatibility cost of a new field.

**Drawing.** The flag rides on the compiled primitive (`one-way-arrow`,
`fold-arrow`, `path-arrow`, `pleat-arrow`) into the one place each shape is
decided (`oneWayArrowDrawn`, `foldArrowDrawn`, `pathArrowDrawn`,
`pleatArrowDrawn`), which paint, reach and hit-testing all use. With it:

- The head is the pen's full length (`arrowheadSize`, `pathArrowSizes`),
  never under four strokes, as before.
- A fold-and-unfold arrow's return opens as wide as a long arrow's
  (`foldReturnOffset`). Capped at the chord, a full head beside the mark runs
  over the outgoing stroke; floors of 5 and 7 ink were tried and still
  collide under about 6 mm. On arrows under about 5 mm the wider loop points
  the head up rather than back — the price of a whole head there.
- A one-way arrow no longer than its head is that head alone, laid along the
  arrow with its tip on the end, instead of tilted off its start by the bend.
- A pleat arrow's bolt keeps the head's length on its last run, its Zs moving
  toward the tail (`pleatBolt`'s `keep`), so a whole head never lies across a
  Z; one shorter than the head's reach is the head alone, along it.
- A fold-and-unfold arrow whose return has no room for its head (a heavy pen
  only) draws the head alone rather than a return turned inside out.

Without the flag every function takes its old path, so an arrow saved
before draws as it did: every new branch sits behind the flag, and the
existing sizing tests pass unedited. The diagram corpus checks the saved
side — its files read and save the same, so the field stays absent — but
not the drawing: it paints the stored pictures with nothing on top.

**UI.** A `ToggleRow` in the Layers pane for the four kinds, one undo step
("Change arrowhead"), `diagram mark styled` with `constant_head` `on`/`off`.

Push and white arrows are out of scope: their whole outline scales with the
arrow, and their head is part of it.

## Affected Areas

- `apps/web/src/diagram/document/diagramDocument.ts`, `diagramFile.ts` — the
  field and its file format.
- `apps/web/src/diagram/annotate/annotationModel.ts` — default on, cleaning.
- `apps/web/src/diagram/annotate/annotationPrimitives.tsx`,
  `apps/web/src/lib/stepDiagram/stepDiagramModel.ts` — the primitive flag.
- `apps/web/src/lib/stepDiagram/stepDiagramGeometry.ts`, `DiagramPrimitives.tsx`,
  `markReach.ts`, `apps/web/src/diagram/annotate/annotationHit.ts` — sizing
  and short-arrow shapes.
- `apps/web/src/diagram/annotate/useStepAnnotations.ts`,
  `apps/web/src/components/diagram/DiagramLayers.tsx` — the Layers row.
- `apps/web/src/analytics/events.ts`, `docs/analytics.md` — the event option.
- `apps/web/public/locales/*/panels.json` — the row's label and help.

## Checklist

- [x] Field on the document, read and written; absent stays absent
- [x] New arrows laid with it; References card marks without it
- [x] Head and return sizing honour it on arc, path and pleat arrows
- [x] Short-arrow shapes: lone heads along the arrow, pleat head room,
      fold-and-unfold return guard — only with the flag
- [x] Layers pane toggle, undo label, analytics option
- [x] Translations for the eight locales
- [x] Unit tests: model, file, geometry, path arrows, panel, canvas
- [x] Renders of short arrows old vs new checked by eye
- [x] Diagram corpus: no existing step changes
- [x] Browser check on the Annotate page
