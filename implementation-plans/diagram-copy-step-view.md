# Diagram: Copy view from another step, in the Step pane

## Goal

Zach, 2026-12-10, on `milk_bodo_haag.osf`: "I want to be able to apply the
exact same orientation as another step in the diagram view, both in 2D and
3D views, but especially in 3D views. In steps 36–41 I want the exact same
view angle, but I had to do it really manually and it was super annoying."

Today the only way to match two 3D steps is to drag each one by eye. The
file shows the result: steps 36–41 were posed by hand to look alike, and
their whole view rotations are still 1.9°–8.6° apart (pairwise, measured
from the saved cameras). Nothing on screen helps get closer:

- Pose's corner readout and the Step pane's View row show yaw and pitch only,
  in whole degrees (`diagram/pictures/cameraDegrees.ts`). A 3D camera also has
  an `orient` (Set Upright and Turn Model write it), so the same picture can
  read very differently: step 36 reads yaw −29°, pitch −118°; step 40 reads
  yaw +66°, pitch −115°; yet the two are 4.8° apart.
- No field takes a 3D camera, and no verb copies one.

This plan adds a **Copy view from** row to the Step pane's Pose section: pick
a step, press Apply, and the step open in Pose takes that step's view, once.
The view is matched by the paper the two steps share, in 3D, folded flat and
as a crease pattern, through one reusable, well-tested pose carry.

## Approach

### Copy view from, in the Step pane

The row sits in the Pose section of the Step pane (`DiagramStepPose.tsx`),
which shows while a step is open in Pose. It comes after the rows that turn
the picture (Rotation, Side) and before the ones about its layers (Held
face, Layer order, Spread layers).

- A stacked row, as Layer order's is: the label "Copy view from" on top, and
  under it a dropdown and an **Apply** button. The pane is 280 px wide, too
  narrow for the label beside both.
- The dropdown starts on **Previous step (36)**, the nearest numbered step
  before this one, over any turn or rotate symbol between them. It goes back
  to Previous step whenever another step opens: it is not saved.
- Its list: Previous step first, then every other step that can give this
  one its view, in diagram order (Step 35, Step 36, Step 38…). Each entry
  shows its step's thumbnail, as the step's card draws it: the whole
  picture, fitted to the box. Thumbnails are drawn only while the list is
  open, and each only once its row comes near the list's view, as a card
  waits for the steps grid's (`useNearView`): a list of 182 steps paints the
  15 or so it shows, not all of them as it opens.
- Previous step is held with its reason when that step cannot give its view
  ("Step 34 is flat", "This is the first step"). The dropdown then starts
  empty, "Choose a step", and Apply waits for a choice.
- Steps that cannot give a view are not listed. With none to list, the row
  stays, held, with the reason ("No other step is shown in 3D"), so the rows
  under it never move. A flat fold shown in Perspective keeps the row, held
  ("Not for Perspective yet"), so turning Perspective on below it moves
  nothing.
- **Apply** gives this step the chosen step's view at once, as one undo
  step, "Apply view". When the chosen step's view is already this step's,
  Apply is held: "Same view as step 36". When too little of the paper lines
  up to say which way the model went, Apply is held with that reason. Both
  are known before the press wherever reading the two models is cheap (see
  below); otherwise the press finds out, records nothing, and says so beside
  the button.
- It is a one-off: nothing links the two steps afterwards, and a later pose
  of either step is its own.
- A phone's Step drawer is the same pane, so the row is there too. It is not
  in the Pages view's Layers inspector, which shows the pose's main rows
  only (`main`).
- Simulated steps, uploads, References steps and Defox pictures have no row:
  their Pose section is a different one.

For 36–41: open 37 in Pose and press Apply, since the dropdown already says
Previous step (36). Press `]` for 38 and press Apply again, up to 41. Each
copy matches the paper exactly, so the run ends up with 36's view
throughout: one click per step.

### How a view is carried: by the paper

Two steps hold different paper still, so equal numbers can show the model
two different ways:

