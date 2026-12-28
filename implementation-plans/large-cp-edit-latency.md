# Large Crease Patterns: Fast Edits

## Goal

Editing a large crease pattern should feel like editing a small one. The
reference file is a real one, kept outside the repo: one Edit canvas
with **144,297 lines** in **104 sheets** of 1,200–1,650 lines each, and a
112-step diagram linked to them. On `main` today:

- Copying a selected sheet with the Copy tool takes **3.2–3.4 s** to land, and
  moving it with the Move tool **2.4–2.5 s**, nearly all of it in one kernel
  routine.
- The Move tool's preview answers a pointer move in 43–48 ms (p50), about 20
  frames a second.
- Every pointer move with a drawing tool spends 9–11 ms finding the snap
  target, more than a whole frame on a 120 Hz display.
- Every edit, undo, redo or paste blocks the main thread for 110–210 ms after
  the kernel answers.
- Every edit keeps 7.6 MiB of undo history.

Targets, same machine, web build:

| | today | target |
| --- | ---: | ---: |
| Copy or move a sheet, second click to drawn | 2.4–3.4 s | < 100 ms |
| Move preview, work per pointer move | ~40 ms | < 2 ms, so one frame |
| Snapping, per pointer move | 9–11 ms | < 0.5 ms |
| Draw a line, undo, redo, paste | 135–250 ms | < 50 ms (Phase 3), < 16 ms (Phase 4) |
| Undo history per edit | 7.6 MiB | the size of the edit |

The same on `bodo_large.osf` (489k lines) and on desktop (WebKit). What is
drawn, picked, snapped and stored stays bit-identical: each phase proves it
against today's code before it lands.

This continues `large-document-open-and-select.md`, which made open and
selection fast. Its unfinished 3.3 (consumers on the geometry accessor, draft
PR #474) is Phase 3 here.

## What was measured

`main` at `e3be7cd85`, production build with readable names
(`PROFILE=1 vite build`), headless Chromium 148 with hardware WebGL (Metal) on
an M1 Max, the real drop path and real pointer events, the saved camera
zoomed out three steps so several sheets are in view. A run selects one sheet
(1,340 lines) with Box Select, then: the Copy tool's two clicks (to empty
space above the sheets) and undo, the Move tool's two clicks and undo, Cmd+C
Cmd+V and undo, then the Line tool across a sheet, undo, and in empty space.
Each time runs from the click or key until the canvas readout's line or
selection count changes. Pointer-move times are the round trip from a mouse
move until the page answers, so they include the wait for the next frame
(16.7 ms here). Two runs, untraced, with the machine under load (load average
9–19 from other work), so treat ±10% as noise:

| | run 1 | run 2 | longest main-thread task |
| --- | ---: | ---: | ---: |
| Box-select a sheet | 134 ms | 109 ms | 64 ms |
| **Copy a sheet** (second click to drawn) | **3,224 ms** | **3,447 ms** | 144–152 ms |
| Undo the copy | 248 ms | 231 ms | 198–209 ms |
| **Move a sheet** | **2,370 ms** | **2,456 ms** | 120–126 ms |
| Undo the move | 190 ms | 150 ms | 121–124 ms |
| Paste a sheet (Cmd+C, Cmd+V) | 154 ms | 161 ms | 127–133 ms |
| Undo the paste | 142 ms | 154 ms | 116–125 ms |
| Draw a line across a sheet | 166 ms | 179 ms | 113–115 ms |
| Undo it | 148 ms | 135 ms | 114–118 ms |
| Draw a line in empty space | 141 ms | 152 ms | 113–121 ms |
| Copy preview, per pointer move (p50 / p95) | 17 / 21 ms | 17 / 24 ms | |
| **Move preview, per pointer move** (p50 / p95) | **43 / 66 ms** | **48 / 59 ms** | |
| Line tool hover, per pointer move (p50 / p95) | 17 / 18 ms | 17 / 18 ms | |

Open takes 1.3 s. Over these ten edits the JS heap grew from 105 to 265 MiB
and array buffers from 23 to 91 MiB. Separately, 40 lines drawn back to back
grew array buffers by 7.6 MiB per line (115 → 343 MiB from 10 to 40), heap
flat.

