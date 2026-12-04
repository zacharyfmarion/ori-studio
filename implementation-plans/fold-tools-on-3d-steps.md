# Fold tools on 3D steps

## Goal

Let a folder raise a flap to 90°, select a tool such as Pleat or Squash, and use it on layers that lie together on the table or on the raised flap. The rest of the model can stay standing. If the chosen paper is held or a wall blocks the fold, identify the paper responsible in the preview. This follows the scope recorded in the [original 3D Fold plan, decision D6](fold-3d-folds.md#decisions).

## Approach

### Delivered in milestones 1 and 2

Pleat and Squash are available when the selected step contains standing paper. Both tools fix the working plane and the viewed side at the first pick. For Pleat, the second fold follows the material turned by the first. Both placements are saved together, so a refused return or cancelled search leaves the sequence at its parent. The [Pleat fixture](../tests/fixtures/fold-examples/pleat-on-standing-paper.osf) has a branch on the table and a branch on an upright flap.

Squash supports one two-layer flap around an existing folded hinge. The connected working patch can have a concave outline, as happens when raising a corner leaves an L-shaped region on the table. The flat solver finds the flap walls, creases and layer order. The spatial engine checks their attachments, rejoins the patch and verifies every stationary pose and standing angle. For each stage of the squash it runs the existing continuous rotation check against the finite standing faces. It joins the spread and close halves into one sweep so it catches a wall crossing even at the instant the flap stands edge-on.

The [Squash fixture](../tests/fixtures/fold-examples/squash-on-standing-paper.osf) includes table and upright landings, a held flap and a 105° base that crosses a moving wall during closing. A [native regression](../crates/oristudio-fold-wasm/tests/spatial.rs) checks that mid-fold crossing independently. The [opposite-corner fixture](../tests/fixtures/fold-examples/squash-beside-raised-corner.osf) builds the same pocket in both orders and compares every material face and its final pose.

The folded viewport draws the squash’s crease rays in the same diagram pens as a flat step. The hinge, spine and vertex guides follow the selected flap through the camera and spread layers. Each visible segment is clipped to the flap’s material faces and to paper in front of it.

The [canvas tests](../apps/web/src/fold/canvas/foldStandsFlow.wasm.test.tsx) exercise picks, previews and commits. The [fixture tests](../apps/web/src/fold/document/foldTechniqueFixtures.wasm.test.ts) build the examples through the worker's engine calls, and the [example replay suite](../apps/web/src/fold/document/foldExamples.wasm.test.ts) checks each saved step's fingerprint.

### Starting point at 57ee89c5c

The selected step's geometry controls the rail. A landed flat step offers the tools again even if an ancestor was 3D. During replay the rail can provisionally use the path's angled steps until the result arrives. The desktop rail, phone sheet, keyboard selection and automatic replacement of a tool already in hand share this rule. A second restriction lives in the engine. Its compound queries and commits refuse a spatial parent with `placed_parent`. Pleat has its own flat-scene check in TypeScript. [Tool catalog](../apps/web/src/fold/tools/foldToolCatalog.ts) · [Cursor state](../apps/web/src/fold/canvas/placed/foldNodePlaced.ts) · [Selection and fallback](../apps/web/src/fold/canvas/foldToolGate.ts) · [Bridge dispatch](../crates/oristudio-fold-wasm/src/bridge.rs)

| Surface | Tools available at the start | Work identified |
| --- | --- | --- |
| Fold group in the screenshot | Valley, Mountain and Precrease on a selected plane, subject to their normal constraints | Pleat, inside/outside Reverse, Crimp, Squash, Petal, Rabbit ear and Swivel. Both reverse variants share one button. |
| Sinks | Flat closed-point constructions | Open sink, Closed sink and Unsink need the point's full pocket and its layer order. |
| Model | Turn over and Rotate | Adjust order needs a plane-aware order editor. Collapse changes the model's existing crease assignments and needs its own spatial semantics. |
| Other supported actions | Divide line, line constructions, Unfold to step, Repeat and Import CP already have 3D paths | Repeat separately refuses to mirror a compound onto a 3D parent. Enable mirroring as each family gains support. A single-target tuck already works as a Valley/Mountain landing in the supported flat-landing cases. Multi-target tucks are a further extension. |

The existing picker identifies the material face, the plane and the side seen at the first click. Rust's `PlaneLayers` can read the layers of that plane. Its boundary deliberately hides the other face of a crease that leads off the plane. That is useful for locating a line but insufficient for deciding whether a flap is free. The spatial tuck shows how to combine a shared flat construction with whole-model attachment, landing and order checks. [Placed picking](../apps/web/src/fold/canvas/placed/useFoldPlacedPicking.ts) · [Plane layers](../crates/oristudio-fold/src/spatial/layers.rs) · [Spatial tuck](../crates/oristudio-fold/src/spatial/fold/tuck.rs)

### Initial feasibility checks

At `57ee89c5c`, all **35 native bridge tests** across `spatial`, `spatial_queries` and `spatial_placements` passed. They cover the current compound refusals, querying a raised plane, tucked landings and replay of layer choices. [Spatial bridge tests](../crates/oristudio-fold-wasm/tests/spatial.rs) · [Query tests](../crates/oristudio-fold-wasm/tests/spatial_queries.rs) · [Placement tests](../crates/oristudio-fold-wasm/tests/spatial_placements.rs)

I also tried two pleats through the native bridge on a unit square. Raise the strip below `y = 0.25` by 90° and pleat the paper above it. Repeat from a fresh square, this time raising the paper *above* that line so the pleat is worked vertically. In both cases I supplied a mountain at material `y = 0.65`, then a valley at material `y = 0.85` seeded on the turned tip at `(0.5, 0.94)`. Both finished with four faces, two planes, three ordered overlaps and the original 90° crease. Replaying each sequence from a fresh bridge reproduced its canonical state. I supplied the two legs by hand. The remaining Pleat work is deriving them from the user's picks, showing the preview and saving them as one step. [Current Pleat implementation](../apps/web/src/fold/tools/pleat/pleatEngine.ts)

### Delivery sequence

1. **Ship Pleat first.** Use the first material pick to fix the working plane and its side for both lines. Locate both lines in the starting pose. After leg one, transport the return line and tip witnesses through the moving faces into the intermediate state. The current return uses a global 2D model line, so supply a material-anchored line and reference face that the spatial bridge accepts. Resolve both fold letters from the appropriate face. Run both legs through the existing swept collision and placement checks, keep both placement choices, and commit one Pleat step only after both succeed. Cover Swap, both viewing sides, a blocked second leg and cancellation during order search. The two experiments above become positive fixtures. [Pleat tool](../apps/web/src/fold/tools/pleat/pleatStep.ts) · [Spatial op resolution](../crates/oristudio-fold-wasm/src/spatial/mod.rs)

2. **Prove the compound-fold design with a raised Squash.** Pick a closed two-layer flap in a raised plane, squash it within that plane, and keep the adjacent base stationary. Pair it with two failures, one where another panel holds a moving wall and one where standing paper occupies the opening. Run flap recognition, scoring, block construction and local order completion in the working plane. Preserve the original face and crease ancestry when applying the splits to the whole sheet, including adjoining faces. Inspect attachments using the full crease graph. Preserve the poses, open angles and orders of unaffected paper. Pass the result through the existing spatial gate and flat normalization. Promote the construction to shared code only where the flat and spatial fixtures agree. [Compound pipeline](../crates/oristudio-fold/src/compound/mod.rs) · [Scoring and landing](../crates/oristudio-fold/src/compound/pieces.rs) · [Squash](../crates/oristudio-fold/src/compound/squash.rs) · [Spatial validity](../crates/oristudio-fold/src/spatial/mod.rs)

   **The main feasibility question is clearance during the fold.** Flat compounds validate the end state. Their animation can depict motions that let a seam open for illustration. The spatial sweep checks a rigid turn about one axis. For multi-block tools I recommend preserving the flat compound's landing rules and adding an explicit check for interference from standing paper. Start with stationary off-plane paper. Prove clearance with an exact check or a conservative bound on the moving region for that construction. Reject ambiguous clearance with a specific reason. A valid first milestone accepts a free upright flap and refuses the blocked counterpart even when their final pictures would both pass. If the bound rejects the free fixture, use that result to scope a family-specific motion model before enabling Squash. Proving a continuous path for arbitrary articulated pockets is a larger research problem. [Compound motion](../crates/oristudio-fold/src/compound/motion.rs) · [Single-axis sweep](../crates/oristudio-fold/src/motion/mod.rs) · [He and Guest, *On rigid origami I*](https://arxiv.org/abs/1803.01430)

3. **Extend the remaining techniques by family.** Reuse the plane-aware landing from the Squash work. Start with inside/outside Reverse, then Crimp, which adds a second line and moving strip to the pocket construction. Extend Squash to drawn hinges, closed pockets and multiple plies. Petal needs the hinge and kite creases across the selected layers. Rabbit ear and Swivel need plane-relative directions for their rays, with Swivel's edge and crease-pair inputs covered too. Finish the sink family with closed-point recognition, pocket choice and Unsink replay. For each family compare the flat answer with the same construction on a raised plane, including refusals, openings and order choices. Each family can ship when its supported constructions pass. [Compound implementations](../crates/oristudio-fold/src/compound) · [Existing worked examples](../tests/fixtures/fold-examples)

4. **Handle Adjust order and Collapse independently.** Adjust order can proceed alongside the fold work. Let the user pick a stack, solve its plane's order with the existing constraint problem, keep all other planes' relations fixed, and validate the combined order against the whole model. Reuse the spatial import's material witnesses for replay and check the dialog's face mapping. Collapse needs a separate fixture and design decision because it currently reimports a flat crease pattern. My proposed first case changes named creases in one plane and preserves every unselected standing angle. Test whether the resulting model closes consistently and how its orders are chosen. Keep general multi-plane collapses for a separate milestone. [Adjust order bridge](../crates/oristudio-fold-wasm/src/io/reorder.rs) · [Spatial order witnesses](../crates/oristudio-fold/src/import/spatial.rs) · [Collapse](../crates/oristudio-fold/src/collapse.rs)

Once these cases work, a useful extension is a standing tab attached to a moving block. Try carrying the tab rigidly when every attachment agrees on its motion, checking it against the rest of the model throughout the fold. A pocket whose two walls *start* in different planes and must open or close together needs coordinated hinge motion. Give that case its own fixture and feasibility study. [Existing single-hinge attachment walk](../crates/oristudio-fold/src/spatial/fold/moving.rs)

### What counts as a working tool

- Enable selection from the rail, phone sheet and shortcut together. The first pick fixes the plane. A later pick on another plane explains which pick to change and keeps the valid picks. Recheck the tool when stepping, branching, undoing or reopening a file. Keep locked and read-only steps protected.
- Preview and Apply must agree on the moving faces, openings, order options and refusals. Exercise both panes, including a front/back orbit between picks. Keep failed probes and two-leg previews out of the step tree. Verify the folded picture, crease pattern and step card against the committed state.
- Store a material point inside the reference face, the side or orientation required by the construction, and choices keyed by material witnesses. Resolve the plane afresh on replay. Preserve existing flat files and fingerprints. Check that an older reader locks a spatial op it cannot interpret. Teach Repeat to mirror the new fields for each eligible family. [File compatibility tests](../apps/web/src/fold/document/foldSequenceFile3d.test.ts) · [Repeat's independent restriction](../apps/web/src/fold/repeat/repeatOperation.ts)
- Exercise a fold next to a wall, the same fold on the wall, paper held by a second attachment, an obstructed motion, multiple legal orders, and a return to flat. Check save/reopen and undo/redo against canonical state. Compare order-search and preview times on an existing multi-ply example before expanding support.

## Affected Areas

Most work belongs in `oristudio-fold`, its WASM bridge, and the shared Fold frontend. Each release needs the relevant worker queries for analysis, action geometry, family-specific choices, preview and commit. Run the existing flat fixtures, native spatial tests, rebuilt Fold WASM tests and a browser authoring flow for the enabled family. Run the diagram corpus when changing the pictures captured for diagrams.

## Checklist

- [x] Trace tool availability through the UI, worker and engine.
- [x] Run the current spatial bridge tests and verify two pleat constructions.
- [x] Deliver Pleat as a single, replayable 3D step.
- [x] Demonstrate a free raised Squash and the held and obstructed counterexamples.
- [x] Reproduce the opposite-corner squash in both orders and verify its projected crease and hinge guides.
- [x] Enable the remaining compound families with their query, replay and Repeat coverage.
  - [x] Share the material-plane extraction, landing and swept clearance checks across compound steps.
  - [x] Route reverse, crimp, vertex and sink queries, stored choices and commits through that plane.
  - [x] Capture and persist the plane in the authoring tools and mirror it when repeating a step.
  - [x] Exercise the enabled families on standing paper and compare their geometry with flat controls.
  - [x] Verify that a point-to-point reverse on stacked flaps starts with the picked flap, offers both flaps in Layers, and leaves the other tip in place. [Stacked-flap fixture](../tests/fixtures/fold-examples/stacked-reverse-on-standing-paper.osf)
- [x] Land Import CP on a raised anchor using the paper side visible in the folded pane. An edge-on choice keeps the pattern or folded figure originally selected. A linked update reuses the step’s saved side.
- [ ] Deliver plane-specific Adjust order and establish the supported Collapse behavior.

The standing-paper examples cover both orientations, both reverse and crimp kinds, fan and crease-pair swivels, drawn and multi-ply squashes, the closed hat pocket, a multi-target tuck, both sink pockets and unsink. The hat has four orders on its flat patch and two that clear its standing brim corner. The order chooser tests the whole assembly before numbering those choices.