- a flat linked pattern is folded holding a face of its own crease pattern,
  and face 1 is a different piece of paper in each step's pattern
  (`poseCarry.ts`'s header);
- a 3D linked pattern holds its step's own face on the table;
- a Fold state is drawn on Fold's table, but an import after a 3D state
  re-lays the model on it (`crates/oristudio-fold/src/import/mod.rs`,
  `ImportedPattern::rebase`) — the milk's steps 35–46 are such imports.

So the view is never copied as numbers. The target takes the pose that puts
the most paper where the source shows it, the cards between them applied.
This is the flat pose carry a new linked step already starts from
(`carriedFlatPose`, `diagram-pose-carry.md`), made to work between any two
steps and given a 3D counterpart. One vote serves both:

- **The vote** (shared, `paperVote.ts`): the same 48 × 48 grid of samples,
  nudged off round numbers, over the paper; each sample's face in each
  step's map (bucketed, even-odd); each sample's implied pose; the pose most
  samples agree on (within 1°), its share `kept`, and nothing below 30 %
  (`LEAST_KEPT`). Two papers of different sizes (0.5 %) are not one paper.
  `carriedFlatPose` keeps its signature and its behaviour on it: its tests are
  the regression net.
- **Flat** (`poseCarry.ts`): each face's 2 × 2 map from the paper onto the
  page, as today. The source's page is its stored picture's faces
  (`flatPageOf`); the target's fold is its own page with its turn taken off
  (`foldOfPage`), or its live fold. When the vote finds the paper did not
  move (no turn, within 0.005°), the carried turn is the source's stored turn
  with the cards applied in exact degrees, so 33.333° copies as 33.333°, not
  the vote's 0.01°.
- **3D** (`spatialPoseCarry.ts`): each face's frame in the model the camera
  looks at — the 3 × 2 least-squares map from the face's sheet points
  (`material.sheet`) onto its model points (`material.positions`),
  orthonormalised, with the normal `e_x × e_y`: always a proper rotation, so
  3D needs no rule for a face's back. Each sample implies `Q_i = F_T · F_Sᵀ`;
  the vote's winner, averaged (`nearestRotation` of the sum), is `Q`, with
  `p_T ≈ Q · p_S` on the shared paper.
- **The 3D camera**: the source's yaw and pitch, and
  `orient_T = V0ᵀ · C · V0 · orient_S · Q_simᵀ`, where
  `Q_sim = SIM · Q · SIMᵀ` is `Q` in the sim basis the camera turns
  (`toSimBasis`), `V0 = viewRotation(yaw_S, 0)` lays the table out as the
  source's camera does, and `C` is the cards (below). Then
  `viewRotation(T) · Q_sim = P · C · Pᵀ · viewRotation(S)`, `P` the source's
  pitch: with no cards the shared paper shows the same way on screen, and
  each card turns the picture the source shows. The frame centres on the
  model's centroid and sizes from its radius, so only the rotation matters.
  When there are no cards and `Q` is the identity (to 1e-9), the camera is
  the source's, bit for bit.
- **A crease pattern** is the paper itself: its turn, side and Flip creases
  follow in closed form from the source's and the cards, with no vote.

What the target keeps of its own: in 3D its zoom and its side; flat its
layer solution and presentation. Zach asked for the same view angle, and
zoom frames each model in its own window. Applying a 3D view is an orbit,
which never changes the Side row (a drag to the back does not either), so a
step's marks and its Reset stay its own. The spread was the target's own too
until Zach asked, 2026-12-14, for Apply to copy it: it now goes with the view,
copied as it is (`diagram-copy-view-spread.md`).

**The cards between** (`stepCards.ts`): the turn and rotate symbols a reader
follows from the source to the target — in order when the source comes
first, undone when it comes after (reversed, each rotation the other way).

- Flat: on the page, as `carriedFlatPose` applies them today.
- 3D: as turns of the model on the table, read as the reader of the source
  step sees them. A turn-over is a half turn about the table's line that
  runs up the source's screen (vertical) or across it (horizontal), whatever
  its yaw; a rotation is a turn about the table's normal, the card's way as
  seen from the eye, so from below the table (`cos(pitch) < 0`) it turns the
  other way about the normal. At the un-turned top view from above this is
  exactly Pose's Turn Model (`poseTurnOrient`) and Fold's own turn of a state
  (`foldHomeRotation`: `G · H`), and each card does to the picture what the
  flat card does to the page. The first build read the cards in fixed table
  axes; the review showed that at yaw 90° a vertical turn-over then flips
  top to bottom, and from below a clockwise card turns the picture
  counterclockwise (milk steps 36–41 are seen from below). A newer build's
  card between them holds the entry.

### Same view

- 3D: the carried camera's whole view rotation is within 0.01° of the
  target's (`rotationApart`), whatever its yaw, pitch and orient say.
- Flat: the same side and turn, within 0.005°, the turn read round 360°.
- Crease pattern: the same turn, side and Flip creases.

Apply records nothing then, as `poseAs` and the pose controller already do
for a pose that changes nothing.

### Reading the two models

Everything the vote needs, by step:

| Step, shown | Its model | Cost |
| --- | --- | --- |
| Flat, source | Its stored picture's faces (`flatPageOf`) | None |
| Flat, target | Its stored faces; for a linked pattern without them, its live fold in the pose controller | None |
| Crease pattern | Its render | None |
| Fold step, 3D | Fold's state (`readFoldStep3dView`, the session's cache) | None once landed; a replay otherwise (≤ 0.2 s measured) |
| Linked pattern, 3D, target | The open pose controller's held fold | None |
| Linked pattern, 3D, source | A fold of its creases beside the capture session, holding its own face, then freed | A kernel fold (0.1–1 s, up to 10 s on the largest) |