Attribution comes from traced runs (V8 sampling profiler; for the worker, a
kernel wasm built with `--profiling --no-opt` so its frames have names, with
byte-identical JS glue swapped into the same build), from the kernel run
natively on the same document, and from main's own modules bundled and timed
in Node and in a Chromium page. The 17 ms floor on the hover and Copy rows is
the frame wait: the work inside it is measured separately below. Kernel times
are `execute_command` run natively on the parsed document (release build,
three repetitions, ranges shown); with other builds running, single runs
varied up to 1.6×.

## Where the time goes

### 1. Copy and Move: one kernel routine, every new line against every line

Both commands end in `append_and_split` (`operations/transform.rs:958`), which
appends the moved or copied lines and calls `divide_line_segment_with_new_lines`
(`operations/arrangement.rs:201`). For every new line, and for every piece a
division splits off one, that routine visits every line in the document and
calls `divide_intersections_fast` on the pair: (k + p) × N pair calls at about
9 ns each, for k new lines, p pieces and N the whole document, however far
away the other sheets are. Copying the largest sheet (1,652 lines) is 238M
calls. Run natively on this document, the divide is 2,162 of the 2,162.5 ms
that `execute_command` takes; in a browser trace of a copy, with a kernel built
with names, it is 99% of the worker's 3.2 s.

Three things make it slow:

- **No spatial index.** Oriedita's `FoldLineSet.divideLineSegmentWithNewLines`
  builds a `QuadTree` over the lines (`DivideAdapter`), asks it only for lines
  whose bounding box meets the new line's (`LineSegmentCollector`), and adds
  each piece a division creates (`qt.addIndex`). The port dropped the tree.
- **A copy before the cheap test.** `divide_intersections_fast` clones both
  segments (`arrangement.rs:398`) before the bounding-box test that rejects
  almost every pair. The same loop with the test done first takes 781 ms
  instead of 2,162 ms, with the same result.
- **Deleting one line at a time.** The lines a division swallows (a new line
  lying on an existing one) are removed with one `Vec::remove` each
  (`arrangement.rs:267`), and each removal shifts every line after it: up to
  190 ms for a sheet early in the line list, against 0.3 ms for one pass.

Move costs the same as Copy to the same destination; it only deletes the
originals first (0.1–0.2 ms). Copy is slower when it lands on its own source,
because the lines it keeps cut the copy into ~2,300 more pieces: copying a
sheet onto itself, offset by (13, 7), takes 6.4–6.7 s natively.

The same routine runs after every drawn line (15–47 ms natively for a line
across a sheet here, 0.29–0.72 s for one across all 104), Import Add, vertex
drags, and on every pointer move of two tools' hover previews (the third step
of making a vertex flat-foldable, and the square bisector's destination), which
clone the document and commit to the clone: an estimated 3–47 ms per move
here.

### 2. The Move preview rebuilds the whole canvas on every pointer move

Between Move's two clicks, `updateTransformPreview`
(`CreasePatternWebglCanvas.tsx:2664`) calls `buildStrokes(move)` and
`buildPoints(move)` on every pointer sample. Each rebuilds the instance
buffers for all 144k lines and all 83k vertices with the selection
transformed, and uploads them. Per sample, measured on main's own functions:
the stroke rebuild 9.5 ms, the vertex rebuild 13.6 ms (a string key per
vertex), the snap 9 ms (3), the fold-angle layer's loop 1.3 ms, uploads
0.6 ms — ~34 ms of JS and ~12 MB of garbage — then ~3 ms of GPU for the draw,
which is issued on every event rather than once per frame. Copy's preview is a
ghost of the selection alone (`createSelectionGhost`), so its only per-sample
cost is the snap.

The rebuild produces the same instances as before for every line that is not
selected: only 1,340 of the 144,297 strokes (and 968 of the 83,169 vertices)
change.

### 3. Snapping scans every line end on every pointer move

