# Show in red where a 3D fold passes through itself

Status: built 2026-12-24. From a Discord feature request (2026-12-22). The
sections below say what was built; "What happened before" is what it replaced.

## Goal

When a flat fold can't be layered, Edit shades the two faces at fault in red on
the crease pattern. A 3D fold gave only a text label, or nothing at all.

Now a 3D fold that passes through itself shows where:

- **On the crease pattern:** the faces at fault are shaded, in the same red the
  flat fold uses.
- **On the 3D figure:** the same faces are tinted red, and a red line is drawn
  where the paper crosses.
- **On the figure's toolbar:** the warning also appears for crossings that went
  unreported.

Two bars hold throughout:

- **Red is only drawn for something proven.** If the layer search merely gave
  up, nothing turns red. The flat fold works the same way.
- **A figure with no conflict looks and saves exactly as it did.**

## What happened before

Measured on 2026-12-24 in the real app and on the local 3D corpus: 96 distinct
patterns, of which 45 fold into a figure and 51 are refused.

A 3D fold can go wrong in three ways:

| What is wrong | Was it checked? | What the user saw |
| --- | --- | --- |
| Two faces in different planes pass through each other | **No** | **Nothing.** The fold was reported as fine |
| Paper passes through a face exactly along a crease | Yes | "Crease cuts a face", with a button that selects the creases |
| Two layers each have to lie above the other | Yes | "Layers not ordered", and an X-ray drawing |

There was also a check at each vertex ("Passes through itself"), which marked the
vertex but not the faces.

The first row was the real gap. A folded strip whose last panel goes straight
through its first panel was reported as folded, with no warning. The check was
specified in `research/2026-08-07-3d-fold-feasibility.md` (§4.3) and never built
in Edit. The Fold workspace did have it (`oristudio-fold`, `spatial/contact.rs`).

The kernel also found some conflicts and then lost them:

- When layer ordering failed, the crease crossings already found were dropped.
- `search_error` in `order.rs` put the two faces of a contradiction into the
  `faces` and `variables` counts, so they reached the app as meaningless numbers.
- `close_component_hierarchy` threw its contradiction away, because it may come
  from tie-break relations of ours. Where none are involved, it is a proof.

This feature was deferred in `3d-folded-state.md` because the web had no flat
outline to fill. Since 359c7d4d4 the render model's `material` holds every face's
outline on the flat sheet and in space.

## Approach

### 1. Ask the right question about layer order

Seven places read `verdict !== 'folded'` as "this figure has no layer order".
That is wrong for a figure that has an order and also has a crossing. The bird
base in the corpus showed "Layer order 1 of 1+" while Spread layers said it had
none.

One predicate, `folded3dHasLayerOrder`, is false only for `no_layer_order`, and
all seven use it:

- `diagram/capture/linkedPose.ts` (two)
- `diagram/capture/captureFolded.ts`
- `cp-workspace/folded/foldedFigureObj.ts`
- `cp-workspace/folded/folded3dStoredScene.ts`
- `cp-workspace/folded/foldedFigureSpread.ts`
- `cp-workspace/folded/useSpatialFoldedMesh.ts`

It comes first because step 3 adds a verdict. Without it, a figure that gains the
new warning would lose its spread.

### 2. Kernel: keep what is already found

- Crease crossings are reported and marked even when layer ordering fails.
- When a search comes back with nothing, `order::explain` asks whether two layers
  prove there is nothing to find. It closes only the relations the paper forces,
  so nothing that follows from a coupling's cut can count.
- When two do, the reason is `contradictory_layers` and names them. That is
  `contradictory_seeds` when two creases say it outright, as before.
- `search_error` keeps no pair. The search has guessed by then, so what it runs
  into is where one guess failed. Its counts are real counts now.
- One pair is marked, the one the reason names, however many there are. A flat
  fold does the same. Marking one per separately stacked part gave the airplane,
  which is symmetric, lopsided marks.

**A crash found on the way.** When the relations run in a circle inside one stack
of nine or more layers, `ChainPermutationGenerator::next` read past the end of
its digits, and the app showed "unreachable" instead of a figure. It now answers
that there is no arrangement (see PORTING.md).

### 3. Kernel: find faces that cross

`folding3d/face_crossing.rs` runs in `session.rs` after placement. It looks at
every pair of faces in different planes and returns the stretch where their
insides cross.