The pane works out Apply's state for the chosen entry when both models are
cheap, and leaves a linked 3D source to the press. A step with no stored
faces is not listed as a source. A 3D model kept without `material` (old
fixtures) cannot be carried.

### Applying it

The row only shows for the step open in Pose, so every Apply goes through
that step's own pose paths, and lands, refuses and undoes as a pose does:

- Fold steps: `poseAs` (`foldStepActions.ts`) with the carried render,
  labelled "Apply view" and not counted as a pose in analytics, queued behind
  any capture of the step (`queueStepPoseEdit`).
- Linked patterns: a new `apply-view` request on the open step's pose
  controller, one capture and one undo step, labelled "Apply view": the 3D
  camera through its spatial fold; the flat side and turn through its held
  fold (a change of side is the held fold's other side, as Turn Over's is);
  a crease pattern's turn and side.
- Pose's live view moves to the new camera by itself: it takes the stored
  camera whenever that changes from outside a drag (`DiagramPose3dView.tsx`).

### What happens to marks

The same as a hand orbit. A new 3D camera leaves a step's marks where they
were, and Annotate flags the step as out of step (`annotationCarry.ts`). On
a flat fold, a turn carries its marks round with the picture, and a change
of side leaves them. Undo puts the view and the marks back together. So: set
the views first, then annotate.

In the milk file every step from 36 to 41 already has marks (1 to 7 each).
Copying views there moves each picture by up to 9° and flags all six steps.

### Analytics

Hand-placed, through `apps/web/src/analytics/` (`docs/analytics.md`): the row
does not go through the menu-action chokepoint.

- `diagram view copied`, when an Apply changed the step: `from` (`previous`,
  `step`), `render` (`folded_3d`, `folded_flat`, `crease_pattern`) and
  `across_turn` (true only: a turn or rotate symbol lay between the two
  steps).

Enums only: no camera numbers, no turns.

### Decisions

- **D1, the shape (answered).** Zach, 2026-12-10: "i think id rather have a
  dropdown in the pose view that says "copy view from" and you can link a
  step and maybe there is a sepcial "previous step" option that is the
  default?" Asked whether the step should stay linked: "hmm i see why you
  would want it to be a point in time thing, like more of an action than an
  option. im down to have that inform the UX. but i want it to be clear that
  you can do it from the pose view since thats where people will be thinking
  about how to orient the model". On a Pose bar button: "I kinda feel like
  the copy from views should be like in the side panel on the right in the
  pose view." On its button: "hmm i think the button should be apply not
  copy". So: a one-off action, in the Step pane's Pose section, with
  Previous step as the default and an Apply button. The first draft's Copy
  View, Paste View and Paste View to Steps… are dropped, and so are a live
  link and the Pose bar button.