`nearestOrieditaDrawPointTarget` and `nearestCpSnapTarget`
(`lib/creasePatternViewport.ts:867`, `:915`) walk every line's two endpoints
for each pointer sample, and for each one build a target object and a label
string (`line ${index + 1} start`) before the distance test rejects it:
9–11 ms per sample here (main's function, in Node and in Chromium). Snap to
lines does the same with a projection per line. Every drawing tool pays this
on hover and while dragging, and the Copy and Move previews pay it on top of
their own cost. On a 120 Hz display that alone is more than a frame
(8.3 ms).

### 4. Every commit rebuilds everything keyed on the document

When any edit lands — a drawn line, an undo, a redo, a paste, and the copy or
move once the kernel answers — the main thread runs one 110–210 ms task.
Nothing in it is large; it is a dozen passes over all 144k lines, each keyed
on the document's identity, so each runs again for a one-line edit. Measured
(production trace, and Node on main's own modules):

| Pass | ms per edit |
| --- | ---: |
| Edit canvas memos: line hit index, vertex hit index, stroke scene, content and sizing bounds | 61–74 |
| Vertex dots (`vertexPointsFromTransport`, 83,169 dots from 288k endpoints) | 18–23 |
| Selection toolbar's crease fingerprint, even with nothing selected | 19–24 |
| Decoding the whole snapshot into objects (38.5 MiB of them, garbage at the next edit) | 10–18 |
| Workspace capabilities, evaluated five times (mostly i18next) | 6–11 |
| Key for 3D figures, of which this file has none | 2–4 |

Then ~11 MiB of stroke and point buffers are uploaded again, and the garbage
costs a further 40–60 ms of collection in Node (not measured in the browser).
In the worker, every edit is followed by a full CAMV recheck (23–26 ms, 120 ms
later), and while a selection is kept, a full sheet-index rebuild (13 ms).

None of this is the Diagram: its panels are unmounted while Edit is active,
and nothing in `diagram/` shows in any profile. (Returning to it after an
edit re-checks all 112 steps' links, ~0.3 s of background slices, because its
caches key on the whole document.)

### 5. Each undo entry is a whole copy of the geometry

Since #473 an edit's undo entry holds the compact geometry the store already
keeps — for this file 7.6 MiB of typed arrays (endpoints, attributes, custom
colours, fold magnitudes for 144k lines). Measured: 115, 191, 267 and 343 MiB
of array buffers after 10, 20, 30 and 40 drawn lines, heap flat. At the
100-entry cap that is ~760 MiB here and 2.7 GB on `bodo_large.osf`, for edits
that each changed a handful of lines. The previous plan stopped here on
purpose ("smaller entries would have to share unchanged geometry").

## Approach

Four phases, in the order they pay off. Phase 1 alone should take copy and
move from seconds to about 150 ms (estimate); Phase 2 makes every pointer move
cheap; Phases 3 and 4 shrink what is left of each commit. Each phase is one or
more PRs that stand alone.

### Phase 0 — measure edits in the harness

`scripts/large-osf-perf.mjs` times open, selection, toolbar verbs and drawn
lines. Add what this plan is judged on: `--transform copy|move` (the two-click
tools on the sheet selected last, timed to the line count or selection
changing), `--paste`, and pointer-move statistics (p50/p95 per move) for the
Line tool's hover and for the Move and Copy previews. Every later PR records
before and after on the reference file and `bodo_large.osf`, both kept outside
the repo.

As shipped with Phase 2: `--pointer line-hover|move|copy` times 60 moves
each (the round trip, and the canvas's own handler between a capturing and a
bubbling listener), `--transform move|copy` and `--paste` time the commit and
its undo, and `--trace` covers the undo too. One trap, found by profiling: the
pointer phases run first, and on main they rebuild the whole canvas 60 times,
which warms up the code a commit runs. Against a build that no longer does,
main's first commit then looks ~20 ms faster than it is, so commits are
compared in runs without `--pointer`.

### Phase 1 — the kernel divides against a spatial index

`divide_line_segment_with_new_lines` visits only the lines whose box can meet
the new line's, in the ascending order it visits them today. A pair it skips is
one `divide_intersections_fast` would have rejected at its first test, which
changes nothing, so it makes the same calls in the same order, and the lines,
their order and every flag come out the same by construction. A differential
test proves it rather than trusting the argument.

- **1.1 Candidate index.** Per call, a uniform grid over R, the union of the
  new lines' boxes widened by 2 units, holding the lines that can still be
  divided (flag 1) and meet R. Each goes in under exactly the box the pair
  test rejects on, which is integer (`determine_min_x` floors,
  `determine_max_x` ceils), so two lines that share no cell are a pair the test
  would reject. A new line's candidates are fixed when its scan starts, in
  ascending order, as today and as in Oriedita. A piece a division creates is
  registered as it is made (Oriedita's `qt.addIndex`); a line a division
  changes is re-registered under the union of its old and new boxes; a new
  line whose own box grows (a coordinate drifting across an integer rounds up:
  193 times in one edit here) is queried again. A new line whose box leaves R,
  or whose search would return more than an eighth of the lines it stands in
  for, takes today's loop. So does a grid that would hold more than 32 cell
  entries per line (long unsplit lines, such as a field of parallel diagonals,
  fill every cell they cross), so its size stays bounded. And building the grid
  costs about what today's loop spends visiting eight lines, for each line the
  grid holds: when the new lines' own scans would cost less (two lines at
  opposite corners of the reference file: ~5 ms to index the whole pattern,
  under 1 ms to scan it twice), the division starts with today's loop and builds
  the grid only once its scans have cost as much.

  Spiked outside the repo and measured natively. In 28 of 28 scenarios on the
  reference file the whole `CreasePatternModel` (every field of every line,
  coordinates compared bit for bit) equals what `execute_command` produces
  today, and in 112 of 112 runs of two variants:

  | Largest sheet (1,652 lines), native | today | spike |
  | --- | ---: | ---: |
  | Copy or move to empty space | 2.2–2.3 s | 0.75–1.0 ms |
  | Move in place, by (13, 7) | 2.7–2.8 s | ~1 ms |
  | Copy or move onto the neighbouring sheet | 2.5–3.6 s | 2.2–4.3 ms |
  | Copy onto itself, by (13, 7) | 6.4–6.7 s | ~5 ms |
  | Import Add of the sheet | 2.2–2.4 s | 0.75 ms |
  | A line drawn across the sheet | 46 ms | 0.4–1.2 ms |
  | A horizontal line across all 104 sheets | 0.70 s | 2.5 ms |
  | A diagonal across all 104 sheets | 0.29 s | 0.43 s, so today's loop |

  As shipped, natively against main's kernel (medians): a sheet copy to empty
  space 2.0 s → 0.67 ms on the reference file and 15.8 s → 3.0 ms on
  `bodo_large.osf`; a sheet copied onto itself 5.8 s → 3.3 ms and 43 s → 12 ms;
  two lines at opposite corners 4.3 → 2.6 ms and 21.7 → 9.3 ms; the diagonal
  276 → 100 ms and 1.69 → 0.71 s. In the browser (the reference file, production
  build), Copy of a 1,340-line selection went from 3.0 s to 150–160 ms and Move
  from 2.2 s to 127–130 ms.
- **1.2 The cheap test first.** `divide_intersections_fast` compares boxes on
  borrowed segments and clones only the pairs that pass: 9.1 → 3.3 ns per
  pair, measured. That also makes the fallback loop 2.8× faster than today's.
- **1.3 One deletion pass.** The swallowed lines go in one `retain` over the
  sorted set: the same result as removing them one at a time from the back,
  0.1–0.3 ms instead of up to 190 ms.
- **1.4 Oriedita parity, a PR of its own after 1.1–1.3.** The port skips a
  line once a division has zeroed its flag (cases 361 and 362: a new line that
  contains it collinearly takes its place). Oriedita leaves it in the tree and
  divides it against the batch's later new lines. With the Java oracle:
  existing (0,0)–(10,0) red, then (−5,0)–(15,0) red and (5,−5)–(5,5) blue
  added in one batch, Oriedita ends with 6 lines and the crossing split at
  (5, 0), the kernel with 4 and the crossing unsplit; added in the other
  order, both give 6. It did not occur in the reference file's scenarios (27
  crops small enough for the oracle, identical lines from both). The fix tests
  "was ever flag 1", exactly the set the index from 1.1 holds, and adds oracle
  fixtures for it and for batches of several new lines, which the suite does not
  have today (its divide fixtures add one line to one:
  `oriedita_operations_oracle.rs:222`). It changes stored results, so it waits
  until 1.1 is proven identical to today's kernel. A smaller difference goes in
  the same PR if a fixture shows it: Oriedita recolours the first line equal to
  j in every field (`indexOf`), the port recolours j itself; they differ only
  when a document holds exact duplicates.
- **1.5 Later, if wanted: long strokes.** For a line across most of the
  document, register lines along its path (cells within 1e-3 of the segment)
  instead of its box: 18 ms instead of 286 ms on the diagonal above, with the
  same result in every scenario. Its exactness rests on an argument (two
  segments more than ~1e-5 apart never change each other) rather than on
  construction, so it needs a property test first.

After Phase 1 the kernel's part of a sheet copy is about 0.7 ms natively: four
passes over all lines that set, read and clear selection flags, and the pass
that finds the lines in R. A copy or move now costs about what a drawn line
does, 127–160 ms in the browser (measured), and Phase 3 takes on the rest.

### Phase 2 — a pointer move touches only what moves

- **2.1 Snap index.** One uniform grid of line endpoints per document
  revision (5.3 ms to build here), cells holding endpoint numbers
  (`2 × line + end`) in ascending order. A query visits the cells within the
  snap reach, plus one ring for rounding at cell borders, computes the same
  `Math.hypot` distance with the same `<=` reach test, breaks ties by the
  smaller endpoint number (the one today's scan meets first), and builds the
  label only for the winner; points, circles, paper corners and the grid
  point are merged after it in today's order with the same strict `<`. A
  segment grid does the same for snap to lines. Prototyped: 0.004 ms per
  query, the same target as today's scan in 1,000 of 1,000 queries.

  As shipped (`lib/cpSnapIndex.ts`): the grid is built once per
  `line_segments` array, 2.5 ms on the reference file and 9.3 ms on
  `bodo_large.osf` (Node), and a query costs 0.009 and 0.015 ms against 15.6 and
  50.3 ms for today's scan, with the same answer in 12,000 of 12,000 queries on
  each file. Hovering the Line tool on the reference file, the canvas's handler
  went from 9.4 to 0.57 ms (p50), so a move fits one frame at 120 Hz (round trip
  16.7 → 8.4 ms).
- **2.2 Move preview patches its own instances.** Once per gesture, find the
  slots the selected lines occupy in the stroke buffer (the inverse of
  `cpLayeredDrawOrder`, plus their hint overlays) and the vertices that move.
  Each pointer move writes only those slots, with today's expression
  (`m[0] * x + m[1] * y + m[4]` in f64, stored into the same `Float32Array`,
  so the rounding is identical), and uploads the dirty runs with
  `subdata` (four stroke runs and one vertex run for a sheet). Cancel writes
  the saved values back; a commit rebuilds as today. Prototyped: 0.004–0.013 ms
  per move. Move Vertex drags and the Eraser's target highlight take the same
  path.

  As shipped (`cpMovePreview.ts`, `cpPickHighlight.ts`): the stroke builder
  records the moving slots and overlays as it builds, the first move of a
  gesture builds whole, and later moves rewrite those slots with the builder's
  own expression and upload only those runs. Cancel re-uploads the resting
  scene instead of rebuilding it. The tests compare patched buffers with
  fresh builds byte for byte, and in the browser a preview reached by a path
  of moves is pixel-identical to the same preview built in one jump (Move,
  Move Vertex, the Eraser highlight, on the reference file), and to main's but
  for one pixel under the translucent toolbar, which differs between main's own
  two shots as well. Move preview on the reference file: handler 34.5 → 0.68 ms
  p50 and 64.6 → 1.18 ms p95 (medians of three runs), one frame per move (round
  trip 41.8 → 8.3 ms); on `bodo_large.osf` 118 → 0.57 ms p50 and 216 → 0.81 ms
  p95, where main spent 7.8 s of the 60 moves in long tasks.
- **2.3 One draw per frame.** Pointer handlers mark the canvas dirty and a
  `requestAnimationFrame` draws once, instead of drawing on every event (each
  draw is ~3 ms of GPU here, and a pointer can report several times a frame).

  Measured, not done. Every pointer event draws exactly once, and WebKit (the
  desktop app and Safari) hands the page at most one pointer move per frame:
  measured with input 1, 4 and 8 ms apart, one event and one draw per frame
  every time. Chrome aligns real mouse moves to frames too; only input sent
  through DevTools arrived several to a frame, which is why the harness could
  not settle it for Chrome. Revisit if a trace from real hardware shows more
  than one draw in a frame.
- **2.4 Nothing else on the pointer path re-renders the panel.** The snap kind
  is reported only while a Measure tool, its only reader, is armed; CSS colours
  are resolved once per theme, not by `getComputedStyle` on every event; the
  fold-angle layer keeps the creases that carry a badge per document instead
  of filtering all lines on every sample.

  As shipped: the snap kind and the fold-angle creases. The CSS colours were
  left: two reads cost 1 µs an event, 5 µs with a style change pending, next
  to a handler of ~0.6 ms, and a cache keyed on the theme would be one more
  thing that can show a stale colour.
- **2.5 Dragging a selection snaps against an index.** A drag that starts on
  a selected crease while no canvas tool is armed moves the selection, and
  snaps each of its 2k + 4 anchor points against every other line on every
  pointer move: ~16 ms per anchor, so ~45 s per pointer move for one sheet
  (measured per anchor in Node, extrapolated). The canvas normally rests with
  Box Select armed, which never takes this path; by reading the code the
  select-then-apply commands, which take no canvas input, do. Not reproduced in
  the browser, so confirm the route first. The fix: build the endpoint and
  segment grids over the unselected lines once per drag, drop duplicate
  anchors (a later identical one can never win under strict `<`), and query
  per anchor.

  As shipped (`nearestCpSnapTargetOfAnchors`): for a 1,400-line selection on
  the reference file, main's loop took 44 s for one move and the index 1.2–2.0
  ms (Node; a drag's first move also builds the index, 48 ms), with the same
  answer on the move run both ways in full. The route is still not reachable
  from the UI: the panel re-arms Box Select whenever the tool goes idle, in Box
  Select a press on a selected crease draws a box, and the select-then-apply
  commands are not on the rail. So it is untimed in the browser.

After Phase 2 a pointer move on the reference file costs the canvas 0.5–0.7 ms
(p50, production build) and every one fits a 120 Hz frame; on `bodo_large.osf`
0.4–0.6 ms, where main took 30 ms to hover and 118 ms to preview a move. Commits
are unchanged, as planned: profiled on their own on the reference file (six
copies of a sheet and their undos), main-thread time per copy went from 155 to
135 ms (no snap scan on the press, no fold-angle filter on the render) and per
undo from 145 to 146 ms. Timed in runs without pointer moves, commits and undos
land within run-to-run noise of main's, except a session's first commit, 7–10 ms
slower on the branch in every comparison and not yet explained.

### Phase 3 — a commit rebuilds only what it must

After Phase 1, every edit, undo, redo and paste still pays the 110–210 ms
main-thread task of cause 4. Draft PR #474 was written for most of it: in
Node, on this file, two separate benchmarks of its code put that task's JS at
~38–73 ms, against ~120–155 ms on main.

- **3.1 Re-cut #474 onto main, in three PRs.** Not a rebase: main is 3,057
  commits ahead, the merge conflicts in 9 files, three new readers of the
  canvas's `lineSegments` would not compile, and two new hot readers
  (`useVertexSolve`, the toolbar's fold route) would silently bring the full
  decode back on every edit.
  - *Gates first* (small; the passes they skip measured 25–35 ms per edit):
    the toolbar looks up the sheet index only when lines are selected; the fingerprint hashes the transport
    (2.0 ms against 12.2 ms, the same value); the 3D aux key is computed only
    for a figure that needs it; the fold-angle layer keeps its creases per
    document.
  - *Lazy snapshot*, with every reader main added since ported to the
    geometry accessors, and a dev-only decode counter in the harness so the
    next hot reader shows up as a number.
  - *Packed indexes*: the hit index (with main's `accept` predicate), vertex
    dots by open addressing, bounds from the typed arrays.
- **3.2 Work that waits for its first use.** The line hit index is built at
  the first pick after an edit, not on every commit (Line, Move and Copy never
  query it). The vertex dots and the content and sizing bounds come from the
  worker with the transport, in the same order and values.
- **3.3 One capabilities evaluation per state.** Shared by the toolbar, menu
  bar and Send to Edit hooks instead of five; the native-menu evaluation is
  skipped on the web.
- **3.4 Uploads and re-renders.** `setData` stops allocating three zero
  arrays per upload (1.65 MiB per edit) and reuses them; a CAMV result equal to
  the one shown (clean to clean) is not set, so it does not re-render the panel
  and redraw the canvas a second time.
- **3.5 The worker's per-edit passes.** With a selection kept, every edit
  rebuilds the whole sheet index (13 ms); defer it until the toolbar's sheet
  actions need it. The passive CAMV recheck (23–26 ms after every edit) stays
  as is: it runs after the commit, and an incremental check has to return
  exactly Oriedita's list, which is its own piece of work.

### Phase 4 — edits travel as deltas

Phases 1–3 leave every commit with a few passes over the whole document:
the worker encodes all of it, the main thread rebuilds the stroke buffer from
all of it, and the undo entry keeps all of it. Phase 4 makes an edit cost the
size of the edit.

- **4.1 The kernel answers with what changed.** Rather than instrument the
  ~130 places that write `line_segments`, diff the line list before and after
  a command in Rust. The edits that matter here keep the surviving lines in
  their order (a division rewrites some in place, deletions compact, new lines
  go at the end), so one forward pass matching old against new yields a short
  edit script: runs kept, lines rewritten in place, runs deleted, lines
  appended. A command that reorders lines still gets an exact script, only a
  longer one (at worst, the whole list). Applying the script to the old list
  must give the new one exactly; a debug assertion and a property test hold it
  to that. One clone and one compare pass should cost a few milliseconds here
  (not measured).
- **4.2 Delta transport.** The worker sends the script instead of the whole
  compact geometry; the store applies it to its typed arrays (`copyWithin`
  for deletions, writes for the rest) and gets the same arrays the full encode
  would have produced, which a test checks on every fixture edit.
- **4.3 Delta undo.** An edit's undo entry holds the inverse script: the
  lines it rewrote and deleted, with their positions, and how many it
  appended. Undo and redo send a script to the kernel instead of the whole
  geometry. A copy of one sheet keeps ~100 KB instead of 7.6 MiB (estimate).
- **4.4 Consumers that update in place.** The stroke and point buffers, the
  hit index and the vertex dots apply the script instead of rebuilding: the
  slot map from 2.2 says where each line lives, deletions shift slots in
  runs, appended lines take new slots in their draw layer.

Phase 4 needs its own design note before it starts: the script format, how
the store's revision counting (`isCurrentOristudioCpDocumentState`) treats a
delta, and the fallback to the whole geometry for anything the script cannot
say (a document replaced outright, an import, a restore from a file).

## Affected Areas

Web paths are under `apps/web/src/`.

- `scripts/large-osf-perf.mjs` — Phase 0
- `crates/oristudio-cp/src/operations/arrangement.rs` (the divide and its
  pair test), `operations/new_line_division.rs` beside it (the grid) with the
  differential tests in `new_line_division/tests.rs`, and
  `crates/oristudio-cp/tests/oriedita_operations_oracle.rs` for 1.4 — Phase 1
- `lib/creasePatternViewport.ts` (the snap scans), a snap index beside the
  canvas's picking code (`cp-workspace/picking/`),
  `components/panels/CreasePatternPanel.tsx` (`resolveEditableDrawModelPoint`,
  `resolveEditableMoveSnap`, the snap-kind state) — 2.1, 2.4, 2.5
- `cp-workspace/CreasePatternWebglCanvas.tsx` (`updateTransformPreview`, the
  selection drag, Move Vertex, the Eraser highlight, `renderNow`),
  `cp-workspace/renderer/programs/strokeProgram.ts` and the point program
  (`subdata`), `cp-workspace/adapters/cpGeometryToScene.ts`,
  `cp-workspace/adapters/cpPointsToScene.ts`,
  `cp-workspace/foldAngle/CpFoldAngleLayer.tsx`,
  `cp-workspace/renderer/cssColor.ts` — 2.2–2.4
- `store/workspaceStore/oristudioCpRuntime.ts`, `engine/oristudioCpGeometry.ts`,
  `cp-workspace/picking/lineHitIndex.ts`, `lib/creaseFingerprint.ts`,
  `cp-workspace/CpSelectionToolbar.tsx`, `cp-workspace/sheets/cpSheetIndex.ts`,
  `cp-workspace/auxLines/hiddenAuxLines.ts`,
  `cp-workspace/foldAngleSolve/useVertexSolve.ts`,
  `cp-workspace/folded/foldRoute.ts`,
  `store/workspaceStore/folded3dAuxLinesSync.ts`, `workers/oristudioCpWorker.ts`
  — Phase 3
- `crates/oristudio-cp/src/geometry_transport.rs`, `crates/oristudio-cp/src/session.rs`,
  `crates/oristudio-cp-wasm/src/lib.rs`, `apps/tauri/src-tauri/src/cp_engine.rs`,
  `store/workspaceStore/cpHistory.ts`, `store/workspaceStore/slices/projectSlice.ts`
  — Phase 4

## Verification

Every phase is held to "the same picture, the same picks, the same file":

- **Kernel (Phase 1).** Today's loop stays in the test suite as the oracle.
  A differential test runs both on every CP fixture with copies, moves,
  rotations and drawn lines, and on generated patterns built for the edge
  cases (collinear overlaps, T-junctions, shared endpoints, coordinates near
  integers so the rounded boxes drift, aux lines against creases), and
  requires identical models: every field of every line, in order. The
  Oriedita oracle suite (`tools/oriedita-oracle`) passes unchanged; this
  worktree's oracle build lacks `RecordingGraphics2D.class`, so rebuild it
  first. Locally, every sheet of the reference file and `bodo_large.osf` is
  copied and moved to four destinations and compared, as the spike did for 28
  cases.
- **Snapping (2.1, 2.5).** Today's scans stay as the oracle in a randomized
  test: fixtures, random cursor positions and tolerances, same point, kind,
  label and distance.
- **Preview (2.2).** After each simulated pointer move the patched arrays
  equal a full `buildStrokes(move)` / `buildPoints(move)` byte for byte. In the
  browser, a Move preview held at fixed pointer positions screenshots
  identically on main and the branch.
- **Commit (Phase 3).** #474's equivalence tests, re-run on the re-cut, and a
  dev-only decode counter in the harness so a hot reader of the decoded
  snapshot shows up as a number.
- **Deltas (Phase 4).** On every fixture edit, applying the script to the old
  arrays gives exactly the arrays a full encode gives; undo and redo round
  trips restore byte-identical geometry.
- **Desktop.** The harness's edit steps run in WebKit too, and on the desktop
  build (which runs the kernel natively, with the same divide).

## Also found, not in this plan

- **Returning to the Diagram after an edit** re-checks all 112 steps' links
  (~0.3 s of background slices), because the region caches key on the whole
  document's line content. Keying them per sheet would re-check only the
  edited sheet's steps.
- **Dev builds measure worse.** StrictMode runs every memo twice, and the
  store's `devtools` middleware, which has no `enabled` option, would serialize
  the whole store (undo geometries included) on every set in a browser with the
  Redux DevTools extension (none is installed on this Mac). Judge timings on a
  production build.
- **Paste does not divide.** Oriedita's paste (`setSaveForPaste`,
  `CreasePattern_Worker_Impl.java:254`) divides the pasted lines against the
  document, as Copy does. The port's (`insert_line_segments`,
  `transform.rs:475`) appends them unsplit, which is also why paste is fast
  today. After Phase 1 dividing costs a few milliseconds, so matching Oriedita
  has no price left; it is a parity change for its own PR.
- **Fix 1 and Fix 2 visit every pair of lines** (they skip aux lines, but
  only after copying them), so they are quadratic in the document (not run
  here). Phase 1 leaves them alone; an index like 1.1's would be the fix.
- **No busy state while a command runs.** A 3 s copy shows nothing until it
  lands. Phase 1 removes the case that prompted this, but a whole-document
  command on a large file would still be silent.

## Checklist

Phase 0
- [x] Harness: `--transform copy|move`, `--paste`, pointer-move p50/p95 for Line hover and the Move and Copy previews; before numbers on the reference file and `bodo_large.osf`

Phase 1
- [x] 1.1 Candidate index in `divide_line_segment_with_new_lines`, ascending order kept, today's loop as the fallback
- [x] 1.2 Box test before the clones in `divide_intersections_fast`
- [x] 1.3 One `retain` pass for the swallowed lines
- [x] Today's loop kept as the test oracle; randomized differential test; Oriedita oracle suite unchanged; every sheet of both large files copied and moved, identical
- [ ] 1.4 Parity PR: lines zeroed by cases 361/362 still divided; oracle fixtures for batches of new lines
- [ ] 1.5 (optional) Path registration for long strokes, behind a property test

Phase 2
- [x] 2.1 Snap index for the draw tools and the transform tools, today's scan as the test oracle
- [x] 2.2 Move preview, Move Vertex and the Eraser highlight patch their own slots
- [ ] 2.3 One draw per animation frame (measured: one draw per event, one event per frame; not needed)
- [x] 2.4 Snap kind and fold-angle creases off the per-event path (CSS colours measured at 1–5 µs an event, left)
- [x] 2.5 Selection drag snaps against an index built once per drag (the route is unreachable from the UI today)

Phase 3
- [ ] 3.1a #474 re-cut: gates (toolbar lookup, transport fingerprint, 3D aux key, fold-angle cache)
- [ ] 3.1b #474 re-cut: lazy snapshot, new readers ported, decode counter in the harness
- [ ] 3.1c #474 re-cut: packed hit index, vertex dots, bounds
- [ ] 3.2 Hit index on first pick; vertex dots and bounds from the worker
- [ ] 3.3 One capabilities evaluation per state
- [ ] 3.4 Reused zero arrays in `setData`; no-op CAMV results not set
- [ ] 3.5 Sheet index deferred until its actions are needed

Phase 4
- [ ] Design note: script format, revision counting, fallbacks
- [ ] 4.1 Kernel edit script
- [ ] 4.2 Delta transport
- [ ] 4.3 Delta undo entries
- [ ] 4.4 Buffers, hit index and vertex dots updated in place
