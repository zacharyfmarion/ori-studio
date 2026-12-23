# CAMV Two-Crease Straightness

Stop CheckCamv's rings from appearing and disappearing on straight creases
when the user draws elsewhere.

## Goal

A bug report (screencast plus project file): while the user drew Crease
Through Layers strokes, `Angles` rings appeared and disappeared on a column of
vertices the strokes never touched. Each vertex in that column is one
horizontal crease split into two collinear pieces of the same colour, which
folds flat.

For a vertex with exactly two creases, Check4 (`find_flat_foldability_violation_inside`)
and Check3 (`extended_fushimi_decide_inside`) decide "straight" by asking
`determine_line_segment_intersection_with_precision(s1, s2, Epsilon::FLAT)` for
a collinear end-to-end touch. That is Oriedita verbatim (`Check4.java:151-172`).
Its parallel test, `OritaCalc.isLineSegmentParallel`, is

```text
|a1*b2 - a2*b1| < 1e-6      a = y2 - y1, b = x1 - x2  (unnormalised)
```

which is `len1 * len2 * sin(bend)` against a fixed number. It then measures
the gap between the two lines at the projection of the origin onto the first.
So the verdict depends on how long the creases are and where they sit, not
only on how bent they are:

- The reporter's pieces were 1,750 and 350 units long. At that length a bend of
  1e-10 degrees fails the test.
- The design sits about 83,000 units from the origin, where every computed
  point carries rounding around 1e-9 units.
- Each stroke splits every horizontal crease it crosses. The piece next to the
  column gets a newly rounded end and a new length, so every stroke re-rolls
  the test at every vertex on the column. Measured values ran from 8e-9 to
  3e-6 around the 1e-6 cutoff. The worst real bend in any state was 2e-9°.
  Every other vertex is held to Kawasaki's alternating sum under 1e-6°, which
  for two creases is twice the bend, so that bend is 250 times under the bar.

A kernel replay of the reporter's strokes on their file reproduced the video's
error counts and exact flagged rows for six strokes in a row. The same file
moved exactly so the column sits at the origin (old rounding kept, new
rounding no longer added) gave no new flags.

## Approach

Extend the existing `CamvAngleArithmetic::Refined` divergence
(`orientation-invariant-flat-foldability.md`) to the two-crease branch.

Under `Refined`, a two-crease pair also counts as straight when its creases
leave the vertex in opposite directions within the same Kawasaki bar every
other vertex is held to: `|360 - 2·sector| < Epsilon::FLAT`, the reduction's
own final test with nothing left to collapse. Bearings come from the fan the
check already built (`refined_bearing`, `atan2`), so the test does not depend
on crease length or position.

It is an **or** with upstream's test, not a replacement:

- A pair upstream calls straight stays straight. Upstream accepts some short
  pairs bent by more than the bar (`len1 * len2` under about 115 square units);
  replacing the test would newly flag those. Real files should gain no ring
  from this fix, so that stays as it is.
- So the change can only turn an upstream "bent" into "straight". A straight
  same-colour pair goes from an `Angles` ring to clean. A straight M/V pair goes
  from `Angles` to `Maekawa`, which is what upstream reports for the same pair
  near the origin. Nothing goes from clean to flagged.
- A crease of no length has no direction; upstream's verdict (`Angles`) stands.

`OrieditaExact` keeps upstream's test alone, so the three Oriedita oracle tests
are untouched.

## Affected Areas

- `crates/oristudio-cp/src/checks.rs`: one helper deciding two-crease
  straightness under the chosen arithmetic. It is called from both
  `find_flat_foldability_violation_inside` (Check4, CheckCamv) and
  `extended_fushimi_decide_inside` (Check3).
- `crates/oristudio-cp/tests/check_diagnostics.rs`: regression tests.
- `PORTING.md`: the divergence, beside the existing `Refined` entry.

Reaches, through the default arithmetic: Edit's CheckCamv (`dispatched_camv`),
Fold's Collapse markers (`oristudio_fold::kernel`), and the compiler's verify
and exact-solve counts (`check_camv_task`, `check3`).

## Checklist

- [x] Root cause measured on the reporter's file (kernel replay matches the
      video).
- [x] Baseline sweep with the unchanged code: CheckCamv entries and Check3
      markers per file over the 484 benchmark designs (designer and detected),
      the repo fixtures and local design files, as saved and moved far from the
      origin.
- [x] Helper plus both call sites, `Refined` only.
- [x] Tests: the reporter's pair is clean far from the origin; straight pairs
      are clean at any length and position; a real bend is still flagged
      everywhere; an M/V straight pair reports `Maekawa`; a pair upstream
      accepts stays accepted; a crease of no length still reports `Angles`;
      Check3 agrees; `OrieditaExact` unchanged.
- [x] Sweep again; every difference is a ring removed at a two-crease vertex or
      relabelled `Angles` to `Maekawa`, and none is added.
