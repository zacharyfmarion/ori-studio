# Porting Discipline

The canonical source of truth is the vendored TreeMaker 5.0.1 C++ source in
`third_party/treemaker-5.0.1`.

This port should not substitute simpler algorithms for TreeMaker behavior. When
an algorithm has not yet been ported directly from the C++ implementation, the
Rust API must return `TreeError::UnsupportedOperation` instead of fabricating a
nearby result.

Current exact/anchored surface:

- v4 fixture parsing follows the `tmTree_IO.cpp`, `tmNode.cpp`, `tmEdge.cpp`,
  and `tmPath.cpp` stream order for model-tester fixtures.
- v5 writing follows `tmTree::Putv5Self` for the model parts currently
  represented in Rust.
- v4 export follows `tmTree::Putv4Self` for the GUI-free node/edge/path surface.
- Condition stream data is typed and feasibility formulas are direct ports of
  the corresponding `tmCondition*::CalcFeasibility()` methods and
  `tmConstraintFns`.
- `tmNLCO_alm` is ported internally in `treemaker-core`, including the ALM
  constants, BFGS inner loop, line search, bound handling, and documented C++
  quirks needed by optimizer parity.
- `tmScaleOptimizer`, `tmEdgeOptimizer`, and `tmStrainOptimizer` are ported for
  the headless all-owned-parts usage exercised by `tmModelTester`.

## Oriedita (`oristudio-cp*`)

Deliberate divergences, each additive — the ported algorithms and their outputs
are unchanged:

- **Restartable fold-solution enumeration.** `FoldingEstimateSession::restart()`
  rewinds to the first layer-ordering solution, and `folding_estimate_to_case`
  uses it to seek *backwards* by replaying the (deterministic) enumeration.
  Oriedita's enumerator is forward-only — `possible_overlapping_search` advances
  search state and nothing retains a solution once it has passed, so asking for
  an earlier case there does nothing. `fold_another` likewise wraps to the first
  solution at the end instead of dead-ending. The search itself, the solutions it
  yields and the order it yields them in are untouched; the oracle test in
  `crates/oristudio-cp/tests/oriedita_folding_oracle.rs` is the gate.
- **`FoldingEstimate.current_fold_case`.** Upstream's `discovered_fold_cases`
  doubles as "which solution is on screen", which only holds while movement is
  forward-only. Backwards navigation splits the two: the count keeps its meaning,
  the shown case gets its own field.
- **Paper shadows are a region model, not upstream's rectangles.** With
  `display_shadows` on, `FoldedFigure_Worker_Drawer` fills one gradient
  rectangle per subface-graph line, `10` object units wide, on the lower side
  of every line whose two faces the layer order relates. That shape is wrong
  in ways no rectangle can fix: nothing clips it to the paper receiving it, so
  it spills over narrower receivers, higher layers and the background; its
  ends are square whatever the receiver's boundary does there; two of them
  compound where they overlap and leave a wedge where they don't. (Upstream
  also derives the offset length from `getBegin(lineId)` — a point id used as
  an x-coordinate — which makes its bands `0.5`–`3` units wide instead of `10`
  and is the only reason the defects are hard to see there.) Ori Studio keeps
  upstream's decision of *what casts onto what* — `visible_subface_face` on
  both sides of a line, related through the hierarchy, mirrored for the rear
  pass — and replaces the drawing: `push_paper_shadow_primitives` emits one
  `LayerShadow` paint per receiving face, covering that face's subfaces and
  carrying the outline of every face that casts onto it, and the renderers
  shade it by the distance to the nearest outline segment
  (`apps/web/src/cp-workspace/folded/foldedShadowProfile.ts`). Each outline
  segment also carries how many sheets tall its ledge is — the layers in the
  casting cell beyond those across the line — and a taller ledge casts further
  and a little darker, which upstream's constant band cannot express. The base
  reach (`10`) and edge darkness (`50/255`) are upstream's constants. There is
  no parity surface for this pass: the render oracle diffs the paper passes
  with shadows off, and `parse_oriedita_render_primitives` still reads
  upstream's gradient paints so the oracle's own output stays parseable.
- **A read-only paper scene beside the drawer.** `folded_figure_paper_scene`
  (`FoldedPaperScene` in `folding.rs`, `CpSession::folded_figure_paper_scene`,
  wasm and native commands of the same name) answers what the `Paper5` drawer
  never emits: every subface's full face stack, every face's folded outline
  with the crease each edge came from, and the sheet's extent — so an export
  can draw whole faces and keep buried layers (D4/D6 in
  `implementation-plans/unified-paper-style-and-export.md`). It is additive:
  it reads the same `FoldedRenderInputs` and the same `HierarchyTable` through
  the same `OrieditaRenderCamera` for the model's state, calls the drawer's own
  `subface_top_stack` / `visible_subface_face` parity, and changes nothing in
  `push_paper_render_pass_primitives` or anything under it. The one shared
  edit is `paper_hierarchy_table`, a mechanical extraction of the ordering
  lookup `render_snapshot_impl` already did, with the same control flow.
  `every_subface_stack_starts_with_the_face_the_drawer_paints` (in-crate) and
  `paper_scene_subfaces_are_the_drawers_fills_with_their_visible_face_on_top`
  (`tests/folding.rs`) hold each subface's top face and polygon to the drawer's
  on both sides of the figure; the render oracle is untouched. `aux_lines`
  carries the document's `Cyan3` lines through the fold, which Oriedita never
  does: the fold takes only folding-colour creases
  (`LineColor::is_folding_line`, Oriedita's `getForSelectFolding`), so the
  wireframe has no folded position for one. `CpSession` captures the
  document's `Cyan3` lines with the fold (`FlatFoldedFigure::aux_segments`,
  the whole document's whatever the selection, since a selection names
  foldable creases and the clip below keeps only what lies on a folded face),
  and `paper_scene_aux_lines` clips each to every face of the unfolded sheet
  (`Polygon::clip_segment`, Ori Studio native: split at every proper edge
  crossing, keep a piece whose midpoint is `Inside`, so a run along a crease
  or a paper edge and any piece under `Epsilon::POINT` are dropped) and places
  each piece by `FoldGraph::fold_point` — the reflection chain
  `fold_movement` walks for the face's own vertices, exact for a rigid flat
  fold — then through the pass's camera. `FoldGraph::folded_points` and its
  averaging are unchanged; `fold_movement` now delegates to `fold_point`.
  `aux_lines_are_split_at_the_fold_and_carried_by_their_face` (in-crate) and
  `paper_scene_aux_lines_lie_inside_their_faces_one_piece_per_face_crossed`
  (`tests/folding.rs`, every paper-scene fixture) hold each piece inside its
  face's folded outline with one piece per face the line crosses. The session accessor declines
  where the drawer would have searched: it answers `None` unless the session
  holds a solved ordering (`FoldOutcome::Solved`), whatever the display style.
  A fold the kernel rewound to `Transparent3` — no solutions, or a
  contradiction concluded the way Oriedita concludes it — has no `Paper5`
  picture, and repeating its search on read would re-run exhausted work or
  re-raise the contradiction for a figure the snapshot draws fine
  (`session_paper_scene_declines_a_fold_with_no_layer_ordering`). Only the
  from-segments path, which has no session to ask, still searches.

- **Kernel-side snapping states its candidates.** `SnapCandidates` (grid state
  plus a vertices flag) is threaded into
  `snap_to_close_point_in_active_angle_system`, the port of
  `CreasePattern_Worker.getClosestPoint`. Upstream reads the grid state straight
  off the UI and always searches vertices, because grid visibility is its only
  snapping control; Ori Studio has a Snapping toggle, so the frontend states the
  effective policy in the command payload. Omitting it reproduces upstream
  exactly — every vertex, and the grid the document declares — and that is what
  headless callers and the oracle tests use. The lattice search itself
  (`GridMetadata::closest_grid_point`, ported from `Grid.closestGridPoint`) is
  faithful, quirks included: the cell's long diagonal bounds the window, and an
  empty scan answers with the origin rather than with "none".
  `closest_grid_point_matches_oriedita_oracle` and
  `angle_restricted_5_with_grid_matches_oriedita_oracle` gate both against the
  real `Grid` class.
- **Drawing also snaps to a crossing that has no vertex.** Upstream's
  `getClosestPoint` offers line ends, circle centres and grid points. That
  reaches the crossings Oriedita makes, because each edit there cuts the lines
  it makes cross (`divideLineSegmentWithNewLines`; moving, copying and pasting
  included). A document here can hold crossings nothing cut:
  `insert_line_segments` and `replace_line_segments`, behind paste, the menu's
  Flip and Rotate and a drag of the selection, place lines as they are given,
  and files saved after an earlier Delete Extra Vertices have aux lines joined
  through their crossings (see that entry below). They look like any other
  crossing, so the app's point snap offers them too (`nearestCpJunctionTarget`
  in `apps/web/src/lib/creasePatternViewport.ts`), and a crease drawn to one
  cuts both lines there. A tool that asks what is already there, instead of
  putting a point, keeps upstream's targets: one that picks a vertex or the line
  to cut, or that acts on the lines a guide runs over
  (`snapsToCreaseCrossings`). The kernel's own snapping, for angle-restricted
  drawing, already lands on such a crossing: it ends the line where the allowed
  direction meets the nearest line.
- **A disconnected fold graph is a typed refusal.** `FoldGraph::face_positions`
  returns `FoldGraphError::DisconnectedFaces { reached, unreached }` instead of
  walking off the end of a dual graph that has more than one component.
  `WireFrame_Worker.getFacePositions()` has no exit for this at all: its
  `while (remaining_facesTotal > 0)` loop keeps re-scanning an empty frontier
  until the thread is interrupted, so upstream's behavior here is a hang, not a
  result to be faithful to. Ori Studio already diverged by breaking out of that
  loop, and the break was worse than the hang — every unreached face kept
  `associated_line: None`, `fold_movement` reads that as "leave this point where
  it is", and the figure came back with an *unfolded* slab in it, reporting `Ok`.
  The Euler gate in `calculate_faces` hides the small cases (two disjoint squares
  score `euler == 2` and are rejected), but its `0.005 * faces.len()` tolerance
  admits a disconnected line set from ~200 faces up. The refusal reaches the
  frontend as engine code `fold_disconnected`. Nothing about the walk itself, the
  order it visits faces in, or any successful result changes; the folding oracle
  in `crates/oristudio-cp/tests/oriedita_folding_oracle.rs` is the gate.

- **The FOLD export runs Oriedita's Euler gate per connected component.**
  `FoldGraph::calculate_faces_per_component` re-runs the gate once per component
  when the whole-document pass refuses, and emits the union of the faces. Upstream's
  `FoldExporter.toFoldSave` writes faces only when `calculateFaces()` returns
  true, and that ends in the gate at `PointSet.java:428-441`, whose own comment
  reads a failure as damage: "something wrong caused by the rounding error and we
  cannot possibly expect a valid folding result". But `F - E + V == 1` counts the
  bounded faces of *one* connected arrangement — k components score k — so a
  document holding two crease patterns scores 2, and its faces never reach the
  file. Ours then cost the whole document its faces and the web inferred its own,
  through a planarizer whose vertex identity did not match the kernel's.

  Be careful not to overstate that gate, which is easy to do. Upstream does
  **not** refuse such a document, and Oriedita's canvas holds disjoint patterns
  perfectly well: `calculateFaces` returns early with `faces[]` and `numFaces`
  intact — skipping only `findLineInFaceBorder()` — and
  `WireFrame_Worker.setLineSegmentSet` (`:213`) calls it while discarding the
  boolean. The faces exist upstream; the gate is a trust signal that exactly one
  caller acts on, and that caller is the FOLD exporter. What upstream cannot do
  with several patterns is *fold* them, because `getFacePositions` walks a dual
  graph it assumes is connected (see the disconnected-fold-graph entry above).

  Each component is a single connected arrangement, which is what the gate
  assumes, so this composes around `FoldGraph::calculate_faces` rather than
  editing it — the same shape `folding3d::cells` already uses. One component
  failing refuses the whole
  document, so a present `faces_vertices` still means the arrangement was judged
  sound rather than merely that part of it was. Nothing runs for a
  single-component document, so the folding paths and every existing parity case
  see byte-identical output;
  `fold_topology_diverges_from_oriedita_only_for_disconnected_patterns` in
  `crates/oristudio-cp/tests/oriedita_io_oracle.rs` pins the divergence against
  the real `PointSet`, and asserts the vertices and edges still match exactly.

