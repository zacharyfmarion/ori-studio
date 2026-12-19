# Fold-and-unfold arrow: start at the tail

## Goal

A fold-and-unfold arrow's outgoing stroke starts where its tail is. Today it
always starts one ring radius in (3.07 ink, about 1 mm printed), so in
Annotate there is a gap between the arrow's tail node and its stroke (Zach,
2026-12-19: "why is there a gap between the vertex and actual start of the
arrow?").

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
  (`backToRing` returns `nominal`). So a References card with a circled
  reference point and an Annotate arrow drawn from a circle draw exactly as
  before.
- Only the outgoing stroke's first stretch changes. The landing, the return,
  its opening and the head are worked out from the landed path, which always
  started at the tail. So a return derived and written by Edit Path is
  unchanged, and the file format is untouched: no new field, no migration, no
  flag.
- One-way arrows keep their untrimmed tail, as they always have.

### Existing diagrams

There is no per-arrow switch. A fold-and-unfold arrow already saved with its
tail off any ring loses its gap when the file is opened. That follows the
diagram document policy: a look tweak inside a step applies to every saved
file, and layout never moves. The change is the stroke reaching the point the
user put it on; nothing else in the step moves.

The one indirect effect: a page sizes a picture by how far its marks reach
past the frame. Only an arrow whose tail lies outside its picture's frame can
reach further, and by at most a rim.

## Affected Areas

- `apps/web/src/lib/stepDiagram/stepDiagramGeometry.ts`: `ringExit`,
  `foldArrowLanding`, `foldArrowTrim`, `foldArrowDrawn`,
  `pathArrowGeometry`, and their comments.
- `apps/web/src/lib/stepDiagram/pathArrowGeometry.test.ts`,
  `stepDiagramGeometry.test.ts`: the tail rule, with a ring and without one.
- Any golden or parity test that pins a fold-and-unfold arrow whose tail
  is off a ring. These were: the Annotate arc arrows (`arcArrowsGolden.json`),
  the arrow behind a flap (`behindMarkGolden.json`), the References export
  pages (`referencesStepExportGolden.json`, `referencesPathArrowsGolden.json`),
  the enlarged References step (`zoomGolden.json`), and the page digests
  (`placeGolden.test.ts`), whose fixture References step has an arrow from bare
  paper. In each, only the shaft's first point moved. Behind a flap, the dots
  of that first stretch are spaced from the new start.

## Checklist

- [x] Reproduce in the browser: the crane's Step 4, a fold-and-unfold arrow
      from a corner starts 3.84 px (one 3.07-ink rim at 1.25 px per ink) from
      its tail node.
- [x] `ringExit` shared by both landings and the tail.
- [x] Arc and path fold-and-unfold arrows start at the tail off a ring, on
      the rim in one.
- [x] Tests: no ring, a ring at the tail's centre, a larger circle, and a
      tail off-centre in a ring.
- [x] Goldens and parity tests reviewed; only arrows with a tail off any ring
      move. The page fixtures compared main against the branch: 16 of 27 pages
      differ, in a path's first point only.
- [x] Before/after renders of saved diagrams (corpus) and References cards.
      184 saved fold-and-unfold arrows in 125 steps of 18 files. The 32 steps
      whose arrows all have a circle centred on their tail are identical. In
      the 93 other steps, only an arrow's first point moved, and no framing
      changed.
- [x] `npm run diagram-corpus` summary for the PR: 0 of 420 steps changed (it
      does not draw marks, hence the renders above).
- [x] Browser check on the dev server: the stroke starts 0.001 px from the
      tail node.
- [x] Lint, typecheck, the web tests that cover the changed code (the full
      web suite was run too).
