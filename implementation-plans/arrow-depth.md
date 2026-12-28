# A Tail Depth and a Tip Depth for an arrow

Status: built 2026-12-22 for #837, changed 2026-12-23 after a first look at it,
and approved then. Two more changes the same day, from using it on a saved
diagram: small heads and the greyed-out Depth, below.

## Goal

The requests (2026-12-22):

> I don't think i really want a separate setting for tip behind and tail behind,
> i think the arrow should just have a "depth" setting in layer order (same as
> x-ray) and you can set that and also whether it should be hidden or dotted.

> also the arrowhead itself should be dotted not just the shaft if it ends behind
> the depth

> one depth, last part only - but what about the case where we want the shaft
> behind but the tip in front? [...] Its okay to have more than one depth don't
> overindex on me saying that, just choose the setup that is most sensible and
> allows us to do all the cases properly

And after a first look (2026-12-23), of numbers 4, 7 and 9 in the table below:

> when the arrow tip is behind it should not have white fill. [...] we don't want
> the deciding point in that example to be the fold line, it should be the left
> diagonal edge. so the arrow can be in front of the paper at the tail but behind
> once it intersects after the loop.

> can you also please add white fill to mountain arrow (when not behind stuff)

And of a short arrow's head, and a Depth greyed out on a saved step:

> we should not dot the arrowhead if not using constant arrow size and the size is
> smaller than the default, otherwise it is not legible

> yes to explaining why its grayed out

So, in the Layers pane:

- An arrow has a **Tail Depth** and a **Tip Depth**: how many of the flaps its
  tail stands on it starts under, and how many others it goes under on its way to
  its tip. 0 is in front. They replace Tail, Tip and Under.
- With either above 0, **Behind: Dotted | Hidden** says how what is under the
  paper is drawn, on a fold arrow.
- Dotted, an arrow whose head is under the paper has a dotted head too, at its
  full size. A short arrow's smaller head stays solid.
- A line or a circle has one **Depth**.
- Every saved diagram opens and draws as it does today, but for the white in a
  mountain arrow's head.

## Approach

### Is an arrow ever at two depths?

Yes. 200 published pages by several authors, about 2,350 arrows, read by eye, so
the counts are approximate:

|     | How the arrow runs                                            | How many | Tail | Tip |
| --- | ------------------------------------------------------------- | -------- | ---- | --- |
| 1   | In front all the way                                          | ~1,900   | 0    | 0   |
| 2   | Round an edge, then behind (a mountain arrow)                 | ~260     | 0    | 1   |
| 3   | Goes in and stays in                                          | 29       | 0    | 1   |
| 4   | Under a flap and out again, mostly reverse folds              | 76       | 0    | 1   |
| 5   | Out from under a flap                                         | 44       | 1    | 0   |
| 6   | Behind all the way                                            | 7        | 1    | 1   |
| 7   | Round an edge, behind, and out on the far side                | 9        | 0    | 1   |
| 8   | Starts behind a flap, ends in front of the same flap          | 5        | 1    | 0   |
| 9   | Behind twice                                                  | 1        | 1    | 1   |

Sixteen more were unclear, or drawn by some other habit.

One number cannot do them all: 5 and 8 need the tail under and the tip in
front, 2 and 3 the reverse. A number and a "which end" switch is a mode, and
cannot do 6 and 9. A number for each crossing says more than any of them needs,
and means nothing once the arrow is moved. Two numbers do all nine.

### The rule (`markDepth.ts`)

- A **flap** is a piece of the paper lying flat: faces joined across creases the
  fold leaves unfolded. Only where the picture kept no faces on the paper is each
  painted face its own.
- An arrow is cut into its stretches under each flap. It goes under a flap, and
  comes out from under it, only at an edge that shows or at the fold line.
  Anywhere else it would dive into the middle of the paper.
- **What is the tip's:** every stretch that starts at an edge that shows, one back
  under the flap the tail stands on included. **What is the tail's:** the rest, out
  to the edge the arrow leaves by, or to the fold line where it leaves by none (to
  its middle where it crosses no fold line either). On such a flap what lies past
  the fold line is the tip's as well, unless the arrow comes back to that flap.