- [x] `PORTING.md` entry.
- [x] `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
      `cargo test --workspace`, and the Oriedita oracle tests CI runs, with
      the oracle rebuilt from this checkout and `ORACLE_REQUIRED` set.
- [x] In the app (CP wasm rebuilt): the reported file shows 54 errors, none on
      the column.

## Results

Sweep over 1,306 readable crease patterns: 484 real designs and the 482 CP
detection results for them, 107 repo fixtures and 233 local test files. Each
was checked as saved and moved by (83,550, 19,050), before and after the
change.

- No CheckCamv entry and no Check3 marker was added anywhere.
- As saved, one vertex changed: the reported one, in the reporter's file and in
  a `.ori` copy of the same pattern. Its ring is gone.
- Moved out, 90 rings were removed and one straight mountain-valley pair was
  relabelled from `Angles` to `Maekawa` (colour `Equal` both times), all at
  vertices with exactly two creases. The most bent of them was 6.0e-9° off
  straight, about 80 times under the bar.
- Files whose CheckCamv result changed when moved: 20 before, 2 after. The two
  left are the same before and after: a 3D closure result, and a crease about
  2e-5 long whose own direction is lost to rounding that far out.

Each test was checked against a deliberately broken build: without the change,
with the bearing test replacing upstream's, and with a weaker zero-length
guard. Each break failed the test written for it.

## Delete Extra Vertices

### Goal

The same reporter found that Delete Extra Vertices (Cmd+Shift+V) left those
split points in place. Upstream's `del_V` joins two pieces through the same
`determineLineSegmentIntersection` parallel test, at `Epsilon.UNKNOWN_1EN5`
(1e-7) for the pair and the sweep, and `UNKNOWN_1EN6` (1e-8) for Delete Vertex.
That is ten and a hundred times tighter than the check's 1e-6. In the reported
pattern, one press left 131 of its 309 straight split points, all five on the
column among them. 125 of those 131 fail upstream's test. The other 6 pass it
and are left by upstream's single walk, so a second press removes them.

### Approach

`operations::arrangement::del_v_join` runs upstream's test first. When upstream
refuses, `del_v_straight_join` asks whether taking the vertex out would move the
crease by less than the same tolerance, measured at the vertex: the two ends
meet within it (upstream's `equal_with_radius`), the meeting point lies between
the far ends, and both ends lie within it of the line between the far ends. It
measures a distance at the vertex rather than a product of lengths, and works
relative to a far end, so where the crease sits does not change the answer.

It is an **or** with upstream's test, so every pair upstream joins is joined the
same way round, and the colour rules, fold angles and the sweep's walk are
untouched. Every path that runs `del_V` goes through it: both Delete Extra
Vertices variants, both Delete Vertex variants, `del_v_pair` and the cleanup
after a detection import or region solve (`del_v_among_lines`).

### Affected Areas

- `crates/oristudio-cp/src/operations/arrangement.rs`: `del_v_join`,
  `del_v_straight_join` and `lies_on_chord`, called from `del_v_pass`,
  `del_v_at_point_impl` and `del_v_pair`.
- `crates/oristudio-cp/tests/operations.rs`: regression tests.
- `PORTING.md`: the divergence, after the auxiliary-pass entry.

### Checklist

- [x] Measured on the reporter's file: why each straight split point survives.
- [x] Baseline sweep with the unchanged code: lines, vertices and the remaining
      two-line vertices per file after `del_v_all`, as saved and moved.
- [x] `del_v_join` at the three call sites.
- [x] Tests: the reported crease joins under every removal; straight pieces
      join at any length and position; a bend that would move the crease by
      1e-6 keeps its vertex everywhere; all four ways two pieces share a point
      join the same way round, under upstream's test and under the new one;
      pieces that double back, ends 5e-7 apart, a corner and a dot keep their
      vertex; a straight chain far out joins into one crease.
- [x] Sweep again and compare.
- [x] Each condition broken in turn; each break fails a test written for it.
- [x] `PORTING.md` entry.
- [x] `cargo clippy`, `cargo test --workspace` and the Oriedita oracle tests.
- [x] In the app (CP wasm rebuilt): one Cmd+Shift+V takes the reported file
      from 2,098 lines to 1,777, and every crease through the column is one
      line again.

### Results

Same 1,306 crease patterns, as saved and moved by (83,550, 19,050):

- No vertex the old code removed stays, no pair of different colours joins,
  and every new join moves its crease by at most 1.3e-8 units, under the 1e-7
  tolerance.
- As saved, 10 files change: the reported pattern and its `.ori` copy, five
  vertices in a repo fixture (`iguana_24.osf`), one vertex in another local file,
  and aux pieces in six local files. The reported pattern keeps 3 straight split
  points instead of 131. All 3 pass upstream's test, and a second press removes
  them.
- Files whose result changed when moved: 46 before, none after, comparing the
  vertices left in each.
