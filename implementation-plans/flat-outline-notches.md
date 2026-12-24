# Flat outlines without notches

## Goal

Where an existing crease ends on the outline of a flat fold, the black outline
had a paper-coloured notch about 0.2 pt wide (0.07 mm in print). Draw the
outline whole, as it would be without the crease, everywhere the fold is drawn:
Fold, Diagram, exports, thumbnails and the canvases. Pictures already saved in a
Diagram should lose their notches too, without a Refresh. Nothing else in a
picture may change.

## Cause

An existing (flat) crease cuts one layer into faces, and the layer's outline
into pieces that meet where the crease ends. `foldedFlatPaperScene` drew a face
at a time: its paper, its creases, its outline, then the next face. The painter
strokes each face in its own fill colour (`SEAM_STROKE_WIDTH_PT`, 0.4 pt) so
that no hairline shows between two faces. So the face drawn second laid 0.2 pt
of paper over the end of the first one's outline.

The canvases on screen draw no such stroke, but there the second face's own
paper took a small triangle out of the outline wherever a slanted crease ends on
it. The same change of order mends both.

The pieces also had plain square ends, which left a small wedge at any corner
where a crease ends.

## Approach

`lib/paper/layerOutlines.ts` holds the two rules, both on a finished scene:

- **Order** (`withOutlinesOverLayers`): a layer's outline is drawn after all of
  that layer's faces and creases. An outline only passes items of its own layer.
  Faces of one layer lie side by side, so none of them can cover it, and the
  other layers stay before or after as they were: nothing buried comes up, and
  nothing on top goes under.
- **Joins** (`withJoinedOutlines`): the pieces are joined where they meet, as
  one face's outline already was. A piece shorter than about a twentieth of the
  picture is joined at one end only, because the painter leaves out a piece that
  is joined at both ends and shorter than its pen.

Three cases need more:

- **A woven order can part a layer**: some of its faces are drawn, then another
  layer, then the rest. A line of the first part that ends at a corner of the
  rest waits for them (`waitingOutline`). Where another layer covers part of the
  line, only the stretches that show wait. Each stretch is still drawn once. Not
  under a spread: the layers have moved off the stacks that say what shows.
- **The Default spread** clips its lines itself and joins the ends it cuts, so
  it takes the order and not the joins.
- **3D and simulated pictures** have their own rule (`withLinesDrawnLate`,
  `simulated-picture-line-order.md`) and are left alone.

### Saved pictures

A Diagram step stores its scene in the old order. `paintedScene` applies the
same two rules as the picture is read, the way it already does for simulated
captures. The layers come from the step's stored faces (`paperLayers.ts`), so a
picture that keeps none is painted as it was. The file is not rewritten.

A step refreshed later stores the new order, so its picture gets a new key with
nothing moved. `paintedAlike` tells such a picture from one that changed, so
that Refresh does not say the picture changed under its marks
(`annotationCarry.ts`), and an older step can still be given its faces
(`stepPaperFaces.ts`).

### Not done here

- A layer parted by a woven order keeps its notches in a saved picture until the
  step is refreshed, and in a Depth or Affine spread.
- Thin creases that cross are nicked by the same seam stroke. They are left as
  they were.
- The canvases never read `joined`, so at very thick pens every corner of an
  outline shows a small open wedge there, crease or no crease.

## Affected Areas

- `apps/web/src/lib/paper/layerOutlines.ts` (new)
- `apps/web/src/cp-workspace/folded/foldedFlatScene.ts`
- `apps/web/src/diagram/pictures/storedScene.ts`, `paperLayers.ts` (new)
- `apps/web/src/diagram/annotate/annotationCarry.ts`, `pictureFlaps.ts`
- `apps/web/src/diagram/capture/stepPaperFaces.ts`
- `apps/web/src/diagram/zoom/zoomFrames.ts` (a renamed word)

## Checklist

- [x] Reproduce the notch and count it on real figures
- [x] Draw a layer's outline over all of its faces, and join its pieces
- [x] Let a parted layer's outline wait for the whole layer, where it shows
- [x] Mend saved Diagram pictures as they are painted
- [x] Keep marks in step when an older step is refreshed
- [x] Compare before and after: flat, Depth, Affine, Default and perspective
- [x] Tests on small made-up models
- [x] Look at the canvases on screen
- [ ] `npm run diagram-corpus`
