# Show in red where a 3D fold passes through itself

Status: proposed 2026-12-24. Nothing is built. From a Discord feature request
(2026-12-22).

## Goal

When a flat fold can't be layered, Edit shades the two faces at fault in red on
the crease pattern. A 3D fold gives only a text label, or nothing at all.

After this change, a 3D fold that passes through itself shows where:

- **On the crease pattern:** the faces at fault are shaded, in the same red the
  flat fold uses.
- **On the 3D figure:** the same faces are tinted red, and a red line is drawn
  where the paper crosses.
- **On the figure's toolbar:** the warning also appears for crossings that go
  unreported today.

Two bars hold throughout:

- **Red is only drawn for something proven.** If the layer search merely gave
  up, nothing turns red. The flat fold works the same way.
- **A figure with no conflict looks and saves exactly as it does now.**

## What happens today

Measured on 2026-12-24 in the real app and on the local 3D corpus: 96 distinct
patterns, of which 45 fold into a figure and 51 are refused.

A 3D fold can go wrong in three ways:

| What is wrong | Checked today? | What the user sees |
| --- | --- | --- |
| Two faces in different planes pass through each other | **No** | **Nothing.** The fold is reported as fine |
| Paper passes through a face exactly along a crease | Yes | "Crease cuts a face", with a button that selects the creases |
| Two layers each have to lie above the other | Yes | "Layers not ordered", and an X-ray drawing |

There is also a check at each vertex ("Passes through itself"), which marks the
vertex but not the faces.

The first row is the real gap. A folded strip whose last panel goes straight
through its first panel is reported as folded, with no warning. The check was
specified in `research/2026-08-07-3d-fold-feasibility.md` (§4.3) and never built
in Edit. The Fold workspace does have it (`oristudio-fold`, `spatial/contact.rs`).

The kernel also finds some conflicts and then loses them:

- When layer ordering fails, the crease crossings already found are dropped
  (`Solutions::none` in `snapshot.rs`).
- `search_error` in `order.rs` puts the two faces at fault into the `faces` and
  `variables` counts, so they reach the app as meaningless numbers. The other
  path in the same file maps the same error correctly.
- `close_component_hierarchy` throws its contradiction away, because it may come
  from made-up tie-break relations. When a stack has none of those, the
  contradiction is a proof and can be kept.

With those fixed, all three corpus figures that have no layer order can name the
two faces to shade.

This feature was deferred in `3d-folded-state.md` because the web had no flat
outline to fill. That is no longer true: since 359c7d4d4 the render model's
`material` holds every face's outline on the flat sheet and in space.

## Approach

### 1. Ask the right question about layer order

Seven places read `verdict !== 'folded'` as "this figure has no layer order".
That is wrong for a figure that has an order and also has a crossing. The bird
base in the corpus shows "Layer order 1 of 1+" while Spread layers says it has
none.

Add one predicate, `folded3dHasLayerOrder`, which is false only for
`no_layer_order`, and use it in all seven:

- `diagram/capture/linkedPose.ts` (two)
- `diagram/capture/captureFolded.ts`
- `cp-workspace/folded/foldedFigureObj.ts`
- `cp-workspace/folded/folded3dStoredScene.ts`
- `cp-workspace/folded/foldedFigureSpread.ts`
- `cp-workspace/folded/useSpatialFoldedMesh.ts`

This comes first because step 3 adds a verdict. Without it, a figure that gains
the new warning would lose its spread. Tried in the browser with the reads
patched: the bird base then spreads correctly.

### 2. Kernel: keep what is already found

- Report crease crossings even when layer ordering fails.
- Map `search_error`'s two faces to the figure's own face ids.
- Keep the closure's contradiction when the stack has no made-up relations.
  Otherwise discard it, as now.

### 3. Kernel: find faces that cross

A new module in `folding3d/`, run in `session.rs` straight after placement. It
looks at every pair of faces that lie in different planes and share no crease,
and returns the segment where their insides cross.

- It needs only the placement, so it also works when ordering fails, and on a
  layer order sent from the Fold workspace, which Edit draws unchecked.
- It handles concave faces, using the clipping in `interior_spans`. The Fold
  workspace's version is convex only.
- A bounding-box sweep keeps it fast. A throwaway version took at most 1.4 ms on
  a 1,213-face model whose fold takes 650 ms.
- It polls the cancel signal like the other stages.

**Shared with the Fold workspace.** The geometry goes in one function that both
call. Each keeps its own limit: Fold refuses any crossing at all, while Edit
reports only ones that matter. Fold's answers must not change.

**How deep counts.** Three kirigami models that close into a tube cross very
slightly where their two ends meet. That is rounding in the design, not a
mistake, and must stay quiet. Measured as how far the paper pokes through,
relative to the sheet:

| | Poke-through |
| --- | --- |
| The three kirigami seams (62 pairs of faces) | at most 0.07% |
| Bird base | 0.6% |
| Self-intersecting vertex | 3.1% |
| Test strip | 6.3% |

Start at 0.2%, which is 0.4 mm on a 20 cm sheet. This is a small sample, so set
the final value from a wider sweep. It goes in `Fold3dTolerances::DEFAULT` with
the others, with the same kind of test that the gap around it is empty.

Measure poke-through, not how far the faces overlap. By overlap, the seams
(1.4%) look worse than the bird base (0.6%).

### 4. Kernel: what the snapshot carries