- So the fold line decides only where there is no edge to go under. An arrow that
  does cross one cannot go under at the fold line instead.
- An end's Depth takes its stretches one at a time: the front one first where two
  flaps overlap, and otherwise the one nearest that end. The two numbers do not
  affect each other.
- Every Depth shows: one that would hide less than 0.3 mm more of what is seen is
  no Depth of its own. What only the head is drawn over is not seen. A row with
  nothing to go under stays, at 0 and disabled, and says why under its label:
  "Nothing lies over it here". That was only a tooltip at first. The line goes by
  what lies over that end, not by the Depth shown, so changing a Depth never
  moves a row: an older arrow set behind where no Depth takes it shows 1 there,
  with the line already under it.
- A head that stops within a millimetre of a flap goes under that edge first,
  before the paper it stands on.
- A Depth is counted on the whole picture, with the mark as the canvas draws it,
  and takes the same flaps wherever the mark is drawn: on a page, and on its step
  once that is enlarged. A looped arrow and a plain circle keep their size in
  print, so there they cross the paper elsewhere: they go under the same flaps,
  at their edges there.
- The number kept is the number shown. One deeper than there is draws the
  deepest, and is kept, as an x-ray's is.
- A line or a circle lies on one layer of the paper, so its Depth counts the
  flaps over it.

A Depth is a number of flaps, so a refresh that changes the paper can change what
an arrow goes under, as Under and an x-ray's Depth can. So can a new Layer
Spread, which shows more flaps or fewer: a mark still as Fold laid it takes the
Depths Fold gives it on the new picture, and any other keeps its numbers.

Three limits, all rare:

- A looped arrow keeps its size in print when its step is enlarged. At about four
  times or more its loop may no longer reach past the paper's edge, and it then
  goes under halfway round the loop.
- An arrow that strays off a flap by half its own pen or less has not left it, so
  it goes under at the fold line. On an enlarged step the same arrow can have left
  it, and goes under at the edge.
- On a page printed much larger than the canvas, a Hidden head just short of a
  flap may not reach it, and is drawn whole.

### The heads

- Dotted, a head under the paper is its outline in dots with nothing inside: the
  paper over it shows through. A mountain's stays a half head. What of it reaches
  past the paper's edge is in front, and solid (`white-arrow-depth.md`).
- A head drawn smaller than full size (2.8 mm long as printed) is not dotted: a
  few dots a side do not read as a head. That is an arrow under about 11 mm long
  without Constant Arrowhead Size, and its head stays solid under the paper, a
  mountain's open inside. It goes by the size the head is drawn at, on the canvas
  and on each page (`headReadsInDots`), so an arrow near that length can be dotted
  on one and not on the other.
- With its end in front a head is not dotted, whatever the shaft goes under. A
  fold-and-unfold arrow's head is at its tail's side, so its Tail Depth decides.
- A mountain's head in front is white inside, as the other hollow marks are, so
  the paper's lines do not run through it. In the Fold pane that is the paper's
  face, and only on the paper: off it, on a dark theme, its pen is white too.
- Hidden, the head is tucked under the edge, as before. One that stops just short
  of a flap now runs on to it.

This reverses decision 2 of `diagram-annotate-second-pass.md`, which kept every
head solid. A mark saved with its ends behind keeps its solid head, and a
mountain's there stays open.

### The file

- `under?: { from?, to?, hidden?: true }`, whole numbers from 1, zeros not
  written. A line or a circle uses `from`.
- `behind` (released since v0.6.0) is read, drawn and written as before, but for
  the white in a mountain's head whose end is in front.
  **Nothing is converted on open or on save.** The pane shows such a mark the
  Depths that draw it most nearly; changing one, or Behind, writes `under`
  and drops `behind`, as one undo step.
- **An old arrow is never updated on its own, and nothing offers to** (decided
  2026-12-23). Drawing every old one the new way when its diagram opens was
  proposed and refused: nothing in a saved diagram changes unasked. For now, to
  bring one up to date, change Behind, or a Depth, and change it back.
