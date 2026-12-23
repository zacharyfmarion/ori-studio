# Annotate: Axiom 3 and Axiom 4 line modes

## Goal

The Line tool's **Locate line** offers Axiom 3 (the line that folds one edge or
crease onto another) and Axiom 4 (the line through a point, perpendicular to an
edge or crease) beside Free line and Axiom 2, and each works the way Axiom 2
does since `annotate-axiom-line-mode.md`: the picks are taken on the folded
paper, the line they locate is drawn where the picture draws it (through Spread
layers), and the crease's two ends are put down along it with snapping, the
crease straight between them.

## Approach

**One pick machine for the three axioms.** `pointOntoPoint.ts` grows into
`axiomLine.ts`: each mode's inputs in Fold's click order — Axiom 2 a point then
a point, Axiom 3 a line then a line, Axiom 4 a line then a point — then the
crease's two ends, along the line they locate. What the tool window says at each
pick, a refusal, Escape taking the last pick back and the ends are the same code
for all three.

**Lines are picked as the Angle Bisector picks them.** `nearestLine`: a line of
the picture, or one drawn on it, under the press, highlighted under the pointer
and once picked. ⌘ does not apply to a line pick (there is no line to put down
freely); it still puts a point and an end down anywhere.

Only a line the picture shows where it is pressed is taken (QA round 2). A flat
fold keeps each face whole, so its edges run on under the layers in front of
them; one is passed over where a face painted after it lies over it
(`behindFlaps.coveredAt`, the test right-angle marks already made of a ray), and
taken where it shows. Inside an x-ray's window the edges of the faces the window
shows count, and none of those it takes away, as a point snaps there. The Angle
Bisector and Equal Divisions pick through the same `nearestLine`, so they pass
over hidden edges too.

A line is taken only where the picture draws it (QA round 3). Two kinds of line
show nowhere though no face painted after them lies over them: a side of a face
that strokes no outline of its own — a woven patch's, a spread capture's
fragment's, a face whose edges go out as lines of their own — and the stretch
of a crease the scene cut away where a layer covers it, whose piece is painted
after every face. So a flat fold's geometry keeps its ink beside its segments
(`PictureGeometry.ink`): what the painter strokes, piece by piece, each with the
paint order of the item that strokes it and the segment it is a piece of — a
line in a pen the style draws, as far as the scene drew it, and the sides of a
face that strokes its outline, as `faceOutlineLines` reads them. A pick is
measured to the pieces, round 2's test made at its foot on the piece, and takes
the line the piece belongs to, whole. Where an axiom line's end lands along its
guide (`guideSnapTarget`) reads the same ink, so an end no longer stops where
the guide crosses a line nothing draws there. Points snap as they did.

**On the folded paper.** A point is taken to the paper as Axiom 2's are
(`FoldedPaper.paperPoint`). A line is taken back through the layer that draws it
where it was pressed (`FoldedPaper.paperLine`): the frontmost layer whose drawn
outline has a side along it through the press's foot, read only over the stretch
that side draws — two layers' edges can be drawn along one line, each over its
own stretch and each put back by its own spread; else the layer drawn on top at
the press (a crease on that layer, or a mark); else, off the paper, each end as
a point. The press's foot on it goes through the same layer.

**Axiom 3's two lines.** Two lines that cross are folded onto each other by
two lines, the bisectors of the angles they make. The one taken lays the part of
the first line that was clicked on the part of the second that was clicked: the
bisector of the angle between the two clicked arms, from the crossing. A click
on the crossing itself takes the picked piece's far end, as the Angle Bisector's
two-line way does. Hovering the second line previews the guide, so moving along
it across the crossing shows the other one before the click. Parallel lines
have one, the midline; one line is refused ("It would land on itself.").

Fold offers both as candidates, ranked by how near the first piece lands on the
second, and steps between them with Shift+←/→. Annotate has no candidate
stepper; the clicked parts decide instead, which agrees with Fold's ranking in
the usual cases and needs no key.