- It needs only the placement, so it also works when ordering fails.
- A figure sent from the Fold workspace brings its layer order, and gets both
  this check and the crease check, like a searched one. The crease check takes it
  up to 0.13 s, on 1,132 faces. Left out to save that, a crossing right on a
  crease was found or missed by rounding: one strip at 360 sizes and turns was
  called folded 107 times.
- Faces that share a crease are included. Past a crease the paper goes on, so
  they can cross too.
- It handles concave faces. The Fold workspace's version was convex only.
- A sweep over bounding boxes keeps it fast: at most 6.8 ms on the models tried,
  up to 2,637 faces.
- It polls the cancel signal like the other stages.

**Shared with the Fold workspace.** Where two faces meet, and how deep, is one
piece of geometry that both call. Each keeps its own limit: Fold refuses any
crossing at all, while Edit reports only ones that matter. Fold's answers did not
change: 3,000,000 random pairs of faces, none different.

**How deep counts.** Kirigami models that close into a tube cross very slightly
where their two ends meet. That is rounding in the design, not a mistake, and
stays quiet. Measured as how far the paper pokes through, relative to the sheet:

| | Poke-through |
| --- | --- |
| Deepest kirigami seam | 0.076% |
| Bird base | 0.91% |
| Self-intersecting vertex | over 3% |
| Test strip | 6.25% |

The limit is 0.2%, which is 0.3 mm on a 15 cm sheet
(`Fold3dTolerances::poke_through_relative`). A corpus test fails if any model
lands between half of it and four times it.

What is measured is the paper, not the face. A panel can go through right beside
its own crease, where the face has next to nothing on one side, so the paper is
followed over the crease. Paper that ends there, or turns back, does not count.

### 4. Kernel: what is sent

- The render model carries `conflict_faces` and `conflict_lines`. Stretches of one
  line that touch are merged, so layers of one sheet draw one line. The lines are
  capped at the 1,024 longest; the faces are not.
- A line is known by the planes it lies in, two at a time. A crease through a face
  lies in three, and either of its panels can be the one that rounding leaves a
  hair past the face, so it goes by all of them and is drawn once. The tests on
  Windows found this, where the numbers round differently.
- The snapshot carries only the verdict. `face_crossing` is new, with an exact
  count of the lines, and ranks just above `folded`. So only figures that were
  called `folded` can change verdict.

The render model is never saved, so nothing about the red is. The new fields are
left out when empty. A file saved with the new verdict and opened in an older
build shows no warning, and cannot spread until it is folded again.

### 5. Web: the crease pattern

`cp-workspace/folded/foldConflictFaces.ts` turns a figure into the flat outlines
to shade, from the flat fold's contradiction or from the render model.
`cpConflictFaceFills` draws both kinds, so they share one red and one path.

### 6. Web: the figure

`cp-workspace/folded/folded3dConflictMarks.ts` reads the tint and the lines off
the render model. In `Folded3dWindowLayer.tsx`:

- The faces are tinted through `setFaceFills`, which the Fold workspace already
  used. The mesh records its faces only when there is something to tint, so other
  figures draw exactly as before.
- `Folded3dConflictLines.tsx` draws the lines in an SVG over the picture. They are
  placed by the camera each frame was drawn at, as it is shown, so they stay on
  the paper while it turns. No React state is involved.
- The line is drawn over the paper even where the crossing is buried. The bird
  base's is inside the stack, and tint alone shows nothing there.
- The line thins with a small window as the creases do.
- The lines are hidden while layers are spread, since the faces have moved. The
  tint stays.
- Paper that passes through itself is drawn at its true depth
  (`Folded3dMesh.perspectiveDepth`), as spread paper already is. The window's
  usual depth is right at a triangle's corners and slightly off between them,
  which put the seam of two crossing panels as much as 22 px beside the line.
  Every other figure keeps the depth it had.

Red never reaches exports, Diagram pictures or shared previews.

A reopened figure gets its red once its render model has been rebuilt, which
already happens when the app is idle.

### 7. Words, translations, analytics

- `face_crossing` uses the existing label "Passes through itself". It is the same
  problem to a user. The sentence counts the lines.
- `contradictory_layers` gets the sentence `contradictory_seeds` had: "Two faces
  each have to be above the other, so no stacking can satisfy both." Before, such
  a fold only said its layers could not be put in order.
- Eight locales.
- One new value, `face-crossing`, for the existing fold verdict property. No
  counts.

## Decisions, with reasons

- **Red in both views.** The crease pattern matches the flat fold and is where
  the user fixes the problem. The figure is where they see it, and is what the
  request asks for.
- **A new verdict rather than `folded` plus a list.** `folded` should not be true
  of a figure we know passes through itself.
