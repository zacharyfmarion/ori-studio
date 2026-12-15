# Fold Collapse: fold angles

## Goal

Let a Collapse fold creases part way.

- The Collapse tool window gets the Fold angle row that Fold's valley and
  mountain already use. It holds the angle in hand, 180° by default.
- A click sets a crease, existing or new, to the letter **and** the angle in
  hand. So a crease's angle is set the same way its letter is set now.
- A Collapse with any crease short of flat lands as a 3D state, the way Import
  CP lands a pattern with angles.

A 3D Collapse goes through Edit's 3D gate, as an import with angles does, and
the gate refuses a vertex whose angles don't close. The foldability markers
(`fold-collapse-foldability-markers.md`) then draw Edit's closure marker and
sentence at that vertex, with no checking code of Collapse's own. This plan
builds on the markers build (branch `claude/collapse-foldability-markers`) and
starts after it lands.

## Approach

### What exists

- **Fold angles in Fold.**
  - The Fold angle row (`fold/tools/foldAngleWindow.ts`) is a `SliderRow` with
    detents at 0/45/90/135/180 and an exact field.
  - Valley and mountain ops store the angle in degrees (`FoldPlainOp.angle`).
    Absent means 180. `canonicalFoldAngle` rounds to Edit's 1e-7°.
  - The angle is one-shot: it resets after a commit and on Escape, "so a
    forgotten angle never makes the next fold 3D".
- **3D from a pattern (Import CP).** A pattern with angles goes through this
  chain:
  1. `ImportKind::Folded { letter, magnitude }`.
  2. `Imported::Spatial`.
  3. Edit's gate: closure at every vertex, loops, planes, paper crossing paper.
  4. `ImportedSpatial::ordered(carried, deadline)`: a carried order; else the
     empty order when no paper stacks; else Edit's search (10 s).
  5. The order is stored as `orderJson` and replayed with no search.
- **Collapse is flat end to end.**
  - `folded(letter)` emits only Mountain and Valley.
  - `ImportedPattern::new` refuses an open crease (`import_folds_in_3d`).
  - The bridge's held Collapse (`Source::Collapse`, `Held.pattern`) is flat.
  - Replay lands `Normalised::Flat`.
  - The tool reads the preview through `flatSceneOf`, so on a 3D state it has
    no pieces to pick.
- **Edit's 3D check.** `dispatched_camv` sends any vertex with a crease short of
  flat to its 3D pass.
  - That pass checks closure to 1e-6° and reports Edit's closure errors (does
    not close, with how far off; rigid; no angle closes).
  - The web draws them with Edit's ✕ and says "The creases here do not close
    up: X° off".
- **Angle badges.** On Fold's crease-pattern pane, an instruction line that
  carries `degrees` is already badged by Edit's badge layer, behind Edit's
  labels switch (`foldCreaseAngleBadgeInputs`).
- **3D picks.** Fold's picks on a 3D state read each plane as a flat scene
  (`fold/canvas/placed/foldPlacedPicking.ts`). That is the input Collapse's
  piece index takes today.

### Assessment: wiring, no new architecture

The angle itself is small. The work is landing a Collapse in 3D, and Import CP
already has every piece of that. Collapse plugs into those pieces instead of
building its own. Five seams are new:

1. **The engine's Collapse holds an `Imported`**, flat or 3D, instead of an
   `ImportedPattern`. `retime`, `add_marks` and the hold's pieces need 3D
   versions.
2. **The bridge's held Collapse and its replay** take the 3D branch that a 3D
   `cp-jump` already has.
3. **The tool picks on a flat picture today.** On a 3D preview it picks through
   the 3D pane's plane-at-a-time index.
4. **The markers build's check model takes the angle.** An open fold goes in as
   Red1/Blue2 at its magnitude, and Edit routes its vertex to the 3D pass. This
   is the "closure errors come naturally" part: the gate refuses, and the marks
   go with its refusal, as the markers build does for flat refusals.
5. **Edit's 3D gate trusts the vertices the Collapse doesn't touch** (D15). It
   stops at the first flat-rule violation anywhere in the pattern, and the
   markers build's Phase 0 found such violations from rounding noise on landed
   designs.

**Limit: typed angles rarely close a vertex.** Typed angles close only where the
geometry allows round numbers:

- a stack folded part way as one: Crease through all layers, every layer at the
  same angle;
- collinear creases;
- a crease from edge to edge.

A general vertex closes only at angles that come out of its own geometry,
checked to 1e-6°, and nobody types those. Such a vertex keeps Edit's closure
error until a solver sets the rest of it (Later).

Edit's one-unknown hint ("Set this crease to … and this vertex closes") never
appears either: a Collapse sets every crease, so no vertex has an unknown.

### Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | The angle in hand uses Fold's own Fold angle row: the same `SliderRow`, label, detents, exact field and wording as a valley's. Its range is 1° to 180°, as for a fold along a line, and it has no reach. | One concept, one control in the Fold window. A Collapse moves no single flap, so there is no reach to show. At 0° nothing folds; Auxiliary is the letter for that. |
| D2 | Valley and Mountain take the angle. With Auxiliary in hand the row stays in place, disabled. | Changing the letter moves nothing. |
| D3 | The angle goes back to 180° when the Collapse is committed or cleared, as a fold's angle does. | A forgotten angle never makes the next Collapse 3D. |
| D4 | A click sets each piece it reaches to the letter and angle in hand. A piece already set to exactly those goes back to what the parent has. Anything else changes. | Today's letter rule, with the angle as part of what is in hand. A folded crease clicked with its own letter at 90° opens part way; at 180° it is unchanged, as today. |
| D5 | Each `creases` and `newCreases` entry stores `angle` in degrees (Edit's 1e-7°), only when the crease is short of flat. `newMarks` never carry one. There is no `spatial` flag, no version bump and no key-registry change. | Absent means 180°, so every saved Collapse keeps its bytes and its fh1. The entries themselves show whether the Collapse is 3D; a cp-jump needs `spatial` only because its angles sit inside its pattern text. The registries check top-level keys only, and the entry readers learn `angle`. |
| D6 | A 3D Collapse is stacked the way the same Collapse is folded flat. Its flat orders are offered in turn to the 3D gate as carried orders, and the first one accepted is used. Edit's search runs only when none is accepted, or when the Collapse does not fold flat at 180°, and it gets Import CP's budget. One order, as every 3D state has. | Opening a hinge shouldn't restack paper that didn't move. A preview reruns on every click, so it shouldn't search. The gate checks any carried order, and one that fails falls through to the next. All of this is Import CP's `ordered`. |
| D7 | Hold still works on a 3D Collapse as on a flat one. The paper lit by the pin, and the most-paper default, are read from 3D poses. | The import already resolves the held point before the 3D split. Read flat, a crease opened part way leaves both its sides in one piece, which is wrong in 3D. |
| D8 | The crease pattern pane picks as always. The folded pane shows a 3D preview in 3D, and clicks on it go through the 3D pane's plane index. A refused Collapse shows the flat parent with its markers, as today. | Fold's own 3D picks read each plane as a flat scene, which is what Collapse's piece index already takes. |
| D9 | The check model takes an open fold as Red1/Blue2 at its magnitude; precreases stay out. As in the markers build (its D1, D2), Edit's marks never refuse on their own: Edit's 3D gate refuses (a vertex that doesn't close, one it can't evaluate, a cut, a loop that doesn't meet), and Edit's marks at the vertices the Collapse touches go with that refusal, each with Edit's marker and sentence. Edit's info verdicts never refuse. | One line in the model. The gate is Import CP's own, with Edit's 1e-6° closure bar. A fully set Collapse leaves Edit nothing to be unsure of; a test says so. |
| D10 | Gate refusals that are not about one vertex (paper through paper, a loop of faces that doesn't meet) put Edit's ✕ at their points, with a sentence each. No layer order found is a sentence only. | Same as the markers plan's D4 for flat import refusals. |
| D11 | Once landed in 3D, the window says "Folds in 3D." | There is one order, so nothing to count. |
| D12 | The Collapse branch of `fold step added` gains `open_creases`, bucketed like `new_creases`. | Enough to tell whether angles get used. Refusals already carry their code. |
| D13 | A Collapse still needs a flat parent. After a 3D Collapse, the next Collapse waits for flat paper. | A Collapse on a 3D parent needs its own design (`fold-tools-on-3d-steps.md`). |
| D14 | This ships as its own draft PR, based on the markers branch (`claude/collapse-foldability-markers`) and retargeted to main when that merges. | #797 merged on 2026-12-11; the markers are the next thing in QA, and this is a feature of its own. |
| D15 | For a Collapse, Edit's 3D gate leaves out the flat rules at vertices the Collapse doesn't touch (`CollapseDerived::touches`). The engine's own check passed those when the parent landed, and they hold only full folds, so no closure check applies there either. Everything else the gate asks (closure, cuts, loops, placement) runs as on import. Import CP keeps its gate as it is. | `admit` returns at the first flat violation in the whole pattern (`camv.flat.first()`). The markers build's Phase 0 found Check4 violations from rounding noise on 128 landed flat states (imported 22.5° designs), so without this a 3D Collapse on those models would be refused at a vertex it never touched. The gate is Ori Studio's own code (`folding3d`), not a port. |

### Engine

`crates/oristudio-fold`, `crates/oristudio-fold-wasm`.

- **Entries** (`collapse.rs`).
  - `CollapseCrease` and `CollapseNewCrease` gain `angle: Option<f64>` (serde
    default, skipped when None).
  - `CollapseCrease` also gains `deny_unknown_fields`, like its siblings, so an
    engine that doesn't know a key refuses it instead of dropping it.
  - An angle must be finite and strictly between 0 and 180, and never on an
    Auxiliary entry. Anything else is `invalid_input`.
  - As built: "strictly between" is after rounding to Edit's 1e-7°, and short
    of Edit's flat snap (1e-6° from 180°), so an angle the import would read
    as a full fold does not read either. The entries check this as they
    are read (serde `try_from`), which the bridge turns into `invalid_input`.
    An entry made in code is checked again by `derive`, which refuses it as
    `collapse_angle_invalid { list, index }`; only Rust callers can meet
    that code. Stored angles are written back as Edit's unit gives them, so
    two spellings of one angle store one.
- **Merging** (`canonical`). A crease's `What` becomes its letter and its
  magnitude in units. Pieces at different angles never merge, and two
  overlapping entries at different angles are named twice.
- **Derive** (`derived_input`, `changed`, new creases). A letter with an angle
  becomes `ImportKind::Folded { letter, magnitude }`. Without an angle it stays
  Mountain or Valley, as today.
- **Collapse's own check** (`check_vertices`) skips any vertex with a crease
  short of flat, since flat rules don't apply there. Edit's gate checks those
  vertices on import, so replay is still fully checked.
- **Landing** (`Collapsing`).
  - It holds Import CP's `Imported`: flat as today, or 3D. A 3D one also holds
    its flat twin, the same input read with every angle at 180°, when that
    twin folds flat.
  - `retime` and `add_marks` gain 3D versions on `ImportedSpatial`. They touch
    only `made_at` and the marks, never geometry.
  - `replay` dispatches on flat or 3D.
  - As built: the twin is held as its input and imported only when an order
    is chosen (`Collapsing::ordered`), never on replay, so a replay costs one
    import, as a flat one does. `pattern()` became `flat()`, which is None in
    3D; `replay` and `collapse()` answer `CollapseLanded`, flat or 3D. Marks
    are added after the gate admits the pattern, so the 3D `add_marks` checks
    them as the gate would have, and refuses as the import would. The flat and
    3D versions share `pattern::retime` and `crease_marks::add_read`.
- **Order** (D6). `ImportedSpatial::ordered` is called with the twin's
  completions as `Fold3dGivenOrder`s. A flat state's `orderJson` is already
  that witness form: sheet points plus FOLD `faceOrders`.
  - As built: the twin's first 16 orders (`TWIN_ORDERS`), each its forced
    pairs plus one pick, since each refused one costs a gate run and a
    preview reruns on every click. A twin that does not import or complete
    offers none, and the search orders the Collapse. The answer's
    `OrderSource` is Import CP's: `carried` means the twin's order.
- **Hold** (D7, `import/hold.rs`).
  - Pieces of a 3D Collapse are grouped by 3D pose, by the same rule
    (`SAME_MOTION`).
  - The most-paper default needs the 3D placement, so a 3D Collapse with no pin
    first finds the point from the admitted placement, then reads the import
    holding that point.
  - As built: the hold module's pieces and most paper are generic over a
    face's motion (`hold::Motion`: an `Isometry` flat, a `Pose` in 3D, its
    pose after the lifted previous isometry), with the same tie rules. `read()`
    leaves a 3D most-paper hold to `Imported::new`, which admits the pattern
    with the root continued, reads the point from its poses
    (`most_paper_spatial`), and imports again holding that point. So opening
    such a Collapse admits it twice; its replay, which holds the stored point,
    once. Import CP never asks for the most paper.
- **Bridge** (`io/imports.rs`, `io/collapse.rs`, `bridge.rs`, `resolve.rs`).
  - `open_collapse` lands a 3D Collapse the way `open_carrying` lands a 3D
    import (`hold_spatial`, with `FoldCollapseOpened.spatial` set). Its source
    stays `Source::Collapse`.
  - `collapse_op` writes the 3D order (`spatial_order_json`).
  - A stored Collapse with an angle replays the way a 3D `cp-jump` does, through
    `land_after`'s 3D branch.
  - Layer opening, rehold, Adjust order and Repeat stay refused on a Collapse.
  - As built: a 3D Collapse is held as a 3D import is (`HeldSpatial`), which
    now holds the op its step stores (`JumpOp`, a `spatial` jump or a
    Collapse) instead of a jump's fields, so `pick` lands either and
    `collapse_op` answers a 3D Collapse's op with no choice. Its answer is
    a 3D import's (`count` 1 of 1, exact; no `components`; `nodes` 0;
    `spatial: { order, others }`) plus the Collapse's `held`. The replay
    needed nothing new: `Bridge::apply` already landed a 3D Collapse
    (`Resolved::SpatialView`) through `Collapsing::replay`, which is
    `ImportedSpatial::replay`, the same strict read `land_after`'s 3D branch
    makes, with no search; a stored order that decides no stack is refused
    (`import_order_broken`). After a 3D state a Collapse is refused
    (`placed_parent`), opened or replayed (D13). The Layer order dialog,
    its pin and a choice are thrown on a 3D Collapse as on any 3D import
    (the caller's mistake), not refused.
  - `spatial.order` is Import CP's word, so a Collapse is `carried` whenever
    the gate takes the twin's order, including when nothing stacks in 3D
    (the book's fold opened to 90° is `carried`, with an empty stored
    order); `unstacked` only when the twin offered none it took.
- **Check model** (`kernel.rs`, from the markers build). An open fold goes in as
  Red1/Blue2 at its `FoldMagnitude` (`checked_color` is the one place that
  decides what enters). Everything else stays as the markers build has it: the
  marks are kept at the vertices the Collapse touches, and `touches` already
  counts a change of magnitude alone.
  - As built: `checked_color` became `checked_line`, which answers the
    colour and, for a fold short of flat, its `FoldMagnitude`; a letter at 0°
    is a precrease and stays out. Edit's 3D findings are `kind:
    "SpatialClosure"`, `severity: "error"`. Which rule depends on the vertex:
    a vertex of one or three folds that does not close is `rule: "Rigid"`,
    with Edit's sentence "Vertex cannot fold: it is rigid, so every crease
    here must be 0 degrees" (the book's top layer alone at 90° across its
    folded edge is one: Edit's rigidity test is taken at the angles given,
    where three folds that miss have no freedom left); four or more that
    miss are `rule: "Closure"` with `residual_degrees`. So the "closure
    finding" for the top layer alone is Edit's Rigid one. Its sentence says
    more than is true there (the paper could fold along the book's edge
    alone), which the web stage should word around, or leave as Edit's.
- **Gate** (D15, `oristudio-cp/src/folding3d/admit.rs`). An option on
  `admit_with` that skips the flat rules at the points a caller trusts. Only
  Collapse's 3D landing passes it; Import CP's call is unchanged.
  - As built, and where the plan was wrong: skipping the flat rules is not
    enough. On a disk the loop gap is the product of the vertex holonomies,
    and a flat vertex off exact has one as large as its Kawasaki error. With
    the markers build's test vertex (nudged 6.5e-8 of the sheet) and a corner
    folded to 90°, the gate's flat rules refused at the vertex; with them
    skipped, it refused `LoopNotClosed`, the gap 1.733e-7 rad against the
    1e-7 bar. Nudges of 3e-8 and 1.5e-8 refused the same way at the flat
    rules; unnudged, the gap was 2.4e-16 and it was admitted. So
    `admit_trusting(segments, face, tolerances, trusted)` also allows the
    loop gap the residual its vertex cycles measure at the trusted vertices,
    summed (`LoopGap::vertex_residuals`, new): that much more rotation, and
    `√2` times that much more offset relative to the span, the most a turn
    that size moves a point of the paper. The sum is reported as
    `Fold3dDiagnostics::trusted_residual_radians`. `admit_with` is
    `admit_trusting` with nothing trusted, so Import CP's gate is unchanged.
  - Fold's own hinge check (validity 4) needs no slack, contrary to the
    design: a trusted vertex's folds are all full, so its holonomy turns paper
    about the vertex's own normal and tilts no face across a hinge. Tried:
    the test lands with the hinge bar unchanged.
  - Trust is threaded as a predicate over the input's points
    (`Imported::trusting`, `Admitted::trusting`, `edit::judge`), and a
    Collapse trusts every vertex its derived pattern does not touch
    (`!CollapseDerived::touches`). Only the landing trusts: any later
    admission of the state (a 3D op after it) trusts nothing, so a 3D step
    after such a Collapse is refused at the same vertex. Pinned by
    `a_3d_step_after_a_trusted_collapse_trusts_nothing`
    (`oristudio-fold-wasm/tests/collapse.rs`): after a Collapse that trusts
    a nudged vertex, a precrease across the standing corner is refused at
    that vertex (`flat_foldability`); after the same Collapse of an exact
    vertex it lands. Carrying the trust on is Later.

### Web

- **Document** (`foldSequenceDocument.ts`, `foldSequenceFile.ts`).
  - `angle?` goes on the Collapse's crease and new-crease entries.
  - The readers accept `angle` only when `canonicalFoldAngle` keeps it and it is
    short of flat. Otherwise the step locks, as for any key it can't read.
  - The writer writes `angle` only when it is present.
- **Engine calls** (`foldEngineIoCalls.ts`). Copy `angle`. The calls copy
  request fields one by one, so any field not copied is dropped silently.
- **Tool state** (`foldToolState.ts`). Add `collapseAngle` (default 180) and
  `setCollapseAngle`. It goes into `foldToolInputKey`, and resets on commit and
  when Escape clears the Collapse.
  - As built: it resets wherever Collapse lets go of what it holds
    (`COLLAPSE_LET_GO`: a commit, the tool put down, another step shown) and
    on Escape's rung (`clearCollapse`), which Undo does not bring back: it is
    a setting, as the letter is, not part of the creases set.
- **Picks and lines** (`creaseCollapsePicks.ts`, `creaseCollapseStretches.ts`,
  `creaseCollapseInput.ts`).
  - Picks and new lines gain `angle?`.
  - `setPiece` and `clickPiece` compare letter and angle (D4).
  - Neighbours merge only at the same angle, and the request keys include the
    angle.
  - Where the paper shows its back, the letter flips as today; the angle never
    does.
  - As built: a pick or line keeps `angle` only when it folds short of flat
    (`collapseAngleOf`: rounded as a step stores it, past Edit's flat snap,
    never on Auxiliary), so a flat Collapse asks for and keys exactly what it
    did. A new line's pieces carry its angle, so a click compares a new line
    the same way as a crease the paper has. Every layer a line or a click
    through all layers sets takes the angle in hand, its letter flipped where
    the paper shows its back.
- **Window** (`creaseCollapseToolWindow.ts`, `FoldCreaseCollapseControls.tsx`).
  - The Fold angle row goes under "Set to". It is built by a small
    `collapseAngleControl` beside `foldAngleControl`, which shares the format,
    detents and wording but has no reach.
  - The row is disabled with Auxiliary in hand and when read-only.
  - Status "Folds in 3D.", plus the 3D refusal sentences.
  - As built: the two rows share one builder (`foldAngleRow`: label, format,
    exact entry, steps), the detents of a line's row with none blocked, and
    the smallest turn (`FOLD_ANGLE_SMALLEST_TURN`), so the range is 1° to
    180°. The row stays where it is with Auxiliary in hand, disabled; Insert's
    held-still window shows it disabled too. The sentences: a vertex that does
    not close is Edit's own sentence when one vertex is marked ("The creases
    here do not close up: 30° off."), counted when several are; the paper
    passing through itself, no shape paper can take, and no order found (or
    too slow to find) are one sentence each.
  - Edit's sentence for `Rigid` ("This vertex is rigid, so every crease here
    must be flat") says more than is true at a Collapse's vertex, as the
    engine's note above found: the book's top layer alone at 90° is marked
    `Rigid`, and the paper there could still fold along the book's edge
    alone. The window words around it: "The creases at the marked point
    can’t fold part way."
- **Crease pattern pane** (`useFoldCreaseCollapseMarks.ts`). Each set line short
  of flat carries `degrees`, so Edit's badge layer badges it as it does a 3D
  state's open folds.
  - As built: a 3D landing's pattern carries the same angles on its open
    folds, which are exactly the creases the Collapse sets (its parent is
    flat), so each would be badged twice. While Collapse is in hand the
    pattern's creases are drawn without their angles
    (`foldLineWithoutAngle` in `useFoldCanvasPaint`): one badge per line
    set, from the first click, whether or not the preview has landed.
- **3D preview.**
  - The path rule (`isAngledFoldOp`, or a sibling `foldShowsPlaced` asks) counts
    a Collapse with an angle, so the pane turns 3D while the preview lands
    rather than a beat after.
  - `useFoldCreaseCollapseTool` builds its index from the creases of whatever is
    shown, flat or 3D.
  - As built: the sibling is `isAngledCollapseOp` (an angle short of flat on
    any crease or new crease), which `foldPathHoldsAngle` asks beside
    `isAngledFoldOp`. A landed preview's own summary already turned the pane
    3D; the path rule is what keeps a committed 3D Collapse, and a file
    replaying one, from showing flat while it lands.
  - As built: the hook takes the folded pane while it is 3D (`placed`: the
    picture's map at the frame the 3D pane settled on, null until it
    settles, and its scene; null while the pane is flat). The pieces are
    always the step on screen's creases; on a 3D preview their layers are
    read through the step on screen's paper, which the Collapse folds, so
    Crease through all layers on the crease pattern sets what lies together
    there. Phase 2 left the folded pane picking nothing on a 3D preview
    (`foldedIndexed: false`, hit-tested past the 3D routing); D8 below
    replaced that.
- **Folded pane in 3D** (D8).
  - Picks and hover go through `foldPlacedPicking.ts`: the plane's flat scene
    feeds `collapsePieceIndex`.
  - The piece under the pointer lights the way a located line does
    (`foldPlacedLocatedLine`).
  - The pin's lit paper uses the 3D pane's tool fills (`foldPlacedToolFills`).
  - As built: on the folded pane the canvas hit-tests Collapse through
    `foldPlacedHitTest`, as every Fold tool picks on a 3D state, and hands
    the plane index it found to Collapse's `hitTest`; the crease pattern
    goes on through `hitIn` (`useFoldCanvasVerbs`). `creaseCollapsePlaced.ts`
    reads the pieces on that plane (`collapsePlanePieceIndex`): the plane's
    flat scene feeds `collapsePieceIndex` as planned, with two changes the
    plane needs. Each image keeps only the stretches the frame draws on its
    face (`foldPlacedVisibleSegment`, the rule Repeat's axes and the vertex
    guides keep), and it is read from the side of its face the eye sees.
  - As built, against the plan: the piece under the pointer lights along
    those visible stretches, not `foldPlacedLocatedLine`. A located line is
    drawn across the plane at rest whatever covers it, so a stretch hidden
    behind paper that stands would be picked, and lit, on the paper in front
    of it. The crease pattern's hover through all layers lights on the model
    by the same rule (`collapseLitPlaced`). On the 3D folded pane, through
    all layers sets what lies together in that plane: the preview's layers,
    where the crease pattern reads the step on screen's.
  - As built: the pin reads the engine's pieces on the picture's faces
    (`collapseHoldPiecesPlaced`; nothing until every face is named once),
    holds the paper under a click on either pane, and lights the pieces on
    the model through a `regions` tint added to `foldPlacedToolFills`. The
    piece held is drawn at the picked strength and the one under the pointer
    at the hover strength, in the face-pick ink, as a flat pane lights its
    regions. The crease pattern lights its pieces as ever, and the held
    face's dot shows on both panes once the Collapse lands.
  - As built: New mode puts no end on the 3D folded pane. A line is drawn
    on flat paper, the crease pattern's or a flat folded pane's.
  - A refused Collapse needed no code. Its step is null, so the preview is
    let go (`useFoldToolPreview`), the state view shows the step on screen
    flat, and the markers draw through it as before.
    `collapseToolFlow.wasm.test.tsx` covers the pick, the pin and the
    refusal end to end over the real engine.
  - As built, after review: each change to a Collapse (a click on either
    pane, the pin's, the order shown) used to let its preview go before the
    next was asked: the session went `landed`, `idle`, `working`, `landed`,
    so the folded pane showed the step on screen flat in between and the 3D
    frame settled again after. The tool now says its next step is `coming`
    (something set, its answer or the op of the order shown still asked),
    and `useFoldToolPreview` keeps the session's last landing until the next
    supersedes it, as it does for a line tool's next step. A refusal,
    nothing set, or an op that does not come back (now `failed`, not
    `working` for ever) lets it go; the session drops it itself when the
    step on screen changes. Enter still waits: the tool has no step while
    it is coming. What a Collapse holds still is read only once its own step
    has landed (`landedHere`), never on the landing kept for other creases.
    The crease pieces a plane reads are not gated: they are the parent's
    creases and the lines drawn, read where the picture on screen draws
    them, which is what a click meets. The 3D flow test now paints through
    `useFoldStateView` and asserts the session never goes `idle` between
    two landings and every view stays 3D; without the fix it fails on both.
  - While the next preview is `working`, the landing kept on show is a
    state the session has let go (`dropPending`), as Repeat's and Unfold to
    step's kept landings are. Its scene and landmarks were asked while it
    was held and stay cached, but a new ask of it would meet `unknown_state`,
    which the session takes for a lost replay (`reland`). The 3D picking
    makes one when an orbit settles on a plane's other side. So the state
    view says when what it shows is let go (`shownLetGo`), and
    `useFoldPlacedPicking` reads what was answered of it and asks nothing
    more until a state the engine holds is shown. Both are tested
    (`useFoldStateView.test.tsx`, `useFoldPlacedTools.wasm.test.tsx`; the
    latter fails with the guard taken out). Left as it was: Repeat's own
    ask for a drawn line's roots of the state shown, and the view's
    landmarks asked again if the marks change in that moment.
- **Refusals and markers** (`collapseProblem` in `useFoldCreaseCollapseTool.ts`,
  and the markers hook).
  - Edit's 3D findings get Edit's shapes and sentences.
  - `import_not_foldable_3d` puts Edit's ✕ at its points.
  - `import_3d_no_order` is a sentence.
  - As built: the gate's `reason` picks the sentence. `flat_foldability` is
    the flat rules at a vertex whose folds are all flat, so it reads as a
    flat Collapse's refusal does, by rule shape; Edit's findings or a closure
    code read as a vertex that does not close; `local_crossing` as the paper
    passing through itself; every other code as no shape paper can take.
    Edit's 3D findings and the gate's points are drawn by the markers hook
    unchanged, on both panes: Edit has no shape for a closure finding, so
    each is its ✕, as is the paper passing through itself.
- **Analytics** (`events.ts`, `trackFold.ts`): `open_creases` (D12).
  - As built: counted at the commit from the op as stored (`trackCommitted`):
    the `creases` and `newCreases` entries that carry an angle, on
    `new_creases`' ladder, so `<=0` is a flat Collapse. Documented in
    `docs/analytics.md`.
- **Insert** (`fold/rebase/foldOpPoints.ts`, `foldReseat.ts`, from #799). A
  precrease put in before a 3D Collapse goes into its pattern open, as before
  a flat one, so the Collapse keeps its angles and its order is recorded
  again on the faces the crease cuts.
  - As built: no code. The entries are lines, copied whole with their
    `angle`. The refine pass keeps each cut part at its face's pose and reads
    overlap where the parts lie, so it records a 3D order's pairs again
    exactly as a flat one's. The thought of leaving a 3D Collapse's order as
    stored, as an Import CP's own order is left, is wrong: an import replaces
    the paper, so no inserted crease reaches its pattern, while a Collapse
    takes the crease. Left as stored, the order no longer lands: a face's
    witness can lie on the crease, and the parts it cuts off have no side.
    The end-to-end Insert test shows both on the quartered sheet's second
    fold opened to 90° (`foldRebase.wasm.test.ts`): written, it lands 3D and
    the same, its two pairs become three; left as stored, it breaks.
- **Strings**: new ones in all 8 locales.

### Later

- **Solving angles.** Set one crease and let the rest of its vertex follow.
  Edit solves one unknown at a vertex; a degree-4 vertex needs its other three
  creases solved together.
- **A Collapse on a 3D parent** (`fold-tools-on-3d-steps.md`).
- **Choosing among 3D orders.** No 3D state offers a choice today.
- **Trust carried past the landing (D15).** Keep the trusted points on
  `SpatialParts` and pass them, less any vertex the new fold touches, to
  `Admitted::trusting` in `spatial/fold/land.rs`, `precrease.rs` and
  `compound.rs`, so a 3D step after a trusted Collapse is not refused at a
  vertex neither step touched.
- **The cost of a click on a 3D preview.** Each open re-imports the pattern:
  with no pin it runs Edit's gate twice, imports and completes the flat twin
  before it knows whether the 3D state stacks any pair, tries up to 16
  carried orders, and may search for up to 10 s, with no cancel ticket, so
  stale work holds the worker. Measured once in the browser: the Crane
  example's Pattern 21 (74 creases, imported flat), a new crease through all
  layers at 90° (36 creases set), answered "Folds in 3D." 321 ms after the
  click, its order carried with no search. A design whose flat twin offers no
  order would search; if that proves slow, skip the twin when nothing stacks,
  give a preview's open a shorter search budget, or give it a cancel ticket
  as pleat and placement searches have.
- **The window's height.** The Fold angle row adds 42 px to Collapse's
  window. In New mode the window reaches its height cap in a viewport under
  about 880 px tall, and the status line's words go under the docked
  Cancel/Collapse row: hidden at 820 px, 5 px of them at 860 px, all shown
  from 880 px. On the markers build they show at 820 px. Moving the status
  into the dock only moves what hides (the rows above it would), so a fix is
  in the window's room — its height cap, or what it scrolls away first — not
  in where Collapse's rows sit.

## Affected Areas

- `crates/oristudio-fold/src/collapse.rs`, `import/mod.rs`, `import/spatial.rs`,
  `import/hold.rs`, `kernel.rs`
- `crates/oristudio-cp/src/folding3d/admit.rs` (D15)
- `crates/oristudio-fold-wasm/src/io/{imports,collapse,wire,jump}.rs`,
  `bridge.rs`, `resolve.rs`
- `apps/web/src/fold/document/foldSequenceDocument.ts`, `foldSequenceFile.ts`,
  digest tests
- `apps/web/src/fold/engine/foldEngineIoCalls.ts`, `foldEngineIoWire.ts`
- `apps/web/src/fold/tools/foldToolState.ts`, `foldAngleWindow.ts`
- `apps/web/src/fold/creaseCollapse/*` (picks, stretches, input, window, tool
  hook, marks hook, hold hook)
- `apps/web/src/components/fold/creaseCollapse/FoldCreaseCollapseControls.tsx`
- `apps/web/src/fold/canvas/placed/foldShownPlaced.ts`, `foldPlacedPicking.ts`
  (read only), `foldPlacedOverlays.ts` and `useFoldPlacedOverlays.ts` (a
  `regions` tint)
- `apps/web/src/fold/canvas/useFoldCanvasVerbs.ts`, `useFoldToolPreview.ts`,
  `apps/web/src/components/fold/canvas/FoldCanvas.tsx` (D8 wiring),
  `useFoldPlacedToolDrop.ts` (no toast for Collapse's own 3D step)
- `apps/web/src/analytics/events.ts`, `trackFold.ts`
- `apps/web/src/fold/rebase/foldReseat.ts` (its notes), `foldRebase.wasm.test.ts`
- `apps/web/public/locales/*/tools.json`

## Checklist

Phase 1: engine
- [x] Entries: `angle`, `deny_unknown_fields`, validation
- [x] Merge by letter and angle; overlapping entries at different angles are named twice
- [x] Derive `ImportKind::Folded`; Collapse's own check skips 3D vertices
- [x] `Collapsing` holds `Imported` plus the flat twin; 3D `retime`, `add_marks`, `replay`
- [x] Order carried from the twin, else Edit's search (D6)
- [x] Hold: pieces and most paper by 3D pose (D7)
- [x] Bridge: open, op and replay of a 3D Collapse
- [x] Check model: open folds at their magnitude
- [x] Gate: flat rules left out at vertices the Collapse doesn't touch (D15); Import CP's gate unchanged
- [x] Tests:
  - a 3D Collapse on a parent with a vertex nudged off exact elsewhere (the
    markers build's test vertex) lands, and an import of the same pattern is
    still refused;
  - a book fold's crease set to 90° lands 3D and replays identically;
  - Crease through all layers at 90° across a folded edge lands 3D;
  - the top layer alone at 90° across a folded edge is refused with a closure
    finding at that vertex;
  - a Collapse with no angle keeps its bytes and its state;
  - an angle on Auxiliary, or ≤ 0, or ≥ 180, is refused;
  - a carried order the gate refuses falls through to the search;
  - the pinned face keeps its place, and a crease opened to 90° divides the
    pieces;
  - Edit's `CheckCamv` on the same segments gives the same diagnostics;
  - no info verdict comes from a fully set Collapse

Phase 2: web, on the crease pattern pane
- [x] Document read/write and digest: an old Collapse's fh1 is unchanged
- [x] Engine calls copy `angle`
- [x] Tool state: the angle in hand, reset on commit and clear
- [x] Picks and lines carry the angle (D4)
- [x] Window: Fold angle row, "Folds in 3D.", 3D refusal sentences
- [x] Badges on the crease pattern pane; path rule; index from a 3D preview
- [x] Markers for Edit's 3D findings and the gate's points
- [x] Analytics `open_creases`; strings in 8 locales
- [x] Insert before a 3D Collapse keeps its angles and its order

Phase 3: the folded pane in 3D
- [x] Picks and hover through the plane index (D8)
- [x] The pin's lit paper on a 3D preview

Validation
- [x] `cargo fmt --check`, clippy, and `cargo test -p oristudio-fold` and `-p oristudio-fold-wasm`, each run alone
  - clippy `-D warnings` on `oristudio-cp`, `oristudio-fold --features kernel`
    and `oristudio-fold-wasm`; tests, each crate alone: `oristudio-cp` 1,212
    passed, `oristudio-fold --features kernel` 1,007 passed (26 ignored),
    `oristudio-fold-wasm` 268 passed (1 ignored).
- [x] `npm --workspace @treemaker/web run build:oristudio-fold-wasm`; `creaseCollapse.wasm.test.ts`
  - the bridge rebuilt to the same bytes (e2d2aa08…), as the replay's own
    rebuild from the same sources did.
- [x] vitest (creaseCollapse, document, digest, window), tsc, eslint, prettier, `i18n:check`
  - again after the review's fixes: `src/fold/`, `src/components/fold/`,
    `src/analytics/`, `src/cp-workspace/diagnostics/`, 387 files and 3,699
    tests passed.
- [x] Replay every landed Collapse on this Mac (the replay797 harness): identical before and after
  - 803 files, 810 sequences, 21,126 steps on both sides (main's bridge
    070ba95e…, this branch's e2d2aa08…): no difference in any step,
    sequence, link or file, all 105 Collapse steps landing on both. No saved
    Collapse carries an angle yet. The harness's controls show it sees a
    change: the 96 saved Collapses it asked again at 90° all differ (the 9
    that only open do not, as they should not), and so do all 410 steps of
    20 files replayed under a deliberately changed digest.
- [x] Browser, light and dark (the lead's: no agent here drives the browser):
  - a second click on a Collapse previewed in 3D keeps the 3D picture up,
    no flash to the flat step and no refit, until the next one lands;
  - a hinge at 90°: lands 3D, the held face stays on the table, badges show;
  - a vertex that doesn't close: ✕ and sentence on both panes;
  - commit, then reload: it replays;
  - Undo works;
  - Escape resets the angle
  - as run, on this branch's dev server at 1280 × 820: the book's crease set
    to 90° lands 3D with the held face on the table and a 90° badge; set to
    mountain and back to valley, the panes' DOM never left 3D, the view cube
    stayed and the zoom stayed at 29% (13 mutation batches watched; the badge
    changed in 66 ms); the pin, armed and clicked on the crease pattern and
    then on the standing half of the 3D model, moved the held face each
    time, lit in the face-pick ink; the top layer alone at 90° put Edit's ✕
    at the vertex on both panes and disabled Collapse; Enter committed the
    step (`"angle":90` in the saved op), and the project saved to text,
    reloaded and reopened replayed it in 3D; Cmd+Z undid a pick and then the
    committed step, Cmd+Shift+Z brought it back in 3D; Escape let the creases
    go and put the angle back to 180°; no console errors. Light and dark
    captured headless for the hinge, through all layers, the refusal and the
    pin. Found: the window's height (see Later).
- [x] QA (2026-12-14): a Collapse that lands 3D goes down without the
  "needs flat paper" toast. Its step landed on screen before its commit put
  it down, so the 3D gate (`useFoldPlacedToolDrop`) put it down first and
  said why. The gate now asks the canvas whether it is committing
  (`FoldCanvasVerbBinding.committing`) and stays quiet for its own step; a
  3D state reached any other way still says why.
