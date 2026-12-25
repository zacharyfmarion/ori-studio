# The Fold preview draws the Diagram's arrows

Status: built 2026-12-23, on top of #837.

## Goal

The request (2026-12-23), of the folded pane while a fold is being made:

> the arrows in the fold workspace preview are still different - is that totally
> different code?

It was. The pane drew one plain arc from the engine's grip to where the fold
lands it. The Diagram places the arrow by the points and edges the step names,
loops it, sends a mountain fold's round the edge of the paper, draws two for a
rabbit ear or two points onto two lines, and dots or hides what is under the
paper. The pane also drew a push where the Diagram has none (a reverse fold) or
another arrow (a sink), and a pleat's bolt nearly flat.

So: the folded pane, flat, draws the arrows the Diagram draws for the same step,
a push, a sink's and a pleat's among them.

- An arrow is the one the Diagram holds once the step is committed and pulled,
  number for number, before the picture's layers are spread.
- Where the Diagram draws no arrow, neither does the pane: of the 122 steps in the
  repo's own examples that fold a flat model flat, that is one, an inside reverse
  fold along a drawn line.
- No letter covers an arrow. One the arrow would run under stands on another side
  of its point; the others stay where they were.
- Its pen is the paper style's, its head the pane's size, and its ink the
  ground's off the paper, all as before.
- It does not change once it is up: it is drawn when the step has landed, and
  the last one stays while the next is on its way.

Not part of this: what the letters say and their rings, the fold's line, a
squash's creases, a sink's tone, and the arrows on a 3D picture. Nothing the
Diagram draws changes.

## Approach

### The rules stay in the Diagram

What places an arrow reaches most of the Diagram's document model, and Fold must
not import the Diagram (`fold/foldDiagramBoundary.test.ts`). So Fold says what it
needs and the Diagram answers:

- `fold/canvas/foldPreviewArrows.ts` is Fold's side: what a previewed step says
  of itself (`FoldPreviewStep`), what it wants back (`FoldPreviewArrows`), and the
  context the answer comes through.
- `diagram/fold/layFoldPreviewArrows.ts` answers it, by calling what a capture
  calls: `constructedFoldOp`, `foldStepMarkAction`, `foldStepMarks` and
  `storedFoldMarks`, the last split out of `foldStepPicture` so both call it.
- `workspaces/FoldPanelWithArrows.tsx` joins the two, and `foldEntry.ts`, which
  already gathers Fold's code and the Diagram's captures from it, hands that out
  as Fold's panel. Nothing more is downloaded.

### What the arrow is drawn from

The capture asks the engine what a step does once it has landed (`stepAction`),
which says what covers the arrow's head. A tool's preview asks before it lands
(`action`), which cannot. So a preview's turn in the worker reads the landed
step's own answer with its scene, and it arrives with them: no extra round trip,
and one arrow, never two in turn. A step that is refused, or lands 3D, is drawn
from the state on screen alone, as a capture of one is.

So an arrow waits for its step to land. It is no later on screen than it was: a
valley's or mountain's line and landed state already came in one answer, and its
arrow is in the same frame (about 0.2 s after the fold is asked for at 24 faces,
0.9 to 1.4 s at 326). A precrease's comes a little before its line, 129 against
157 ms at 24 faces and 523 against 643 ms at 326.

### Size

The marks are laid in the picture's own units, as the Diagram lays them. They are
drawn through the pane's camera, at the ink that gives the Diagram's head the
pane's size, so a loop and its head stand to one another as they do on a card.
What of an arrow is under the paper depends on that size, so it is worked out
again when the pane zooms, and not when it pans.

Two marks are laid a print size on a card, and would grow with the picture. A
mountain fold's U round an edge is 4 mm wide there: drawn between the same two
points on a pane, it would be as wide as the paper is large and no taller. It
keeps its shape instead, about the point of the edge it goes round. A sink's arrow
keeps its length, and its distance from the point it pushes. A squash's push and
a pleat's Zs are sized as they are drawn, on a card and on the pane alike.

### Letters

The old arc stopped short of the points a fold names. The Diagram's arrows end on
them, where their letters stand, and `placeLabels` did not know the arrows were
there: of 70 hand-made folds with letters, 18 had an arrow under one.