- **A tint of 0.42.** The Fold workspace uses 0.32, which is weak over yellow
  paper. On a figure drawn see-through, because its layers could not be ordered,
  the tint is fainter; the crease pattern shows the same faces plainly.
- **Marks stay until the pattern is folded again.** Editing the pattern does not
  move them, as with a flat fold, and the outdated figure fades with its line.

## Not in this plan

- Red when the layer search gives up without a proof.
- Drawing hidden parts of the line fainter, or stepping from one crossing to the
  next.
- Changing the layer search itself.

Found on the way, each separate from this work:

- That usual depth can also show paper that is behind other paper.
  `stacked_rectangles.fold` folds without a crossing, but at some angles a wedge
  of a hidden panel shows through the one in front, 21 px wide in a 766 px
  window. True depth draws it right, and draft PR #630 draws every 3D figure that
  way; once it lands, `Folded3dMesh.perspectiveDepth` can go. It would change nine
  of the 38 local figures without a crossing. In the other eight, nothing wider
  than 3 px could be seen at 15 angles.
- `impossible_3d_shape.osf` cannot be folded, and the 3D path says so. All its
  creases are 180°, so the app folds it on the flat path, which draws it as
  solved. Oriedita gives the same answer: the test both use misses one crease,
  which enters a face through its corner.
- With the corpus switched on, three tests in `non_flat_corpus.rs` fail, as they
  did before. Two expect an older set of files. The third finds a wrong stacking
  on `byu solar driven.fold`, which Edit refuses before drawing. All 42 layer
  orders Edit does draw pass the same re-check.

## Affected Areas

- `crates/oristudio-cp/src/folding3d/`: `face_crossing.rs` and `conflicts.rs` are
  new; `session.rs`, `snapshot.rs`, `order.rs`, `constraints.rs`, `model.rs`,
  `wire.rs`, and the limit in `folding3d.rs`
- `crates/oristudio-cp/src/folding/permutation.rs`: the crash
- `crates/oristudio-fold/src/spatial/contact.rs`: calls the shared geometry
- `apps/web/src/cp-workspace/`: `folded/` (predicate, marks, notice, spread),
  `Folded3dWindowLayer.tsx`, `Folded3dConflictLines.tsx`,
  `adapters/cpFoldedToScene.ts`
- `apps/web/src/paper3d/`: `folded3dMesh.ts`, `folded3dWindow.ts` and
  `foldedMeshSource.ts`, for the depth crossing paper is drawn at
- `apps/web/src/diagram/capture/`: the predicate only
- `apps/web/src/engine/oristudioCpTypes.ts`, `analytics/events.ts`, locales,
  `docs/analytics.md`, `PORTING.md`

## Checklist

One PR, with the crash fix in a commit of its own.

- [x] 1. `folded3dHasLayerOrder` in all seven places. Bird base and vertex file
      spread in the browser; figures that spread today are unchanged
- [x] 2. Crossings kept when ordering fails; a contradiction names its two layers
- [x] 3. Shared crossing geometry. Fold's tests pass unchanged
- [x] 4. Face-crossing check in Edit, its limit set from a sweep
- [x] 5. Render model fields and the `face_crossing` verdict; wasm rebuilt
- [x] 6. Red on the crease pattern
- [x] 7. Red on the figure; look agreed on real pictures
- [x] 8. Words, eight locales, analytics, docs

Tests:

- [x] Small strips, built in the test code: crosses, crosses exactly on a crease,
      stops just short, only touches
- [x] A concave face, faces around one vertex, and a seam under the limit
- [x] A crossing is reported when ordering fails, and on a given order
- [x] A crease through a panel is one line and one verdict at 36 sizes and turns,
      searched or given its order
- [x] Layers nothing proves wrong are left unmarked
- [x] Corpus before and after: no verdict changes on the 45 that fold. The five
      that already had a warning are the ones now marked, and nothing else is
- [x] Red is absent from everything that leaves the canvas: the figure's SVG, PNG
      and OBJ, the pattern's SVG and PNG, and the saved project. A test holds the
      picture that exports, previews and the Diagram share to the one the figure
      would have with nothing wrong

In the browser:

- [x] The strip, the vertex file, the bird base and the airplane, in Paper, X-ray
      and Wireframe
- [x] The line stays on the paper while turning, and hides while spread
- [x] The two panels meet on the line, from 40 angles in Chromium and three in
      WebKit
- [x] Save and reopen; edit the pattern after folding; undo and redo