- `conflicts`: a list of `{ kind, faces, segment, depth, line }`, where `kind` is
  `faces`, `crease` or `layers`. A `layers` conflict has no segment. Identical
  segments are merged and the list is capped.
- `conflict_faces`: every face involved, uncapped, so the shading is always
  complete.
- `conflict_count`: exact.
- A new verdict, `face_crossing`, ranked just above `folded`. Only figures that
  are called `folded` today can change verdict.

The new fields are left out when empty and default when absent. So a figure with
no conflict saves as it does now, and old files open as before. A file saved with
the new verdict and opened in an older build shows no warning, and cannot spread
until it is folded again.

### 5. Web: the crease pattern

A React-free module, `cp-workspace/folded/folded3dConflictMarks.ts`, turns a
snapshot and its render model into the faces to tint, their flat outlines and
the segments to draw. `cpContradictionFaceFills` takes the outlines, so flat and
3D figures share one red and one drawing path.

### 6. Web: the figure

In `Folded3dWindowLayer.tsx`:

- Tint the faces through `setFaceFills`, which the Fold workspace already uses.
  Ask for `faceRuns` only when there is something to tint, so other figures draw
  exactly as before.
- Draw the red lines in an SVG over the picture, projected with the camera that
  `onFrame` reports for that frame, so they stay locked to the paper while it
  turns. Update them by ref, not React state.
- Draw the line over the paper even where the crossing is buried. The bird
  base's is inside the stack, and tint alone shows nothing there.
- Hide the lines while layers are spread, since the faces have moved. The tint
  stays.

Red never reaches exports, Diagram pictures or shared previews.

A reopened figure gets its red once its render model has been rebuilt, which
already happens when the app is idle.

### 7. Words, translations, analytics

- `face_crossing` uses the existing label "Passes through itself". It is the same
  problem to a user. The sentence counts the places.
- A layer contradiction gets its own sentence: these two layers would each have
  to lie above the other. It must not say they cross.
- Eight locales.
- One new value, `face-crossing`, for the existing fold verdict property. No
  counts.

## Decisions, with reasons

- **Red in both views.** The crease pattern matches the flat fold and is where
  the user fixes the problem. The figure is where they see it, and is what the
  request asks for.
- **A new verdict rather than `folded` plus a list.** `folded` should not be true
  of a figure we know passes through itself.
- **The look needs an eye.** Red over yellow paper reads as orange, and it is
  weak in the X-ray style. The mockup used a tint of 0.42; the Fold workspace
  uses 0.32. Settle it on real pictures before finishing step 6.

## Not in this plan

- Red when the layer search gives up without a proof.
- Drawing hidden parts of the line fainter, or stepping from one crossing to the
  next.
- Changing the layer search itself.

Found on the way, each separate from this work:

- `impossible_3d_shape.osf` cannot be folded, and the 3D path says so. All its
  creases are 180°, so the app folds it on the flat path, which draws it as
  solved. Oriedita gives the same answer: the test both use misses one crease,
  which enters a face through its corner.
- With the corpus switched on, three tests in `non_flat_corpus.rs` fail. Two
  expect an older set of files. The third finds a wrong stacking on
  `byu solar driven.fold`, which Edit refuses before drawing. All 42 layer orders
  Edit does draw pass the same re-check.

## Affected Areas

- `crates/oristudio-cp/src/folding3d/`: new face-crossing module; `session.rs`,
  `snapshot.rs`, `order.rs`, `wire.rs`, tolerances in `folding3d.rs`
- `crates/oristudio-fold/src/spatial/contact.rs`: calls the shared geometry
- `apps/web/src/cp-workspace/`: `folded/` (predicate, marks, notice, spread),
  `Folded3dWindowLayer.tsx`, `adapters/cpFoldedToScene.ts`
- `apps/web/src/diagram/capture/`: the predicate only
- `apps/web/src/engine/oristudioCpTypes.ts`, `analytics/events.ts`, locales,
  `docs/analytics.md`

## Checklist

One PR, in commits that each stand alone.

- [ ] 1. `folded3dHasLayerOrder` in all seven places. Bird base and vertex file
      spread in the browser; figures that spread today are unchanged
- [ ] 2. Crossings kept when ordering fails; both face pairs mapped correctly
- [ ] 3. Shared crossing geometry. Fold's tests pass unchanged
- [ ] 4. Face-crossing check in Edit, its limit set from a sweep
- [ ] 5. Snapshot fields and the `face_crossing` verdict; wasm rebuilt
- [ ] 6. Red on the crease pattern
- [ ] 7. Red on the figure; look agreed on real pictures
- [ ] 8. Words, eight locales, analytics, docs

Tests:

- [ ] Four small strips as fixtures: crosses, crosses exactly on a crease, stops
      just short, only touches
- [ ] A concave face, two faces that share one vertex, and a seam under the limit
- [ ] A crossing is reported when ordering fails, and on a given order
- [ ] A contradiction that involves made-up relations is not reported
- [ ] Corpus before and after: no verdict changes on the 45 that fold
- [ ] Red is absent from PNG, SVG and PDF exports, OBJ, and Diagram pictures

In the browser:

- [ ] The strip, the vertex file, the bird base and the airplane, in Paper and
      X-ray
- [ ] The line stays on the paper while turning, and hides while spread
- [ ] Save and reopen; edit the pattern after folding; undo