`placeLabels` takes the lines a letter is to keep off (`keepOff`), and counts them
as it counts the picture's own. The places are tried in the order they were, so a
letter clear of the arrow does not move when it arrives: over those 70 folds 20
letters moved and 92 did not, and none is over an arrow, at the view that fits the
paper or zoomed in or out. `arrowRuns` in `lib/stepDiagram/markReach.ts` gives an
arrow's lines, by the reading of one that `markReach` already had. Only the pane
passes any: a card lays its letters as it did.

### Speed

An arrow is laid once for each step that lands, never as the pointer moves, the
pane zooms or an angle is dragged. A capture could take a fifth of a second over
it on a busy state, which a pane cannot, so three helpers it calls look less and
answer the same:

- `lib/tiledOutline.ts` cancels the edges two pieces share whole before it looks
  for corners along the rest, and finds a corner it has met by its numbers.
- `fold/sequence/foldStateFrame.ts` builds a scene's frame once, and looks for a
  sheet point only among the faces near it. `useFoldStateFrames.ts` kept frames
  for itself, and no longer has to.
- `headCover` in `diagram/fold/foldStepMarkPlan.ts` asks once per face, not once
  per cell, whether the fold carries it.

Laying a valley or mountain fold's arrow, on a development build:

| State | Before the helpers | The first fold on it | Each one after |
| --- | --- | --- | --- |
| 24 faces, 150 cells | 21–24 ms | 8–10 ms | 5–6 ms |
| 63 faces, 439 cells | 113–128 ms | 15–19 ms | 8–10 ms |
| 115 faces, 414 cells | 198–214 ms | 19–28 ms | 10 ms |
| 203 faces, 1302 cells | not measured | 49–74 ms | 22–35 ms |

On the last, the fold itself takes from half a second to four to land. Reading
`stepAction` in the preview's turn costs 0.2 to 0.4 ms at 24 faces and up to
26 ms at 326.

## Affected Areas

- `apps/web/src/fold/canvas/`: `foldPreviewArrows.ts`, `useFoldPreviewArrows.ts`,
  `useFoldArrowStep.ts`, `useFoldArrowDrawing.ts`, `useFoldToolPreview.ts`,
  `foldHeldPreview.ts`
- `apps/web/src/fold/engine/foldEnginePreview.ts`,
  `apps/web/src/fold/session/{foldSession,foldStateQueries,useFoldSession}.ts`
- `apps/web/src/components/fold/canvas/`: `FoldActionLayer.tsx`, `FoldCanvas.tsx`
- `apps/web/src/lib/stepDiagram/`: `labelLayout.ts`, `markReach.ts`
- `apps/web/src/diagram/fold/`: `layFoldPreviewArrows.ts`, `foldStepPicture.ts`,
  `foldCreaseConstruction.ts`
- `apps/web/src/diagram/annotate/`: `annotationPrimitives.tsx`, `markUnder.ts`
- `apps/web/src/workspaces/`: `FoldPanelWithArrows.tsx`, `foldEntry.ts`
- The helpers made faster: `apps/web/src/lib/tiledOutline.ts`,
  `apps/web/src/fold/sequence/{foldStateFrame,useFoldStateFrames}.ts`,
  `apps/web/src/diagram/fold/foldStepMarkPlan.ts`

## Checklist

- [x] The landed step's own picture, read in the preview's turn
- [x] `foldStepPicture` split where its marks are laid, nothing it draws changed
- [x] The Diagram's answer, and its tests
- [x] The pane draws it, and its tests
- [x] The push, the sink's arrow and the pleat's come from the Diagram too
- [x] The preview's arrows equal the pulled step's over the repo's own examples
- [x] The letters keep off the arrows
- [x] Speed measured, laying an arrow and zooming
- [x] In the app: each kind of fold, both sides, zoomed, light and dark, refused,
      flaps picked, an angle dragged, commit and undo
- [x] Preview beside Diagram over hand-made folds
- [x] Lint, typecheck, unit tests, and `npm run diagram-corpus` against #837's head: 0
      steps changed