- **D2, match the paper (answered).** He asked how a copy works when 3D
  models have no held face, and whether 2D copies the held face or only the
  turn. Told that equal numbers can show two steps differently and that
  matching the paper, as the flat pose carry does, avoids it, Zach,
  2026-12-11: "I think that sounds good. I wanna make sure the pose carry in
  both two D and three D is like kinda reusable and like well tested. Can you
  please build it as recommended." So: the view is carried by the paper in
  2D and 3D, through one shared vote with its own tests, and the first plan's
  number copies and table rule (`orient_B = orient_A · O_A⁻¹ · O_B`) are
  dropped.
- **Calls made inside D1 and D2** (details of the decided feature, open to
  his veto):
  - A dropdown that holds the step, and a button that acts; the undo step is
    named "Apply view", after the button.
  - Zoom and side stay each step's own in 3D: Apply is an orbit. (The
    spread stayed its own too, until `diagram-copy-view-spread.md`.)
  - Cards between two 3D steps turn the model on the table, rather than
    taking the eye to the other side as the Side row does, and each card is
    read as the reader of the source step sees it (see "The cards between").
    From the top view above, that reproduces Fold's own turned view; from
    a yawed view or from below, it follows the card as printed rather than
    Fold's turn.
  - The list no longer marks each matching entry "Same view": that would
    read every listed step's model, a kernel fold each for linked 3D steps.
    Apply says it for the chosen entry instead.
  - Perspective is not in the first build: a Perspective picture keeps no
    page to carry from (2 of about 1,250 steps across the test diagrams).
  - No hover preview, no shortcut and no card menu entry: the row is the
    place.

### Follow-ups (not in this plan)

- **Perspective**: carry the flat pose by the paper (folding the source when
  its page is not kept), then the presentation camera.
- **New 3D steps start from the step before's view**, through this 3D carry,
  as new flat steps do through the flat one. Today a pulled step shows its
  Fold card's view, by design (`foldStep3dCamera.ts`), so this changes a
  default and needs its own decision. It would make runs match as they are
  pulled.
- **Marks follow a new 3D camera:** each mark point re-projected through the
  model under it.
- **Simulated steps:** a new camera means re-drawing from the simulator.
- **One view onto several steps at once**, if walking a run with Previous
  step proves slow. Planned and built in `diagram-batch-copy-view.md`, which
  also passes one step's view along the steps between, and puts the row in the
  Step pane for one step selected without opening Pose.
- **Sources with no stored faces** (linked flat steps captured before faces
  were kept): fold them beside the session as a 3D source is.

## Affected Areas

Core, pure, with unit and wasm tests:

- `apps/web/src/paper3d/rotationFit.ts` (new): `det3`, `nearestRotation`,
  `rotationApart`, a face's frame from its sheet and model points.
- `apps/web/src/diagram/capture/paperVote.ts` (new): the shared sampler and
  vote.
- `apps/web/src/diagram/capture/poseCarry.ts`: `carriedFlatPose` on the shared
  vote, unchanged; `flatPageOf` exported; `foldOfPage`, `sameFlatPose`, the
  exact turn when the paper did not move.
- `apps/web/src/diagram/capture/stepCards.ts` (new): `cardsBetween`.
- `apps/web/src/diagram/capture/spatialPoseCarry.ts` (new): `spatialPaperMapOf`,
  the 3D vote, the carried camera, the 3D cards, same view.
- `apps/web/src/diagram/capture/stepViewCarry.ts` (new): `stepViewModeOf`,
  `carriedStepView`, the face both carries share.

Binding and UI:

- `apps/web/src/diagram/fold/foldStepActions.ts`: `poseAs` takes a label and
  can stay out of the pose analytics; applying a carried render.
- `apps/web/src/diagram/capture/poseController.ts`, `linkedPose.ts`,
  `useDiagramLinkedPose.ts`, `openLinkedPose.ts`: the `apply-view` request,
  `run` returning its outcome and taking a label.
