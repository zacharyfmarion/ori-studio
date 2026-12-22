# Fold-and-unfold arrow: start at the tail

## Goal

A fold-and-unfold arrow drawn from now on starts its outgoing stroke where its
tail is. Today it always starts one ring radius in (3.07 ink, about 1 mm
printed), so in Annotate there is a gap between the arrow's tail node and its
stroke (Zach, 2026-12-19: "why is there a gap between the vertex and actual
start of the arrow?"). Saved diagrams draw as they did.

## Approach

The gap comes from References. There the tail is usually a circled reference
point, and the shaft starts on the ring's rim so it does not draw over the mark
it names (ffb30a284). The rule was written as "always", for arcs
(`foldArrowTrim`) and then for shaped paths (`pathArrowGeometry`, 182c93b1d).
Annotate inherited it, so an arrow drawn from a crease vertex, an edge or any
point without a ring starts a rim short. Some References cards have the same
gap: a line swung from the middle of a stretch, or an edge folded onto itself,
has no ring at its tail.

The fix mirrors the rule the tip already follows. The tip stops on the rim of
a ring it lands in (`foldArrowLanding`, and the landing in
`pathArrowGeometry`), and only then. The tail will do the same the other way
round: the stroke starts where it leaves the ring its tail is in, and at the
tail itself when it is in none.

- One helper, `ringExit`, finds how far along a stroke, from one of its ends,
  it stands on the rim of the ring that end lies in. Both landings use it
  (unchanged behaviour), and the fold-and-unfold shaft's start uses it too.
- A tail at a ring's centre still gives up exactly one rim, the ring's radius
  (`backToRing` returns `nominal`), so an arrow drawn from a circle looks as
  it did.
- Only the outgoing stroke's first stretch changes. The landing, the return,
  its opening and the head are worked out from the landed path, which always
  started at the tail. So a return derived and written by Edit Path is
  unchanged.
- One-way arrows keep their untrimmed tail, as they always have.

### Existing diagrams: only new arrows

Zach's call (2026-12-19): only arrows drawn from now on start at the tail.
Saved diagrams draw exactly as they did. A first build of this change applied
the rule to every arrow and was measured over the external corpus: 93 of the
125 steps holding a saved fold-and-unfold arrow changed (each only at an
arrow's first point), which is what this choice keeps from happening.

So the rule is a per-arrow choice, as Constant Arrowhead Size is:

- `fromTail?: true` on a fold-and-unfold annotation (`diagramDocument.ts`),
  written only when set and read only on that kind (`diagramFile.ts`); on any
  other kind it makes the mark a newer build's, as `constantHead` does.
- `createAnnotation` lays every new fold-and-unfold arrow with it, so the
  Annotate tool and the Fold workspace's precrease arrows both get it. Edits
  (moving, flipping, Edit Path) keep the annotation's other fields, so they
  keep it too.
- Unsaid, the old rule: a rim in from the tail, ring or no ring. That covers
  every saved arrow, every References card's arrow, and the marks lifted from a
  References card into Annotate, which still draw as the card does.
- The fold-arrow and path-arrow primitives carry it (`fromTail`), and the one
  place each is drawn (`foldArrowDrawn`, `pathArrowDrawn`) passes it on, so the
  canvas, the export and the room a page leaves agree.
- No switch in the Layers panel: it is a fix, not a style. A saved arrow gets
  the new start by being drawn again.

A build from before this change reads a new fold-and-unfold arrow as a newer
build's mark: it keeps it in the file but does not draw it. That is the same
cost every per-arrow choice has had, Constant Arrowhead Size included.

## Affected Areas

- `apps/web/src/lib/stepDiagram/stepDiagramGeometry.ts`: `ringExit`,
  `foldArrowLanding`, `foldArrowStart`, `foldArrowTrim`, `foldArrowDrawn`,
  `pathArrowGeometry`, `pathArrowDrawn`, and their comments.
- `apps/web/src/lib/stepDiagram/stepDiagramModel.ts`, `DiagramPrimitives.tsx`,
  `markReach.ts`: the primitives' `fromTail`, drawn and measured.
- `apps/web/src/diagram/document/diagramDocument.ts`, `diagramFile.ts`: the
  annotation field, read and written.
- `apps/web/src/diagram/annotate/annotationModel.ts` (`createAnnotation`),
  `annotationPrimitives.tsx`: new arrows laid with it, and compiled with it.
- Tests beside each. No golden changes: every golden case is an arrow saved
  without the choice, and draws as on main.

## Checklist

- [x] Reproduce in the browser: the crane's Step 4, a fold-and-unfold arrow
      from a corner starts 3.84 px (one 3.07-ink rim at 1.25 px per ink) from
      its tail node.
- [x] `ringExit` shared by both landings and the tail.
- [x] Arc and path fold-and-unfold arrows start at the tail off a ring, on
      the rim in one.
- [x] Tests: no ring, a ring at the tail's centre, a larger circle, and a
      tail off-centre in a ring.
- [x] Measure the effect on saved diagrams (corpus, all arrows changed): 93
      of 125 steps changed, only at an arrow's first point. Zach chose only
      new arrows.
- [x] `fromTail` on new fold-and-unfold arrows: created, read, written,
      compiled, drawn, measured; unsaid draws as before.
- [x] Goldens back to main's, unchanged; tests for both rules, the file round
      trip, new arrows only, and lifted References marks without it.
- [x] Saved diagrams: the 125 corpus steps that hold a fold-and-unfold arrow
      are byte-for-byte identical to main.
- [x] `npm run diagram-corpus` summary for the PR: 0 of 420 steps changed (it
      does not draw marks, hence the renders above).
- [x] Browser check: in the example crane's step 24, the saved arrow still
      starts one rim (3.837 units) from its tail; a new arrow drawn beside it
      starts 0.01 px from its tail.
- [x] Lint, typecheck, the web tests that cover the changed code.
