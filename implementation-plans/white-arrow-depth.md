# Depth for White and Solid Arrows, and how a mark goes under the paper

## Goal

1. A White Arrow and a Solid Arrow take the settings a fold arrow has in the
   Layers pane's "In the folds": **Tail Depth**, **Tip Depth**, and **Behind:
   Dotted or Hidden**, by the rules in `arrow-depth.md`.
2. A valley or mountain line has one Depth. Where it is under the paper it is
   dotted in its own pen, in the colour the paper settings give that line,
   rather than in the edges' pen.
3. Every mark with a Depth is seen to pass under the paper: nothing solid of it
   shows over the line the flap's edge is drawn in, and no dot shows past that.
4. The dots are clean: one on each corner of a white arrow and of a fold arrow's
   head, turned as its side runs, and the same to the left and right of a tip.
5. Every saved diagram draws exactly as it did. A mark saved with a Depth, which
   has been possible since 2026-12-23, takes 3 and 4 with every other.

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

A Depth gives the primitive the papers over the arrow (`under.papers`), one for
each stretch of it that goes under: the faces of the flaps it takes there, each
cut to that stretch, as far as the outside of the line their edge is drawn in.
Each says which part of the arrow it can hide (`part`): as far as half way to the
next stretch the same flaps are over, or, where the arrow is cut in two, just
past the cut. The rest of the arrow is in front of that paper wherever it crosses
it, so one that curls back can have its tail in front of the very flap its tip is
under.

- In front, the arrow is drawn as ever, its fill and its outline clipped to what
  that paper leaves open, as a tucked head is. That is one even-odd path however
  many layers there are, which the PDF writer keeps as a vector clip. A clip for
  each face, one inside the other, let a faint line of ink show where two faces
  meet, and on a step with thousands of layers was more than a browser can draw.
- An arrow that some paper lies over outside its part as well is cut in two between
  the two places (`arrowParts.ts`), and each part is clipped by the paper that can
  hide it, alone. The fills are drawn first and then the outlines, so the cut does
  not show. Any other arrow is drawn in one piece.
- **Dotted**: under the paper its outline is in dots (`outlineDots.ts`), one pen
  on and two off, with one dot on every corner. Nothing is filled there, white or
  black.
- **Hidden**: under the paper nothing is drawn. One whose tip goes under is laid
  as though its path ended a quarter of its head past the edge, as a fold
  arrow's head is tucked. It keeps its size, and where what is in front is too
  short for it, it is drawn smaller, as any short white arrow is.
- A tip that stops within 1 mm of a flap, or less than a quarter of its head
  past its edge, runs on to that quarter in both looks, so a Depth always shows.

### How a mark passes under an edge

A dash pattern cannot do it. A dash is cut square across whatever the edge's
slant, and starts where the pattern says, so a stroke ran on over the line of the
edge and a dot could straddle it. A mark at a Depth is now closed outlines, filled:
what is in front, and each dot. `goesUnder` on its primitive says what paper is
over each of its stretches; a mark without it draws as it did, dashes and all.

- **The paper** (`edgeCover.ts`) is the faces of the flaps the mark goes under,
  each as far as the outside of the line its edge is drawn in. A face a Layer
  Spread drew crossing itself is taken apart where it does.
- **In front** (`strokeUnder.ts`) a stroke is cut along the paper's edge across
  the whole of its pen, at the edge's own slant, round a corner too. Its own dash
  pattern, a mountain line's, is laid out again so that a whole dash is at the cut.
- **No light between the two.** Where ink stops exactly at a line of its own
  colour, a screen can show a hairline of the paper between them. So ink of much
  the same colour as that line goes over it by a quarter of its pen, which cannot
  be seen (`lap`). A line in another colour stops at it, and so does the white in
  a hollow mark: either would show as a bite out of the edge.
- **Under the paper** its dots are squares as wide as the pen, about two pens
  apart, the first as far in from the edge. One any of which would show past the
  paper is not drawn, and a stretch with no room for one has none.
