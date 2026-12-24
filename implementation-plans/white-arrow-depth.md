# Depth for White and Solid Arrows, and a line's own dots

## Goal

1. A White Arrow and a Solid Arrow take the settings a fold arrow has in the
   Layers pane's "In the folds": **Tail Depth**, **Tip Depth**, and **Behind:
   Dotted or Hidden**, by the rules in `arrow-depth.md`.
2. A valley or mountain line has one Depth. Where it is under the paper it is
   dotted in its own pen, in the colour the paper settings give that line,
   rather than in the edges' pen.
3. Every saved diagram draws exactly as it did.

## Approach

### A block arrow is a band, not a line

A White or Solid Arrow (`white-arrow`; a Solid Arrow is one filled black) is up
to 11 mm wide, so three things a fold arrow's rule takes for granted do not
hold:

- **Where it is cut.** It goes under along the flap's edge, across its whole
  width, not square across its centreline. At a fold line it is cut along that
  line, near where it crosses it: one that bends back over the line further on
  is still under the paper. With no fold line, or one nearly in line with it, it
  is cut square across.
- **What is over it.** An arrow drawn up the seam between two flaps has both
  over it and its centreline under neither. One beside a flap can have one barb
  under it. So its flaps are counted along six **lanes**, three to each side of
  its centreline, that follow its taper and its head.
- **Flaps side by side.** Two flaps over the same stretch, neither over the
  other, are one Depth: the arrow goes under both.
- **Slivers.** A bit of it over some other flap, too short to be a Depth of its
  own, goes under with the stretch beside it, so no scrap of it is left on top.

The rest is the fold arrows' own rule and its own code (`markDepth.ts`): which
end a stretch belongs to, the front one first, 0.3 mm more for each Depth, the
canvas's count on every surface.

### How it is drawn

A Depth gives the primitive the paper over the arrow (`under.cover`): the faces
of the flaps it takes, each cut to the stretch it takes them for, and half the
edges' pen wider all round, so the flap's edge line keeps its full weight where
the arrow goes under it and no hairline shows along a crease between two faces.

- In front, the arrow is drawn as ever, its fill and its outline clipped by
  that paper: nested clips, one even-odd path each, as a tucked head's are. The
  PDF writer keeps those as vector clips.
- **Dotted**: under the paper its outline is in dots, one pen on and two off,
  with a dot on every corner. Nothing is filled there, white or black.
- **Hidden**: under the paper nothing is drawn. One whose tip goes under is laid
  as though its path ended a quarter of its head past the edge, as a fold
  arrow's head is tucked. It keeps its size, and where what is in front is too
  short for it, it is drawn smaller, as any short white arrow is.
- A tip that stops within 1 mm of a flap, or less than a quarter of its head
  past its edge, runs on to that quarter in both looks, so a Depth always shows.

### A line's own dots

`under.ownPen` says a valley or mountain line is dotted in its own pen. It is
written whenever a Depth is set, by hand or by a capture. A line saved without
it keeps the edges' black dots until its Depth is changed by hand, and a step
posed again keeps the look each of its lines had. A line made another type keeps
its dots as they were; a solid line's have always been its own. The painter gets
two line roles for it, a diagram mountain and a diagram valley, hidden.

### Several marks at once

White and Solid Arrows share the rows with fold arrows selected with them, as
marks with the same ends do (`diagram-annotate-multi-select.md`).

### Saved files

- `white-arrow` may have `under`, in the form fold arrows have it. Without it
  the arrow is in front and its markup is what it was, byte for byte.
- Nothing is converted on open or save. A build from before this keeps a mark
  with a field it does not know, and does not draw it, as for every new field.

### Not in this

- Push and repeat arrows, which have no Depth.
- The Fold workspace's own pane, which dots a hidden crease in the edges' pen.

## Affected Areas

- `diagram/annotate`: `annotationModel.ts` (`depthEnds`, `canHideUnder`,
  `withUnder`), `markDepth.ts`, a new `bandDepth.ts`, `markUnder.ts`,
  `annotationPrimitives.tsx`, `useMarkDepth.ts`, `useStepAnnotations.ts`
- `diagram/document`: `diagramDocument.ts`, `diagramFile.ts`;
  `diagram/fold/foldArrowUnder.ts`
- `lib/stepDiagram`: `stepDiagramModel.ts`, `stepDiagramGeometry.ts`, a new
  `whiteArrowUnder.ts`, `DiagramPrimitives.tsx`, `markReach.ts`
- `lib/paper` and `packages/origami-simulator/src/paperScene.ts`: the two roles
- `docs/analytics.md`

## Checklist

- [x] Model and file: `under` on a white arrow, `ownPen` on a line
- [x] Count a band's flaps by lanes
- [x] Draw it: clipped in front, dotted or left out under the paper, tucked tip
- [x] The room a page leaves it follows what is drawn
- [x] Lines dotted in their own pen; saved ones as they were
- [x] Tests, saved arrows' markup unchanged among them
- [x] Browser: canvas, page, enlarged step, PDF
- [x] `npm run diagram-corpus`: 0 of 420 steps changed. Beside it, saved forms of
      every mark with a Depth drawn on its folded steps by main and by this change:
      the same, byte for byte
