# Swivel by one line onto another

## Goal

Zach thinks of a swivel as one line laid onto another. On an owner model
(its file is never committed), a roof's 45° crease from the apex, AX,
swings onto the roof's centre line, AM, and the new valley is the line
halfway between them. He wants to make that swivel with two clicks: AX,
then AM (2026-12-08: "Yes, that's it"). The swivel tool's other way in,
Edge onto line, asked for three clicks, and none of them were the two lines
he means. He called it "no sense".

An eye test on 27 swivel steps from 23 models in the external corpus
(2026-12-08) found that about 10 read naturally as one line onto another:
- In 3, the two lines meet where the creases meet, as on the roof.
- In 7, they meet somewhere else along the fold line ("fold the left edge
  to the centre line"), or they are parallel, and the fold line runs halfway
  between them.

Zach's answer to "only lines meeting at the pivot, or any line on the paper
that folds over?" was **any line that folds** (2026-12-08). So this builds
**Line onto line**: click the line that moves, then the line it lands on.
The engine finds where the creases meet.

## Approach

A swivel on a folded edge `h` meeting at `V` has two reflecting parts
(`compound::swivel_on_edge`):
- the edge layer's wedge `D`, folding over `s`;
- the other layer's strip `W₂`, folding over `s′ = R_s(h₋)`.

A line on either part is laid onto a line by that part's reflection, so
the fold line is the bisector of the two lines (or their midline when
they are parallel). It is `s` when the moving line is on `D`, and `s′`
when it is on `W₂`. The roof is the second kind: AX runs along `s` as the
strip's edge and folds over `s′` onto AM. Of the corpus pairs, 8 are on `D`
and 2 (manta ray, skull) are on `W₂`.

**Engine** (`compound::swivel_on_edge`, `compound::swivel`; the module
docs' "One line onto another"):
- A flag, `SwivelByEdge::line_onto_line` (wire `lineOntoLine: true`), on a
  swivel on a folded edge. Unset, the op is an edge laid onto a line and
  resolves exactly as before, so every stored step replays unchanged.
- The line that moves is any line that folds: a run of collinear creases
  is one line (`line_run`), flat creases included.
- The lines may meet where the creases meet (`V` on the moving line is
  refused only when the target does not meet it there), and parallel
  lines fold along their midline.
- Which part carries the line is not stored. At the crossing nearest the
  op's `fold`, every fold line crossing there is read on the wedge, then
  on the strip, each with either layer as the edge's. Of the readings that
  land the asked way, the best ranked is taken: rank = 2 × (the moving part
  carries the clicked crease itself) + (the other layer lies on the
  direction's side), the first among equals. A valley and a mountain can
  therefore both land at one site.
- `State::swivel_sites(op)` lists where a line can swivel onto another:
  `SwivelSite { fold, vertex, compiles: [valley, mountain], rotation }`,
  nearest where the lines meet (where the line was clicked, when they are
  parallel), then by the smaller turn. `compiles` says only that a way
  compiles. Whether it lands is the layer-order solve's to say.
- A line is laid on another only where their paper overlaps (owner
  feedback, 2026-12-08: lines on the target's line that the moving line
  never reaches were lit). Each site says where it lays the line, valley
  and mountain (`SwivelSite::landed`). `swivel_sites(op, onto)`, given the
  target stretches a tool offers, lists only the sites that lay the line on
  one of them by more than a feature (`lands_on`), and skips a crossing
  whose paper cannot reach them before compiling it.
- Speed, all exact (no answer changes): each crossing is compiled once,
  not once per site check. The four ways a tool asks at once (valley or
  mountain, open or inside) share one compile and one scoring and landing
  of each reading's paper (`swivel_on_fold_ways`, `Compiled::prepare_from`),
  since only the placements against the paper that stays depend on the way.
  The flat regions are cached on the state, and scoring borrows the parent's
  parts until it cuts one.

Which way round the paper lies matters: the at-vertex checks read every
turn toward the paper (`turn_from`), since the paper can lie either way
round the folded edge. The first build read one turn from a fixed angle,
and the roof's mirrored side was refused. The engine tests now run every
roof both ways (`Slope::Left`, `Slope::Right`).

**Bridge** (`oristudio-fold-wasm`):
- `FoldSwivelEdgeOp` gains `lineOntoLine: true` beside `fold`. A pivot op
  with it is a mistake, and the file reader locks such a step.
- `swivel_sites(state, ops)` answers on a flat state and on a 3D state's
  working plane. It takes every target at once and answers each line
  once: ops alike but for a target on one line share one answer, and an op
  says which (`line`), or null when it is refused. Each line is asked with
  the creases on it the ops name, and each op is told which of its line's
  sites lay the line on its own crease, valley and mountain (`onto`).

**Reach** (`tools/vertex/swivelReach.ts`): one worker round trip per pick.
It asks for every target's sites in one call, and walks each line's sites
in order. It describes each site at most once through the compound
question, until one lands the folder's way. It also records whether the
other way lands anywhere. It keeps the first site that lands the folder's
way, or else the first that lands the other way. That one is still folded
the folder's way, so it is refused and the notice offers the other way
(owner feedback, 2026-10-20). Targets on one line land alike, so a line
is described once and each of its creases is offered with its own target.
On a grid most lines are many creases: on the owner's roof, 291 targets
are 44 lines, and the lookup after the first click went from 9.6 s to
1.6 s in the browser. A site counts for a target only the ways it lays the
line on that target's own crease (`onto`). With that and the engine's speed
work, the line he clicked lights 37 lines, not 64, in 0.55 s, not 1.61 s
(Node, the old and new builds back to back; the browser measured 545 ms). The reach is keyed by state, line, working plane,
the target's two points (when the target is named by points) and
direction.

**Tool** (`apps/web/src/fold/tools/vertex`, `canvas/vertex`):
- Construct by **Line onto line** replaces Edge onto line.
- The clicks are the line that moves (any crease or edge), then the line it
  lands on (a crease or edge, or two points).
- After the first click, the canvas lights only the lines it lands on. A
  line that lands on none is said so in the step in hand, and the next line
  clicked takes its place.
- The step stores the site's `fold` and `lineOntoLine: true`. Its sentence
  says "Swivel the line onto the crease…". Analytics sends
  `swivel_form: 'line_onto_line'`.
- A swivel at a free vertex is no longer made by the tool. Its steps still
  replay, and Valley and mountain still makes every corpus swivel.

## Affected Areas

- `crates/oristudio-fold/src/compound/swivel_on_edge.rs`, `swivel.rs`,
  `swivel_hinge_end.rs`, `swivel_valley_mountain.rs` (and `lib.rs`
  exports).
- `crates/oristudio-fold/tests/swivel_line_onto_line.rs` (synthetic roofs,
  flat-crease, at-pivot, parallel and strip cases), `tests/vertex/`.
- `crates/oristudio-fold-wasm/src/ops_squash_family.rs`, `keys.rs`,
  `tests/vertex.rs`.
- `apps/web/src/fold/document/foldSequenceDocument.ts`,
  `foldSequenceFile.ts` (the new key).
- `apps/web/src/fold/engine/foldEngineSquashWire.ts`,
  `foldEngineSquashCalls.ts`, `workers/foldSequenceWorker.ts`.
- `apps/web/src/fold/tools/vertex/*` (inputs, step, reach, window,
  refusals), `apps/web/src/fold/canvas/vertex/*`,
  `canvas/useFoldCanvasVerbs.ts`, `canvas/foldCanvasModel.ts`.
- Step sentences, analytics (`docs/analytics.md`), i18n catalogs,
  `tests/fixtures/fold-examples/README.md`.

## Checklist

- [x] Engine: any crease as the line that moves
- [x] Engine: lines meeting at the pivot
- [x] Engine: parallel lines (midline)
- [x] Engine: the line on the wedge or on the strip, both layers, ranked
- [x] Engine: where a line can swivel onto a line (`swivel_sites`)
- [x] Engine tests on synthetic models; existing swivel tests unchanged
- [x] Bridge: `lineOntoLine` on the edge op, `swivel_sites`, wasm tests
- [x] Document: `lineOntoLine` read and written; a pivot op with it locks
- [x] Tool: Line onto line clicks, reach over the sites, refusals
- [x] Step sentences, analytics and i18n (8 locales)
- [x] Replay every local fold file against main: no step differs (703
      files, 16,443 steps; the later fixes reach only `lineOntoLine` ops,
      which no stored step has)
- [x] Engine: the roof's mirrored side (turns read toward the paper)
- [x] Reach: each line asked once (9.6 s → 1.6 s on the owner's roof)
- [x] Browser: the roof, AX onto AM, on both sides, landing by two points
      and onto the centre crease; the squashed kite's edge onto the centre
      line, Valley and Mountain, landing the state its example stores.
      Parallel lines are checked by the engine tests only.
- [x] Draft PR (#780)
- [x] Only lines whose crease the moving line lands on are lit (owner
      feedback, 2026-12-08): `landed`, `lands_on`, `onto`; engine, bridge
      and reach tests
- [x] Speed: one compile per crossing, the four ways sharing one compile
      and landing, cached flat regions, borrowed scoring (the roof's line:
      1.61 s → 0.55 s). Byte-identical sites for 12 lines (469 sites), the
      same folds every way at each, unchanged digests (reverse, crimp,
      tuck, random, queries, scene)
- [x] Replay again against main 63fbd6227: 703 files, 16,443 steps, none
      differs (228 swivel steps, 15 of them an edge onto a line on a folded
      edge); a build with one deliberate change in the new code makes 787
      differ, so the replay reaches it
- [x] Browser: the roof's line lights 37 lines in 545 ms and folds onto the
      centre line; the squashed kite's stored edge onto a line still lands

Left for later:
- The window offers no other site where several land; the first in the
  engine's order is taken.
- The Ridge selector is now unreachable: every swivel the tool makes is on
  a folded edge. It can go with the free-vertex code paths the tool no
  longer uses.
- A click on a line of a layer behind takes the wedge reading first: on
  the roof, the 45° line behind the flap turns a quarter turn rather than
  landing as the front one does.
- Sites tied in distance and turn are ordered by rounding.