- **At a fold line** with no edge there, a stroke is cut square across.
- **A return and a bolt.** A fold-and-unfold arrow's return, and a pleat arrow's
  bolt, run to one side of the line their Depth is read along, so the edge is
  looked for on the stroke itself, up to half its length away: in proportion, so
  that it is found at the same place at every size it is printed at. A bolt can go
  under one edge several times. By the turn the return and the stroke out share
  one row of dots.

### Heads (`arrowheadUnder.ts`, `headDots.ts`)

- In dots, a head has one on its tip, turned the way it points, one on each barb
  and one on its notch, where its stroke's own dots stop. A whole head's two sides
  are alike, and share a row where they run too near each other for two. A
  mountain's half head has a row from its barb right up to its tip, and one along
  its straight side as near the tip as that is clear of the first.
- What of a head reaches past the edge is in front, and solid. It is cut by its
  ink, not its corners: a mountain's outline is mitred past them.
- A head that would stop right at an edge is laid a little further on, no more
  than about its own length, or up to half of that back where the paper's far edge
  is nearer, so that the dot on its tip is clear of the edge.
- One too small for dots stays solid under the paper, as before.
- Hidden, its point goes 0.7 mm past the outside of the edge's line. At a fold line
  its whole head shows, as before.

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
  the arrow is in front and its markup is what it was, byte for byte. So is that
  of every mark saved with its ends behind a flap in the older form
  (`behindMarkGolden.json`).
- Nothing is converted on open or save. A build from before this keeps a mark
  with a field it does not know, and does not draw it, as for every new field.

### Not in this

- Push and repeat arrows, which have no Depth.
- The Fold workspace's own pane, which dots a hidden crease in the edges' pen.

## Affected Areas

- `diagram/annotate`: `annotationModel.ts` (`depthEnds`, `canHideUnder`,
  `withUnder`), `markDepth.ts`, new `bandDepth.ts` and `edgeCover.ts`,
  `behindFlaps.ts`, `markUnder.ts`, `annotationPrimitives.tsx`, `useMarkDepth.ts`,
  `useStepAnnotations.ts`
- `components/diagram/DiagramAnnotationLayer.tsx`
- `diagram/document`: `diagramDocument.ts`, `diagramFile.ts`
- `diagram/fold`: `foldArrowUnder.ts`, `layFoldPreviewArrows.ts`; the Fold pane's
  preview of the same arrows, `fold/canvas/foldPreviewArrows.ts`,
  `useFoldArrowDrawing.ts` and `components/fold/canvas/FoldActionLayer.tsx`
- `lib/stepDiagram`: `stepDiagramModel.ts`, `stepDiagramGeometry.ts`,
  `DiagramPrimitives.tsx`, `markReach.ts`; new `whiteArrowUnder.ts`,
  `arrowParts.ts`, `paperOver.ts`, `strokeUnder.ts`, `arrowUnder.ts`,
  `arrowheadUnder.ts`, `outlineDots.ts` and `headDots.ts`, in place of
  `tuckedArrowGeometry.ts`
- `lib/paper` and `packages/origami-simulator/src/paperScene.ts`: the two roles
- `docs/analytics.md`

## Checklist

- [x] Model and file: `under` on a white arrow, `ownPen` on a line
- [x] Count a band's flaps by lanes
- [x] Draw it: clipped in front, dotted or left out under the paper, tucked tip
- [x] An arrow that curls back keeps the end that is in front there whole
- [x] The room a page leaves it follows what is drawn
- [x] One clip however many layers are over it, and each flap's edge read once
- [x] Lines dotted in their own pen; saved ones as they were
- [x] One dot on each corner, on a white arrow and on a fold arrow's head
- [x] Every mark with a Depth cut along the edge it goes under, no dot past that
- [x] Another colour, and a white fill, stop at the edge's line and leave it whole
- [x] The same at every print size, and in thin and heavy pens
- [x] Tests, saved marks' markup unchanged among them, and one that draws every kind
      under edges at any slant (`underEdges.test.ts`)
- [x] Browser: canvas, page, enlarged step, PDF, the Fold pane's preview
- [x] `npm run diagram-corpus`: 0 of 420 steps changed