**Axiom 4.** The line through the point, square to the picked line. It always
exists.

**Tool window.** Locate line is a segmented control, as Draw circle is: Fold's
line-mode icons side by side (`FoldLineModeGlyph`), each named in its tooltip
by Fold's name ("Axiom 3: edge onto edge"…). Four names do not fit across the
tool window, which is why it was first a list; four icons do (QA round 1).

**Picks.** A picked line is drawn solid in the selection's colour, and the line
a press would pick in a solid light tint of it, as Fold draws its picks. They
were washes, which a black edge under them darkened to navy (QA round 1).

**Words.** Each pick says Fold's step words (`tools:fold.steps.*`, already
translated). New: the Line tool's one-line help for Axiom 3 and Axiom 4, and the
⌘ line for Axiom 3, which picks no point.

**Analytics.** `diagram line mode changed`'s `mode` and `diagram annotation
added`'s `line_mode` gain `axiom_3` and `axiom_4`.

## Affected Areas

- `apps/web/src/diagram/annotate/axiomLine.ts` (was `pointOntoPoint.ts`) and its
  tests
- `apps/web/src/diagram/annotate/foldedPaper.ts` (`paperLine`) and its tests
- `apps/web/src/diagram/annotate/nearestLine.ts` and its tests; `behindFlaps.ts`
  (`coveredAt`), `rightAngles.ts`, `pictureGeometry.ts` (`footOnSegment`,
  `ink`)
- `apps/web/src/diagram/annotate/pictureSnap.ts` (`guideSnapTarget`) and its
  tests; `apps/web/src/diagram/zoom/stepView.ts` (the ink in a step's window)
- `apps/web/src/diagram/annotate/usePickTool.ts`, `useAnnotateCanvas.ts`
- `apps/web/src/diagram/annotate/lineMode.ts`, `pickProgress.ts`,
  `annotateTools.ts`
- `apps/web/src/components/diagram/DiagramAnnotateToolParameters.tsx`
- `apps/web/src/store/settingsStore.ts`, `apps/web/src/lib/storage.ts`
- `apps/web/src/analytics/events.ts`, `docs/analytics.md`
- `apps/web/public/locales/*/panels.json`
- Tests: `DiagramAnnotateCanvas.test.tsx`, `DiagramAnnotateToolParameters.test.tsx`,
  `annotateTools.test.ts`, `settingsStore.test.ts`; `zoom.fixtures.ts`
  (`defaultSpreadStep` draws its ink as a spread's capture does)

## Checklist

- [x] Plan
- [x] `axiomLine.ts`: the three axioms' picks and lines, with tests
- [x] `FoldedPaper.paperLine`, with tests on a spread step
- [x] `usePickTool` on the shared machine; the canvas counts the mode a line was drawn by
- [x] Locate line as a list; the tool window's words for each pick
- [x] Settings, storage, analytics types and `docs/analytics.md`
- [x] i18n: extract, translate the 8 locales, stamp, check
- [x] Canvas tests for Axiom 3 and Axiom 4, plain and under Spread layers
- [x] tsc, ESLint, Prettier, vitest over the touched areas
- [x] Browser check on the example crane, plain and spread steps
- [x] Draft PR
- [x] QA round 1: picked and hovered lines solid, as Fold's are
- [x] QA round 1: Locate line as Fold's icons side by side, named in their tooltips
- [x] QA round 1: tests, tsc, ESLint, Prettier, browser check
- [x] QA round 2: a line pick passes over an edge where a layer in front hides it; inside an x-ray's window, the window's edges
- [x] QA round 2: tests, tsc, ESLint, Prettier, browser check on the crane
- [x] QA round 3: a line pick and an axiom line's end read what the picture inks — no side of a face that strokes none, no stretch of a crease the scene cut away
- [x] QA round 3: tests, tsc, ESLint, Prettier, before/after in the browser on two test diagrams