- **Self-loops take no part in the arrangement.** `FoldGraph::calculate_faces`
  skips a line whose two endpoints welded to the same graph vertex, both when
  tracing faces and when counting `E`, and `FoldGraph::point_linking` keeps it
  out of that vertex's neighbour list. `PointSet.calculateFaces` walks and counts
  every line, and `searchPointLinking` (`PointSet.java:315`) links every line,
  with no degenerate guard anywhere.

  A line becomes a self-loop exactly when it is shorter than `Epsilon::POINT` —
  a crease whose own endpoints `VertexIndex` cannot tell apart. It bounds no
  face, so tracing it fabricates a ring that walks into itself and counting it
  inflates `E`; either alone moves the Euler sum off 1. Upstream can afford that
  because its non-1 arm is a warning it hopes never fires ("something wrong
  caused by the rounding error"), and the faces survive it. Ours is a refusal
  (see the entry below), so the same input costs the document every face it has
  and the fold reports `fold_faces_unresolved`. That is how a shared crease
  pattern came back unfoldable when the editor it left had folded it: the web
  planarizer cut two creases 4.6e-5 and 1.1e-4 short of the vertex they end on,
  and the tails made the round trip as creases.

  The linking half is not optional and is not the same defect twice. `r_point`
  ranks a vertex's neighbours by the angle *to* each of them, and a self-loop
  offers the vertex itself — no direction at all, which the degenerate
  measurement scores a flat 215°. That beats every turn sharper than 215°, so a
  walk merely passing through such a vertex is diverted into a ring that leaves
  and re-enters the same point. The reported share link still refused to fold
  with only the tracing half in place, and folds with both.

  The lines stay in `self.lines`. Callers address segments by index —
  `exact_solve_input_from_fold` places by edge position, resting on
  `from_segments` emitting one line per input segment — so removing them here
  would silently misplace geometry elsewhere. Pinned by
  `a_sub_tolerance_crease_does_not_discard_every_face` and
  `a_self_loop_is_not_a_neighbour_of_its_own_vertex` in `fold_graph.rs`, and
  `sub_tolerance_creases_do_not_stop_a_fold` in `tests/folding.rs`; no fixture
  without a sub-tolerance crease changes, so the folding and FOLD-export oracles
  see identical output.

- **The folded overlay seals the junctions `divide_intersections` misses, and
  keeps its faces if the Euler gate still fails; every other arrangement clears
  them.** *(Seal: Ori Studio native. Keep: upstream parity.)*

  The overlay is built from folded coordinates, where layers that should land on
  one point disagree by rounding (1e-10 to 1.7e-7 measured on user files), and
  `divide_intersections` splits a crease where another ends on it only when that
  end lies within `Epsilon::SWEET_DISTANCE` (1e-12, upstream's own tolerance). A
  missed junction leaves the crease unsplit with a vertex on it, and the trace
  comes out a few faces off — Euler 12 and 25 on two user reports. Which
  placements miss one is rounding: the same sheet misses at one offset, or one
  starting face, and not the next. Oriedita misses the same junctions on the same
  input (its subface totals were the counts we traced, 2780 and 133).

  `FoldGraph::from_subface_segments` builds the subdivided arrangement every
  flat-fold stage after the wireframe reads (Oriedita's
  `wireFrameWorker_foldedSubdivided`). When its gate fails it:

  1. *Seals the missed junctions* — splits each segment at every vertex within
     `Epsilon::UNKNOWN_001` (the classifier's own T radius, `rhit`) of its
     interior, drops duplicate edges, and traces again, keeping the result only
     if it passes. That is the overlay upstream builds when the rounding falls
     the other way: the unlucky kabuto placement folds to Oriedita's own
     estimate at a clean placement, summary for summary. A passing arrangement
     never gets here, so nothing that folded before can change.
  2. Otherwise *keeps the faces*, as upstream does. `PointSet.calculateFaces`
     returns early with `faces[]` and `numFaces` populated, skipping only
     `findLineInFaceBorder()`, and `WireFrame_Worker.setLineSegmentSet` (`:213`)
     ignores the verdict, so `folding_estimated_03` runs on them. The border index
     stays empty, as upstream's does, and its paper drawer — like
     `should_draw_paper_edge` and `shadow_regions` — then draws every line and
     casts no shadow.

  Neither step was there before: the gate cleared every face, and the fold
  stopped at the wireframe (`Step2`, `NotAttempted`, nothing for Transparent3 or
  Paper5) on patterns Oriedita folds. Keeping the faces alone folded them but drew
  every crease through the layers, which is what upstream draws on the same input
  and not what its users see when the rounding is kind; sealing is what makes the
  paper view hide covered edges again. A 3D figure's cells are traced the same way
  and sealed the same way (`FoldGraph::from_cell_segments`), but with no upstream
  to follow, an arrangement sealing cannot fix is refused. Pinned by
  `the_folded_overlay_seals_a_missed_junction` and
  `the_folded_overlay_keeps_its_faces_when_sealing_cannot_pass_the_gate` in
  `fold_graph.rs`, `a_missed_overlay_junction_folds_and_draws_as_a_clean_overlay_does`
  in `tests/folding.rs`, and
  `a_missed_overlay_junction_folds_as_oriedita_folds_a_clean_placement`.

  *Everything else still clears.* For the FOLD exporter that is parity —
  `FoldExporter.toFoldSave` is the one upstream caller that acts on the verdict —
  and `folding3d::cells` has no upstream counterpart. The sheet's own
  arrangement is the remaining gap *(known, not a decision)*: a fold whose sheet
  fails the gate reports `fold_faces_unresolved`, where upstream would fold the
  faces it traced.

- **A FOLD folded form is refused, not flattened.** `io::fold::import_fold_document`
  returns `IoError::FoldedForm` — engine code `fold_folded_form` — for a frame
  that declares `frame_classes: ["foldedForm"]`, and for any vertex further than
  1e-9 off the paper plane. Oriedita's `FoldFileFormat` has no such refusal; it
  reads the first two components of each `vertices_coords` entry and drops the
  rest, so a folded state imports as its own shadow — a plausible-looking crease
  pattern whose creases are wherever the projection put them. Measured on the
  corpus's `MoosersTrainRigid-Gardner.fold`, all 246 spatial vertices fail
  closure after that round trip. Per AGENTS.md the operation has not been
  ported, so it errors rather than producing a nearby result. Two independent
  signals because either can be present without the other: a declared class
  (which a *flat*-folded state can carry while sitting entirely in z = 0) and
  real out-of-plane geometry (which a file can carry with no class at all). An
  explicit `z` of exactly zero still imports, because `[x, y, 0]` is how plenty
  of writers spell a flat pattern.
  **Consequence for our own files.** `apps/web/src/lib/foldedExport.ts` writes
  `frame_classes: ['foldedForm']`, so Ori Studio's folded-form FOLD export is
  refused by Ori Studio's FOLD importer, deliberately: that export is for other
  tools, not a round trip. `creasePatternImport.ts`'s frame scoring now ranks a
  `foldedForm` frame *below* an unclassified one, so a file carrying both frames
  opens its crease pattern; a file carrying only the folded form reaches the
  refusal by name. Pinned by `a_declared_folded_form_frame_is_refused_rather_than_flattened`,
  `out_of_plane_vertices_are_refused_rather_than_projected`,
  `an_explicit_zero_z_still_imports` and the two `foldedExport.test.ts` cases.

- **Bounded lengthen extensions.** `operations::transform::lengthen_crease`
  refuses an extension longer than the diagonal of the box already containing
  every crease (`MAX_LENGTHEN_EXTENSION_DIAGONALS`). Upstream has no such limit:
  `MouseHandlerLengthenCrease` decides whether a crease can reach a target purely
  from `OritaCalc.isLineSegmentParallel(s, closestLineSegment, Epsilon.UNKNOWN_1EN6)`,
  which compares the *unnormalized* cross product `a1*b2 - a2*b1` against a fixed
  absolute epsilon. That quantity is an area — it scales with both segment
  lengths — so the effective angular tolerance is `epsilon / (len1 * len2)`. For
  creases hundreds of units long it drops below the floating-point noise in the
  coordinates themselves, creases that are parallel by construction read as
  crossing, and `findIntersection` answers with a point arbitrarily far away.
  Coordinates far from the origin make it worse, because the same construction
  leaves proportionally more dust in each one. Observed in a user file at
  x ≈ 14,000: three pleat columns ~5.8e-12 rad off parallel extended to
  y ≈ -4.3e12, which put the document's bounds 8 orders of magnitude past its
  content and made the editor unusable. This bound only rejects results; it does
  not touch the parallel test, the intersection solve, or any accepted output,
  and `lengthen_crease_matches_oriedita_oracle` remains the gate.

- **Reflecting across a point is refused.** `operations::construction::mirror_selected_lines`
  adds nothing, and keeps the selection, when its axis has no length. Upstream
  does not guard it: `MouseHandlerDrawCreaseSymmetric.move_drag_select_2p` takes
  the point closest to the press with no check against `point1`, so clicking
  the first point again hands `mirrorSelections` a one-point axis, and
  `OritaCalc.findLineSymmetryPoint` over `StraightLine(t1, t1)` divides zero by
  zero — every reflected endpoint NaN. Those creases are never drawn and can
  never be picked, survive a `.cp` round trip as `NaN`, and made the precrease
  planner refuse the pattern that held them ("coordinate N is not finite",
  Sentry ORI-STUDIO-Q). The four-point transforms refuse a coincident pair the
  same way, though there because upstream's own handlers gate it. Pinned by
  `mirror_selected_lines_refuses_an_axis_with_no_length` and
  `reflect_selection_command_across_one_point_leaves_the_pattern_unchanged`;
  `draw_symmetric_matches_oriedita_oracle` still gates an axis with a length.

- **The angle-restricted tools refuse a base of one point.** Two more handlers
  take a pair of points with no check that they differ, and write NaN creases
  from the pair they get:
  - `MouseHandlerDrawCreaseAngleRestricted` (`DRAW_CREASE_ANGLE_RESTRICTED_13`):
    with the base's end picked on its start, every indicator has no length and
    the fan's one convergence point is `findIntersection` of two of them, NaN.
    `getClosestIntersection` takes it wherever the press lands, since each of
    its comparisons with NaN is false, and both creases end there.
    `draw_crease_angle_restricted_converging` refuses a base with no length.
  - `MouseHandlerDrawCreaseAngleRestricted3_2` (`DRAW_CREASE_ANGLE_RESTRICTED_3_18`):
    its first two presses each take the nearest point, so a second press on the
    first leaves every fan line without length, and a third press near them
    projects onto one (`findProjection`, 0/0) and adds a crease from NaN.
    `draw_crease_angle_restricted_3_to_point` refuses a fan line with no length.

  The oracle shows both on a one-point base (`foldline-angle-restricted-converging-*`,
  `foldline-angle-restricted3-*`). Pinned by
  `angle_restricted_converging_refuses_a_base_of_no_length`,
  `angle_restricted_3_refuses_a_fan_line_of_no_length` and
  `angle_restricted_tools_add_nothing_from_a_base_of_one_point`;
  `angle_restricted_converging_matches_oriedita_oracle` and
  `angle_restricted_3_matches_oriedita_oracle` still gate a base with a length.

- **Crease Through Layers closes a loop that is only nearly exact, and stops.**
  `MouseHandlerContinuousSymmetricDraw` (`CONTINUOUS_SYMMETRIC_DRAW_52`) follows
  a line through crease after crease by calling itself, and ends at an edge or
  within `1e-10` of its first hit. Where the creases carry rounding (a file saved
  to seven decimals is enough), a path that goes round and comes back misses that
  hit by a little more, sets off on another lap, and overflows the stack.
  `continuous_symmetric_draw` follows the path in a loop instead: it closes within
  `Epsilon::POINT` of the first hit, with the result the exact creases give, and a
  path still going after 10,000 creases is refused (`endless_reflection`) and
  draws nothing. Pinned by the `continuous_symmetric_draw_*` tests in
  `construction_operations.rs`; `continuous_symmetric_draw_matches_oriedita_oracle`
  gates a path to an edge and an exact loop.

- **The flat-foldability check is evaluated with orientation-invariant
  arithmetic.** `checks::check4` and `checks::check3` default to
  `CamvAngleArithmetic::Refined`, which differs from upstream in two evaluations
  that are identities in exact arithmetic and are not identities in `f64`.
  Upstream's are reachable as `CamvAngleArithmetic::OrieditaExact`, and that is
  what `check4_matches_oriedita_foldlineset_oracle`,
  `check_camv_task_matches_oriedita_task_oracle` and
  `check3_matches_oriedita_foldlineset_oracle` ask for, so the Java remains the
  gate on the ported behaviour.

  The larger one is the crimp reduction's `maxAngle -= 2.0 * minAngle`
  (`Check4.java:246`), which shrinks the working range by twice the *global
  minimum* sector where the geometry removes twice the *collapsed* sector. The
  tie test `|tmpAngle - minAngle| < Epsilon.FLAT` (`:230`) is what makes those
  the same number — but its window is 1e-6 **degrees**, and several sectors can
  sit inside it. On a solved crease pattern from CP detection, four sectors at
  one vertex lay within 8.2e-7 of each other, so four different pairs qualified
  and the `SortingBox` order decided which collapsed. That order starts at the
  ray with the smallest absolute bearing, so *rotating the pattern changed the
  verdict*: the same file reported 3/3/2/3/2/5 violations under the six bit-exact
  coordinate transforms, with a union of 7 sites and an intersection of **0**.
  99.68% of the surviving vertex's residual came from this substitution; 0.32%
  was real geometry. Subtracting the collapsed sector makes the final residual
  the Kawasaki alternating sum, which every legal merge preserves exactly, so the
  verdict stops depending on the path.

  The smaller one is the ray bearing. `OritaCalc.angle` (`OritaCalc.java:71-97`)
  is `Math.acos(x / L)` — the vendored tree contains no `atan` at all — and
  `acos` is ill-conditioned as its argument approaches ±1, i.e. for a
  near-horizontal ray, since `dθ/dc = -1/sin θ`. Measured over 200k rays per
  band: 9.9e-7° of error near bearing 0° against a 1e-6° bar, versus 2.8e-14° at
  45° and 90°. `Refined` uses a well-conditioned bearing local to `checks.rs`.

  Neither is sufficient alone — exact subtraction over `acos` bearings still
  flips three vertices, a better bearing alone flips four — and this is a
  strictly *sharper* check, not a laxer one: a vertex genuinely missing Kawasaki
  by 1.4e-6° is caught in six orientations of six where upstream's arithmetic
  catches it in three (`a_real_violation_is_caught_in_every_orientation`).
  `geometry::angle` itself is untouched, along with every one of its nineteen
  call sites outside these checks, and so are `Epsilon::FLAT`, the algorithm's
  control flow, and the big-little-big condition.

  `Refined` also changes one decision upstream makes without the fan: whether a
  vertex with exactly two creases is straight (`Check4.java:151-172`,
  `Check3.java:221-237`). Upstream asks
  `OritaCalc.determineLineSegmentIntersection` for a parallel pair touching end
  to end. Its parallel test (`OritaCalc.java:815`) is
  `|a1*b2 - a2*b1| < Epsilon.FLAT` on unnormalised line coefficients, which is
  `len1 * len2 * sin(bend)` against a fixed number. The collinearity test after
  it (`:819`) measures the gap between the two lines at the projection of the
  origin. So the verdict depends on the creases' lengths and position as well
  as their bend. In a reported pattern drawn about 83,000 units from the origin,
  pieces 1,750 and 350 units long failed at a bend of 1.3e-10°. Each Crease
  Through Layers stroke re-split those creases and re-rolled the rounding behind
  that number, so `Angles` rings appeared and disappeared on vertices the stroke
  never touched. Under `Refined`, a pair upstream calls bent is still straight
  when its bearings are opposite within the Kawasaki bar,
  `|360 - 2·sector| < Epsilon::FLAT` degrees. Upstream's test still runs, and
  everything it accepts stays accepted. That includes short pairs bent past the
  bar, which upstream accepts and which existing files may contain. So the
  change can only clear a marker, or relabel a straight mountain-valley pair
  from `Angles` to `Maekawa`, which is upstream's own verdict for that pair near
  the origin. Over 1,306 crease patterns (real designs, CP detection output, the
  repo's fixtures and local test files), as saved and moved by
  (83,550, 19,050), it added no marker. As saved, it changed one vertex: the
  reported one. Pinned by `the_reported_straight_crease_is_clean` and
  `a_split_crease_upstream_accepts_stays_accepted`.

- **Flip Mountain/Valley also flips a direction hint.** `CreaseToggleMv`'s
  dispatch runs the port and then
  `operations::native::direction_hint::flip_direction_hints`, so the tool
  reverses a *stated* fold direction wherever the document states one — in a
  crease's colour, or in the `fold_direction_hint` an unassigned crease carries.
  The ported half is untouched: `operations::color::toggle_mountain_valley` is
  still exactly `LineColor.changeMV`, still `Red1 <-> Blue2` and identity on
  everything else, and still gated by the `foldline-change-mv` case in
  `crates/oristudio-cp/tests/oriedita_operations_oracle.rs`. The two gates are
  disjoint (`Red1`/`Blue2` against `LineColor::None`), so the counts add and no
  line is flipped twice.

  Upstream could not have an opinion here. `MouseHandlerCreaseToggleMV` filters
  with `l.getColor() == BLUE_2 || l.getColor() == RED_1` — applied by
  `BoxSelectLinesStepNode` to the box, the click fallback *and* the hover
  highlight — and `LineColor.NONE` is declared in the Java source but never
  reached by a handler, so an unassigned crease is not a state Oriedita's C tool
  can encounter. The hint is ours (see `operations/native/direction_hint.rs`).

  Both input paths move together, because a divergence that held for the click
  and not the drag box would make one tool mean two things: the box flips every
  stated direction it encloses. A *bare* unassigned crease is skipped — it
  states no direction, and seeding one would be the tool inventing a decision;
  `CreaseSetDirectionHint` is the verb for stating one.
  `crates/oristudio-cp/tests/toggle_mv_command.rs` pins both paths.

  `CreaseAdvanceType` (`CREASE_ADVANCE_TYPE_30`) deliberately does **not** get
  the same treatment. Its cycle is Oriedita's list of line *types* — unselected
  edge, selected edge, mountain, valley — and unassigned is not one of them
  (`LineColor.isFoldingLine()` excludes it, and `CustomLineType` has no member
  for it), so inserting it would be a fabricated extension of a ported cycle
  rather than an additive divergence. An unassigned crease reaches it as the
  handler's final `else`: removed and re-added unchanged, which is upstream's
  own behaviour for every colour outside the cycle.

- **Make Auxiliary also converts an unassigned crease.**
  `MouseHandlerCreaseMakeAux` gates on `LineColor.isFoldingLine()` — `Black0 |
  Red1 | Blue2` — via `BoxSelectLinesStepNode`. Over the colours Oriedita's UI
  can produce, that predicate and *"not already an auxiliary line"* are the same
  set: every line is either a folding line or one of `Cyan3..=Grey10`. The second
  reading is the gate's purpose — it is `MouseHandlerCreaseMakeMountain`'s
  `!= RED_1` in the shape this handler needs — and the two differ on exactly
  `LineColor::None`, which upstream declares and no handler reaches. So
  `operations::color::make_aux` admits it, and an already-auxiliary line is now
  the only thing the gate turns away.

  This is the third colour gate that could not see our unassigned state, and it
  failed the way the other two did: the menu item is enabled by selection alone,
  so "Make Auxiliary" on an unassigned crease did nothing and said nothing.
  Declining an *aux* line is not the same silence — the postcondition "this line
  is auxiliary" already holds there, so zero is the honest count, which is the
  law `unassign`'s `zero_means_the_state_already_holds` pins for its own verbs.

  Parity is untouched: no upstream-reachable colour changes hands, so the
  `foldline-make-aux` case in
  `crates/oristudio-cp/tests/oriedita_operations_oracle.rs` asks the same
  questions and gets the same answers. That oracle could not have caught this in
  either direction — it reimplements the predicate over colours a Java
  `FoldLineSet` can hold, so the one colour at issue is unreachable from it.
  `crates/oristudio-cp/tests/color_operations.rs` covers the widened half.

- **Delete Extra Vertices also merges auxiliary lines.** Upstream's
  `del_V_all` and `del_V_all_cc` never touch a cyan line: `PointLineMap` skips
  `CYAN_3` (`PointLineMap.java:36`), so every cyan branch of `del_V`'s colour
  matrix is dead on that path, and an aux line left in pieces stays in pieces.
  `operations::arrangement::del_v_sweep` runs upstream's walk unchanged, then a
  second pass over what it leaves that merges collinear cyan pairs
  (`SweepPass::Auxiliary`), in both variants.

  That pass counts *every* line at a vertex, where upstream's counts none of
  the cyan ones, and it counts a line that runs through the vertex as well as
  one that ends there. So an aux vertex goes only where two collinear aux lines
  meet and nothing else does: an aux line stays split where a crease ends on it
  or crosses it. Aux and crease are never merged into each other.

  The crossing is the case that matters. `divideIntersectionsFast` cuts only the
  aux line where a crease crosses it, so the aux line's cut is the one vertex
  there. Until December 2026 the pass counted line ends alone and joined the aux
  line back up at every crossing, and a new line no longer snapped there.

  Parity is untouched for every non-cyan line: the first pass is the ported
  walk, and a document without cyan lines never reaches the second. The
  `foldline-del-v-all*` oracle cases carry no cyan, so they still apply.
  `crates/oristudio-cp/tests/operations.rs` covers the new pass. The automatic
  cleanup after a solve or import still keeps aux lines out
  (`apps/web/src/lib/cpGraphCleanup.ts`), because there they are references.

- **Delete Extra Vertices joins straight pieces wherever they are drawn.**
  Upstream joins two pieces at a vertex only when
  `OritaCalc.determineLineSegmentIntersection` calls them parallel and touching
  end to end (cases 323, 333, 343 and 353): `del_V(LineSegment, LineSegment)`
  at `Epsilon.UNKNOWN_1EN5` (`FoldLineSet.java:1388`), which `del_V_all` and
  `del_V_all_cc` use, and `del_V(Point, …)` at `UNKNOWN_1EN6` (`:1519`). That is
  the parallel test described under CheckCamv above, which depends on the
  pieces' lengths and position as well as their bend. So far from the origin,
  split points that are straight to within rounding stay. In the reported
  pattern drawn about 83,000 units out, one Delete Extra Vertices left 131 of
  its 309 straight split points.

  `operations::arrangement::del_v_join` runs upstream's test, and when it
  refuses, `del_v_straight_join` asks the same question where the crease would
  move. The two ends must meet within the same tolerance (upstream's
  `equal_with_radius`), the point where they meet must lie between the far
  ends, and both ends must lie within the tolerance of the crease that replaces
  them. Taking the vertex out then moves the crease by less than the tolerance,
  wherever it sits. Every pair upstream joins is still joined, the same way
  round. The colour rules, fold angles and the sweep's walk are unchanged. Both
  Delete Extra Vertices variants, both Delete Vertex variants and the cleanup
  after a detection import or region solve (`del_v_among_lines`) share it.

  Over the same 1,306 crease patterns, as saved and moved by (83,550, 19,050),
  no vertex upstream removes stays, no pair of different colours joins, and
  every new join moves its crease by at most 1.3e-8 units. As saved, 10 files
  change: the reported pattern and a copy of it, five vertices in a fixture,
  one in another local file, and aux pieces in six more. The reported pattern
  keeps 3 straight split points instead of 131; those pass upstream's own test
  and are left by its walk, which a second press finishes, as in Oriedita. The
  result depended on where the pattern sat in 46 files before, and in none
  after. Pinned by `delete_extra_vertices_joins_the_reported_straight_crease`
  and `a_split_crease_joins_the_same_way_round_wherever_it_is`.

### Holes in the sheet

`PointSet.calculateFaces` keeps every traced region whose signed area is
positive (`isNonDegenerated`, `PointSet.java:218`), so Oriedita's arrangement
includes a hole cut in the paper as an ordinary face. Upstream's sheet is always
a disk and nothing downstream of that ever asks, so the reading costs it nothing.

**Ori Studio diverges, in `FoldGraph::from_sheet_segments` only.** A face whose
every edge is a boundary edge *and* whose every such edge has a face on the other
side is a hole, and is dropped. The rule is Flat-Folder's
(`third_party/flat-folder/src/io.js:277`, already ported for the other flat
solver at `crates/treemaker-flatfold/src/conversion.rs:75`); the second clause is
ours, because `Black0` here is a palette colour rather than FOLD's `B`
assignment, and without it a square split by one interior border line loses both
halves. A document with no crease at all is left alone: the question "which
regions are paper" has no defensible answer on an all-`Black0` drawing, and
nothing is being folded there anyway.

Two consequences worth stating rather than discovering:

- **The FOLD exporter writes fewer faces than Oriedita would.**
  `from_model_for_export` goes through the sheet constructor, so a holed sheet's
  `faces_vertices` describes paper and omits the hole — 2 faces where upstream
  emits 3. This is deliberate: `faces_vertices` is supposed to be the paper, and
  every FOLD consumer that handles holes filters them itself. No committed
  fixture has a hole, so `oriedita_io_oracle` is unaffected; a holed fixture
  added there would need this recorded as its expected difference.
- **Derived arrangements are excluded by construction.** `folding3d::cells`
  synthesises a per-plane arrangement coloured entirely `Black0`, and the flat
  folder builds one over the folded image's subfaces. Their bounded regions are
  cells and subfaces, not paper. They keep `from_segments`; only drawn sheet
  segments go through `from_sheet_segments`, and the opt-in direction is chosen
  so a missed site keeps upstream's behaviour rather than silently losing cells.

See `research/2026-08-31-holes-in-the-folding-pipeline.md`.

### Folding search coverage

The layer-ordering search is ported whole, and this section exists to say which
parts of it, because the one piece that was missing stayed invisible for a long
time: it was recorded only in a doc comment on the function that refused, so a
crease pattern complex enough to need it simply reported "no layer order".

Ported, and oracle-gated in `crates/oristudio-cp/tests/oriedita_folding_oracle.rs`:

- `FoldedFigure_Worker.possible_overlapping_search` and
  `inconsistent_subFace_request`, with and without swapping.
- `SubFace.possible_overlapping_search`, `ChainPermutationGenerator`, and
  `PairGuide`.
- `AdditionalEstimationAlgorithm` over the Italiano transitive-closure family
  (`fold-additional-estimation-italiano-parity.md`).
- `SwappingAlgorithm` and `SubFaceSwappingAlgorithm`.
- **`CombinationGenerator`**, with `Constraint` / `TernaryConstraint` /
  `QuaternaryConstraint`, `ReductionItalianoAlgorithm`, and
  `TraceableItalianoAlgorithm`. Upstream switches to it once a SubFace's
  permutation generator passes 2000 permutations — that number is Oriedita's own
  switch point between two algorithms, not a cap on how hard a model may be.
  Until this landed the port had no accelerator and returned
  `SubFaceSearchError::CombinationGeneratorRequired` at exactly that point, so
  every crease pattern past it lost its layer ordering. See
  `implementation-plans/fold-combination-generator-parity.md`.

Not ported, and refused rather than approximated:

- **Custom top/bottom face constraints inside the SubFace search.**
  `ChainPermutationGenerator` carries `setTopIndices` / `setBottomIndices` and
  honours them, but `SubFace.setGuideMap`'s `CustomConstraint` wiring and
  `customConstraintsInconsistentDigitRequest` have no Rust counterpart, so the
  search behaves as if no custom constraint were set. Nothing in the Rust stack
  sets one yet; the constraints reach the port only as
  `FoldedFigureRenderOptions::custom_constraints`, which is render-only.

One guard is ours: `ChainPermutationGenerator::next` answers 0 when `reset` found
no first permutation, which is what relations running in a circle leave it with.
Upstream goes on from the half-placed digits and reads past their end. A flat
fold never gets there, because it closes the relations first and stops at the
contradiction. A 3D fold can: it drops a closure that contradicts itself, since
one of its own tie-breaks may be at fault, and searches the relations as given.

### Fold cancellation

Upstream can stop a running fold and, until this landed, we could not.
`HaltAction` — Escape, `hotkey.properties:95` — calls `stopTask()` on the
folding executor, and 32 `Thread.interrupted()` sites inside the fold answer it.
Our fold ran to completion no matter what, which on an hour-scale crease pattern
took the whole CP worker with it.

The **mechanism** is a faithful port and could not have been anything else: a
fold is one long synchronous call, so the only thing that can stop it is the
running code asking whether it should. Three things about it are deliberately
not faithful.

- **The signal is not consumed by reading.** `Thread.interrupted()` clears the
  flag. `FoldedFigure_Worker.java:216` calls `SubFace.setGuideMap` on the search
  thread, and `SubFace.java:389/429/439/445` merely `return` on the interrupt
  without rethrowing — so a cancel that lands inside the guide map is swallowed,
  the map is left half-built, the search carries on over corrupted guides, and
  the user's Escape is silently lost. `cancel::check()` reads an atomic and
  `crates/oristudio-cp/src/cancel.rs` exposes no taking variant, so that failure
  is unrepresentable rather than merely avoided. The three `Err`-absorbing arms
  on the search path (`folding/permutation.rs`) match `Cancelled` first for the
  same reason; the worst of them turned any error into `Ok(false)`, which means
  "no stacking of this subface exists".
- **`check()` matches the cancelled run id exactly, not by watermark.** Ori
  Studio can have several folds live at once — seven call sites dispatch one, and
  a stale figure's refold can start while the user folds something else — plus
  work the user cannot address at all (the 3D rehydrate on project load, the
  export-dialog fold, both of which run *unbound*). A watermark cancels every
  live run with a lower id, so a Stop aimed at the visible fold would take a
  sibling with it. Upstream has one folding executor and no such case. The cost
  of exactness is that the transport names **one** run: both bridges carry a
  single slot, so a Stop over several live runs writes the oldest — the engine is
  serial, so that is the one executing — and the store re-aims at the next as
  each finishes.
- **A cancelled fold is rolled back, not discarded.** `FoldingEstimateTask.java:44-49`
  catches the interrupt and calls `estimated_initialize()`
  (`FoldedFigure.java:58-72`), which resets `displayStyle` to `NONE_0` and leaves
  an empty, still-selectable entry in `foldedFiguresList` — so cancelling a *find
  another* throws away the solution that was already on screen. Ori Studio
  snapshots the session's mutable state and restores it, leaving the figure
  exactly as it was before the call. Upstream structurally cannot do this: it has
  no backwards solution navigation (the first divergence in this section), so
  "the solution before this search" is not a state it can return to. Upstream's
  behaviour remains available here as a user verb, because `restart()` already is
  that reset.

**Where the checkpoint sets differ, and why they are allowed to.** Upstream's
criterion is stated in a comment at `PointSet.java:424`: "No need for
InterruptedException here since this algorithm is now way too fast even for
Ryujin." Ours is a latency bound — no uninterrupted stretch over 100 ms — so the
two sets differ in both directions, and a difference is not by itself a porting
defect. Below is the accounting for all 32 of upstream's sites
(`rg -c 'Thread\.interrupted\(\)' third_party/oriedita`), row by row, so that the
next `upstream-drift` sweep reads the real gaps instead of an all-clear:

| Upstream | # | Ori Studio |
| --- | --- | --- |
| `FoldedFigure_Configurator.java:126`, `:137` | 2 | `folding.rs` `configure_subfaces`, per subface. `:137` only stops *submitting* to a `newWorkStealingPool`; a sequential port has no queue to stop feeding. |
| `Configurator.java:388` | 1 | `folding.rs` `initial_hierarchy_from_graph`, on a stride of 8 — its body became an array read when the line/face incidence index landed. |
| `Configurator.java:416`, `:430` | 2 | `folding.rs` `equivalence_condition_candidates_from_parts`, the 3EC face scan, stride 256. `:430` is a submit loop. |
| `Configurator.java:458`, `:466`, `:481` | 3 | Same function, the 4EC collision scan — every iteration, because it carries ~85 % of setup on a large model. `:466` guards upstream's `synchronized (AEA)` block and `:481` is a submit loop; neither has a sequential counterpart. |
| `Configurator.java:276` | 1 | **Not mapped.** `reduce_subface_set` (`folding.rs`) has no poll. |
| `Configurator.java:510` | 1 | **Declined.** `prioritize_subfaces` (`folding/permutation.rs`) is public, infallible, asserted infallibly in two test files, ~40 µs, and called once from a site already covered. 40 µs against a 100 ms bar does not buy a public API break. |
| `FoldedFigure.java:148,164,179,207,230,261` | 6 | **Not mapped.** These are the stage boundaries of `folding_estimated`. A boundary poll only shortens the tail of a stage whose interior is already polled, and the expensive stages — the fold graph, the hierarchy setup, the condition generation, the layer-order search — all carry interior sites. |
| `SubFace.java:389` | 1 | `from_ordered_subfaces`, the loop whose body is `set_guide_map` (~10 ms per subface). |
| `SubFace.java:429`, `:439`, `:445` | 3 | **Not mapped, deliberately.** These are the `return`-on-interrupt sites named above. Polling the enclosing loop instead means a cancel is taken *before* a guide map is started, never inside one. |
| `AdditionalEstimationAlgorithm.java:99` | 1 | `additional_estimation.rs` `run_transitivity`, every iteration — one iteration is a whole subface's transitive closure. The "fast" variant carries the same polls. |
| `AEA.java:115`, `:130` | 2 | The triple / quadruple condition sweeps, stride 1024 — bodies are nanoseconds and the lists reach ~10⁵ entries. |
| `WireFrame_Worker.java:168` | 1 | `FoldGraph::face_positions` — **finer than upstream**, which polls per BFS *round*; one round is F·k work, so we poll per face in the round. |
| `WireFrame_Worker.java:245`, `:291` | 2 | **Not mapped.** Point-set construction from a line-segment set. |
| `ChainPermutationGenerator.java:165` | 1 | `SubFacePermutationSearch`'s `while changed != 0`, stride 64 — deliberately one level *above* upstream's site. A mid-loop return from `next_core` leaves `PairGuide::score` elevated for the confirmed prefix while the next call retracts from `num_digits` downwards, so `is_not_ready` lies. |
| `CombinationGenerator.java:120` | 1 | `CombinationGenerator::process`, every step, as upstream. It returns `Ok(false)` only for "no combinations left"; a stop, and a search with an iteration budget running out of steps, are errors of their own, so neither can pass for a verdict. (The poll used to sit in the caller, on the belief that one call was short. On a figure with no layer order one call ran for minutes, and Stop did nothing.) |
| `FoldedFigure_Worker.java:134` | 1 | **Not mapped.** |
| `IntersectDivide.java:26` | 1 | `operations::arrangement::divide_intersections`, which became fallible solely to carry a cancel. |
| `PointLineMap.java:39` | 1 | **Not mapped.** `PointLineMap` has no counterpart on our fold path. |
| `PointSet.java:490` | 1 | **Not mapped.** The `lineInFaceBorder` index build; our `line_face_borders_from_incidence` has no poll. |

Twelve mapped, four with no sequential counterpart, one declined, **fifteen not
mapped** — three of those by choice and twelve because the latency bound did not
demand them. That last number is the point of this table: it is the honest
account, and adding a site is a one-line change if a measurement ever asks for
one.

One of our checkpoints has no upstream counterpart at all:
`infer_final_subface_transitivity` (`folding/permutation.rs`), which upstream
does not need because it reaches the same result through its incremental AEA.

Two sites poll on a **latch and `break`** rather than `?`, because they sit in
closures returning `Vec` where `check()?` does not typecheck. That is safe only
because the caller discards the whole collect at a `check()?` immediately after
it, and only because nothing ever clears the signal — so a `break` above is
always followed by that `Err`. Do not copy the shape anywhere a partial result
can reach a caller; a cancel that becomes a short list is exactly the class of
failure the `getFacePositions` note above calls "worse than the hang".

Three consequences worth knowing before touching adjacent code:

- **`fold_disconnected` is now "disconnected *or* cancelled".** `FoldGraphError`
  carries `Cancelled` beside `DisconnectedFaces`, so the pinned code above is
  reached only after `is_cancelled()` has been tested. Every conversion into
  `EngineError` short-circuits on that predicate *before* classifying by cause —
  without it, a checkpoint in additional estimation would arrive inside the
  `AdditionalEstimation(_)` arm and tell a user who pressed Stop that their
  crease pattern is unfoldable.
- **`Fold3dPlacementError` is Ori Studio's, with no upstream counterpart.** 3D
  folding is a native module (see below), and `Fold3dRefusal` is a *verdict about
  the crease pattern* — it reaches the user as "this cannot be folded in 3D".
  A cancel is not a verdict, so it could not be one of its arms; the placement
  path returns `Fold3dPlacementError`, which is either a refusal or a cancel.
  3D is cancellable at all because sites in `fold_graph.rs` and
  `operations/arrangement.rs` are shared with the flat path. The same rule binds
  the *third* arm of the 3D answer: `Fold3dSession::with_tolerances` ordinarily
  degrades an arrangement failure into a `NoLayerOrder` verdict and places the
  figure anyway, and a cancel must be tested **before** that degrade — otherwise
  a stop becomes a placed figure asserting "no layer order" about a crease
  pattern nobody finished analysing, complete with a kernel handle, an undo step
  and a dirty project. `Fold3dOrderError::is_cancelled` recurses into
  `Cells(CellError::Cancelled)` for the same reason: it is the sole guard on the
  two hand-built `EngineError` sites in `session.rs`.
- **We cancel the fold; we do not cancel the CAMV recompute.** Upstream's
  `HaltAction` stops *two* executors (`HaltAction.java:26-29`), and the second is
  `CheckCAMVTask` — the debounced background flat-foldability recompute, whose
  analogue is `scheduleOristudioCamvRefresh`. That one is not cancellable here
  yet, and the pre-fold CAMV check is a different thing again: upstream's runs
  synchronously on the EDT inside `FoldAction.actionPerformed`, where `HaltAction`
  cannot reach it either.

One frontend divergence rides along: **a cancelled scoped fold hands the crease
selection back.** `FoldAction.foldCreasePattern` calls `unselect_all(false)`
immediately after dispatching, so upstream drops the selection whatever the fold
does and a user who stops one has to reselect. We restore it, so pressing G again
is enough.

### The seeded flat fold (Ori Studio native, additive)

`FoldingEstimateSession::with_seeds` is the seeded core of the Layer order
dialog (`implementation-plans/layer-order-dialog.md`, E1): a flat figure whose
layer-order search starts from given face-pair relations as well as the
creases' letters, so a host can show an order chosen elsewhere through
Oriedita's own search and drawer. It is not a port and not a divergence, since
upstream has nothing to compare it with. Its `CustomConstraint`s are per-subface
top and bottom sets, a different shape, and they are not ported (see "Folding
search coverage").

Nothing changes until a caller seeds:

- **No seeds, the shipped fold.** `overlap_enumerator_from_segments` is
  `overlap_enumerator_from_segments_seeded(.., &[])`, and with no seeds that
  takes exactly the shipped steps, with upstream's unbounded search.
  `crates/oristudio-cp/tests/folding_seeded.rs` holds fourteen flat fixtures to
  a golden of their case sequences through every "Another solution" and the
  wrap, recorded by the unseeded entry before the seeded core existed. The
  folding and render oracles are unchanged.
- **Seeds go through every deduction the shipped fold makes.** They join the
  letters' hierarchy, each checked first against the table the unseeded fold
  reads: `HierarchyTable::from_initial` of the letters, plus the seeds before
  it. The check is needed because `from_initial` keeps the first of two
  contradictory relations silently. It is made against that table, not the raw
  letters, because the letters can disagree among themselves (two collinear
  creases of different letters between the same two faces) and the table has
  already settled that, so the order an unseeded fold found always passes as
  seeds. Then the equivalence conditions, the setup-time `removeMode` AEA
  round, the subface priority and guide maps, and the search's realtime and
  final AEA all run over letters and seeds together. The research spike
  assembled its seeded path from the public stages and skipped the closure
  (product spec §13); this path cannot skip it, because it is the shipped body.
- **Refusals are typed, and name a seed.** A seed that names no face, puts a
  face above itself, or reverses that table or an earlier seed is
  `WorkerOverlapSearchError::Seed` (`HierarchySeedError`, engine code
  `fold_seed_refused`), never a `FoldOutcome::Contradiction`, which is a
  statement about the creases. A seed against a pair only the closure derives
  is the fold's ordinary contradiction: the closure cannot tell which relations
  led to it. A seeded search is bounded (`SEEDED_FOLD_ITERATION_BUDGET`,
  100,000 outer iterations per search, ending in `Exhausted`).
- **The seeds are the session's**, so the restart, the wrap of "Another
  solution" and the render's fallback search (`HierarchySource::Search`) all
  start from them. A seeded figure never falls back to the order an unseeded
  search would find.
- **The frame is Oriedita's:** `upper_face` is nearer a viewer of the starting
  face's front.

Seeded with the full relations of an order Oriedita found, the fold finds that
order and no other: 38 of 38 orders over the eleven fixtures that solve, each in
one outer iteration. Seeded with one pair that Oriedita's solutions order both
ways, "Another solution" walks exactly the solutions that honour it, and wraps
back to the seeded first (`solution_sample_1` 8 of 16, `kabuto` 3 of 9,
`r069-s07` 3 of 5).

#### The hosts' entries (E2)

The Layer order dialog's hosts reach the seeded core through four `CpSession`
entries, each a CP-wasm binding and a Tauri command
(`implementation-plans/layer-order-dialog.md`, E2). They are read-only or fold
into a new handle; none changes a figure in place.

- **`folded_figure_source(handle, document)` and
  `fold_source_of_selection(document, lines, face)`** answer a `FoldSource`:
  the creases exactly as the fold takes them, the starting face, the aux lines
  and a face-ring digest. A host hands it on whole, never reselected from the
  document, because reselected lines can renumber the faces an order names.
- **`folded_figure_fold_with_order(source, relations, model)`** folds the
  source's segments, after checking its digest, through
  `FoldingEstimateSession::with_seeds` into a **new** handle. An order Oriedita
  cannot draw is a typed `FoldOrderRefusal` result (`digest_mismatch`,
  `unknown_face`, `same_face`, `against_letters`, `in_closure`, `not_found`,
  `budget`) that leaves no handle; a Stop is `fold_cancelled`, as for any fold.
  There is no in-place "show this order": a new handle keeps undo honest.
- **`folded_figure_digest(handle)`** is the figure's digest alone.
- **The digest** (`FaceRingDigest`) is FNV-1a over each segment's colour and
  coordinates as given, the starting face as given and every face ring's vertex
  indices. No folded or derived float enters it, so two builds whose libm round
  a reflection differently still agree while their faces agree. The native
  kernel and the CP bridge are held to one recording of it
  (`tests/fixtures/oristudio-cp/face-ring-digests.json`).
- **The snapshot's `shown_order`** is `"given"` on a seeded figure and is not
  written otherwise (`skip_serializing_if`), so every unseeded snapshot and
  every saved file keeps its bytes. `tests/fold_with_order.rs` holds the
  unseeded snapshot, renders and paper scenes of eleven file fixtures, and
  `oristudioCpFoldWithOrder.wasm.test.ts` an `.osf` of each, to recordings made
  before the entries existed.

Two Rust-only exports serve the dialog's own engine, the Fold wasm, which links
this crate: the `FoldedRenderInputs` accessors (`flat_points`, `wireframe`,
`subface_face_ids` and `line_face_border`, Oriedita's edge rule: every line
between two faces folds, a mountain if `Red1` and otherwise a valley), and
`folded_paper_scene_with_order`, the paper scene stacked by a given order
through the same builder as a solved figure's. Given a session's own order it
is the scene of the figure `fold_with_order` folds, front and back, on every
order of kabuto and `solution_sample_1`, so the dialog shows what its Apply
will. The constraint session (E5) adds one more accessor,
`scene_subface_face_ids`: the faces under each subface the paper scene draws,
numbered as the scene numbers them, so the dialog restacks a scene it holds
for another order without asking for a new one. The scene and the accessor
share one skip rule (`drawn_subfaces`: no face under it, or a ring of fewer
than three points), moved out of the scene builder unchanged; the scene
goldens of `tests/fold_with_order.rs` hold it to its bytes.

### The face a fold holds still (Ori Studio native, additive)

Every fold takes a starting face, the face that stays where it is drawn and
whose front faces the viewer. Oriedita resolves it in
`resolve_starting_face` (`fold_graph.rs`): an id from 1 names that face, and
anything else the face under the canvas point (0, 0), else face 1. That port is
**unchanged**, and every fold entry still takes an id
(`implementation-plans/hold-still-face.md`).

What Edit passes is new. Before, every Edit fold held face 1 (its picker was
never ported, so it was never set); now it holds its **sheet's held spot**, a
point the user picked on the paper, or, with none, **the middle of the paper
being folded** (D8). That is Oriedita's default, `inside(0, 0)`, with two
differences, both deliberate: the middle is each sheet's own (the area centroid
of the traced faces, the point Fold's first Import CP holds), not the canvas
origin, which is the middle only for a sheet centred on it; and where Oriedita
falls back to face 1 (the middle on a crease or a vertex: 77% of 484 cpoogle
designs), the face beside the middle instead, by the tie-break Fold's first
Import CP already used (`root_face`: of the faces touching the point, the one
whose centroid comes first counter-clockwise from +x). A cross-crate test pins
that Edit and Fold pick the same face. Two `CpSession` entries, each a CP-wasm
binding and a Tauri command, serve it:

- **`starting_face_at(document, lines, spot?)`** answers the 1-based face a
  fold of those lines holds under `spot` (crease-pattern coordinates), by the
  same rule when the spot lies on a crease or vertex, or under the middle when
  there is none or it is not on that paper; the point used, how it was found,
  and the face's ring. It builds the fold graph of exactly the slice the flat fold folds, so
  the id names a face of that fold, and folds nothing.
- **`fold_source_held_at(source, spot?)`** re-bases a `FoldSource` on the face
  under `spot`: the same segments, that face, and its digest (which hashes the
  starting face, so a host never edits `starting_face_id` itself; a drifted
  source is refused with `fold_source_digest_mismatch`), and whether the face
  lies across the paper from the old one. A re-hold folds that source seeded
  with the order on screen, every pair swapped across the paper, so the order
  never changes (D6). Oriedita's Change standard face folds again from
  scratch, which on the kabuto shows another order from any of the five faces
  across the paper; this differs from upstream on purpose.

Edit records the face it folded from in `startingFaceId` as before, so an
older build, whose Refold keeps the starting face, shows the same pose. A figure
saved before held faces keeps its face until its sheet gets a picked spot.

Every other fold of a sheet holds the same face: the export dialog, sheet
export and the Share card (`foldExportSegment`); Diagram captures, where a step
records how it was held and a step captured before keeps face 1 until its
sheet gets a pick; and Fold's Import CP when it lands on the flat sheet
(`ImportTarget::Holding`, the op's `heldAt`). Share links do not carry the spot
yet.

Oriedita's Change standard face (`MouseHandlerChangeStandardFace`) is Edit's
Hold still: the web command is ready and arms the canvas pick on the selected
figure. The kernel's descriptor stays unsupported, because the pick never runs
as a kernel operation.

### Ori Studio native operations

Not every CP operation is a port. Some exist only here — fold-angle editing has
no Oriedita counterpart at all, because upstream creases are always a full ±180.
These are **not** divergences from Oriedita and must not be read as ones; there is
simply nothing upstream to compare them against.

Two markers say so, and a unit test in `crates/oristudio-cp/src/lib.rs`
(`native_operations_are_tagged_and_stay_out_of_ported_modules`) keeps them from
drifting apart:

- **`OperationOrigin::OriStudio`** on the operation's registry descriptor, written
  at the call site as `descriptor!(native Foo, …)`. `OperationOrigin::Oriedita` —
  the bare form, and the overwhelming majority — means `upstream` pins a real
  source element and the behavior is parity-bound.
- **`crates/oristudio-cp/src/operations/native/`**, whose contents are by
  definition not parity-bound. Anything targeting `operations::native::` must
  carry the `OriStudio` origin.

Three originals predate the tag and still live in ported modules
(`CreaseSetLineColor`, `CreaseSetFoldAngle`, `VertexSolveFoldAngles`); they are
tagged correctly, and relocating them is a separate change. New original
operations go in `native/`.

A native operation is otherwise entirely ordinary: same dispatch, same payload,
same preview path, same wasm bridge. The boundary is about provenance and what a
future porting session owes the upstream, not about how the code runs. Nothing in
`native/` needs an oracle, and no oracle sweep should expect to find one.

#### A native *constraint* on ported operations: pinned vertices

`operations::native::pinned` is not an operation at all. It is a set of positions
that the ported transforms must leave alone — the user has pinned those vertices,
and a crease with one pinned end **stretches** instead of translating, one with
both pinned does not move, and a lengthen that would build onto one is refused.
Oriedita has no notion of a held vertex; every transform there moves whatever is
selected, whole.

This is a divergence only when a caller asks for one. `PinnedPoints::holds`
short-circuits on an empty slice, every call site reduces to the expression it
replaced, and the payload field defaults to empty — so an oracle comparison, and
every caller that is not the CP editor with pins on screen, sees the port
unchanged. `an_empty_pin_set_is_the_move_that_shipped` is the test that says so.

Three things a future change here should know:

- **The constraint has to be applied where the new coordinates are computed**,
  not afterwards. `move_selected_lines` deletes the selection, transforms it,
  and re-splits it against what it now crosses; a stretched crease crosses
  different creases than a translated one, so a fix-up after the split would
  produce geometry the splitter never saw.
- **Copy takes no pinned set, deliberately.** It moves nothing, and its output
  is new geometry that inherits no constraint. `mirror_selected_lines` (Reflect
  selection over line) is a copy too, and is exempt for the same reason.
- **A pinned transform can collapse a crease, and a plain one cannot.** A
  similarity never shortens a crease to nothing; holding one end while the other
  travels onto it does. `append_and_split` has no zero-length guard, and one
  sub-epsilon self-loop makes the Euler check discard every face on export — so
  the pinned path drops collapsed segments explicitly.

The exact solver has its own, separate pin (`pinned_vertex_ids` in
`oristudio-cp-compiler`), which names vertex *ids* rather than positions because
it addresses one solve input rather than a document that moves under it.

Whole *modules* can be native too, and `crates/oristudio-cp/src/folding3d/` is
one: the computed 3D folded state. Upstream folds by reflecting each face across
its crease, which is only correct at ±180, so there is no `WireFrame_Worker`
behaviour for a general angle to be faithful to. Everything below is a decision
rather than a port, and each is one somebody could reasonably have made
differently:

- **The placement convention** — `M_child = M_parent ∘ Rot_paper(line, rho)`,
  right-composed, the axis directed the way the child face's own winding
  traverses the crease, `rho` the signed FOLD angle applied directly. It is
  fixed by agreement with the shipped `vertex_link_polygon`
  (`checks_spatial.rs`), not by upstream, and the two must stay in one frame or
  the admission gate certifies states the renderer draws mirrored.
- **`FoldGraph`'s rings are reversed once** on the way in. Upstream never asks
  which way a face is wound, so its clockwise convention is invisible there and
  load-bearing here.
- **The appearance controls are shared, but only some of them reach 3D.**
  `FoldedFigureModel` is *Oriedita's* type — its field set, defaults and wire
  codes are parity surface, and a new upstream appearance field belongs there and
  nowhere else. What our 3D renderer can do with those fields is a separate
  question, answered in one place:
  `apps/web/src/cp-workspace/folded/foldedFigureAppearance.ts`. The inspector
  renders availability from it, so a control is never present, enabled and inert.
  Three consequences worth knowing before porting an upstream appearance change:
  - `transparent_transparency` is honoured in 3D, using upstream's own reading of
    it — the value *is* the fill alpha, default `16/255`.
  - `transparency_color` is not. It selects a Java2D *render pass*
    (`transparent_render_pass_name`), which a renderer compositing its own alpha
    has no reading for. The field stays on the type so files round-trip.
  - `scale` / `rotation` are not wired to any control on either kind of figure.
    Ori Studio transforms a figure through `FoldedFigurePlacement`, driven by the
    canvas handles and stored in the `.osf`; wiring the model fields as well would
    give one figure two transforms that disagree. Scaling and rotating a folded
    figure works — through the handles.
  - Shadows are **not** drawn in 3D. Upstream's shadow is an offset band along a
    subface boundary, derived from the subface arrangement and the layer
    hierarchy; the 3D path keeps that machinery in the kernel and nothing that
    draws a 3D figure sees it. The control is shown disabled rather than
    hidden.
- **Two faces meeting across a segment that is not a crease is refused.** The
  flat path mirrors across one — `find_adjacent_line` applies no colour filter,
  so an unassigned crease or an interior cut folds the paper 180° — and that
  behaviour stays, because it is Oriedita's. In 3D there is no angle to apply,
  and manufacturing one would be inventing a nearby result.
- **The layer order is solved per constraint component, and the solution stream
  is an odometer over them.** Upstream has one global search because a flat
  folding puts every face in one plane; in 3D the ordering variables are the
  coplanar overlaps and the constraints over them connect into several pieces.
  The odometer's components are ordered by variable count **descending** and its
  first digit moves first, so the first press of "another solution" changes the
  largest stack rather than the smallest — `treemaker-flatfold` sorts its own
  groups ascending, so this is an inversion of the nearest thing in the
  workspace and worth naming as one.
- **The cross-plane coupling's cut is keyed to plane index.** Two creases folding
  onto one line with faces in two planes constrain each other, and reading that
  constraint off the layer table needs the two planes' slots put in a fixed
  order. The order is arbitrary — the condition is symmetric under swapping the
  two — but it has to be *consistently* arbitrary, because the table holds one
  cell per face pair for the whole model. Plane index is what makes it
  consistent; the obvious alternative, slot angle around the line, is not, since
  a face can meet two collinear folded lines from opposite sides.
- **How far paper has to go through paper before a 3D figure counts as crossing
  itself is our limit.** The constraints read the paper at its creases and the
  link test at its vertices, so `folding3d/face_crossing.rs` holds every two faces
  in different planes against each other as well. That test is exact, and taken at
  its word it reports seams: edges drawn to meet pass each other by a hair once
  their fold angles are rounded. So the paper has to come out 0.2 % of the sheet
  past the other, on both sides (`poke_through_relative`). It is the paper that
  has to, not the face, so one going through right beside its own crease is
  followed over it. The Fold workspace shares the geometry and refuses any
  crossing at all.
- **A 3D fold with no layer order names two layers only when they prove it.**
  Both have to be forced above each other by the paper alone, so what follows from
  a coupling's cut never counts, and a search that merely came back empty names
  nobody. One pair is named however many there are, as in a flat fold.
- **`folding::validate_initial_hierarchy`** is additive beside
  `HierarchyTable::from_initial`, which discards `infer_above`'s error. The flat
  path keeps calling the unchecked builder and is byte-identical; only the 3D
  path, whose seeds come from several independent geometric rules, asks.
- **The drawable unit is the arrangement cell, not the face.** Upstream draws
  subfaces and can, because a flat folding puts every face in one plane and the
  ordering is global. In 3D a cyclic panel order is legal, so no per-face scalar
  "layer" exists at all — what always exists is a winner per cell. The engine
  boundary emits cells with a face stack each, and a face that overlaps nothing
  becomes a one-face cell so a renderer that draws only cells never loses paper.
- **On screen, a 3D figure is drawn by the origami simulator's mesh renderer.
  A flat figure is not, and did not change.** A flat figure is still Oriedita's
  primitive stream, drawn in the crease-pattern scene exactly as before; a 3D
  figure is a GPU mesh in a window of its own, sharing the simulator worker's one
  WebGL context. Three consequences a future porting session should know:
  - **Nothing coplanar is ever submitted together.** A depth buffer cannot draw
    a flat stack — the layers are exactly coplanar and z-fight, which is why
    ORIPA keeps an overlap matrix. We do not need one, because the kernel
    already computed the order: the renderer submits one *skin* per plane per
    side — the end of each cell's stack the eye is on — so within a submission
    the cells are area-disjoint and the depth buffer only ever decides plane
    against plane. (Displacing each slot along the normal instead was tried and
    does not work: a face is the top layer of one cell and buried in the next,
    creases lie on cell boundaries by construction, and no epsilon survives
    that. `folded3dMesh.ts` records it.) No global order is constructed
    anywhere, so a cyclic panel order works by construction rather than by
    exception.
  - **The vector drawing is the same mesh, not a second renderer.**
    `folded3dScene.ts` hands the window's own buffers to the simulator's scene
    producer at the camera the window shows, and the resulting `PaperScene` is
    what goes into an `.osf`, a crease-pattern export, a standalone SVG/PNG,
    and the fallback picture for a figure with no GPU or no render model. So
    the file and the window agree by construction rather than by comparison;
    what a test still has to assert is the *ordering*
    (`folded3dSceneSkinParity.test.ts`) and the *rate* — building a scene is a
    BSP, a hidden-piece pass and a merge, and never happens per pointermove
    (`sceneIsExportOnly.test.tsx`). A separate CPU projector made this drawing
    until 2026-09; it was a second builder of the same geometry and was
    retired.
  - **A 3D figure and an inline simulation disagree about which tone is
    "front".** The simulator lifts FOLD faces with `[x, 0, y]`, a determinant −1
    map that puts its right-hand normals on the paper's FOLD-front; a folded
    figure winds the other way, because flat/3D parity — the same tone on the
    same side of the paper as the flat figure beside it — is the constraint that
    matters here. Both viewports on screen at once will disagree, by choice.
- **The FOLD `foldedForm` frame is ours, and it does not inherit.** Oriedita
  writes no folded-form frame, so there is nothing to be faithful to and three
  choices had to be made. The frame restates its own vertices, edges, faces and
  assignments with `frame_inherit: false`, because a 3D fold is walked over a
  *selection* through its own `FoldGraph` and every per-edge array on the root is
  numbered against the whole document's — an inheriting frame would take each of
  them under the wrong index. `faceOrders` is signed `facing(lower_face)`,
  translating the solver's "above along the plane's `up`" into the spec's
  "above along **g's** normal", with `s = 0` on pairs the solver left undecided
  and no sorting, since a cyclic relation set is legal. And `frame_attributes` is
  `["3D"]` and never `nonSelfIntersecting`: the crossing predicate is sound but
  not complete, so the file may not claim what the verdict does not.
- **A folded form welds one position per vertex by choosing, not averaging.**
  FOLD allows one `vertices_coords` entry per vertex where `Placement3d` keeps
  one image per face — deliberately, because averaging them is what destroys the
  evidence a loop gap is made of. The export takes the lowest-indexed carrying
  face's image, so every emitted coordinate is a real placed point.
- **A 3D fold has its own snapshot, its own commands and its own handle kind.**
  `FoldedFigureSnapshot` and the six `folded_figure_*` commands stay exactly as
  they are — `wireframe` is 2D by construction and `estimation_step` /
  `display_style` are Oriedita enums with no 3D meaning, so filling them in
  would be inventing a nearby result at the boundary. The two kinds share one
  arena, and a command applied to the wrong kind is a typed
  `folded_figure_kind_mismatch` rather than an answer.

Release caveats:

- Public parity targets TreeMaker 5.0.1's distributable ALM optimizer. CFSQP
  and RFSQP remain out of scope without redistributable source and compatible
  license terms.
- Real-world corpus files are not committed; use the external corpus harness in
  `treemaker-cli` before making claims about a private archive of historical
  user files.

## Box Pleating Studio (`oristudio-bp*`)

Deliberate divergences, each additive — the ported algorithms and their outputs
are unchanged:

- **Layout symmetry** is an Ori Studio extension with no upstream counterpart.
  Upstream Box Pleating Studio has no notion of a symmetric layout, so there is
  nothing to be faithful to; the closest domain precedent is TreeMaker's
  `tmConditionNodesPaired` / `tmConditionNodeSymmetric`, whose linear-equality
  formulation this follows.

  The whole feature is gated on `OptimizerRequest::symmetry` being `Some`. With
  it absent, every code path is the upstream one: `pack_rssl` delegates to
  `pack_rssl_symmetric` with no symmetry, the basin-hopping and global-solve
  entry points delegate likewise, and the grid fit uses the upstream greedy. The
  differential test in `crates/oristudio-bp/tests/optimizer_oracle.rs` compares
  against the vendored WASM over 400+ cases and must keep passing untouched.

  Symmetric fitting does depart from the upstream greedy in one structural way,
  because it has to: upstream pins flaps at absolute grid coordinates and grows
  the sheet lazily, and in absolute coordinates a book mirror is `x -> s - x - w`,
  so growth would move the axis out from under the already-pinned pairs. The
  symmetric fit measures the mirrored axes from the sheet centre instead — the
  same thing the diagonal sheet already does — which makes the mirror map
  independent of the sheet size at the cost of an even sheet size.

- **Which member of a mirror pair lands on which side is settled after solving.**
  A pair occupies two mirrored positions and the packing is indifferent to which
  member takes which, so the solver picks arbitrarily — in random mode
  differently per pair per seed. `OptimizerSymmetry::negative_side` carries the
  sides the user drew, and `orient_result_to_drawing` restores them: first by
  reflecting the whole layout when that agrees with more of the drawing (always
  sound — every flap lands where its own mirror was), then pair by pair, keeping
  an exchange only when it still validates. Partners are interchangeable when
  they are metrically identical, which mirror siblings are and mirrored subtrees
  are not.

- **A new leaf's flap is re-seeded from where the leaf was drawn.** Upstream's
  `vertexContainer.$addLeaf` seeds the flap from `_findClosestEmptySpot`, which
  is where the *vertex* is parked at creation, before the caller moves it to the
  point the user clicked. That spot is chosen against tree-node occupancy, so
  repositioning the leaf vacates it and the next add picks it again: in Ori
  Studio's draw-then-place flow every leaf added to a design lands its flap on
  the same cell.

  The engine path is unchanged — `add_leaf`, `closest_empty_spot` and
  `create_flap_prototype` are the faithful port. The divergence is additive and
  lives in the store's add actions (`apps/web/src/lib/bpFlapSeeding.ts`): once
  the leaf is where the user put it, its flap is moved to the same layout point
  `create_flap_prototype` would have chosen had it known the final position —
  through `relative_layout_point`, upstream's own `getRelativePoint`. Under
  mirror draw the partner's flap is then the *reflection of where the primary's
  landed*, rather than an independent mapping of the partner's tree position,
  because the map rounds and two exact tree mirrors can round to positions that
  are not mirrors.

  Upstream has no draw-then-place add — a new vertex stays where it is parked
  until dragged — so there is no upstream behaviour here to be faithful to.

- **Mirror-draw state is persisted only in `.osf`.** Which flaps mirror which,
  whether mirror draw is on, and which fold the mirror represents are saved as a
  typed `symmetry` field on the box-pleat document (native schema v6). Nothing
  about it enters the Rust `Project` model, so `.bps` and `.bpz` stay
  byte-faithful with no export-path changes — and correspondingly cannot carry
  it. `.bps` export warns first, through the shared superset-feature registry in
  `apps/web/src/lib/supersetFeatures.ts`.

  Upstream reads tolerantly (`Migration.$process` mutates and casts, and its own
  notes say "All difference will be ignored"), so smuggling symmetry into a
  `.bps` under a namespaced key would work — and still die, because
  `Project.toJSON()` rebuilds the file from upstream's model on their next save.
  Note also that `$getVersionIndex` throws `"Unrecognized version"` on a version
  it does not know, so the `version` field must always be one upstream published.

## Flat-Folder (`treemaker-flatfold`)

The vendored reference is `third_party/flat-folder`; the oracle is
`tools/flat-folder-oracle` (its README documents every command). `solve_flat_fold`
is a stage-by-stage port pinned to that oracle by
`crates/oracle-tests/tests/flat_folder_oracle.rs`: normalize, fold, arrangement,
constraints and search, with the ε heuristic and its consequences below.

### The arrangement depends on face numbering

- The file importer sorts faces by area (`io.js` via `M.sort_faces`;
  `conversion.rs` `sort_faces`), and the fold is projected from face 0
  (`V_FV_EV_EA_2_Vf_Ff`). So the numbering sets the folded frame, and the
  arrangement's ε is chosen by a heuristic in that frame (`L_2_V_EV_EL`: the
  first ε, halving from the shortest folded edge, at which the point and
  segment counts repeat three times).
- The same crease pattern can therefore get a different ε, and a different
  arrangement, under another numbering. At a coarse ε the arrangement can be
  wrong while every cell area is right, which no area check sees.
- The port keeps this: it is upstream behaviour, and the JS oracle reports the
  same results. A caller that needs a trustworthy arrangement validates it,
  as the oracle's `verify` does (an edge not covered by its segments, a cell
  boundary that doubles back, a moved vertex image, cells that do not cover a
  face), or does not use Flat-Folder's arrangement at all, as the completion
  entry point below allows.
- **Float parsing, fixed (2026-10-08):** FOLD numbers were parsed with
  serde_json's default float parser, which is not correctly rounded. In
  `tests/fixtures/flat-folder/r069-s07.fold` two coordinates came out one ULP
  away from what JavaScript parses, two mirror-twin faces whose areas agree to
  about 1e-16 swapped places in the area sort, and the port's face numbering
  differed from upstream's: counts agreed, face-order hashes did not. The
  workspace now enables serde_json's `float_roundtrip`, and the JS parity tests
  cover r069-s07 (normalization, projection, overlap and solve hashes).

### r271-s03: an arrangement that loses three taco-taco constraints

`tests/fixtures/flat-folder/r271-s03.fold` (8 faces) has one flat-folded state.
Flat-Folder, JS and Rust alike, reports two (`solution_counts` [1, 2]) with 5
taco-taco constraints. That is pinned by
`r271_s03_keeps_flat_folders_second_state`, and the JS parity test covers the
same file.

- The research attributed the loss to `ExE_fill_BT` (`conversion.js:603`). It
  happens one stage earlier. Under Flat-Folder's numbering the heuristic picks
  `eps_i` 3, and at that ε the sweep gives the overlap of four collinear creases
  (the file's edges 15 to 18) to edge 15 alone. `ExE_fill_BT` pairs only edges
  that share a segment, so it never pairs edge 15 with 16, 17 or 18, and the
  three taco-taco constraints between those creases are never built. Every
  pair it does see, it classifies as taco-taco under both numberings.
- In the file's own numbering the heuristic picks `eps_i` 4 and finds 8
  taco-taco constraints and one state.
- `verify` rejects the `eps_i` 3 arrangement ("edge 16 is not covered by its
  segments") and rebuilds it at `eps_i` 4. On the rebuilt arrangement the
  extra state breaks a taco-taco (`flat_folder_verify.rs`).

### r069-s07: the miss is constraint generation, not the search

On `tests/fixtures/flat-folder/r069-s07.fold` (15 faces, 5 of its creases
`F`) there are five valid orders. Oriedita enumerates all five, and the Fold
spike's arrangement-free checker accepts all five. Flat-Folder, JS and Rust,
finds four. The fifth is `r069-s07.missed-order.json`.

- **Seeded alone into Flat-Folder's own constraints**, through
  `flat_folder_completion_problem` and `complete_layer_order`, the missed order
  conflicts on a taco-tortilla: the taco of the file's faces 5 and 3 around
  face 0 (the mirror image, 9 and 11, under the misread numbering above).
  Constraint generation rejects a valid state; the search is not at fault. `r069_s07_flat_folders_own_constraints_reject_an_order_it_misses`
  pins it.
- **The cause is again the arrangement.** Under Flat-Folder's numbering the
  heuristic picks `eps_i` 3, whose arrangement doubles a cell boundary with
  overlapping collinear segments. It yields 7 taco-taco and 44 taco-tortilla
  constraints, against 13 and 32 at every `eps_i` from 4 up.
- In the file's numbering (`eps_i` 7), and in Flat-Folder's once `verify` has
  rebuilt the arrangement at `eps_i` 4, the missed order is valid
  (`flat_folder_verify.rs`). At those ε, measured with the vendored JS,
  Flat-Folder's search enumerates all five orders.
- So on this evidence there is no third defect. Flat-Folder's count is the true
  count when its arrangement is right.

### The completion entry point: `complete_layer_order`

An additive entry point for callers that build the problem themselves, such as
Fold. It runs only upstream's propagation and search (`solver.js`
`initial_assignment`, `get_components`, `guess_vars`) over:

- **variables**: overlapping face pairs `[f, g]` with `f < g`;
- **constraint buckets**: per variable, the taco-taco `[A, B, C, D]`,
  taco-tortilla `[A, B, C]` and tortilla-tortilla `[A, B, C, D]` constraints it
  reads, in upstream's conventions (`constraints.js` `pair_maps`). Each
  constraint is listed under every variable it reads.
- **the cell incidence**: `faces_cells` / `cells_faces`, consistent both ways,
  with every two faces that share a cell a variable;
- **fixed orders**, each tagged `Carried` or `Seed`.

Its contract:

- **Transitivity** is derived inside the search from the caller's cells,
  exactly as upstream derives it from its own (`FC_CF_CC_Bf_2_Bt3`). That
  includes dropping triples a taco-tortilla component already orders. No
  triples are passed.
- **Seeds are propagated** with everything they imply: upstream's first level,
  in variable order.
- **Carried pairs are assigned but never propagated.** A constraint whose
  variables are all carried is never checked here, and the caller's checker is
  the backstop. A variable that only carried pairs determine is left to the
  search, and its component has one solution.
- **Output**: `Completion::Solved` carries the forced orders and every
  component's solutions, with an exact truncation flag (the search runs one
  solution past the limit). `Completion::Conflict` is upstream's `[type, F, E]`,
  with `E` from the port of `error_faces` and its parent pointers. Like
  upstream, it does not expand orders implied in the level that conflicted.
  `Completion::UnsatisfiedComponent` names the faces upstream's `compute.js`
  reports.
- **Budget**: `SearchBudget.max_nodes` counts search nodes (a guess and its
  propagation). Its optional deadline is read through a caller-supplied clock,
  since wasm32 has no `Instant`: before each search node, and every 32
  variables the seeds' propagation visits (`BudgetMeter::TICKS_PER_READING`),
  because on a deep stack that propagation is most of a completion. Either
  limit returns `CompletionError::BudgetExceeded`, so a deadline that has
  already passed can return `BudgetExceeded { limit: Deadline, nodes: 0 }`
  before any search (`the_deadline_also_stops_the_propagation`). A seed
  conflict the propagation reaches within its first 32 variables is still
  reported as `Completion::Conflict`. Grouping into components always runs to
  the end. The `solve_flat_fold` pipeline passes `Unmetered`, which never
  stops.
- A malformed problem is refused (`CompletionError::InvalidProblem`) before the
  search can index out of range.

`flat_folder_completion_problem` exports Flat-Folder's own problem, with the M/V
letters as seeds, so that oracles can seed upstream's constraints with an order
of their choosing.

Changes this made to the ported search, each behaviour-preserving for
`solve_flat_fold`:

- the transitivity source is a parameter (`TransitivitySource`), and the
  pipeline passes its own arrangement;
- the first propagation level is a parameter;
- each level is visited in insertion order, as upstream's `Map` is (the port
  visited them in index order), which changes only which conflict is named
  when several exist;
- parent pointers are kept for `error_faces`, while the pipeline still returns
  its existing `AssignmentConflict` message;
- `guess_vars` asks a node meter, and the pipeline's never stops.

The gate: `solve_flat_fold` output (counts, states, face orders, overlap graph
and error messages) was identical before and after on 2,889 FOLD files, the
2,855 Fold spike states and this repository's fixtures. Solving
`flat_folder_completion_problem` with `complete_layer_order` reproduces it on
the same files. On `bad_twist.fold` the conflict names what the JS oracle
names: transitivity `[2, 3, 1]`, error faces `[0, 1, 2, 3]`.

Fold's compound folds then reworked the propagation for speed, each change
again behaviour-preserving for `solve_flat_fold`:

- `ImplicationMaps` (upstream's `CON.implied`) is one table per constraint
  family, indexed by the base-3 code of the assignment of its pairs, where
  upstream keys it by the assignment's string. It is built once per process
  (`ImplicationMaps::shared`, a `OnceLock`) instead of on every call, which
  cost about 0.65 ms each.
- The propagation and the search look a pair's variable up by its faces in a
  `PairIndex` (per smaller face, its larger faces in sorted order) instead of
  building a key into the `variable_index` `BTreeMap`. Constraint generation
  still builds that map. (`PairIndex` has since given way to the face × face
  table under "Performance-only divergences" below.)
- `propagate_initial_assignments` ticks a `NodeMeter` once per variable it
  visits; `complete_layer_order`'s meter reads the deadline on every 32nd tick
  (the Budget item above), and the pipeline's `Unmetered` ignores them.
- `transitivity_constraints` marks each face it has met as a candidate rather
  than scanning the candidates met so far, and keeps them in the order upstream
  meets them.

The evidence is the one `crates/oristudio-fold/README.md` gives under "The
completion's rework": `tests/compound_digest.rs` prints the same reverse
campaign digest before and after, `fold_compound_oracle` still verifies every
state, and this crate's parity and verify tests pass unchanged.

### Performance-only divergences (2026-10-19)

For the Layer order dialog the propagation, the split into components and
the search were made about ten times faster on deep stacks (the 850-face
iguana's completion 11.0 s → 1.04 s natively, back to back at load 5).
Every change keeps the output identical; only how the solver finds what
upstream finds changed (`implementation-plans/fold-solver-performance.md`):

- **Tables** (`tables.rs`). Upstream's `BF` (each variable's faces), `BT`
  (its constraints), `BI` (the variable of a pair) and `CC` (each face's
  taco-tortilla components) are flat arrays instead of `Vec<u16>` keys, a
  binary search per lookup and `BTreeMap`s: a face × face table of
  variables and one of components (component numbers from 1, 0 for none,
  as only their equality is read), dense up to `DENSE_FACE_LIMIT` (2,048
  faces, 25 MB). Above it pairs are hashed (with SplitMix64's finalizer: a
  bare multiply put every pair of a face in one probe chain, which made the
  four cpoogle models past the limit slower than before until it was fixed) and
  components are kept per face as upstream keeps them. A constraint's faces
  are held inline, so no constraint, inference or transitivity triple
  allocates.
- **Transitivity** (`FC_CF_CC_Bf_2_Bt3`) marks the first face's cells and
  the faces met in a reused scratch, in the order upstream meets them.
- **`get_components`** (`variable_groups`) marks seen variables in a
  `Vec<bool>`. A constraint none of whose pairs is an open variable not yet
  reached adds nothing whatever it infers, so it is not inferred; and,
  where nothing counts the triples (only `solve_flat_fold`'s summary does),
  such a transitivity triple is not run through the taco-tortilla filter
  either.
- **`propagate`** (`propagate_assignment`, the search's propagation, which
  names no constraint) does not filter or infer a transitivity triple whose
  other two pairs are both open: every `x00` state of the family's table is
  alive.
- A transitivity triple's first pair is the visited variable, so its
  inference does not look it up.
- `complete_layer_order`'s validation checks pairs against the same table
  rather than a `HashSet` and a `BTreeMap`, reporting the same first error.

How identity is proven:

- A differential harness (`crates/oristudio-fold-wasm/examples/solver_differential.rs`)
  runs the same file against the code before (`ef1e1343e`) and after and
  writes, per crease pattern through Import CP's own path, the forced pairs,
  every component, its orders (one and 1,000 per component), counts,
  search nodes and refusals at fixed node budgets. They are byte for byte
  equal on the profile's ten fixtures and on all 484 crease patterns of the
  local cpoogle benchmark (471 import; the other 13 are refused the same
  way).
- `solve_flat_fold` keeps its JS oracle parity: `flat_folder_oracle`,
  `flat_folder_verify` and `flat_folder_controls` pass, and on the
  synthetic `flat_folder_corpus` (13,999 files in four shards) 8,394 of
  the 8,396 files the oracle answers agree; the other two differ in their
  taco-tortilla counts by two, exactly as before the rework (591 against
  593, 2,871 against 2,873). The JS oracle itself throws on 5,603 of the
  files, and one more file's arrangement does not finish in 20 minutes
  before or after, nor in the oracle, so the corpus test fails on that
  corpus with any build.
- Unit tests run `complete_layer_order` with dense and with hashed tables
  and compare (`dense_and_hashed_tables_give_the_same_completions`).
- `oristudio-fold`'s campaign digests (`tests/compound_digest.rs`,
  `tests/random.rs`) print the same values before and after.

### Performance-only divergence (2026-12-27)

Recognising the folds between the steps of a diagram
(`implementation-plans/recognise-folds-between-patterns.md`) solves many small
problems, and spent a good part of its time on `CC`. `TacoComponents::build` no
longer makes a map of sets for every face: the pairs are put in one array, one
face's graph after another's, and joined there by union-find. The numbers are
upstream's, which counts a graph's components as it meets their first faces in
ascending order (`components_are_numbered_by_first_face` checks them against a
plain walk).

- The differential harness above writes the same bytes for all 484 crease
  patterns of the local cpoogle benchmark, at a budget of 20,000 nodes.
- Reading three long diagrams step by step takes 4 to 12% less time (51 s to
  45 s, 13.0 s to 11.5 s, 7.5 s to 7.2 s; one thread, back to back, twice). The
  benchmark's own patterns, one large problem each, take as long as before.

### The completion session (an addition)

`CompletionSession` (`session.rs`) is not a port: it answers many questions
about one problem, each the problem's fixed orders plus a few seeds, without
repeating what they share. The open propagates the problem's fixed orders
once (keeping upstream's parent pointers), splits what is left as
`get_components` does and finds a first order (upstream's search, one
solution per component: the first order `complete_layer_order` lists). A
check refuses a seed against a forced pair before any work, propagates the
other seeds from the open's state, and searches only the components they
reach, first with the seeds' pairs first and then in the open's order, each
within a small node budget, preferring a given order's value at each guess
and then again with upstream's values. If none answers, it runs exactly
upstream's split and search over what is
left, so it decides whenever a fresh `complete_layer_order` would within the
same node budget; past that it answers "undecided", never "no order". Its
verdicts are checked against completing from scratch with the seeds added
(`solver_session_check`, the module's randomized unit test).

The open also refuses (`InvalidProblem`) a problem with a constraint
missing from the bucket of a variable it reads. `complete_layer_order`
accepts such a problem and runs upstream's procedure over the buckets as
given, as before; but the session's components are only independent when
every constraint is listed by all of its variables, as upstream's
`add_constraint` lists it. No product path builds such a problem; an
independent review built them on purpose, and a session opened over them
disagreed with completing from scratch. The check costs about 21 ms of the
iguana's 1 s open.

#### What the Layer order dialog adds to the session

Also ours, beside the port (`implementation-plans/layer-order-dialog.md`,
E3):

- **`deduce(seeds, deadline)`** is a check's first two steps alone: a seed
  against a pair the open forced is refused, and the others are propagated
  from the open's state, with no search. It answers what the fixed orders
  and the seeds force (`Deduced::forced`), the pairs a check's fit calls
  forced; only a search finds a component with no order, so a deduction can
  leave open what a check refuses.
- **`enumerate(&deduced)`** is a cursor (`Enumeration`) over every complete
  order the deduction leaves. It splits the closure with upstream's
  `get_components`, as completing from scratch with the same seeds does,
  searches each component with upstream's `guess_vars` (value 1 first), and
  walks their product with the first component slowest. Its orders are
  therefore `complete_layer_order`'s with every order listed, in the order
  it lists them, which the randomized test checks. Each `next` call takes
  its own node budget and deadline and yields one order, or says the
  enumeration is exhausted, has no order (`Unsatisfied`, the
  `UnsatisfiedComponent` completing would report), or was stopped, in which
  case the next call resumes where it stopped.
  - To resume, `search`'s loop keeps its locals in a struct
    (`constraints::Search`), and `search` itself is now one run of it, so
    every upstream path runs the same loop. The one reordering: on
    backtracking, the loop asks its meter for a node before undoing the
    guess that node revisits, not after, so that a stop leaves the guess on
    the stack. The meter reads nothing the undo changes, so every run
    spends the same nodes and finds the same solutions in the same order;
    resumed one node at a time, an enumeration yields the same orders with
    the same total nodes.
  - A component with no order is reported before any order is yielded,
    instead of backtracking into the components before it: they are
    independent, so it has no order whatever they hold.
  - **`Enumeration::varying(vary, hold)`** (E6) starts the cursor over
    walking only some of its components, every other one held at a given
    order, and `component_order(k)` reads one component's values of the
    order just yielded. The Layer order dialog's solution count lists each
    component's orders this way instead of walking the product of all of
    them. Every constraint joining two components is dead whatever either
    holds, so a varying component's search is the one it has in the whole
    walk: the randomized test checks that each component alone, and two
    together, list exactly completing from scratch's orders for them, whole
    and resumed in slices.
  - **`Enumeration::projected(k, first, hold)`** (E6) walks one component
    for each distinct assignment of some of its variables (the pairs a
    picture reads) and completes each once, so the count of distinct
    pictures never lists the orders that differ only in hidden layers.
    Upstream's search runs over those variables alone (with propagation as
    always), reaching each assignment of them once; there, what is left of
    the component is split with upstream's `get_components` and each part
    searched for one order, so an assignment with none is refuted within
    the part that has none. Each guess tries the held order's value first,
    so the first order yielded is the held one. The search loop itself is
    unchanged, and no upstream path calls this. The randomized test checks,
    for three choices of the variables per component, that the assignments
    yielded are exactly the distinct ones of completing from scratch's
    orders, each once, each order one of the component's, the first the
    held one, whole and resumed in slices.
  - **`Enumeration::lexical(vary, hold, descending)`** (E9) is `varying`
    with each varying component's variables searched in ascending order and
    every guess trying 1 first (2 first when descending): upstream's loop
    over another variable order, so it lists the component's orders, as a
    set, unchanged, in lexicographic order (or its reverse), which is the
    order the dialog's X-ray stepper steps in.
    **`Enumeration::after(order, budget)`** places such a walk on one of its
    orders without searching (`constraints::Search::placed_at`: each
    variable still open when the loop reaches it is guessed with `order`'s
    value and propagated, as the loop guesses), so the next call yields the
    order after it (`Placed::On`); an order the walk does not list places it
    nowhere (`Placed::NotListed`). Each guess asks the budget's meter first,
    as the loop does, so placing stops within a node budget or a deadline
    (`Placed::Stopped`, nothing placed). The walk's only other change is that
    `next` reads its first value from the cursor, 1 unless `lexical` set it,
    so every upstream path and every earlier cursor search exactly as
    before. The randomized test checks, per component and both ways, that
    the walk lists completing from scratch's orders sorted, whole and in
    slices; that placed on each of them it lists exactly the ones after it;
    that one node fewer than placing took, or a deadline already past,
    stops it; and that an order it does not list, or one against a forced
    pair, places nothing.
- **`CheckOptions::prefer_fits`.** The caller vouches that the preferred
  order is a complete order that fits, such as an earlier check's fit or an
  enumerated order. Every component on which it agrees with what the seeds
  force then keeps it without a search, every component the seeds did not
  reach among them. That is sound because a component's live constraints
  read only its own pairs and pairs the open forced, and every constraint
  joining two components is dead. Without the option, a component nothing
  reached keeps the preference only where it is the open's first order;
  elsewhere it is searched again, and falls back to the first order when
  that quick search runs out of nodes. So after the dialog's stepper moves
  to another solution, a preview could reset components far from the new
  constraint (`a_stepper_move_changes_no_cell_the_seeds_did_not_reach`).
- **Roots on every "no".** `CompletionConflict::roots` (so also
  `complete_layer_order`'s conflicts), `CheckNoOrder::roots` and
  `CheckOutcome::Forced { roots }` list the fixed orders and seeds, as
  variables, that the trace behind `error_faces` leads back to: the
  assigned pairs it reaches whose parent is a root. One walk
  (`constraints::traced`) gives both, so `error_faces` is unchanged. Each
  order the walk passes through was implied from orders it also reaches, so
  the roots alone, with the constraints, have no order, and a smallest
  clashing set of seeds lies among them. Where upstream's walk stops short
  (a pair implied in the level that conflicted is not expanded, so its
  faces leave out what implied it), the roots walk on through that pair's
  parent, or a conflict between two implications in one level would name
  the seeds of only one
  (`error_faces_stop_at_orders_implied_in_the_conflicting_level`).

The evidence is the in-crate randomized test
(`checks_agree_with_completing_from_scratch`, now over seven problems and
six stacks tied at random, both table forms): every deduction equals the
check's steps 1–2 and completing from scratch; every enumeration equals
completing from scratch with every order listed, its orders distinct, valid
and carrying the seeds, and the same again resumed in slices of one to three
nodes; checks preferring a vouched-for stepper move agree with completing
from scratch and keep the move wherever it agrees with the seeds' closure;
and the seeds among every "no"'s roots alone still have no order.
The reworked loop leaves upstream's paths as they were (2026-10-23, against
the commit before it): `solver_differential dump` gives 0 differences on the
5 in-repo fixtures and all 484 cpoogle designs; `solver_session_check`
agrees with the old from-scratch answers on 4,788 questions in three modes;
`solve_flat_fold`'s output (through `treemaker flatfold`) is byte-identical
on all 14,000 files of `cp_training_mix_v1`; and `flat_folder_corpus` gives
the counts above, 8,394 of the 8,396 files the oracle answers agreeing and
the same two taco-tortilla counts differing, and one file not finishing,
as before (`treemaker_tree_v1-5gjm9-018843`, stopped after 3 minutes).

That caller-built constraints avoid both arrangement failures above is still
**[derived]**: neither goes through Flat-Folder's arrangement. The `verify`
oracle is the check.

## Origami Simulator (`packages/origami-simulator`)

The vendored reference is `third_party/origami-simulator` at commit
`7855983a613c879c171b2b1557f8cd102d2640cf` (recorded in `src/provenance.ts`,
which also names the solver files the port follows). The dynamic solver is a
faithful port: same relative-position state model, same pass order
(`normalCalc` → `thetaCalc` → `updateCreaseGeo` → `velocityCalc`/`positionCalc`),
same equations. `bench/upstreamParity.bench.ts` drives the vendored page in
Chromium, so solver divergence is measured rather than assumed.

Deliberate divergences, all in fold preparation and all because our inputs are
crease graphs from a CP editor rather than upstream's hand-clean SVGs:

- **`removeDegenerateGeometry` has no upstream counterpart.** Upstream never
  needs one: a zero-area triangle NaNs its `normalize(cross(...))` face-normal
  pass and a zero-length edge divides by a zero rest length, and its inputs
  contain neither. It avoids them through an input-cleanup chain we have not
  ported (`collapseNearbyVertices` → `removeLoopEdges` → `removeDuplicateEdges`,
  `pattern.js:538-547`). Porting that chain is what would let this pass retire.
- **`delaunayFlipRing`.** Upstream's FOLD path calls earcut and keeps whatever it
  returns; only its curved-folding path triangulates for quality (`cdt2d` plus an
  orthogonality-driven swap loop). Deleting this for parity was tried and
  reverted — it made real simulations measurably worse.
- **`triangulateQuad` picks the diagonal by max-min-angle**, where upstream uses
  the shorter diagonal. Identical output on 42 real patterns; kept because it
  also rejects a diagonal falling outside a non-convex quad.
- **`projectFaceTo2D`** picks the projection plane from the face's Newell normal;
  upstream retries earcut on each of the three axis rotations until one returns
  enough triangles. Same intent, fewer earcut calls.
- **Winding restoration after earcut** uses per-triangle signed area; upstream
  finds its first ring edge among the triangles and flips all of them.
- **`edgeKey`/`buildEdgeIndex`** replace upstream's linear `findEdge` scans.
  Performance only: O(E²) → O(E), seconds on a large pattern.
- **Additions with no upstream counterpart:** `ReferenceSolver`, a CPU port that
  runs headlessly in Node and is what golden traces and CI use (upstream is
  GPU-only); `SimulationClock`, a time-budgeted scheduler in place of a fixed
  step count; a WebGL2 mesh renderer drawing from the position texture rather
  than through three.js; and `auxOverlay`, which draws aux lines on the paper
  instead of building them into the mesh. Each line is cut to the flat triangles
  and each cut end placed in its triangle by barycentric weights, which the
  renderers evaluate from the node positions. The solver never sees them, so a
  pattern simulates as if its aux lines had never been drawn, as upstream's SVG
  import leaves out a line of an unknown colour (`typeForStroke`).

Simulator view OBJ export uses `saveSTL.js::saveOBJ`'s flat-sheet UV mapping:
X/Z normalized by one longest span, preserving aspect ratio. It writes the
prepared triangles and the folded positions frozen when the export dialog
opens, with one texture coordinate per vertex. Ori Studio's `[x, 0, -y]` sheet
lift already supplies the vertical orientation. Nonplanar rest meshes and
sheets outside the simulator's XZ plane explicitly cannot export sheet UVs;
there is no automatic unwrap. Camera projection, hidden-face removal, physical
page scale, materials, and two-sided/thick meshes are not part of this export.

Not ported at all: cut edges (`C` is accepted by `normalizeAssignment` and
otherwise ignored; upstream runs `splitCuts` plus a second redundant-vertex
pass), the curved-folding path, the SVG import path, `removeBorderFaces`, and
`foldUseAngles` (upstream infers target angles from an imported folded form when
the FOLD carries no `edges_foldAngle`; our option of that name is dead and reads
the assignment either way).

## ReferenceFinder (`third_party/reference-finder`) — not a port

ReferenceFinder is the one vendored upstream this file's rules do **not** apply
to, and it is listed here so nobody goes looking for the Rust that isn't there.
Robert J. Lang's C++ core, as extended by Mu-Tsun Tsai and Omri Shavit, is
compiled unchanged to WebAssembly by `scripts/build-reference-finder.mjs`
(Emscripten pinned in `scripts/reference-finder-emsdk.json`) into the gitignored
`apps/web/src/generated/reference-finder/`, and the app runs it in a Web Worker
as a black box over its own console protocol — numbers in on stdin, JSON lines
out on stdout. There is no port, so there is no parity surface: nothing to read
upstream before changing, no simpler algorithm to refuse, no
`UnsupportedOperation` to return, and no divergence list to keep. A behaviour
change in ReferenceFinder reaches Ori Studio only by re-vendoring and
rebuilding.

What does apply is the vendoring and pin discipline shared with every upstream:
the pin lives in `upstream-sync.json` (`reference-finder`), the vendored tree is
a curated subset that is never edited, the binary is never tracked, and the
drift check runs through the `upstream-drift` skill. Its oracle,
`tools/reference-finder-oracle`, is a **build-equivalence** oracle, not a parity
oracle — it asks whether our from-source wasm returns the same solutions as
upstream's committed artifact at the pinned commit, which is the question that
can go wrong here (compiler flags, toolchain version, the Safari floor), rather
than whether a transcription matches its source.

## Staying current: two mechanisms, never one

Every pin above is a snapshot of a project that keeps moving. Two separate
things keep us honest about that, and they have **opposite** requirements. Do
not merge them.

| | Parity oracle | Drift check |
| --- | --- | --- |
| Question | Does the port still match the source we ported from? | Has upstream moved into code we depend on? |
| Reference | **Pinned** `vendored_commit` | **Current** upstream HEAD |
| Runs | Every CI build | By hand, roughly monthly |
| On problem | Fails the build | Writes a sync plan, opens an issue |

**The oracle must never be pointed at upstream HEAD.** It is a regression test
on our code. Floating it would break CI for reasons that are not ours, make it
impossible to tell "I broke the port" from "upstream changed", and make the same
commit pass on Tuesday and fail on Thursday.
`tools/oriedita-oracle/build_geometry_oracle.sh` defaults to the vendored
snapshot (`ORIEDITA_SOURCE=${...:-third_party/oriedita}`), which is correct.

**The drift check must never gate a build.** It is a notification. Run it with
the `upstream-drift` skill (`.agents/skills/upstream-drift/`), one upstream at
a time.

`upstream-sync.json` is the source of truth for both, and it tracks two commits
per upstream for this reason: `vendored_commit` is what `third_party/` contains
and what the oracle compiles against, moving only on a real re-vendor;
`last_checked_commit` is how far a drift check has triaged, moving every run.

Two things to know before touching this area:

- **The oracle suites skip silently when their environment variable is unset**,
  so an unconfigured suite and a passing suite look identical. Seven of the
  eight ran dormant in CI for months because of it. `ORACLE_REQUIRED` plus the
  `oracle_env_guard` test in each crate now turns a missing variable into a
  failure. If you add an oracle suite, add its variable to that list.
- **Do not size an upstream delta with GitHub's compare API.** It truncates its
  file list at 300 entries with no error, which has already produced two wrong
  per-module readings. Clone the upstream and diff locally.
- **A failing oracle test does not mean the port is wrong.** The oracle harness
  is a transcription too, and it can transcribe the wrong upstream function.
  The first three failures this CI wiring exposed were all the harness: it
  compared symmetric draw, double symmetric draw, and fishbone against
  `OritaCalc.extendToIntersectionPoint_2` when all three handlers call
  `CreasePattern_Worker_Impl.extendToIntersectionPoint`, which differs by a
  final `withA(s0.getB())`. The Rust was right. Read the upstream *caller*
  before changing kernel code — and note the inverse risk, which is worse
  because nothing fails: if the port and the harness both call the wrong
  function, the test passes while both diverge. Agreement between two of our own
  artifacts is not parity; only `third_party/` is authoritative.

## Defox saved diagram import

Defox/Step-Folder is an additional MIT upstream, pinned in `upstream-sync.json`
and vendored unchanged under `third_party/step-folder`. The diagram importer
uses its saved-state conversion, distortion, and symbol renderer directly in
an isolated worker. A small inert DOM adapter produces SVG, which then passes
Ori Studio's existing SVG sanitizer. The importer does not repeat the layer
search for a saved Defox view. Defox's CP export is used as-is: it labels a
`.cp`'s mountains "V" internally but swaps them back when writing, so its
codes already match Oriedita's (2 = mountain, 3 = valley). The oracle checks a
pleat's codes through that round trip.

Compatibility covers the pinned JSON array format, both linear and cell saved
states, saved view parameters, and symbol types 0–15. Unsupported or malformed
entries are reported individually. Each linked saved view requires one paper
region. Original render metadata is preserved with its fixed SVG; converting
that view through Adjust Pose is explicit. Symbols remain vector pictures,
not editable native annotations. See `tools/step-folder-oracle/README.md` for
comparison tests and the external-corpus harness.

The import gives each step a crease pattern of its own and leaves Edit's alone.
The fold engine is unchanged; import jobs own independent instances and
cancellation state of the existing engine.