- Reading the two models: the Fold session for Fold steps, the open
  controller's fold for a linked target, a fold beside the capture session
  for a linked 3D source.
- `apps/web/src/diagram/actions/` (new): the row's entries, Previous step and
  the held reasons as plain descriptors, with tests.
- A `use*` hook beside the capture modules: the chosen entry, Apply's state,
  Apply.
- `apps/web/src/components/diagram/DiagramCopyViewFromRow.tsx` (new) with its
  CSS module; `DiagramStepPose.tsx` places it; `components/ui/Select.tsx`
  gains a thumbnail slot for an item.
- `apps/web/src/analytics/`, `docs/analytics.md`: the event.
- `apps/web/public/locales/*`: new strings in all nine catalogs.
- No file-format change: an applied view is an ordinary camera, turn or side.

## Checklist

- [x] D1 answered by Zach (2026-12-10), recorded above
- [x] D2 and the go-ahead to build (2026-12-11), recorded above
- [x] Contract stubs for the core (`stepViewCarry.ts`, `spatialPoseCarry.ts`,
      `stepCards.ts`) and `flatPageOf` exported
- [x] Core: rotation helpers, the shared vote, `carriedFlatPose` unchanged on
      it (identical to the old code over 3,000 random folds), `cardsBetween`,
      the 3D carry and camera, crease patterns, same view; unit tests, and
      wasm tests on real folds (a linked pattern held two ways, Fold states,
      across a turn-over, a round trip)
- [x] Screen proof in tests: shared paper projects to the same place
      through the source's camera and the carried one
- [x] Applying: Fold steps and linked patterns, one undo step "Apply view",
      nothing recorded when the same
- [x] The row: entries, Previous step over symbols, held reasons, Apply's
      state, thumbnails only while open, back to Previous step on another
      step, no row moves when held
- [x] Analytics event; i18n extract, translations, stamp, check
- [x] One review, one fix: two read-only reviewers (core, UI); one fix
      round on all of it — 3D cards read as the reader of the source sees
      them, an allocation-free vote, one Perspective predicate
      (`drawnInPerspective`), a stale or missing link holding the target, a
      linked 3D target with no live view read on the press, a refused Apply
      saying why, "Apply view" kept when the layer order cannot be drawn,
      pictures kept as a picture alone, work keyed on what it reads, a
      waiting Fold orbit dropped on Apply, a Fold Apply that changes nothing
      said as the same view, the choice held while Apply runs, and seam
      tests over the real core. Browser, after it: 37–41, 43 → 44 and
      45 → 47 as before, and 43 yawed 90° → 44 across the turn-over: all 134
      shared faces turned left to right on screen (the fixed-table reading
      would have turned them top to bottom)
- [x] Verify in the browser on the milk file (read in place, never
      committed): Previous step down 37–41 — every face a step does not
      move shown exactly as the step before shows it (within 0.01°), each
      step's zoom kept, one "Apply view" each, Undo and Redo exact; 43 → 44
      across a turn-over, every shared face the step before's turned over
      once; Fold → linked on 45 → 47 (46's Fold step is gone from the
      file's sequence, so 46 rightly says it cannot be read), every shared
      face exact. Linked flat steps (with and without stored faces),
      crease patterns, Perspective and the held reasons checked on three
      other test diagrams
- [x] lint, typecheck, vitest; `npm run diagram-corpus` (Node 22): tsc
      clean, ESLint and Prettier clean on every changed file, i18n:check
      passed, the whole web suite green (21,054 tests); "diagram corpus: 0 of
      420 steps changed; 9 problems already broken before"
- [x] QA round 1 (Zach, 2026-12-11): the list's thumbnails showed only the
      top of a tall picture — the Select's thumbnail box grew its grid row
      to the picture's height and clipped it — and every listed step painted
      its picture as the list opened. The box's one cell is now the box, and
      a thumbnail paints once its row nears the view. Headless Chromium on
      the fox file's step 120 (182 entries): the first open 1.79 s → 0.42 s
      (the longest frame 1.38 s → 0.11 s), pictures painted 182 → 15; on the
      milk file every thumbnail is drawn whole (30 × 30, was 30 × 65)