- A mark with both fields, or a Depth on an end its kind has none at, is a newer
  build's. A Depth that is no whole number from 1 is damage.
- `behindLook` and `pocket` were only ever in this change's own builds. A
  `behind` with `behindLook: 'hidden'` is read as an `under`; a `pocket` is
  dropped.
- Older releases keep a mark with `under` in the file and do not draw it, as they
  do any mark with a field they do not know.

### The import (`foldArrowUnder.ts`)

Once a step's marks are laid, and carried onto its spread picture where it has
one, each gets the Depths that put it under the paper most nearly where the fold
takes it: a tuck where it runs over its pocket, a tip loop behind the paper past
the fold line, from where the loop comes back onto it, any other from an end as
far as the layers over it reach. An end the fold takes behind is always under,
and one it leaves in front always in front. A tuck's arrow that misses its pocket
by more than a millimetre goes under nothing. A mountain arrow looped round an
edge is Hidden, as before.

### Fixed on the way

Set by hand, Tail and Tip read the faces the picture paints, not flaps, so an
arrow into a pocket was dotted from its tail to its tip, and one behind the whole
model hardly at all.

### Not in this

- Whether an inside reverse fold's head may sit on blank page beside where its
  tip goes in. Its Tip Depth can draw that; the question is still open.
- Push, white, solid and repeat arrows, which have no such setting today.
- Changing saved marks in bulk.

## Affected Areas

Under `apps/web/src`:

- `diagram/annotate/markDepth.ts` (new): the rule. `markUnder.ts` (new): a mark's
  Depths on its picture. `pictureFlaps.ts` (new): the picture's flaps.
  `useMarkDepth.ts` (new): the control's store bindings.
- `diagram/annotate/annotationPrimitives.tsx`, `annotationModel.ts`,
  `annotationHit.ts`, `behindFlaps.ts`, `annotationCarry.ts`,
  `pictureGeometry.ts`, `useStepAnnotations.ts`, `diagram/zoom/stepView.ts`,
  `diagram/xray/useXRayControls.ts`.
- `lib/stepDiagram/`: the dotted head, in `DiagramPrimitives.tsx`,
  `stepDiagramModel.ts`, `stepDiagramGeometry.ts`, `markReach.ts` and
  `tuckedArrowGeometry.ts`, since replaced by `arrowUnder.ts`.
- `diagram/document/diagramDocument.ts`, `diagramFile.ts`: the field.
- `components/diagram/DiagramDepthControls.tsx` (was `DiagramBehindControls.tsx`),
  `DiagramLayers.tsx`.
- `components/ui/`: a reason under a number row (`fieldRows/NumberRow.tsx`,
  `NumberField.tsx`).
- `diagram/fold/foldArrowUnder.ts` (new), `foldStepPicture.ts`,
  `foldArrowLooks.ts`.
- `analytics/`, `docs/analytics.md`, `public/locales`.

## Checklist

- [x] The rule, with unit tests, and each of the nine kinds reached by it
- [x] The field: written, read, never beside `behind`
- [x] A saved mark with `behind` draws as before, but for the white
      (`behindMarkGolden.json`)
- [x] Drawing by Depth, dotted and hidden, and the dotted head
- [x] The two rows, one Depth on lines and circles, the nearest Depths on a saved
      mark, one undo step
- [x] The import, by the picture the step shows
- [x] The drawing made for `pocket` removed
- [x] Analytics, docs and the 8 languages
- [x] Before and after over the external corpus and saved files
- [x] Lint, typecheck, unit tests, `npm run diagram-corpus`
- [x] In the app: an old diagram opened, changed, undone, saved and opened again
- [x] A review, and its findings fixed
- [x] After a first look: under and out only at an edge that shows or the fold
      line, nothing inside a head that is behind, and white in a mountain's in
      front
- [x] QA by the owner
- [x] A short arrow's smaller head stays solid; a Depth with nothing to go under
      says why; saved arrows left exactly as they are
