# Fold: 3D Valley and Mountain folds

## Goal

A Valley or Mountain fold in the Fold workspace can stop part way: a flap
raised to 90° before a squash, a wall stood up, wings spread, a model
opened a little so it stands. Faces stay rigid. When the state on screen has
such a fold, the folded pane draws it in 3D and you can turn it like a model in
your hands. When the paper is flat again, the pane is flat again.

Owner, 2026-11-26: "as soon as there is a 3d fold, the view becomes 3d and you
can orbit". And: "I dont want this to make the normal usage more complicated
(so like if you are only flat-folding something)."

**What a flat-only user sees.** One new row, **Fold angle**, in the Valley and
Mountain tool window: a slider set to 180°, whose readout opens an exact field
when clicked. It can be ignored. Keys, gestures,
panes, the step strip, files, fingerprints and the engine's flat code path are
unchanged.

**First release, from the user's side:**

- Valley and Mountain take a fold angle. A fold short of 180° turns the
  moving paper rigidly about the fold line.
- A state with any fold short of flat is drawn in 3D. Drag turns it, the view
  cube and Top view bring it back face on, and the pane returns to 2D when the
  paper is flat again.
- **Full 3D folding** (owner, 2026-11-26: "Need full 3D folding"). A Valley or
  Mountain fold can be made on any flat region of a 3D model, raised or not:
  - fold a standing flap;
  - raise a flap from a raised flap;
  - fold a flap's base and carry the flap along;
  - set any fold to another angle, fold it flat, or unfold it;
  - let paper land against paper that moved differently (two edges folded
    in from facing walls, meeting in one plane).
- **Only what paper can do** (owner, 2026-11-26: "It must produce a valid
  crease pattern that folds in the edit workspace"). Every 3D state is the
  step's crease pattern with a fold angle on each crease, and Edit's 3D fold
  accepts it: the creases close around every vertex, and Edit draws the same
  shape. A fold rigid paper can't make is refused with the reason. Rigid paper
  turns about a line only when everything that turns is joined to the rest
  along that line alone. So a line across a standing flap that is joined along
  its whole edge is refused: both halves are still joined to the base. So is a
  box corner whose gusset would have to fold while the wall rises, because
  that is several creases moving at once ("Later").
- **The motion is checked** (owner, D1′: "the idea of the fold space is to
  basically have a digital version of the paper that folds like paper
  would"). A fold that would pass paper through paper on the way is refused
  even if it ends clean, and the angle stops where paper first touches.
- The compound tools (reverse folds, crimp, pleat, squash, petal, rabbit ear,
  swivel, sinks) still need flat paper and say so.
- The step strip, sentences, crease-pattern pane, Send to Edit, the Diagram
  and analytics know about 3D steps.

**Not in this plan:**

- Curved paper and folds that need a solver. That is
  `solved-fold-steps.md` (uncommitted, in worktree
  `origami-3d-fold-computation-5ecea5`). This plan is the rigid `placed` kind
  that plan names; the two share the 3D pane.
- Compound tools, Adjust order and Repeat on 3D states (D6: the compound
  tools and Adjust order later on paper lying in one plane); folds that move
  several creases at once;
  tucking paper between the layers of a plane other than the one being
  folded; pushing paper that stands on the fold line along with the fold. All
  come after this plan ("Later").
- Animation between steps. Fold's step animation was removed before launch.

This plan lifts two lines of `fold-workspace.md`: "Every state in this plan
is flat-foldable" and "Non-flat states as state" among the non-goals. That
plan gets a note pointing here when Phase 1 lands.

**Status (2026-12-01).** Phases 0 to 4, the 3D crease-pattern import (D18)
and the fixes from the owner's QA of Phase 4 are on the feature branch, with
`main` merged in. The final PR into `main` waits on the owner's QA, which
has so far added one change: a fold along an existing crease on a 3D model
chooses its side and its layers as a fold along a line does (D19, "Swap and
Layers along a crease").

**Status (2026-11-28).** Every decision is made, and Phase 0 is done: the view
cube PR (#663) is merged into the feature branch, and both spikes met their
exit criteria apart from what "Phase 0 results" lists. The owner has decided:

- full 3D folding (D1);
- only what paper can do (D0);
- the motion is checked (D1′);
- a fold stops where it meets paper standing on its line (D2);
- files store the turn of the moving paper (D3);
- every 3D step saves its letter on the paper, not the view (D4);
- when the model comes back flat, the paper that stayed still keeps its place
  (D5);
- on a 3D model the first release greys out the compound folds, Adjust order
  and Repeat; Unfold to step and Import CP work there (D6);
- the angle is set with one slider whose readout opens an exact field (D7,
  revised 2026-11-28);
- the camera tilts toward the raised flap once, then keeps the user's orbit,
  and a plain drag turns a 3D model (D9);
- the first release waits until 3D steps import properly into Diagram (D10);
- Send to Edit carries each crease's fold angle (D11);
- 3D states are lit by the paper style's light, drawn in Edit's perspective,
  crossfaded at the 2D ⇄ 3D switch, and can be spread (D14 to D17);
- one 3D paper core is shared by Edit's 3D view, Diagram's Pose view and Fold
  (D8), and Fold uses Edit's tolerances (D12, settled by D0);
- the view cube's shared CSS block moves in its own PR first (D13);
- all of it lands on one feature branch, through PRs that I merge, and reaches
  `main` as one PR after the owner's QA pass ("Branch and pull requests").

Phase 1 is under way; the checklist says what has landed.

The UX comes from six read-only
code maps and three independent designs (flat-first, a folder's hands,
exactness). Those designs all chose a flat state with folds left open, which
cannot fold raised paper, so after D1 the engine was
redesigned as a plane-aware state (one more read-only design pass). The owner
then caught the first mockup turning paper that was still joined to the base;
that is D0, and the engine now takes its placement and closure check from
Edit's 3D fold instead of building its own. Mockup:
<https://claude.ai/artifact/Y3TbH2w8M6Feacdbn7vDYH> (private; a toy sheet whose
states are placed and closure-checked the way Edit does, with a refused line,
a fold that stops where paper touches, and the D7 angle control: a slider
whose readout opens an exact field).

## Approach

### The idea

**A 3D state is a crease pattern with fold angles, and Edit's 3D fold is its
judge.** Edit already folds any crease pattern whose creases carry angles
(`crates/oristudio-cp/src/folding3d.rs`). It places every face by composing
one quaternion rotation per crease along a spanning tree (`placement.rs`). It
checks that the creases close around every vertex (`checks_spatial.rs`,
Wong's quaternion closure, which at full folds also covers Maekawa) and that
every route to a face puts it in the same place. Then it groups the faces into
planes and orders their layers. Fold's browser engine already links that
kernel (the `kernel` feature, `crates/oristudio-fold-wasm/Cargo.toml:40`), so
Fold calls it rather than building a second one.

- **A 3D state stores** what a flat state stores (sheet, vertices, creases,
  faces, marks, view, step), the angle of every crease that is neither flat
  nor folded flat, and a layer order for paper lying in the same plane. The
  order is stored as sides: "f lies on g's front side", fs1's existing sign
  (`crates/oristudio-fold-wasm/src/canonical.rs:18-23`). Turning paper never
  changes a side, so carrying the order needs no reversal, and planes can
  merge, split or change their up without reinterpreting anything.
- **It derives from Edit:** its crease pattern with angles (`fold_cp_to_model`,
  `crates/oristudio-fold/src/kernel.rs:140`, which Send to Edit already uses,
  plus `LineSegment::with_fold_magnitude`) goes through Edit's admission gate
  (`folding3d/admit.rs`). The gate's placement is the state's 3D geometry, and
  its plane partition is the state's planes. A state the gate refuses is never
  made. So "it folds in Edit" holds by construction, and Send to Edit opens
  the same shape in Edit's 3D figure.
- **Fold adds** what Edit's figure never has to answer: which paper a fold
  moves and where its layers land (Fold's history knows the order; Edit
  searches for one), faces crossing away from any vertex (Edit checks
  crossings at vertices only), and the motion between states (D1′).
- **The flat engine never changes.** A flat parent folded flat goes through
  today's code byte for byte, and the campaign digests
  (`crates/oristudio-fold/tests/random.rs:388-415`, which hash the `Debug`
  output of every landed state and report) prove it.
- **A state with no open crease is flat.** It is converted to a flat `State`
  through `State::make`, and every flat tool works again. "Is this state 3D?"
  is just which type it is. If the paper that stayed still lies off the table,
  the frame is re-based: its plane becomes the table, and the side the step
  records faces up (D5, `up` below). Paper is on the table when it is level
  within Edit's angle bar and within Edit's distance bar (relative to the
  span) of z = 0 (D12); such a root is laid exactly on it. A level, face-down
  root off the table is turned over about the model frame's x axis through
  the origin, which fixes the flat result's orientation in its plane; the
  camera follows the re-base (wave 1, #669).

**What paper can't do.** Rigid paper turns about a line only when everything
that turns is joined to the rest along that line alone. The first mockup broke
this. It raised the right flap, then turned the flap's top about a line across
it, although the top was still joined to the base along the rest of the
hinge. Three creases meet where that line meets the hinge, and their rotations
can't close, so Edit's gate refuses the state (`Fold3dRefusal::VertexClosure`).
Fold refuses the line earlier, while working out what moves (drag-along,
below), so it can name the crease that holds the paper.

### UX

#### 1. Setting the angle

- **Where.** Valley and Mountain, preview phase only (once the line is located),
  in the slot directly under the Fold row that Extent fills for Precrease
  (`apps/web/src/fold/tools/foldToolWindow.ts`, `extent` view;
  `components/fold/FoldToolWindow.tsx`). Switching V ⇄ P swaps one for the
  other, so the Fold row and everything above it never move. The row is
  hidden for Precrease and while locating.
- **Control** (D7, owner, 2026-11-28: "lets start with the slider, i don't
  want to clutter up the UI. But there needs to be an input, so idk maybe some
  way to expand and enter an exact fold value?"). One `SliderRow`, **Fold
  angle**, 0–180° in 1° steps (`components/ui/fieldRows/SliderRow.tsx`), whose
  readout opens into a field for an exact angle.
  - Dragging snaps at 0, 45, 90, 135 and 180, and at the angle where the
    moving paper first meets other paper ("until it touches").
  - Only the angles the fold can reach have a track. Past them the track is a
    hairline, and hovering it names what is in the way ("The base is in the
    way"). The thumb stops where paper touches.
  - **Exact angle.** The readout ("90°") is a button. Clicking it, or Enter on
    it, opens a field in its place, the same size, with the value selected.
    Enter sets the typed angle and Esc puts the readout back. A typed angle
    past what the fold can reach is clamped, as a drag is. Nothing else in the
    row moves. This is my design for the owner's "some way to expand", and the
    mockup shows it. `SliderRow` gains the editable readout as a prop, styled
    in its own module.
  - Arrow keys step 1°, Shift+arrow 15°, Home/End give 0° and 180° (End stops
    where paper touches). Enter commits the fold.
  - Tried and set aside (2026-11-27): presets 45°, 90°, 135°, 180° and Touch
    over an exact field, as Rotate has. They added two rows to every Valley
    and Mountain window, which cluttered the flat-only case.
- **Meaning.** How far the fold goes: for a new fold, the angle its crease ends
  at, as Edit and FOLD measure it (180° folded flat, 0° open). For a fold that
  already stands, the slider shows that crease's angle and you set the new one.
  The file stores the turn of the moving paper (D3, owner, 2026-11-27: "Store
  the turn"); on fresh paper that is the same number.
- **Default.** Today's result, so a flat-only user's steps are unchanged:
  - 180° for a new fold or a refold of a precrease;
  - 0° when Existing crease unfolds a bend (`fold/tools/foldStepBuilder.ts`,
    today's unfold);
  - the current angle on a crease that stands.
- **One-shot.** The angle resets after every commit, after Esc and when the line
  changes. A forgotten 90° must never make the next fold 3D. Switching V ⇄ M
  keeps it. The angle joins `foldToolInputKey` but not `foldToolLineKey`
  (`fold/tools/foldToolState.ts`), so Layers and the held answer stay on
  screen while it moves.
- **Live preview.** On a flat state at 180° (or 0° on a bend) the preview is
  today's: the current state with the line, arrow and moving set. Otherwise
  the folded pane shows the **result**: the moving paper turned to the angle,
  its faces lit, and the pane tilts into 3D (§2). While the slider moves, the
  client re-poses the moving paper from the last answer, never at an angle
  that lands flat (0° or 180°), where it would lie on the paper that stays
  (owner QA, 2026-11-30: that was the "weird textured view" at 180°); after a
  flat answer, a drag back short of flat re-poses the last answer for the
  line again. On release, or when a typed angle is set, the engine is asked
  once (the held-preview pattern), and Enter commits the engine's state, never
  the client's.
- **Nothing to choose at a partial angle.** A partial fold does not land, so it
  has no tuck landing, no layer-order chooser and no placement search. Enter
  commits it directly.
- **Words.** The badge reads "Valley 90°" and the Step pane gets a Fold angle
  row. Sentences: see §4.
- **As built (#715):** the row is `fold/tools/foldAngleWindow.ts` in
  `FoldToolWindow`; `SliderRow` gained opt-in props (a range with a hairline
  past it, detents a drag snaps to, Shift+arrow 15°, Enter to commit, the
  readout as an exact field), styled in its own module. The track comes from
  the reach (`useFoldAngleReach`), read through `to` and `standing`; the
  hairline names "The base is in the way" or "A standing flap is in the
  way", by the plane of the face in the way. Escape on the slider resets the
  angle. My calls, recorded:
  - The posed result shows only for a fold short of flat. A full fold on a 3D
    parent, or a fold that stands set to 0° or 180°, keeps the parent's
    preview, because it can land flat with the order chooser and tucks.
  - On a 3D parent whose reach stops short, the default stays 180° (today's
    result) on the hairline, refused with the stop's fix one click away,
    rather than clamped to the touch.
  - Home gives 1° on a line, not 0°: a 0° turn folds nothing.
  - The first drag away from 180° on flat paper has no 3D answer to re-pose,
    so the result appears on release.
  - ~~Back at 180° after a partial angle, the latched pane shows the turned
    flat picture and takes no clicks there.~~ Replaced (owner QA,
    2026-11-30, §2 "When"): back at 180° the pane is 2D with today's preview,
    and it takes clicks.
  - Owner QA, 2026-11-30: "The slider is too small … make the input a bit
    less wide and reduce spacing so its wider". The row lays out through
    `SliderRow`'s opt-in `exact` prop in its own module: the label column is
    only as wide as its words and the readout and its field share one
    narrower box (`calc(6.5ch + 6px)`), so in the 270 px tool window the
    track went from 73 to 103 px. Other `SliderRow` users are unchanged.

#### 2. The pane turns 3D

- **When.** The folded pane is 3D exactly while the state it shows is a
  `SpatialState`: the cursor's state, or a tool's posed preview. One
  predicate, `isPlacedFoldState(summary)`, decides it, and every consumer asks
  that one (AGENTS.md: one predicate per question). A pending node whose path
  holds an angled op counts as 3D, so a file never flashes flat while it
  replays. **No latch** (owner QA, 2026-11-30: "Please make it go back to 2d
  view if the paper is flat / doesn't have any 3d folds"): the pane is 3D
  exactly while what it shows is 3D. A preview that lands flat (180° on flat
  paper, a crease opened to 0°) tweens back to 2D with today's flat preview,
  and a drag back short of flat turns it 3D again. A sequence tool keeps its
  last landed target on show while the next one from the same step is
  computed, so the pane never turns 3D between two flat targets. This replaces
  the first rule, "once a preview has gone 3D it stays 3D until the tool
  commits or is cancelled".
- **Drawer** (D8, decided 2026-11-28, after a research pass). One
  3D paper core, shared with what already draws paper in 3D: Edit's folded
  figure, Diagram's Pose view, the Diagram's 3D capture and Edit's export all
  work from one `Folded3dMesh` (`cp-workspace/Folded3dWindowLayer.tsx:194-213`,
  `components/diagram/DiagramPose3dView.tsx:70-89`,
  `diagram/capture/captureFolded.ts:331-355`). Fold draws its 3D states with
  that core's GPU renderer, picks through its CPU queries
  (`projectSpatialMesh`, `pickSpatialMesh`,
  `paper3d/folded3dSpatialScene.ts:45, 127`) and builds card
  pictures with its picture builder, and keeps its own pane shell for pan,
  zoom, Fit, click picks and overlays. "The 3D paper core" below has the
  boundaries and the order of work. It replaces the earlier recommendation, a
  CPU placed drawing in Fold's render worker generalising
  `layer-spread/perspective.ts`: that would have been a second 3D projector
  beside `projectSpatialMesh`, rebuilt on the CPU every orbit frame, and one
  Fold state would have been drawn by two renderers. What sharing costs is
  pixel parity at the 2D ⇄ 3D switch: the GPU inks creases differently from
  Fold's 2D painter, so geometry and colours match there but pixels may not.
  The entry tween crossfades, and tests pin vertices, not pixels (D16). 3D
  states use Edit's perspective, with a zoom correction so paper on the table
  holds its place at the top view (D15), and the paper style's light; flat
  steps stay unlit (D14).
- **Camera** (D9, decided). The 2D camera stays (`useCpSurface`: pan, zoom, Fit,
  keep-in-view) and gains an orbit rotation. The orbit is view state: a
  per-sequence module store in the pattern of `fold/canvas/foldPaneDisplay.ts`,
  updated outside React, never in the document or undo.
  - **Entering 3D** for the first time in a sequence, the camera tweens (about
    250 ms) from the top view to the state's *default view*: the mockup's
    camera (owner QA, 2026-11-30: "treat the part not moving as staying fixed
    on the bottom and the part thats moving as moving. Then show a view from
    angle looking down so the not-moving face still looks like its on the
    "table". I believe the design / mock did this really nicely so please do
    what it has"). It is a turntable over the table: the eye 50° above it
    (38° when the flap is hinged to paper standing off the table), starting
    from the front and turned up to 30° toward the side the flap's lifted face
    points to (the mockup's +30° for a left flap, −30° for a right one). A
    flap whose lifted face looks back (one raised at the front) is seen from
    behind, yaw 180° turned at most 30°, over the paper that stayed; straight
    sideways counts as the front. This replaces the first rule, a 35–40° tilt
    about the newest raised hinge, which showed the owner's 84° fold as a
    symmetric open book with the cube rolled.
  - **Walked back (owner, 2026-12-08): the table look above stands.** On
    2026-12-03 he had the held face stand upright, facing you ("facing
    you"), and stages 1–4 of `implementation-plans/fold-3d-hold-still.md`
    built that. On 2026-12-08 he walked it back: "I want to walk back the
    table view facing me - keep it the way it was before. the table should
    be the ground plane". So the 2026-11-30 table look, this default view
    and the top view stand again, and the table is now drawn as a
    semi-transparent floor under the model (that plan, section 15).
  - **The paper that stayed holds its place.** The camera keeps its frame
    (the centre it turns about and its distance) while each state shown is
    one fold from the last: answers of one fold, the commit, a fold on the
    committed step, a step and the next. Entering 3D, a jump, Turn over,
    Rotate, a re-base, another sequence or paper reaching past 1.5 of the
    frame's radii take the new state's own frame (`foldCameraFrame.ts`). It
    replaces the drag-only re-pose anchor; before it, the staying paper slid
    up to 39 px when an answer landed or was committed.
  - **After that** the user's orbit is kept: across 3D steps, and when coming
    back to a 3D step from a flat one. The camera never re-aims by itself.
  - **Fit** frames the bounding sphere, so turning never refits.
- **Gestures (3D states only; D9, decided).** These are an opt-in mode of
  `cp-workspace/surface/cpSurfaceInput.ts`, so References and the Layer order
  dialog are untouched.
  - A drag past the 4 px click slop orbits as a turntable (owner QA,
    2026-11-30: "make sure that rotating feels good as well, like the "up"
    direction should be handled properly"): sideways spins the model about
    the table's normal, up and down tilts it, the tilt stops at straight down
    and straight up (pitch held in [−π, 0]), and nothing rolls. It goes
    through the shared orbit's opt-in turntable
    (`nextTurntableOrbitView`, `paper3d/orbit/simulatorOrbit.ts`); the
    simulator, Edit and Pose keep their free orbit. My call: the same 0.57°
    per px as theirs, not the mockup's 0.45°, so a drag turns as far in
    every 3D view of the app (one constant to change).
  - A click inside the slop still picks, on release.
  - ⌘-drag and middle-drag pan (Edit's rule); wheel and pinch zoom.
  - Touch: one finger orbits, two fingers pan and pinch, a tap picks.
  - Overlays (the line, pick marks, the arrow) hide while orbiting and
    rebuild once it settles. The moving tint and the refused ink are not
    overlays: they are face fills on the mesh, cut at the fold line, so they
    turn with the model in every frame (owner QA, 2026-11-30: "the blue
    highlight preview for the part of the model that is moving in a fold does
    not update when i rotate around the model in 3d").
  - Flat states keep today's drag-to-pan.
- **View controls.** On wide panes, the app's `SimulatorViewCube` sits in the
  folded pane's bottom-left corner on 3D states only. Top is the step's
  face-on view; Bottom is the back. Its CSS block is shared (other components'
  tests find it by class), so it moves into a module with a placement prop in
  a pre-work PR of its own (D13). On a phone there is no cube: the tool window
  owns the bottom and nothing floats at the top. **Top view** and **Reset
  view** go in the viewport toolbar's ⋯ menu and the shortcut registry.
- **Turn over and Rotate** stay stored view steps. On a 3D state they turn the
  home camera, as you turn a model over in your hands, and the orbit is kept
  relative to it. Orbiting never changes what a step means.
- **Back to 2D.** When the shown state is flat, the camera tweens to the top
  view and hands over to today's flat painter, which draws the same picture
  there.
- **As built (#709):**
  - `isPlacedFoldState` decides, with the path rule only while a step is
    landing; a broken or locked step after a 3D one shows no picture. ~~The
    latch is set only by a landed preview going 3D …~~ The latch is gone
    (owner QA, 2026-11-30; "When" above): a sequence tool's flat target is
    flat.
  - The 3D paper draws behind `PaperPane`'s tool canvas from the rest mesh
    (`components/fold/canvas/FoldPlacedPaper.tsx`), and the GPU runtime lives
    in that view, so flat folding never starts the simulator worker. The
    adapter (`fold/canvas/placed/foldPlacedCamera.ts`) puts the top view's
    table paper exactly where the flat painter drew it (D15) and maps pointer
    px into the drawn frame. A flat state has no 3D scene, so the hand-off
    and a latched flat state turn a copy of the flat painter's picture, never
    the input canvas; with Spread layers on, that hand-off turns only the
    overlays.
  - ~~The default view tilts 37.5° about the newest raised hinge.~~ Replaced
    by the mockup's turntable view (owner QA, 2026-11-30; "Camera" above):
    `FOLD_DEFAULT_TILT` is removed, and cards, step words and new Diagram 3D
    steps use the same view through `foldStateDefaultView`.
  - Entering 3D across a re-base is exact in rotation and places the pivot
    where the flat step drew it, with the new mesh's own eye distance, so
    the perspective can differ slightly at the switch.
  - The view cube sits bottom-left on wide panes, raised clear of the
    viewport toolbar. The toolbar has a ⋯ menu only on touch, so with a mouse
    the views get a "3D view" ⋯ menu at the bar's end. Keys: Home for Top
    view, Shift+Home for Reset view, P for Face this paper. Adjust spread's
    drag is off on 3D states. Turn over and Rotate on a 3D state tween from
    the picture on screen to the orbit kept relative to the new home (#711),
    and Face this paper works on the skins fallback through its own pick
    (`paper3d/folded3dSkinsPick.ts`).
- **As built (#711):**
  - Spread: the step's spread setting is read at the same percentage of the
    spatial control (Fold's default 7% is a spatial amount of 0.28; Edit's
    3D spread starts at 25%, amount 1). My call: the step's own setting, so
    the number a user set means the same on flat and 3D steps; storing a
    spatial amount would be a file change. The rest mesh draws first, the
    spread mesh replaces it when the solve lands; the skins fallback says
    "Spread unavailable"; the hand-off to 2D turns the spread picture too.
    Spread by and Layer reveal on a 3D step still choose for the flat steps
    after it, changing nothing on the 3D state itself.
  - The no-GPU path: where the worker GPU probe says no, or the worker
    cannot load the mesh, the pane paints the core's vector scene on its own
    canvas at the camera the worker would use (`data-fold-3d-drawer` says
    which). At the face cap one orbit picture takes 0.6–2.7 s, so that path
    is not interactive there (accepted, recorded; WebKitGTK only). Not run on
    a real WebKitGTK build; forced in Chromium.
  - Frames near 4,096 faces (Chromium, M1 Max, with a forced readback):
    13.0–19.1 ms median; the plane-0 face-cap states about 19 ms at 3,845
    GPU calls, bound by calls and about 0.85M mask triangles, not pixels.
    Accepted for release 1 (about 52 fps at the cap on that machine); cutting
    the ink's calls across planes is a later item.
- **As built (owner QA, 2026-11-30).** The owner tested Phase 4 and asked
  for six changes, all made, each recorded with his words where its rule
  lives: the slider row (§1), back to 2D when flat ("When"), the mockup's
  camera and the staying paper holding its place ("Camera"), the turntable
  orbit and the tint on the mesh ("Gestures"), and the spread while
  previewing ("Spread" below). Also:
  - Right after a fold that stands was committed, neither pane took a pick
    until the camera moved (the tools listened again only for a new settled
    frame). A listener that comes in late is now told the frame on screen.
  - The tint is clipped face fills: `SpatialFaceFill.clip` is a plane in the
    mesh's rest basis that the face shader tests at the rest position, so the
    cut stays on the paper at any spread; the no-GPU picture cuts its faces
    at the same plane. It lights only moving paper the eye can see: a moving
    layer buried under paper that stays no longer shows through, as the old
    2D overlay did (with Spread layers on, its edges show).
  - The cube in Fold has no roll ring, and Shift-drag on it orbits; the
    simulator, Edit and Pose keep their ring.
  - Open, recorded in the checklist: the arrow and a partial precrease's
    extent marks are still placed through the plane at rest, a little off
    spread layers; dragging to the touch angle still re-poses two planes
    into one; the kept frame keeps the first mesh's centre over a long chain
    of 3D folds; the skins mesh on the no-GPU drawer is covered by unit tests
    only; no real WebKitGTK run.
- **Spread** (D17, decided). Layer spread works on 3D states in the first
  release: with the shared core it is a uniform on the same mesh, as Pose
  already uses it (`DiagramPose3dView.tsx:74-87`). Adjust spread's drag stays
  unavailable on 3D states, where a plain drag orbits, with the existing
  "Spread unavailable" readout (`components/fold/canvas/FoldViewportToolbar.tsx`).
  The 3D viewport keeps the step's spread while a pick is in hand or a fold
  is located (owner QA, 2026-11-30: "i see 3d spread applied in the preview,
  but not in the actual main viewport"), and the located line lies face by
  face on the paper as drawn; only a result re-posed under a drag rests until
  the engine answers. The flat pane's rule (`restingSpread`) is unchanged.

#### The 3D paper core (D8, decided 2026-11-28)

A read-only research pass over Edit's folded figure, Pose, the Diagram's
capture, the simulator and Fold's pane recommended this, and the owner took it
(D8):

- **What exists is two cores, not none.** A true-3D GPU core: one
  `Folded3dMesh`, whose spatial variant is "one mesh used by ordered GPU
  rendering, picking and settled capture"
  (`implementation-plans/ordered-3d-spread-rendering.md:12-17`), used by Edit's
  window, Pose, the Diagram's 3D capture and Edit's export. And a 2.5D spread
  core: the regl worker behind Fold's spread pane and the Diagram's spread view
  (`fold/canvas/render.worker.ts:8-27`). The first already orders layers within
  each plane and uses real depth between planes; stretching the second to true
  3D would duplicate it.
- **Where the shared code goes:** a new `apps/web/src/paper3d/`, as
  `layer-spread/` is (`lib/` is for code with no CP dependency). Pure maths
  stays in `packages/origami-simulator` and `packages/layer-spread`.
  - Scene: render model to mesh (`folded3dMaterial.ts`; the skins mesh
    `folded3dMesh.ts` as the fallback).
  - Camera: `CameraUniforms`, plus a projection option and a principal-point
    offset, so a pane that pans can drive it.
  - Queries (CPU): `projectSpatialMesh` and `pickSpatialMesh`, which return the
    face and its sheet point. New: where a sheet point is drawn, and whether it
    is visible, behind a screen index.
  - Picture: the paper-scene builders, for cards, Diagram, Edit's export and
    the no-GPU fallback.
  - GPU runtime: `useFolded3dMeshRuntime`, plus per-face fills (tints, refused
    ink) and the camera returned with every frame, so overlays and picks use
    the frame on screen (`useFolded3dMeshRuntime.ts:21-28, 62-63, 154`).
  - Style: `resolvePaperStyle`, already shared. Orbit: `simulatorOrbit`,
    `SimulatorViewCube`, and a `useOrbitCamera` hook extracted from
    `SimulatorViewport`.
- **Fold's side** (`fold/canvas/` hooks; the panel stays a composition site):
  the orbit store, a camera adapter (the CP frame with the orbit, to
  `CameraUniforms`), the 3D paper as `PaperPane`'s external layer, and the
  placed `FoldPaneSpreadMap`. That contract generalises: its consumers use
  `under`, `sheet` and `segment` (`fold/canvas/foldPaneSpreadMap.ts:57-70`).
  `onFace` becomes flat-only, `planeOf` and `visible` join it, and it is built
  in projected sheet units at the on-screen frame's camera, so pan and zoom
  never rebuild it.
- **Scene input:** the plan's own `spatial` payload, Edit's
  `Folded3dRenderModel` with Fold's order as `cell_stack`. The core already
  reads per-plane order from the cell stacks (`folded3dMaterial.ts:155-175`).
- **No-GPU paths:** WebKitGTK paints the core's CPU scene on `PaperPane`'s
  main-thread canvas; the worker-GPU probe decides at runtime
  (`simulator/workerGpuSupport.ts:8-27`).
- **Where it is now** (#686, #687): `apps/web/src/paper3d/` holds the scene
  (`folded3dMaterial.ts`, `folded3dMesh.ts` and the model reader and aux
  pieces they need), the camera and frame, the CPU queries, the picture
  builders, `folded3dWindow.ts` (the core's camera fit, render settings and
  worker payload, which Pose, the spread view, the OBJ preview, the start
  figure and the capture worker use), the GPU runtime
  (`useFolded3dMeshRuntime.ts`, `spatialMeshRenderer.ts`, its draw and ink
  plans, `foldedMeshSource.ts`), and `orbit/` (`simulatorOrbit.ts`, the view
  cube, `useOrbitCamera`). Edit keeps its window predicate
  (`cp-workspace/folded/folded3dWindowFigures.ts`), stored scenes and aux-line
  store. A lint rule keeps `paper3d/` from importing `cp-workspace/`. File
  references elsewhere in this plan to those files' old homes keep their line
  numbers.
- **`useOrbitCamera`** (#687) takes its input policy as an option
  (`OrbitInputPolicy`: which presses orbit, the click slop, double-click
  reset), so Fold's D9 rule is a policy, already tested. For step 5: Fold's
  Reset view is `turnTo(defaultView)` (the hook's `reset()` returns to the
  view at mount), Top view `lookFrom([0, 1, 0])`, Face this paper
  `lookFrom(normal)`; Fold zooms with its 2D camera, so its adapter ignores
  the orbit's zoom and never calls `zoomBy`.
- **Measured** (#688, native and wasm under V8; harness in
  `crates/oristudio-fold/tests/spatial_measurements.rs` and
  `paper3d/spatialBudgets.measure.test.ts`, both opt-in). The core has six
  refusals, not three: faces (5,000), material vertices (10,000), ordered
  pairs (250k, `folded3dMaterial.ts:172`), relations (50,000) and draws (2M,
  line 208), and the visibility-mask work (250k,
  `packages/layer-spread/src/spatialVisibility.ts:67`).
  - The random 3D campaign: 3 of 6,692 states refused; the flat campaign
    read in 3D: 39 of 11,531 (25 at the pair budget, 14 at the mask). The
    1.49M-pair state is one of them; its scene costs 171 ms natively and
    205 ms in wasm, and it falls back to the skins mesh, which draws every
    state measured (at most 174,074 vertices of 1,048,576; 6–45 ms).
  - **Every 3D state at the 4,096-face cap is refused at the mask budget**
    (607M–984M against 250k). The cause is display layers: faces joined
    across 0° creases are one layer (`folded3dMaterial.ts:113-135`), and the
    mask costs |lower| × |upper| per stacked pair, so on a precreased grid
    14,336 pairs cost 984M. A precreased model at that size would draw the
    skins mesh, which has no per-plane order spread (D17) and no material
    picks. So the core's mask must scale with display layers, not their
    product (my call: fix the core, step 3, rather than give the skins mesh
    its own spread and picks; checklist).
  - The 3D fold at the face cap: native 648–713 ms, wasm 752–838 ms (1.15–1.20
    times); the reach 15–75 ms native, 20–116 ms wasm. After #689 the reach on
    a flat parent costs 1.9 times what it did without the stop at the hinges'
    limit, and on a standing flap 2.0 times (124–127 ms at the cap): accepted,
    since it runs once per located line.
- **After wave 2 of Phase 2:**
  - **The mask** (#704) now builds one sorted list per display layer and
    counts its 250k budget in list entries; its output is identical on every
    model the old core admitted. The 16 states the old mask alone refused are
    admitted; the face-cap mask work fell from 607M–984M to 14,336.
  - **The face cap is still refused**, now at the draw budget (relations
    2.86M–3.73M against 50k, draws 5.71M–7.45M against 2M). Four more places
    scale with display-layer products: the fill plan's runs (a layer's faces
    are not consecutive), the ink plan's per-face owners (360k–430k ink mask
    draw calls per frame), the draw plan's per-face inversion and cycle check
    (152–263 ms), and the vector scene's per-face sets with an always-on
    fallback pass (`packages/layer-spread/src/fragments.ts`, 3.6–6.8 s). With
    the draw budget lifted by hand, the spread solve there takes 441–1,229 ms
    (checklist).
  - **The order budget** still refuses 26 campaign states: deep stacks of
    one-face layers whose pairs are counted per cell, repeats included (the
    worst has 1,485,833 pairs but 6,487 distinct ones). Counting each pair
    once would admit them, but changes the planes the material hands on
    (checklist).
  - **Options** (#702): `CameraUniforms.principal`, an offset in device px
    (in `packages/origami-simulator`, where the camera and shaders live),
    shifts the picture without moving the eye; no orthographic option, since
    D15 chose perspective and the spatial path's clipping and visibility need
    an eye point. `setFaceFills` composes tints and refused ink as the flat
    painter's source-over overlays, on the material mesh only (a state the
    core refuses draws the skins mesh untinted: step 7 needs an answer).
    `onFrame(bitmap, camera)` reports the camera each frame used, which can
    be smaller than asked when the shared buffer is clamped, so Fold's
    adapter maps pointer px into it. `spatialRestMesh` draws a state at
    spread 0 with no solve, vertex for vertex the spread mesh at 0. CPU and
    GPU projection are pinned to each other.
  - **Queries** (#703, `paper3d/spatialScreenIndex.ts`): where a sheet point
    is drawn, whether it is visible (a point on a hinge must be on top in
    every plane holding it), and picks behind a screen grid, equal to
    `pickSpatialMesh` on every fixture. In a cycle every layer is visible,
    as the GPU inks it, though the fill shows one; so every layer of such a
    cycle offers snap targets (no kernel cycle seen yet). The index takes the
    material's sheet points as an argument, and its timings used one-face
    layers.
- **After wave 3 of Phase 2** (#708): a display layer's faces are one fill
  group (the fill plan at the face cap 4.8–7.8 ms, was 152–263), the GPU gets
  its own triangle layout a layer at a time (`paper3d/spatialDrawLayout.ts`),
  ink owners are shared, and the vector scene builds one blocker set per
  shared list. The face-cap states and the 26 order-budget states now take
  the material path; outputs match the old core on every model it admitted
  (two vector scenes differ by slivers under 1.4e-7 px²). Two costs remain:
  the ink's mask work follows face order across planes (the stencil holds
  one rank field), 0.78M–0.91M at the face cap and refused at the worst
  interleaving (accepted: my call, revisited with the frame rate); and frames
  of up to 7,841 GPU calls on deep stacks (2,276–3,845 at the face cap),
  unbudgeted. At the face cap the vector scene takes about 1 s and the
  spread solve up to 1.15 s, both one-offs.
- **Order of work,** one PR each: (1) move the core to `paper3d/`, no
  behaviour change; (2) extract `useOrbitCamera` (the view cube CSS move stays
  its own PR, D13); (3) core options (projection, principal point, per-face
  fills, camera per frame, a rest-pose mesh with no spread solve) with CPU/GPU
  parity tests; (4) core queries and the screen index; (5) Fold's 3D layer,
  orbit mode, entry tween, cube and the hand-back to 2D; (6) the placed map,
  plane-scoped snapping, per-camera landmarks, overlays, the hover echo, the
  no-GPU path and timings at 4,096 faces; (7) client re-posing, tints, cards;
  (8) Diagram wiring, which already uses the core.
- **Risks it names:** the spatial budgets refuse more than 5,000 faces, 250k
  ordered pairs or 2M triangle draws (`folded3dMaterial.ts:74-80`), so deep
  stacks may fall back to the skins mesh; one draw call per face, unmeasured
  near 4,096 faces (`paper3d/spatialMeshRenderer.ts:113-136`); Fold's mesh
  shares the simulator worker and can be evicted (a reload path exists); and
  moving files under `cp-workspace/folded/` collides with work in flight.

#### 3. Folding a 3D model

One rule shapes the rest: **a fold happens in one plane**, the plane of the
paper its line is picked on. Raised or flat makes no difference to the tool.

- **Picking the line.** On the 3D pane or the crease-pattern pane, in every
  line mode (axioms, free line, existing crease). Every input is still a sheet
  point.
  - In 3D, the frontmost paper under the pointer gives the face and its sheet
    point, through a `FoldPaneSpreadMap` built from the drawn vertices.
  - Snap targets are that plane's landmarks that no nearer paper covers,
    rebuilt when an orbit settles and compared in screen pixels.
  - After the first pick the plane is fixed: only targets on it light up, and
    paper in other planes dims a little. Alt drops a point on the frontmost
    face. **Superseded where planes meet** (owner feedback, 2026-12-03,
    picking a point on the corner between two faces with Axiom 1): "we should
    allow for snapping on any face that is connected to that point, not just
    one of them".
  - The new rule: while a line is still being located from points, the next
    pick snaps on every plane whose paper touches each point picked so far
    where it lies in space — a corner where planes meet, or a corner folded
    onto another plane's edge — and only paper off those planes dims. That
    next pick may be an edge or crease too: Axioms 5, 6 and 7's line, picked
    after their points, may lie on any plane those points touch, as the
    owner asked ("snapping on any face" connected to the picks). The
    nearest target wins, the first pick's plane on a tie. A pick on another
    plane decides the fold's plane: the points before it are taken again on
    that plane's paper at the same places, so every input of the line is a
    point of that plane, as the engine takes it (`placed/foldPlacedPicking.ts`,
    `foldPlacedOpenPlanes`). A point of another plane at a pick's own place —
    under any sheet point its paper has there, where layers are folded onto
    one another — would be that pick again, and is not offered. Once a line is
    picked, and in Free line mode, the plane is fixed as before. Axioms' points
    are still not judged by the line they make: a point whose line the engine
    then refuses (held paper, most often) is offered, on any plane, as on the
    first pick's plane before.
  - Retrying a refused line (owner decision, 2026-12-03: the refusal shows
    once it happens, "assuming there is some way to easily clear it and try
    again"). Once the engine refuses a located line, the next click on a
    target takes the last click's place, as that click would have taken it —
    on any plane the picks before it all touch, whose paper stops dimming —
    and the picks before it stay (`retakesLastPick`, `FoldTools.retake`).
    What was chosen for the refused line (its side, layers, root, angle)
    goes with it, as on a new locate. The refusal keeps its place, dimmed,
    until the new line's own answer replaces it (`FoldToolState.retakeOf`):
    the tool window's layout never shifts under the click, and the planes it
    may be made on stay lit. A click off every target still picks the layers
    there, and Esc or Cancel starts the line over, as before. A precrease of
    part of its line is left out: a click near its line is one of its points
    along it. Each retake is counted as `fold line retried` (the tool, and
    the refusal's code).
  - What counts as a target, so the promise above holds (review of the
    first cut, 2026-12-03): only one the click snapped to — a point, an edge
    or crease, or a free line's end that snapped to a point, which the pick
    records (`FoldFreePick.snapped`). A free line's end placed where the
    pointer is picks the layers there, in Free line mode and for a crimp's or
    pleat's second free line alike. In Existing crease mode on a 3D state, a
    click on a flap off every crease takes no crease in the refused one's
    place: its first click's flap rule (`foldFlapHinge`) is not used for a
    retake, so a click on the moving flap picks its layers. The last click's
    own target again is no retake either: the same line would come back with
    its choices dropped, so that click picks the layers too.
  - One refusal on show decides every surface (`foldRefusalOnShow`): the
    line's own, the last seed's held over, or the replaced line's while its
    retake is answered. The hit test, a click, Enter and a queued Enter read
    it, as the lit planes do. Enter under it commits nothing and is not
    queued, as the window's disabled commit says; queuing it would show the
    "Folding as soon as…" note and shift the window. A retake made while
    another is answered keeps the refusal on show (`retakeOf` stays on the
    line whose answer it is).
  - While a retake is answered, the replaced line's refusal is the window's
    alone, dimmed, its fixes disabled. The panes draw the new line and ink no
    refusal but its own. The hold lasts while something is coming for the new
    line — its step, roots, section or a crease's reach. A crease clicked in
    the refused one's place at the angle it stands at has nothing to fold, so
    the refusal goes at once, and Fold is the crease's own state again.
  - How to retry is said in the notice: one muted line under its text, above
    its actions, by the step being taken again. "Click another point to use it
    instead of the last one. Esc clears the picks." for a point; "edge or
    crease" for Axioms 3, 5, 6 and 7's last pick; "Click another crease or
    folded edge to fold along it instead." in Existing crease mode; Free line
    says only "Esc clears the picks.", or the point wording while its ends
    snap. On touch, "Tap … or tap Cancel to start over." The line stays while
    a retake is answered, so the notice keeps its height under the click.
  - A pick a retake takes again on another plane moves there on the crease
    pattern's hover echo too, before the click, as every pick is previewed.
  - Lines the engine would refuse are not offered as snap lines. A line
    across a standing flap that is joined along its whole edge never lights:
    both of its halves are still joined to the base. A line picked anyway
    previews as refused ("Held paper", below).
  - On the crease-pattern pane the plane is the one of the face under the
    point. The hover echo runs both ways: 3D → CP as today, and CP → 3D by
    placing the sheet point through its face.
- **Valley means towards you.** Valley and Mountain are read on the picked
  paper as you see it when you pick the line. The side is fixed at the first
  pick, so turning the model afterwards doesn't flip the preview. The step is
  stored relative to the paper's front (D4), so it replays the same whatever
  the camera. On a flat state this is exactly today's meaning, because there you
  see the paper from the step's view. The mockup shows it: the same Valley on
  a standing flap folds inwards when picked from inside and outwards when
  picked from outside.
- **Changing a fold that stands** is a fold along its hinge: click the flap, or
  its crease in either pane (Existing crease mode).
  - The window shows the Fold row and Fold angle only. Moving side and Layers
    are hidden, because there is no choice (`fold/tools/reverse/reverseToolWindow.ts`
    hides rows the same way). Precrease is disabled. **Superseded by D19**
    (below): the window asks for the angle first and shows Moving side and
    Layers too; Precrease stays disabled for a crease folded already.
  - The slider starts at the fold's angle, with a mark there. 180° folds it
    flat, 0° unfolds it, any other value re-poses it. The other letter swings it through flat to the other side, where that
    is valid.
  - Each change is a new step, so the tree stays append-only. It reads as an
    ordinary diagram step ("Open the flap to 45°").
  - As built (wave 2 of Phase 3): on a 3D state Existing crease mode always
    stores a fold that stands (`line {via: 'crease'}`, the row's angle, `on`
    and `moving` on the flap, a flap seed), and the row starts where the
    crease stands with nothing to commit there. A crease click turns the side
    clicked, unless only the other side is a flap no other standing crease
    bounds; a click on a flap away from every crease takes the one crease
    that bounds it. Clicking the base half turns the base, since the paper
    clicked is the paper that moves (my call). The first pick takes up the
    letter that keeps the crease where it stands, as the eye sees it, so the
    row starts at its angle from either side; that letter stays on the tool
    after the commit (checklist: give back the letter the user chose).
    Unfold and Refold on a 3D state are folds that stand, one flap per step
    ("Unfold the flap shown.").
- **Swap and Layers along a crease** (D19, owner QA 2026-12-01). On a 3D
  model, Existing crease mode is a line mode like the others: the crease
  names the line, in the plane of the paper picked, and the side and the
  layers are chosen as along any line. Only the angle stays the crease's:
  the row starts where the crease stands and sets where it ends (D3).
  - **A precrease** (open flat) folds as a line does: the default side is the
    one with less of the plane's paper, the default layers the top flap at
    the line, and Swap and the Layers section change them. Refolding one to
    180° is this fold. Precrease is offered.
  - **A crease folded already**, flat or standing, keeps the flap clicked as
    its default (`foldThatStands`), and the window asks for its angle first.
    Swap, a flap or layer picked, or a depth clicked on the folded paper
    (`FoldStepIntent.chosen`) replace it with the tools' side and layers.
    Precrease is disabled: the crease is made already.
  - **Swap on a crease that stands** picks it from its other side
    (`foldCreaseOtherSidePick`): that side's paper lies in another plane, so
    the fold is read there and the base turns instead of the flap. Its own
    letter is taken up as with the first pick, the angle kept.
  - **The engine** moves what the op names
    (`FoldParent::crease_fold_moving`, `CreaseMotion`): the side of `moving`
    (else the seed's point, else `on`) and the seed, the turn computed from
    the named crease's angle. The crease's face that turns is the one in the
    flap at the side point; where that flap holds neither face, the one the
    fold turns (both faces of a crease folded flat lie on the side that
    turns, and the fold must part them). A crease no layer of the fold turns
    is refused (`crease_not_hinge`), except a precrease: the layers picked
    then fold along its line by the turn that would bring it to the angle,
    as a line fold turns every layer it takes. A fold that stands stored
    before D19 names the flap at `on` by its `moving` and its seed, and
    replays the same: `crease_fold` keeps that rule, and the 3D campaigns
    check both paths give one fold wherever the old one folds.
  - **Flat paper** benefits too: a crease folded at an angle there showed the
    Layers section, but the engine turned the flap at `on` whatever it
    named. It now folds the layers named.
- **As built (#712):**
  - The placed map (`fold/canvas/placed/foldPlacedMap.ts`) keeps
    FoldPaneSpreadMap's contract; `onFace` is on the flat map only. It reads
    the screen index at the camera of the settled frame, so pan and zoom never
    rebuild it.
  - Each plane is read as a flat scene in Fold's plane frame
    (`foldPlaneScene.ts`), so the flat tool code runs on it unchanged;
    targets come from `plane_landmarks`, axiom roots from
    `plane_axiom_candidates`, both now wired into the worker, and targets
    other planes' nearer paper covers are dropped. Before the first pick the
    plane is the frontmost paper under the pointer (on the crease-pattern
    pane, the face under the point).
  - Refused lines are judged in Existing crease mode only, where the line
    offered is the fold line; axiom references are not judged, and a line
    refused only for its motion is still offered (the other letter, or a
    later angle, may fold it).
  - `up` is not sent: no full-turn fold the existing tools make needs it, and
    a `needs_up` refusal has no retry yet (checklist).
  - Interim looks until Phase 3: the crease-pattern pane draws a 3D state's
    creases by letter, and the sentence, badge and Step pane read the stored
    front-relative letter, so a Valley picked from behind reads "Mountain
    fold…".
  - The fixed plane's targets stay those seen from the first pick's side
    after an orbit to its other side (missing, never wrong). The default
    moving side on 3D is the side with less of the picked plane's paper. The
    fold's arrow is not drawn on 3D states, the skins fallback has no picks,
    and carried paper off the picked plane is not tinted yet (step 7).
- **Which layers fold.** The Layers picker shows the picked plane's stack along
  the line, top meaning nearest you. The default stays the top flap at the
  line. Paper stacked on the side the movers leave from joins them, as today's
  closure does.
- **Carried paper.** Paper attached to what moves, raised or not, moves with it
  rigidly. The preview tints it with the moving set; no message.
- **Held paper.** If paper that would move is still joined to paper that stays,
  along a crease off the fold line, rigid paper can't make the fold. The line
  is drawn in refused ink, the crease that holds the paper is marked, and the
  tool window says "This part is still joined along the marked crease, so it
  can't fold on this line." There is no angle to set and nothing to commit.
- **Collisions** (D1′). For a located fold the engine answers the range of
  angles it can reach before paper would pass through paper. The slider's
  track ends there, with a detent at the contact angle ("until it touches",
  §1), and hovering the rest names what is in the way. Paper that stands on the same fold
  line inside the sweep stops the fold there (D2, owner, 2026-11-27: "Stop at
  contact"); pushing it along is "Later". A fold blocked at every angle gets
  one message in the docked refusal
  place naming what is in the way ("The standing flap is in the way"), with
  those faces in refused ink and a fix where the engine has one.
- **Landing on other paper.** Paper that ends flat against other paper lies on
  the side it arrived from, outermost there. A fold that lands flat in its own
  plane keeps today's landing: the order chooser and tucks.
- **Face this paper.** A command (a key, and the ⋯ menu) that turns the camera
  to look straight at the plane under the pointer, so picks on a standing flap
  are as easy as on the table. Optional, recommended.
- **Unavailable on a 3D state**, with the reason "Needs flat paper. Fold or
  unfold every flap until the model lies flat": the compound tools (reverse
  folds, crimp, pleat, squash, petal, rabbit ear, swivel, sinks), Adjust order
  and Repeat (D6). This goes through the rail's `available` / `reason`
  (`fold/tools/foldRailGroups.ts`) and must also be enforced in `selectTool`,
  because tool keys bypass the rail today
  (`fold/canvas/useFoldCanvasShortcuts.ts:44-48`). Valley, Mountain, Precrease,
  Turn over, Rotate, Divide line, Unfold to step and Import CP keep working
  (D6).

#### 4. Crease-pattern pane, strip, sentences

- **Crease-pattern pane.** Edit's crease look, including its fold-angle colour
  ramp and badges, once `fold/canvas/foldCreasePatternLines.ts` passes each
  crease's angle (`useFoldCreasePatternStrokes.ts` already draws through
  Edit's `cpPatternStrokes`). The folded pane keeps the diagram pens.
- **Strip cards.** A 3D state's card is drawn by the 3D paper core's picture
  builder (D8) at that state's default view. The view is a function of the state alone, so the
  card key `fs1|look#spread` still names exactly one picture
  (`fold/sequence/useFoldCardPictures.ts`). Cards never follow the live orbit.
  A 3D state never reaches the flat painter (see "Scene payload").
- **Sentences** (`fold/stepSentence.ts`, `stepSentenceCatalog.ts`):
  - A new fold short of flat gets today's sentence plus one appended whole
    sentence from one key, the way a precrease's extent is added: "Stop at
    90°." Axiom sentences that assert a landing ("bringing the top corner onto
    the bottom corner", "in half") are false at a partial angle, so they get a
    partial variant per axiom family ("Valley fold the top corner towards the
    bottom corner, to 90°.").
  - Changing a fold that stands: "Fold the flap to 135°.", "Open the flap to
    45°.", "Fold the flap flat.", and at 0° today's "Unfold the flap."
  - Nothing reads "in half" or a compass name off a 3D frame
    (`fold/sequence/foldSentenceStep.ts`).
  - The Diagram's terse words gain "Valley fold to 90°." and "Mountain fold to
    90°." (`diagram/fold/foldDiagramSentence.ts`).
  - All 8 locales; `i18n:check` must pass.
- **As built (#716):**
  - Creases short of flat carry their angle on the crease-pattern pane (Edit's
    ramp), and Edit's badge plan labels them; the badges' styles moved into
    `FoldAngleBadgeLayer.module.css`.
  - A 3D card is drawn by the core's picture builder at a default view read
    from the state alone (`foldStateDefaultView`). fs1 names no crease by its
    id, so cards and a step's words turn about the standing crease first by
    its place on the sheet, while the pane right after a step turns about
    that step's own hinge: with two standing flaps the card's tilt can differ
    from the pane's (accepted). The card key includes the light. A card's
    SVG markup can differ between histories while showing the same picture.
  - The words read the letter as the step's picture shows the paper (#716's
    call): the stored front-relative letter, flipped when the parent's
    picture (on flat paper its view, in 3D its default view, the card's)
    shows that face's back (`fold/sequence/foldSeenSides.ts`). So a Valley
    raised from a turned-over sheet reads "Valley fold … Stop at 90°.", as
    the same fold made flat does; storage stays front-relative (D4). The
    letter can flip once on opening a file, when the parent's sides arrive.
    A fold that stands reads from the engine's hinge report
    (further, open, flat, over to the other side: "Fold the flap over to the
    other side, to 45°."). Partial axiom variants are family × letter ×
    layer scope (Axioms 2 and 3 share one family), 30 keys.
  - `fold step added` carries `fold_angle`, `fold_plane` (from the first
    pick's plane) and `fold_angle_input` on 3D steps.

### Engine

TS paths are under `apps/web/src/`, Rust paths under `crates/`.

#### State model

- **A separate type.** `State`'s contract is "a validated flat folded state"
  (`oristudio-fold/src/state/mod.rs:1-14`). Its gate needs whole-sheet
  coverage and two faces per crease (`state/gate.rs:191-211`), which a plane's
  subset of faces breaks, and 43 engine and bridge files read its 2D geometry.
  (The name `Placed` is taken: `oristudio-fold/src/import/arrangement.rs:70`.)
- **`SpatialParts`:**
  - shared with `StateParts`: sheet, vertices, creases (`CreaseKind` reused:
    `Folded(l)` is a non-zero angle, `Flat(l)` is 0), faces, marks, view, step;
  - `open: BTreeMap<EdgeId, FoldAngle>`: the magnitude of every folded crease
    that is not at 180, in Edit's 1e-7° unit
    (`oristudio-cp/src/geometry/line_segment.rs:61-68`; 180° is 1.8e9 and fits
    a `u32`), so every hinge update is integer arithmetic;
  - `order`: coplanar overlapping pairs only, as side bits;
  - `root` and `root_pose`.
- **How the state reaches Edit's gate** (Phase 0): flat creases go as coloured
  creases at `FoldMagnitude::FLAT`, Edit's own spelling of a crease that does
  not fold. `fold_cp_to_model` writes them as unassigned lines, which Edit's 3D
  fold merges into one face: all 3,341 such campaign states had fewer faces in
  Edit than in Fold, so the face map needs the coloured spelling. Edit's
  placement and plane ups are in Edit's frame (its first face at the identity,
  y down); Fold reads both through S = diag(1, −1, 1), anchored at the root.
- **Derived from Edit, never re-implemented:**
  - the admission (`admit_with`): closure at every vertex, path independence
    on offset and rotation (`placement.rs:155-201`), cuts and connectivity. A
    `LocalCrossing` outcome (paper through itself at a vertex) is a refusal
    here, though Edit draws it;
  - the `Placement3d`: every face's rigid motion, its own image of its own
    ring (never averaged), and its normal;
  - the `PlaneIndex`, with its frames and tolerance alarms, the census of
    coplanar overlapping pairs, and the `FoldedLineIndex`.

  All of it is re-derived from the integer angles in every state, so error
  grows with path depth, not with sequence length.
- **The face map.** Edit re-traces the arrangement from the segments, so each
  Fold face is matched to Edit's by one interior point, and any mismatch
  refuses. Edit merges endpoints within 2.5e-4 of its 400-unit paper
  (`Epsilon::POINT`), which is 6.25e-7 of the span. That is finer than Fold's
  `TOL` of 1e-6, so Edit never merges vertices Fold keeps apart.
  `tests/kernel_scene.rs` already pins the flat case; the 3D case gets the
  same test.
- **Fold's own, per plane:** the faces' 2D images in the plane's frame, a
  `LayerOrder` relative to the plane's up, a `FoldedView` and a
  `ConstraintProblem`. This *plane view* is what the flat fold code runs on,
  through the `Layers` seam (`fold/layers.rs`, #667). The images come from
  Fold's own walk across the plane's 0° and 180° creases, anchored at the
  root's laid isometry on the table (or the patch's first face read in the
  plane's frame), and each is checked against Edit's placement within TOL
  (`plane_off_placement`); that keeps the table view bit for bit.
- **Tolerances are Edit's** (`Fold3dTolerances::DEFAULT`): its flat snap, its
  plane grouping and its near-coplanar refusal. So Fold and Edit can't
  disagree about what is flat or coplanar (D12).
- **The table's up is +z of the model frame** (the root can lie off the
  table, so this is the table's plane, not necessarily the root's); every
  other plane's up is Edit's (`planes.rs:75-89`). Because the order is stored as sides, an up
  changing never changes what is stored.

#### The 3D fold

The table below cites `closure.rs`, `apply.rs`, `section.rs`, `partial.rs` and
`landmarks.rs` lines from before the `Layers` seam (#667); the seam now lives
in `fold/layers.rs`, and a seed, tuck target or depth pick on paper off Π is
refused as `not_in_plane` (the plane view's `face_named`).

Inputs: a target plane Π (named by a reference face), a line ℓ in Π, a
direction relative to Π, a seed in Π, and the turn θ. A **plane view** of Π
(its faces with 2D images in Π's frame, and Π's order) lets the flat code run
on one plane. What reuses, what needs a seam, what is new:

| Step | Existing code | Verdict |
|---|---|---|
| Resolve anchors, lines, axioms | `anchor.rs:13-17`, `wire.rs:290-304` | Reused; Π from the reference face |
| Snap and classify | `line::classify_for_selection` (`line.rs:160-252`) | Seam: takes an image per vertex; off-plane vertices become `None`, never snapped through |
| Pieces, rule (i), flaps, witness | `closure.rs:355-457` | Seam: generic over a `Layers` trait that `State` implements by borrowing, so compound callers compile unchanged |
| Seed, rule (ii), refusals | `closure.rs:218-304, 460-525` | Seam on the plane view; `NothingStays` moves to the whole-state closure |
| Tuck | `closure.rs:556-604` | Unchanged, for flat landings in Π |
| Moving set (drag-along) and held paper | none | New, small: a walk over the face graph (below) |
| Motion | none | New (D1′, below) |
| Topology, split, marks | `derive.rs:36-108`, `score.rs:82-94`, `apply.rs:136` | Logic unchanged, on slices instead of `&StateParts` |
| Hinges | `apply.rs:151-179` (a 0 ↔ 180 toggle) | Replaced: integer angle update |
| Order carry and placement | `carry_and_place` (`apply.rs:248-385`) | Carry replaced (no reversal with side bits); placement and sliver guard reused on the arrival plane |
| Letters | `apply.rs:443-486`, `partial.rs:147-151` | Reused per plane |
| Gate | `gate.rs:56-270` | Split: sheet checks reused, then Edit's admission and the per-plane checks (Validity) |
| Cross-section, depth picker, partial precrease, landmarks | `section.rs`, `partial.rs`, `landmarks.rs` | Seams, scoped to a plane |

`oristudio-layer-order` runs unchanged on a subset of faces: `FoldedView::new`
takes any faces and edges with no coverage rule
(`oristudio-layer-order/src/view.rs:104-159`), and the overlay and checker work
per plane. What it cannot see is paper outside the plane; Edit found per-plane
checks alone "wrong half the time, silently" on coupled lines
(`implementation-plans/3d-folded-state.md:758-777`). The chord check below
covers that.

**Closure in 3D.**

- **Drag-along.** The moving set is every piece connected to the movers through
  creases off ℓ, across planes. Faces of Π reached through raised paper join,
  and rule (ii) runs again until nothing changes (all rules only add).
- **Held paper.** If the walk reaches paper that stays (a piece of Π on the
  stationary side of ℓ, or paper joined to one), the fold is refused
  (`fold_paper_held`), naming the first crease off ℓ that joins the movers to
  it. This is today's `DegenerateSplit` (`apply.rs:173-177`) in 3D, and covers
  what the earlier draft split into a tear and a raised-hinge refusal. Edit's
  gate would refuse the same state (a vertex or a loop that doesn't close);
  Fold answers first because "this crease holds it" is a reason a person can
  act on.
- **Departure rule.** For each coplanar overlapping pair (mover, stayer) in any
  plane: if the mover's velocity points into the stayer anywhere over their
  overlap, the stayer joins. In Π this is exactly today's rule (ii). A pair
  stacked in a plane perpendicular to ℓ slides over itself as the paper turns,
  and the order keeps it apart, so it belongs to the motion check (a sliding
  pair, below). The fold used to refuse it here as `edge_on_contact`; the
  motion check now judges it per sheet (#682), and a hand-built strip chain
  is the first fold that reaches it.
- **Angular rule.** Paper hinged on ℓ, or lying in a plane through ℓ, inside
  the sweep cannot join (it would turn by less than θ). It stops the fold at
  its angle (D2; `fold_sweeps_through_paper`, fix "fold to φ"). Exact: in a plane
  through ℓ the footprint test is 2D, `convex::overlaps`. Π's own staying
  paper lies in such a plane, so it counts too. With angles about ℓ measured
  from Π's moving side the way the fold turns, a carried mover at angle a
  meets staying paper at angle b after a turn of (b − a) mod 360°: Π's
  stationary side (180°) after 180° − a when a is under 180°, and Π's own
  staying paper on the moving side (360°) after 360° − a when a is over it,
  before a half turn either way (wave 2 review; #673).
- **Past a half turn.** The plane's own movers, hinged on ℓ, meet the paper ℓ
  splits off their own faces: that is the hinge's own limit,
  `folds_past_flat`. Any other staying paper of Π on the stationary side
  stops the fold at 180° (`fold_sweeps_through_paper`, with "fold to 180°").
  So a fresh crease turned past a half turn is `folds_past_flat` over single
  paper and stops at 180° over a second layer that stays (#673, kept). No
  test pins the second case yet (#673's review).

**Motion (D1′, decided: check it; measured in Phase 0).** Faces in general
position (moving or carried) can pass through paper mid-fold while the end
state looks clean, and paper can't do that.

- **Exact first-crossing detection for a rotation about a fixed axis**
  (reference: `spike/fold-3d-motion`, 7c69951f9). With the axis moved to z, a
  turn by φ is linear in (cos φ, sin φ). Two convex polygons start to meet
  only where a vertex meets a face or an edge meets an edge, and both
  equations have the form a cos φ + b sin φ + c (for edges through the Plücker
  product, since Re × Rv₀ = R(e × v₀)), so every root is closed form. No
  subdivision and no sampling (the earlier "degree-2 polynomial, roots by
  subdivision" was wrong and needed a derivative test to avoid phantom
  tangencies). Broad phases: axial pairs, then bounds swept about ℓ, then
  planes. f64 throughout.
- **The fold stops at the first crossing** (a call from Phase 0's evidence):
  paper may touch paper, and the fold stops where paper would start to pass
  through paper. Stopping at the first touch would freeze common folds at 0°:
  1,206 raised-flap campaign folds start with a carried hinge resting on
  paper. D2's "stop at contact" is this rule for paper standing on ℓ: the fold
  reaches the touch and goes no further.
  - A crossing that never gets deeper than TOL and returns to the same side is
    a touch (a dip); one that ends on the other side is a crossing.
  - A coplanar moment strictly inside the turn, where the two pieces of paper
    overlap, is a pass-through face on and stops the fold (a 2D footprint
    test, with Edit's same-plane test). Moments at the start and at the
    landing are the departure and arrival rules'.
  - Paper in a plane perpendicular to ℓ turns within its own plane, and stops
    where it first slides onto coplanar paper edge on (`edge_on_contact`).
  - "A plane through ℓ" means within TOL of ℓ, and the angular rule's
    footprint test stops the fold at that paper's angle. "Contact on the axis"
    is judged by the contact point, not by a pair touching the axis.
  - Between planes, depth is measured on the interiors shrunk by TOL, the
    check's own convention. So a sharp corner can dip deeper than TOL and
    still touch: about TOL / sin(α/2), 57 TOL at a 2° corner (wave 1 review).
    A call inside D1′; at these sizes it is physically nothing.
  - In one plane, overlap is the landing's own test, `convex::overlaps`
    (`oristudio-geometry/src/convex.rs:414`): a penetration over TOL, which
    holds when every edge line of each piece has a corner of the other more
    than TOL inside it. Along the turn each corner's distance to an edge line
    has the form a cos φ + b sin φ + c, so this test is exact too. A pair that
    overlaps at the start slides and the order decides (the departure rule
    owns the start). A pair that comes to overlap edge on stops the fold
    where its penetration reaches TOL, so a fold stopped there lands
    touching, up to rounding (#668 measured TOL − 1.1e-14 to TOL + 1.3e-16 at
    its stops; the detent below keeps the landing short of them). At a
    coplanar moment the stop is the moment itself: the fold lands there face
    on and stacked, which the arrival rule orders. A sliding pair that comes
    apart and meets again stops there. One test for every in-plane question
    (wave 2 review: interiors shrunk by TOL share paper only past twice TOL,
    so a stop read on them came after the landing would see an overlap).
  - **Sliding is per sheet** (my call, from #668's review). In one plane,
    faces joined through 0° creases are one flat sheet. A pair that comes
    to overlap while its two sheets slide over each other goes on sliding,
    in the order its sheets had at the start, as validity 6's rule for a 0°
    crease requires. Sheets that meet for the first time, or again after
    coming apart, or whose pairs at the start disagree, stop the fold. Judged
    per face, a layer sliding over precreased paper stopped at the first
    crease of the paper under it, since Fold splits faces at every crease
    (the review's probe S1).
  - **Walls** (#682). No pair of faces crosses where a sheet slides across a
    hinge with paper standing out of the plane toward it, nor where a layer
    inside a pocket slides out through the pocket's 180° folded edge (its
    two layers are separate sheets, joined by a folded crease). Both are
    walls: the slide stops there as `fold_sweeps_through_paper`, naming the
    standing or folded face, its detent one unit back. A wall sits a tenth of
    TOL inside the hinge (`WALL_MARGIN`), inside Edit's own wall epsilon
    (1e-4 of its 400-unit frame, 2.5e-7 of the sheet), so a stop one unit
    short passes validity 8b. A slider stacked on one sheet that reaches a
    third sheet lying under it meets that sheet "for the first time" and
    stops, though the middle sheet separates them: conservative, and kept.
  - The random 3D campaign reaches them through 400 jittered strip chains
    (#705; digest `dfa8118d8bdbf364`): sliding made 69 times and refused 1,192
    times, walls 909, edge-on stops 120, every made state and every offered
    stop rebuilt through the gate and realised by the oracle (5 of 2,315
    stops only at the oracle's plane bar of 1e-8 rad, not 1e-9; not
    investigated). The digest campaign's own states still never slide.
    "Comes apart and meets again" is unreached, and sheets out of order are
    refused by validity 6 before a fold starts; both rules are pinned by
    motion tests fed real polygons.
  - A coincidence of planes is an instant when the moving paper moves no
    farther than the contact band across Edit's angular band (its half width
    times the moving polygon's largest radius at most the contact tolerance);
    wider bands, which need both planes nearly perpendicular to ℓ, are swept.
    Both halves of Edit's same-plane test, angle and offset, are found in
    closed form. An instant stands at a turn where both halves hold (the
    normals' best alignment when they hold there). Just before it, inside the
    band, the paper can already be coplanar and overlapping, so a fold set
    there arrives face on, which the arrival rule orders (#668).
  - A stacked pair within TOL but outside Edit's bar at the start is not yet
    coplanar, so the face-on rule applies: the fold stops where they come to
    coincide while they overlap (sampling agrees).
  - A crease already standing at ρ can turn by 180° − ρ one way and 180° + ρ
    the other, so the check takes the turn's extent as input.
- **One run per located line.** One check at θ = 180° gives the first-crossing
  angle each way, and with it the slider's whole valid range and the "until it
  touches" detent; moving the slider never re-runs it.
- **The detent** is a turn the landing accepts, in whole units of the file's
  1e-7° (`lib/foldAngle.ts`; a unit is 1.7e-9 rad). A face-on stop is the
  coplanar moment to the nearest unit, well inside Edit's angular band, so
  135° stays 135° and the paper lands stacked there. Any other stop is
  rounded toward the start and then taken one unit further back, so the
  landing never sees the overlap: rounding to the nearest unit could land up
  to 8.7e-10 rad past an edge-on stop, which the arrival rule refuses
  (#668's review). Short of contact by under 2 units, the paper still
  touches within TOL. So a contact that is not face on stops one unit short
  of it: case 8's turn of exactly 45°, the flap standing at 135° with its edge
  on the base, used to be made and is now refused, its fix one unit back
  (#677). A stop within a thousandth of a unit counts as on it (`ON_A_UNIT`),
  since stops on a whole unit (a hinge's limit, a half turn) come out of the
  closed form a few ulps either side, and native and wasm differed there.
- **Edge-on stops through a fold** need carried paper turning in a plane
  perpendicular to ℓ beside staying paper in that plane. #677 found none in
  any campaign or search and pinned the mapping (edge on is
  `edge_on_contact`, one unit back) with a unit test; #682's hand-built strip
  chain is the first fold that reaches one.
- **Cost, measured in Phase 0** (the owner's condition: "when feasible from a
  performance perspective"). On a flat parent the check can never find a
  crossing, since every face lies in a plane through ℓ, so flat-only use costs
  nothing. Worst cases at the 4,096-face cap, single thread: native 52 ms for
  a stress fold (every layer on one side through 180° past every stack in
  reach) and 26 ms for a typical one; in wasm, V8 87 and 44 ms,
  JavaScriptCore 75 and 38 ms. At 1,000 faces or fewer every case is under
  24 ms natively. Measured on an M1 Max under load, so upper bounds. No size
  is out of reach for a check that runs once per located line.

Determinism: no clocks, a fixed pair order, total-order sorts, every verdict
decided at TOL with refusal bands. Native and wasm differ in the last bits (37
of 140 motions), while V8 and JavaScriptCore agree on all of them; replay runs
in wasm, so engine digests that include motion are taken in wasm, or the
engine moves to a shared libm. The random 3D campaign's digest is native so
far. With the motion in the fold, a sample of that campaign runs in wasm too
and every verdict must match native's (#677: `wasm-pack test --node --release
crates/oristudio-fold --features kernel --test spatial_fold_campaigns`, by
hand; no CI job runs it, so it runs again before the final PR). Before the
final PR it did: every verdict of the same fold matched, but 6 of 744 draws
folded the other side in wasm. The draw's random side is read against its
line's orientation, and an axis-aligned line takes that from the sign of a
rounding residue (`oristudio_geometry::Line::new` flips on `n.x < 0`, or
`n.x == 0` and `n.y < 0`). The app is not exposed: its moving side is the
paper's (the smaller part, or the side swapped to), stored as a point
(checklist). Native
platforms differ too: comparing a hand-picked tuck's landing with flat
paper's, Linux's libm put the root's isometry 2e-16 from where macOS put it
(#706's CI), so tests that compare the 3D path with flat paper's compare the
root's placement within 1e-12 and everything else bit for bit. The random
sequences themselves are drawn through that geometry, so Linux tests other
states than macOS (the same hand-picked-tuck comparison landed 25 targets
on Linux, 19 on macOS): every campaign digest and "bit for bit" count in
this plan is macOS's, as those run only locally, and a test that runs in
CI over random sequences asserts properties, never counts.
D12 carries a constraint the motion relies on: Edit's angle bar times the
largest face (1.4 × 1e-7) must stay below TOL (1e-6), or crossings deeper
than TOL could hide inside Edit's coplanar band.

**Landing and ordering.**

- **Hinges.** Every crease from mover to stayer lies on ℓ (anything else was a
  tear). The new angle is ρ′ = ρ + s·θ in integer units, s the sign under
  Edit's convention. |ρ′| > 180 is refused (`folds_past_flat`); |ρ′| = 180 is a
  flat landing; ρ′ = 0 becomes `Flat`, remembering the letter. Re-deriving the
  placement and comparing it with the prediction catches a sign slip. Because
  the turn is the same for every layer, a line crossing both fresh paper and
  bends needs no refusal: new creases end at θ, bends at 180 − θ (D3).
- **A full fold's letter comes from the order**, as in the flat kernel
  (validity 4). So a Valley tucked under its own stationary piece lands the
  Mountain fold's state, its hinge going 0 → −180 against the op's positive
  turn. The motion check sweeps such a fold the way its hinge ended. A call
  from wave 2: refusing it instead would make a 3D parent refuse a fold that
  a flat parent lands.
- **Arrival side.** Each new coplanar overlapping pair is ordered by the side
  the mover arrives from, outermost on that side. Movers in planes through ℓ
  always arrive face on. A carried face in a plane through ℓ that straddles
  ℓ arrives from both sides at once, but `arrives_on_front` reads it at its
  image's centroid (`land.rs`); not yet reproduced (#673's review), so build
  it first, then judge each side or refuse it. A carried face whose arrival
  side changes over the overlap, or that slides in edge on, is refused
  (`edge_on_contact`). Paper
  that lands flat across the hinge line of paper standing up from that plane
  is refused (`standing_paper_pierces`): at zero thickness it only touches,
  but the standing paper would pierce it. Validity 8b refuses the same end
  states as `wall`; this rule names them first (wave 2 review; Phase 0 had
  thought it the only check that sees them). At θ =
  180 from a flat parent, arriving from above is today's "valley lands on top"
  (`apply.rs:342, 373-376`): the equivalence test.
- **Planes merge** automatically (they are derived). The merged order is checked
  by validity below; a pocket that opens toward the movers fails taco-tortilla
  and is refused, as on a flat parent: the plain fold's fixes are the opposite
  direction and the closure's, and `Fix::TuckTarget` comes only from the
  compound tuck (`compound/tuck.rs:1159`).
- **Tucks and the order chooser** only when every mover lands flat in one
  plane at a full turn: a tuck with a partial turn is invalid input
  (`tuck_needs_full_turn`), and a full-turn tuck that carries paper off Π is
  refused (`tuck_needs_flat_landing`). A tuck at one target runs through
  `carry_and_place`'s tuck branch on that plane's view (#673). The order
  chooser is `FoldPlacementSearch` (`fold/placements.rs`, the plain fold's
  "Find more orders"), which is built on the compound tuck over a flat
  `State`. On a 3D parent it runs on the plane view of a full-turn landing
  flat in one plane (#681), through the 3D fold's plain tuck: one target,
  closed form, no completion, every offer landed through the 3D fold.
  - A plane view's tuck is flat paper's compound tuck (#707): one
    implementation over `TuckPaper` (paper read through `Layers`) and
    `TuckPrepared` (a block landed but for its order), with the 3D side in
    `spatial/fold/tuck.rs`. It reads a target as its flat layer (#689) and
    completes, so on random flat states read in 3D every target flat paper
    lands lands here (macOS: all 28, one as a choice of 2 orders), and the
    order chooser steps through every order a tuck leaves, storing its
    completion. `fold_against` answers one order or a choice; a stale stored
    order is `Broken`. Flat paper's refusals now come first, then the 3D
    fold's own. A target cut short by the chooser's budget is retried, and
    the count stays inexact until it is.
  - Hand-picked targets (`landing: against`) land on a 3D parent too (#705),
    or are refused with flat paper's codes. A tuck
    reads its line strictly: a near miss on any of the plane's paper refuses
    it, as flat paper's tuck does. A partial-turn tuck is
    `tuck_needs_full_turn`. A turned-back crease standing at ρ is swept back
    180° + |ρ|, as written here; the code had swept less (fixed in #705).
  - Axiom lines on a 3D parent resolve from anchors in the reference face's
    plane (#705); a side named by `moving` beats the axiom's implied side,
    as on flat paper.
  - A crease standing at 90° set to 180° lands flat but gets one order: its
    placements are a checklist item, as on a flat parent (#676).

#### Validity (`SpatialState::make`)

1. Sheet checks (reused).
2. **Edit's admission** on the state's crease pattern with angles: every
   vertex closes, every route puts a face in the same place, no cut, the faces
   connected. `LocalCrossing` is refused.
3. Edit's plane partition, with no tolerance refusal
   (`census::tolerance_refusal`).
4. Hinges: every stored angle is the one Edit's placement measures between the
   two faces, so a sign slip in the hinge update can't survive.
5. The order's shape: the stored order holds exactly the pairs Fold's
   per-plane problem counts, and every pair that both Edit's census and Fold's
   problem count is stored. A pair only one of them counts is accepted either
   way: Fold-only slivers (Edit's overlap area at most 1e-9 of the span,
   Fold's penetration over TOL; in Phase 0 they caused all 56 of 34,076
   refused raises, each realised clean by the thick-layer oracle) and
   Edit-only touching strips (Edit's area over its bar, Fold's penetration at
   most TOL; wave 1's review built such states from valid flat folds, which
   no order could otherwise satisfy). A call from that evidence.
6. Per plane: `FoldedView`, `build_within`, `check_problem` (transitivity per
   cell, the taco families, letters) and the stacking cap. It is the only
   check that catches paper through paper at a 0° crease through a face
   (Edit's chord check does see two 0° creases on one folded line): Edit's
   `pierce_constraint` sets no rule for an unfolded crease through a face
   (`folding3d/constraints.rs:851-853`), and Edit's own search returned such
   orders on 658 of 4,083 sampled states in Phase 0.
7. **Chord check.** Edit's `interleavings` (`folding3d/constraints.rs:1020`,
   over `slot_winding` and `arcs_interleave` at 505 and 739) with Fold's order
   as its `above` predicate returns nothing. So Fold's order is one that Edit's
   own ordering accepts, evaluated rather than searched. It covers the taco
   families along one folded line, shared slots, cross-plane coupling (which
   every Edit model above six faces has, `3d-folded-state.md:804-806`) and
   Edit's crossing kinds. It does not cover the wall rule: it compares only
   pairs of creases on one folded line (Phase 0).
8. **Face against face (new).** Non-coplanar faces may touch but not cross away
   from any crease line (`faces_cross`). Edit's crossing checks stop at
   vertices.
8b. **Edit's forward constraints** (`build_constraints` and its tortilla
   rules) on Fold's order: a crease whose folded line runs through another
   face's interior, the wall rule that 7 misses.

2, 3, 7 and 8b are Edit's own checks; 4 and 5 hold Fold's record against
Edit's placement and census; 6 is Fold's flat checker per plane; 8 is the one
new state check. In Phase 0 the thick-layer oracle agreed with these checks on
every campaign state and every flipped order. The motion is the fold's check, not the state's. Together they
are believed complete for rigid, zero-thickness states (inferred; Phase 0's
thick-layer oracle tests it). FOLD frames never claim `nonSelfIntersecting`.

#### Scene payload

- A 3D state's scene carries a `spatial` block (#675): Edit's
  `Folded3dRenderModel` (`oristudio-cp/src/folding3d/model.rs:161`), built by
  Edit's own `render_model` (`model.rs:380`) from the gate's `Placement3d` and
  `PlaneIndex` and the state's own per-plane overlay cells. Edit's
  `cell_index` is not used: it refuses touching-strip states that validity 5
  admits (tested), and the 3D core refuses any cell it cannot order. That
  gives 3D face rings, facing, normals, plane frames, each plane's cells
  stacked top first and edges with signed degrees. `render_model` already
  emits `material` (sheet coordinates, since 359c7d4d4); Fold adds aux lines
  for crease marks (`folded3d_aux_lines`) and its own ids for picking, then
  calls `validate()`. The one seam: Fold's order reaches `render_model`
  through `Fold3dOrdering::given` (`folding3d/order.rs`), built from Fold's
  relations.
- Emitted in `KernelFrame` (y down, `oristudio-fold/src/kernel.rs:85-91`), so
  Edit's renderer, the Diagram's 3D capture (`diagram/capture/captureFolded.ts`)
  and Pose (`components/diagram/DiagramPose3dView.tsx`) draw it as they draw
  Edit's figures. `KernelFrame::affine` is its 3D form: z is Fold's z scaled
  by 400 / height with its sign kept, as `edit.rs` reads Edit's placement.
  Two chirality pins: the top view against Fold's flat scene (every campaign
  state), and each face against Edit's placement, up to the one proper rigid
  motion that anchors the payload at Fold's root.
- The flat fields (`faces`, `subfaces`, `face_transforms`, `aux_lines`) stay
  **empty**, so flat painters, `foldStateFrame`, sentences and Diagram capture
  fail closed. `crease_marks` keeps its records but not their flat pieces,
  since which side is seen depends on the camera; the 3D pieces are
  `spatial.aux_lines` with `aux_marks`. `view` and `view_transform` are filled
  as for a flat state. In TypeScript the scene becomes a discriminated union,
  so every flat consumer fails to compile until it narrows.
- **Cost on deep stacks** (#675's review, native, rough): over the 11,531
  digest-sample states, 3D scenes took 4.15 s against 0.69 s flat; the worst
  took 151.6 ms against 6.4 ms (121 faces, 1.49M stacked pairs, six times the
  core's 250k ordered-pair budget). Consistent with Edit's `stack_of`, which
  looks up n² pairs per cell where the flat scene uses an `OrderTable`;
  not profiled. Phase 2 measures it in wasm and gives `stack_of` a faster
  form with the same output if it shows.

#### Bridge, wire, fingerprints

- **Routing:** a flat parent with no angle, or 180, takes today's path byte for
  byte; a flat parent with 0 < θ < 180 converts, then folds in 3D; a 3D parent
  folds in 3D. Results are always normalised. `Held::state()` returns `&State`
  today (`oristudio-fold-wasm/src/bridge.rs:76-87`), so it becomes an enum and
  the compiler lists every call site. Compound ops and Adjust order refuse on
  3D parents (`placed_parent`); Repeat is greyed out in the client, which
  runs it (`fold/repeat/repeatExecution.ts`). Turn over and Rotate on a 3D
  state are view steps that turn its home camera. Precrease and Divide line
  need the plane view (the fold table's "partial precrease, landmarks" row),
  so until they run there the bridge refuses them on 3D parents too, and the
  checklist keeps them open.
- **Unfold to step and Import CP on 3D states** (D6). Both need little of the
  state they start from:
  - Return (`oristudio-fold/src/reversal.rs:79-260`) reads only the creases,
    faces and marks of the current and history states, which a 3D state shares
    with a flat one, and the target's pose. A flat target lands as today. A 3D
    target goes through the 3D state constructor: its crease angles, newer
    creases at 0°, its per-plane order carried onto the refined faces, then
    Edit's gate.
  - Import CP after a state (`oristudio-fold/src/import/mod.rs:163-206`) takes
    its sheet, view, step and root pose. After a 3D state the root keeps its
    place and its plane becomes the table, as D5 says, with `up` recorded on
    the `cp-jump` op; the imported pattern folds flat as today.
  - Both landed in #672. A return lands in the target's own frame and reports
    no re-base, so when a D5 re-base lies between the target and the current
    step the client composes the steps' `rebase` values for the camera
    (Phase 2).
- **From the 3D fold (#673), for the bridge:**
  - `up` goes with every partial op the bridge asks fixes for: a stop that
    lies flat off the table lands, and is offered as `StopAt`, only with `up`.
  - A refused fold that stands carries the fold's own fixes, so its opposite
    direction turns the flap to 2ρ − target, not to the target.
  - `crease_not_found` is already a bridge code with the same meaning, so the
    web list holds it once; `stop_at` joins the TypeScript fix union.
  - Unfold to step's 3D gate refusal reaches the wire as its own refusal, not
    as `return_invalid_state` (`reversal.rs:67`, `wire.rs:961-967`).
- **Wire:** `Valley(PlainOp)` and `Mountain(PlainOp)` with
  `PlainOp { #[serde(flatten)] along: AlongLine, angle, on }`, not on
  `AlongLine` (shared by Precrease, reverse folds and sinks, `wire.rs:73-80,
  219-242`). serde skips unknown keys, so a stale `.wasm` would fold an angled
  step flat without a word: the bridge checks op keys explicitly
  (`invalid_input`).
- **Summary:** a `spatial` flag (omitted when flat, as `crease_marks` is,
  `wire.rs:917`) and open-crease counts.
- **fs1** for 3D states: `s:` and `m:` unchanged; `c:` unchanged at 0 or 180
  and `c:a;b:V@<units>` for an open crease; `o:` per coplanar pair with the
  existing FOLD-sign definition; `v:` the 3×3 linear part of home camera ∘
  M_ref. Flat states never reach this code, so every flat fs1, saved `expect`,
  card cache and Diagram link stays valid.
- `FOLD_ENGINE_VERSION` stays 8: no existing input lands differently.
- **As built (#676):**
  - The engine's scene is `FoldStateScene = FoldScene | FoldPlacedScene`,
    tagged by `spatial`; `FoldScene` keeps meaning the flat scene, and its
    flat consumers fail closed on a 3D one.
  - `opposite_direction` and `stop_at` carry an optional `to: {kind, angle}`
    for a fold that stands: the op the fix stores (its other direction at
    2ρ − target, its stop at ρ ± turn). A line fold stores `stop_at.turn` as
    its angle. Neither has a button until the fold angle control (D7,
    Phase 3): today's other-way verb keeps the angle, which for a fold that
    stands would store the wrong one.
  - The key check covers every op kind's top-level keys; nested values
    (`line`, `seed`, `landing`, `extent`) are still read by serde unchecked.
  - Along a crease, an angle makes a fold that stands, 180° included: it
    turns the flap at `on` and reads `landing` (outer or tucked, as the
    order chooser offered), not the stored `moving`, `seed`, `closure` or
    `placement`. **Amended by D19 (2026-12-01):** it reads `moving` and
    `seed` as a line fold does (`crease_motion`, `crease_fold_moving`), so a
    `moving` off the flap at `on` names the other side rather than being
    the caller's mistake, and the bridge's `standing::check_moving` is gone.
    `closure` and `placement` are still not read. "No angle, or 180, takes today's path" holds for line folds.
    Checking that a stored `moving` agrees with `on` needs the flap
    `crease_fold_on` computes in `spatial/fold/` (checklist).
  - Until the plane view (Phase 2), a 3D parent also refuses tucks
    (`landing: against`, and a partial-turn tuck), axiom lines, Unfold and
    Refold as `placed_parent`, and a model line or `side` as
    `invalid_input`. Unfold and Refold are flat ops along a crease; a fold
    that stands set to 0° or 180° should do their work on a 3D state, which
    no test shows yet. Analyse, action, depth choices, cross-section and
    axiom candidates refuse a 3D parent until `spatial/fold/` answers them.
  - Repeat's preparation refuses a 3D scene (`repeat_placed`) until the
    client greys it out. A fold short of flat on a flat parent has one order
    (`OrderSelection::unique(None)`); on a 3D parent the chooser refuses as
    `placed_parent` until its port.
  - The engine's `ReturnRefusal::code()` still says `return_invalid_state`
    for the 3D refusal; the wire maps it to its own code (`wire.rs:1171`).
- **As built (wave 4):**
  - **The reach** (#679): `reach(state, op)` answers each way's extent,
    limit and stop (detent, code, faces) in units, or that way's refusal.
    Along a crease it is always a fold that stands and needs `on`; its
    `valley` way turns the crease's signed angle up and `mountain` down, so
    opening a valley from 90° to 45° is the `mountain` way: the slider reads
    each value's `to` (the angle its op stores) and `standing`, never the
    way's name. A crease folded flat swings at most a whole turn less one
    unit, so at ρ = 180° the other way's limit stores 179.9999999, which
    Edit's flat snap lands flat. Paper met at the hinges' own limit is no
    stop (limit = extent, stop null), so the reach cannot yet name it for
    the hairline (checklist). An axiom fold's carried points are checked
    when it lands, not by the reach.
  - **A fold that stands** checks its stored `moving`: it must lie inside a
    face of the flap at `on` (`invalid_input` otherwise), stricter than "on
    the moving side". Set to 0° or 180° on a 3D state it lands what Unfold
    or Refold lands on flat paper followed by the same raise, for one flap
    hinged on the crease; an Unfold seed naming several flaps needs one fold
    that stands per flap. Stored Unfold and Refold ops still refuse a 3D
    parent, so on 3D states the tools store folds that stand (Phase 3).
  - **Precrease on a 3D parent** (#680) runs on the plane its `on` names. A
    whole precrease is refused wherever its full-turn fold would be, the
    motion check included, as the flat precrease's fold-then-unfold rule
    has it; a partial one (`extent`) runs no motion check, as on flat paper.
    `plane_landmarks` answers all of a plane's landmarks, covered only by
    that plane's own paper, seen from a named side: what other planes hide
    depends on the camera, so Phase 2's picks drop those. Divide line needs
    only that query (its mark is an annotation). The Precrease tool's
    preview queries answer on a 3D parent (#705): `analyse` and `action` see
    from the reference face's front (`plane_action` takes the side), and the
    cross-section and axiom candidates, which take no op, are
    `plane_cross_section` and `plane_axiom_candidates`. Their TypeScript calls
    (`createFoldEnginePlaneCalls`) are not wired into the worker yet.
  - **Chosen layers stay flat-only** (main's #701, merged into this branch
    2026-11-30). Its rule (`fold/chosen.rs`: the chosen faces closed under
    "joined on the line", landed by splitting them in place) has no 3D form:
    on a raised plane the joins at a vertex on the line run through paper in
    other planes, which the rule never reads. So a precrease with
    `layers: 'chosen'` on a 3D parent is refused `placed_parent` in every
    call that reads it (`spatial/queries.rs`'s `Asked`), and so are its layer
    groups; the Precrease tool never stores it there: on a 3D state its rows,
    chips and depth pick flaps, carried as before #701, and its Layers
    section says why (`precreaseLayers.ts`'s `picksLayers`).

### Document and compatibility

- `FoldPlainOp` (`fold/document/foldSequenceDocument.ts:226`) gains, on valley
  and mountain only, in their own key sets (`fold/document/foldSequenceFile.ts:360-361`):
  - `angle?: number`, the turn of the moving paper (D3), in the 1e-7°
    normalisation of `lib/foldAngle.ts`, one canonical spelling per value.
    With the crease line input it is the angle a fold that stands is set to
    (below);
  - `on?: SheetPoint`, a point inside the reference face. With `on`, `kind` is
    the front-relative letter on that face, so the op means the same on any
    parent. Every op with an angle or a 3D parent carries it, a fold off a
    flat parent included (D4, owner, 2026-11-27: "Every 3D step"). Without it,
    today's "as seen in the view" meaning, valid on flat parents only;
  - `up?: 'front' | 'back'`, only on an op whose result is flat and off the
    table: which side of the face at `on` faces the viewer once the frame is
    re-based, so with the step's view turned over that side faces −z. It is
    the side that faced the camera when the step was made (D5). Replay has no
    camera, so the step records it. Without it the engine would need a fixed
    rule, such as the moving paper ending on top, which shows a Mountain
    fold's result from the far side.
  - The reader locks an op with `angle` or `up` but no `on`, the way it locks a
    pleat's `secondRoot` without an axiom (#666), since every op with an angle
    carries `on` (D4).
- A `cp-jump` that lands a 3D state carries `spatial: true` (Import CP of a
  pattern with fold angles, "Downstream"), in its own key set: written last,
  only when set; any other value, or `spatial` with `turnDeg`, locks the
  step. A build without it locks the step and its subtree rather than fold
  it flat. A flat import's op and `cpJson` are unchanged, so its fh1 and fs1
  are too, and `FOLD_ENGINE_VERSION` stays: no stored input lands
  differently (a stored `cpJson` never held an angle).
- On 3D parents lines come from anchors only (the `model` line input is
  refused), axiom roots are stored in Π's frame, and seeds must lie in Π.
  Changing a fold that stands uses the crease line input plus a target angle,
  resolved to a turn on replay. It turns the crease's face in the flap that
  was clicked; a crease that is not that flap's hinge, or whose other face the
  fold would carry along, is refused (`crease_not_hinge`, #673). Since D19 it
  turns the side and the layers its `moving` and seed name; one stored before
  names the flap clicked by both, and lands the same. `FOLD_ENGINE_VERSION`
  stays 8: no input stored outside this feature lands differently, and the
  external corpus and the owner's QA files replay with no step changed.
- Absent fields mean today's op, written byte for byte, so flat steps keep
  their fh1 and fs1. fh1 picks up new fields through `writeFoldOp` with no
  digest change.
- **No version bumps.** `formatVersion` stays 2 and the project reader version
  stays 11. An older build locks the angled step and its subtree, writes them
  back verbatim and shows "A step made with a newer Ori Studio": the
  established path for new optional op fields. Cost: in an older build every
  step after the first 3D one is locked, flat ones included.
- Repeat spreads the whole op when it mirrors (`fold/repeat/repeatOperation.ts`).
  A 3D op mirrors simply: `on` maps through the sheet reflection, and the
  letter, `angle` and `up` stay, since a mirror of the sheet keeps each
  crease's letter on the paper (`fold/repeat/repeatGeometry.ts:37-43`). Its
  checks are flat, though: the symmetry test and the check of each mirrored
  result (`repeatGeometry.ts:198-239`, `repeatVerification.ts`). So in the
  first release Repeat runs only from a flat state, over a range whose states
  are all flat; a range that passes through a 3D state is refused with a
  reason that says so. Repeat on 3D states is "Later" (D6).

### Downstream

- **Diagram.** A 3D fold made from a flat state is pictured on its flat parent
  with its line and arrow, as today; only its words change. Every step whose
  *shown* state is 3D needs a 3D picture. Diagram already pictures 3D for
  crease-pattern sources: the `folded-3d` render with camera, side and spread
  (`diagram/document/diagramFile.ts:883`, `diagram/capture/captureFolded.ts`,
  the Pose view). Fold-step sources take only `crease-pattern` and
  `folded-flat` today (`FOLD_RENDER_MODES`, `diagramFile.ts:857`), so a
  `folded-3d` fold step reads as a newer build's. Phase 4 lets fold-step
  sources take `folded-3d` through that same path rather than a new one,
  captured through
  `capture3dPicture` from the `spatial` payload, with Pose through
  `DiagramPose3dView`. Until then `readFoldStepCapture`
  (`diagram/fold/foldStepCapture.ts`) returns `{status: 'unknown', why:
  'placed'}` and the pull's toast says which steps were left out; never a flat
  picture. As built (#676) it answers `placed` when either side is 3D: the
  "before" of a 3D fold made from a flat state too (its words need the
  child's frame, and partial-fold sentences come in Phase 3), and the "after"
  of a flat step folded from a 3D state. The pull still counts 3D steps among
  its generic failures; only the single-step notice names the reason.
  - As built (Phase 4): fold-step sources take `folded-3d`
    (`FOLD_RENDER_MODES`); a 3D state is pictured at its default view (the
    card's, `foldStateDiagramCamera`) through `capture3dPicture` from the
    spatial payload, its spread the same share of the spatial control as the
    flat spread; a 3D fold made from flat paper keeps its flat picture with
    its line and arrow. `readFoldStepCapture` still answers `placed` only for
    a run drawn as one that passes through a 3D state, and a pull's toast
    names those steps. Pose turns a 3D fold step (`useFoldStep3dPose`,
    `DiagramPose3dView`), an orbit one undo step. The words get `spatial` and
    `placedParent`. A 3D crease-pattern source sent from Fold is captured
    with Fold's order (an Edit figure's `given_order` for exactly its
    creases), else Edit's search. An older build reads a fold step stored as
    `folded-3d` as a newer build's step: carried whole, locked, shown with its
    stored picture. 3D pictures carry no fold line or arrow yet.
- **FOLD export.** Today's step frames claim `2D` and `nonSelfIntersecting`
  (`oristudio-fold/src/fold_file.rs:92-101`). Phase 4 writes 3D step frames in
  `folding3d/interchange.rs`'s conventions: `3D`, `[x,y,z]`, signed
  `edges_foldAngle`, `faceOrders` for coplanar pairs only, a 3×4 matrix key,
  marker schema 2, never `nonSelfIntersecting`. Until then export is disabled
  with a hint on a path holding a 3D state (`fold/foldActions.ts`).
  - As built (Phase 4): `spatial_step_frame` (`fold_file.rs`) writes a 3D
    state's frame: `["3D", "manifold", "orientable", "convexFaces"]`, never
    `nonSelfIntersecting`; `[x, y, z]` vertices; signed `edges_foldAngle`
    (borders 0, as flat frames have them, where `interchange.rs` writes
    null); coplanar-only `faceOrders` from the state's own order; one 3×4
    matrix per face under a new key `oristudio:faces_matrix3d` (the 2D
    `oristudio:faces_matrix` holds 6 numbers, so a new key); the
    `oristudio:fold-step` marker at schema 2. A turned-over 3D state is
    turned, not mirrored. A path ending on a 3D state has Send to Edit's root
    (open creases at their angles). Flat frames are byte for byte; Export
    FOLD works on 3D paths (the hint is gone).
- **Send to Edit.** The crease pattern Fold's gate admitted: open creases go
  as Red1/Blue2 `with_fold_magnitude` (`oristudio-cp/src/geometry/line_segment.rs:378`,
  beside `kernel_segment`, `oristudio-fold/src/kernel.rs:167-177`), through
  their own entry point so Adjust order keeps the flat conversion. 180° normalises to classic, so flat
  sends stay byte-identical. Edit then opens the send in its own 3D figure.
  Cost: a pattern with creases short of flat folds through Edit's 3D folder
  rather than its flat one (`cp-workspace/folded/foldRoute.ts`), Edit blocks
  exporting it to `.cp`, `.ori`, `.orh`, `.dxf` and `.obj`
  (`lib/supersetFeatures.ts:141, 209-216`). Edit takes Fold's layer order with
  the send, through the `render_model` seam, rather than searching (D11, as
  amended after Phase 0): Edit's own search gave up on 6 of 4,089 sampled
  states (after 16–25 s, once 286 s), and where it found an order, Fold's gate
  and the thick-layer oracle refused it on 658 of 4,083, every one paper
  through paper at a 0° crease. Edit needs a way to take a given order for its
  3D figure; that is part of this work. Import CP first read angles by
  colour, so a 3D state did not come back as 3D; since 2026-11-30 it does
  (Import CP of a pattern with fold angles, below).
  - As built (wave 2 of Phase 3): Fold's engine sends a 3D state through
    `spatial_cp_to_model` (open creases as Red1/Blue2 with their angles;
    precreases still as unassigned creases, which Edit turns into aux lines
    and joins its faces across) and `spatial_send_order` (Fold's order as
    FOLD faceOrders, each face named by an interior point). Edit's figure
    takes it through new Ori Studio code beside the port
    (`folding3d/given.rs`, `Fold3dSession::with_given_order`, the
    `folded_figure_fold_3d_with_order` entry point): no search, and the
    snapshot keeps the order so a reopened figure folds with it again (and
    Import CP of the pattern carries it back, below), up to
    1 MiB (past it the creases arrive and the figure is refused as too large
    to save). A send is two undo entries. Where paper only touches, Edit's
    own `cell_index` could leave a cell with no layer order though Fold sent
    the pair (none of 17,038 campaign states did); since Phase 4 the figure
    of a send uses Fold's cell stacks instead. A second send
    lands under the first figure's window, as every Import (add) does.
- **Import CP of a pattern with fold angles** (owner, 2026-11-30, asked
  whether a 3D pattern from Edit imports into Fold: "Yes, add it", in the
  first release). As built:
  - **Reading.** Only the FOLD reader gives a crease its angle (Edit's
    `fold_magnitude`; `.cp`, `.ori` and `.orh` carry none): a mountain or
    valley short of 180° is `ImportKind::Folded { letter, magnitude }`. At 0°
    it is a precrease remembering its letter; at a magnitude Edit's flat snap
    reads as 180° it is a full fold; at 180° or with no angle it is read by
    colour as always. The angle is part of an arranged edge's kind, so one
    stretch at two angles is refused as two creases. A pattern with any
    crease strictly between that its arrangement keeps lands as a 3D state
    (`import::Imported`); an unassigned crease with no letter is then a
    precrease, as Edit's 3D fold reads it. That is decided once, by the
    arranged edges (`import::arranged`), and a replay asks the same: an open
    crease the arrangement drops (along the border, or shorter than the
    tolerance) folds nothing, and the pattern imports flat exactly as
    without it, its stored jump flat too. Sources: a `.fold` file, and the
    Edit pattern linked from Import CP's From Edit (its FOLD export); Edit's
    folded figure stays flat only.
  - **A change for flat patterns:** a FOLD file whose M or V edge says
    `edges_foldAngle` 0 imports that crease as a precrease remembering its
    letter, so nothing folds there; before angles were read it folded by its
    colour. Edit's own FOLD reader keeps 0 as a magnitude on M and V and its
    3D fold leaves such a crease unfolded, so Fold now reads it as Edit
    does. Stored steps are unaffected: a stored `cpJson` never held an angle
    before this, so none replays differently.
  - **The state** is the 3D constructor's: the import's own sheet, faces,
    root and anchor (after a 3D state, the D5 re-base), the angles as
    `open`, Edit's admission (validity 1–4), then an order through validity
    5–8b. A gate refusal is `import_not_foldable_3d` with the gate's code.
  - **The order**, first that works: one the source carries — Edit's 3D
    figures' given orders, which the app sends with a linked pattern, and a
    FOLD file's root `faceOrders` over its `faces_vertices`, each sign read
    against g's normal by its ring's winding in the file (counter-clockwise
    faces the front, as Edit's 3D placement winds faces) — read by
    witnesses placed as the kernel's reader places the text; the empty one
    when no paper stacks; Edit's own search (`Admitted::edit_search`: its
    enumerator, each order held to Fold's gate, up to 64, a 10 s deadline
    through Edit's cooperative cancel, in the engine's worker). Otherwise
    `import_3d_no_order`, `why` `gave_up`, `none` or `refused`. One order, so
    ‹ 1 of 1 › and no chooser; when Edit's search had others, a toast says
    the first was taken.
  - **The step** is a `cp-jump` with `spatial: true`; its `cpJson` keeps
    `edges_foldAngle` (a flat import's text drops them as before) and its
    `orderJson` holds the sides, faces by centroid, which replay reads back
    with no search. Send to Edit of a 3D step and Import CP of that Edit
    pattern after the step land the step's own `fs1`; into an empty
    sequence the root is the face under the sheet's centre, so every key
    but `v:` matches.
- **Title block.** Unchanged: it draws M/V solid.
- **Analytics** (`analytics/trackFold.ts`, `events.ts`). `fold step added`
  gains `fold_angle: 'flat' | 'open' | 'deg45' | 'deg90' | 'deg135' | 'other'`,
  `fold_angle_input: 'slider' | 'typed'` (which part of the control set it,
  D7) and `fold_plane: 'table' | 'raised'`, on 3D steps only, never the number
  (Rotate's `amount` precedent). `fold 3d view shown` fires from the 3D view
  component (a tested hook); `fold view orbited` once per drag, after Edit's
  `folded figure orbited`. New refusal codes reuse `fold refused`.

### Later (after this plan)

- Compound tools and Adjust order on a 3D state, on paper lying in one plane
  ("raise to 90°, then squash"). Owner, 2026-11-27: "we will eventually
  support all of them on coplanar faces even in 3d mode".
- Repeat on 3D states and over ranges that pass through them (owner,
  2026-11-27: "Repeat later"): its symmetry test and its check of each
  mirrored result in 3D placements and per-plane orders. Mirroring a 3D op is
  already simple (see Document and compatibility). The everyday case is
  "raise the other wing to 90°". Planned and built in `fold-3d-repeat.md`.
- Pushing paper that stands on the fold line along with the fold ("close the
  book" with pages standing): a motion of several groups.
- Tucking paper between the layers of another plane, with an order choice.
- A drag handle on a raised flap's grip; rebuilding a childless step in place
  (`FoldToolRebuild`).
- Adjust spread's drag on 3D states, behind a modifier, since a plain drag
  orbits there (layer spread itself is in the first release, D17).
- Folds that move several creases at once: a box corner whose gusset folds
  as the wall rises, opening a squash part way. Edit's three-angle solver
  (`oristudio-cp/src/solve_fold_angles.rs`) closes one vertex; a whole
  mechanism belongs with `solved-fold-steps.md`.
- Curved paper: `solved-fold-steps.md`.

### Branch and pull requests

Owner, 2026-11-28: "ideally we can do all of this inside a feature branch so
that you can handle merging, and then i do the final QA pass and we merge one
large PR into main". This overrides AGENTS.md's default of pull requests
against `main` for this feature.

- **One feature branch,** `claude/fold-3d-folds`, cut from `main`, with this
  plan as its first commit.
- **Every step is its own PR into that branch:** D13's view cube move first,
  then the 3D paper core's moves in the research's order, then each phase in
  the PR-sized pieces "The 3D paper core" and the checklist name. Each opens as
  a draft, and I merge it once its CI is green and its own checks pass. CI
  runs on pull requests into any branch (`.github/workflows/ci.yml` has no
  branch filter), so every PR gets the full `web-client` and `native-oracle`
  jobs.
- **One review and one fix per PR** (owner, 2026-11-29: "can we only do one
  round of reviewing and fixing going forward? This is eating up an
  inordinate amount of tokens"). After the fix I read it against the review's
  findings and merge on green CI; PRs that land together are first tested
  merged, locally. What the fix leaves open goes on this checklist, not into
  another round.
- **Branches, not PRs, and merge on local green** (owner, 2026-11-30, asked
  whether waiting for CI was needed: "That sounds good. We can always fix
  the failures on the final PR"). Agents push branches and open no PR (each
  PR push ran CI, about 20 runs a wave); I combine a wave's branches, run
  the checks locally, check the browser, open one integration PR into this
  branch and merge it without waiting for its CI (27–32 min). CI still runs;
  a Linux-only or oracle failure is fixed in a later commit, at the latest
  on the final PR to `main`. `ci.yml` runs on pull requests and on pushes to
  `main` only.
- **No previews until the end:** `deploy-pr-preview.yml` builds only pull
  requests into `main`, so browser checks on the way run locally (the dev
  server and the Browser pane), and the final PR's preview is what the owner
  QAs.
- **The branch takes `main` by merging it in,** never by rebasing or
  force-pushing a branch other PRs build on. Merge `main` in whenever a step
  needs it, and before the final PR.
- **Spikes stay off the branch:** Phase 0's engine spike lives on a throwaway
  branch cut from the feature branch, and is never merged (spike code is
  reference only).
- **The end:** the owner does the final QA pass on the final PR's preview, then
  one PR merges `claude/fold-3d-folds` into `main`.

### Phases

Each phase lands as PRs into the feature branch (above), not into `main`.

- **Phase 0 — spike and pre-work.**
  - Engine spike in Rust on a throwaway branch: a cfg-gated module plus ignored
    tests, copying the closure code rather than refactoring it (spike code is
    reference only). Exit criteria:
    1. Every random-campaign fold through the 3D path at θ = 180 gives the
       flat kernel's `parts`, bit for bit.
    2. Raise to 15°, 90°, 165° or a random angle, then finish to 180 → the fs1
       of folding flat directly; raise and return → the precrease's parts.
    3. Named cases give the right verdict:
       - a flap raised to 90°;
       - an edge folded along the top of a standing flap, from inside and
         from outside;
       - the corner of a standing flap folded;
       - a line across a standing flap joined along its whole edge (held,
         naming the hinge: the first mockup's mistake);
       - a carried flap at 90° and at 180° (which must refuse: it pierces the
         paper that stays);
       - a flap raised on a raised flap;
       - two edges folded in from facing walls, meeting in one plane
         (arrival, plane merging);
       - a standing flap with its edge folded in, folded down until that edge
         touches the base (contact at 135° in the mockup's sheet);
       - a flap folded over towards a flap standing on the same hinge (stops
         at the standing flap's angle, D2);
       - Edit's 1×4 strip at (−90, +180, +90) and its M/V variants: Edit's
         solver finds an order for 6 of 8 ((−90, −180, −90) and (+90, +180,
         +90) have none), and Fold's fold sequence reaches 4 of 8;
       - a carried flap that sweeps through a standing wall while the end
         state looks clean (only motion checking sees it).
    4. Every state the spike makes passes Edit's gate, Edit places every face
       within 1e-9 of the spike's predicted hinge update, and `interleavings`
       accepts Fold's order. A thick-layer realisation agrees: the one oracle
       that is not Edit.
    5. Exact motion checking against 3,600-pose sampling on random motions,
       disagreeing only at tangencies, timed from 50 to 4,096 faces; the
       timings go to the owner (D1′).
  - Move `SimulatorViewCube`'s CSS block into a module with a placement prop
    (a shared block, so its own PR; D13).
  - Lift the non-goal in `fold-workspace.md`.
- **Phase 1 — engine and file, no UI.** The `Layers` seam refactor with the
  flat digests unchanged, then `SpatialState` on Edit's gate, the 3D fold,
  drag-along, landing, validity, motion, payload, summary, fs1, wire and the
  document fields.
  Tests: the campaign digests; the equivalence property as a test; a random
  3D campaign whose states are rebuilt from scratch through the full gate
  (Edit's included), with the thick-layer oracle and its own ignored digest;
  `validate()` and the chirality pins.
- **Phase 2 — the 3D pane.** The shared 3D paper core (D8: moved, then given
  a projection option, per-face fills and its queries), the 3D layer, orbit mode,
  camera tween, view cube, Top view and Reset view, back to 2D, picks on the
  3D model (placed `FoldPaneSpreadMap`, per-camera visible landmarks,
  plane-scoped snapping), the WebKitGTK fallback, frame-rate measurement near
  the face cap.
- **Phase 3 — making 3D folds.** Fold angle row, posed preview with the valid
  range, changing folds that stand, picks fixed to a plane and read from the
  side seen, tool gating in the rail and `selectTool`, refusals and fixes,
  CP-pane angle look, strip cards, sentences and words, Send to Edit with
  magnitudes, analytics.
- **Phase 4 — Diagram and FOLD in 3D.** `folded-3d` fold-step pictures, Pose
  orbit, 3D FOLD frames.

Release line: after Phase 4 (D10, decided: "the first release should wait until
we can import 3d steps properly into the diagram workspace"). 3D steps are
mostly a model's last steps, which are exactly a diagram's last steps and its
Finished picture.

Size: the seam refactor, landing and exact motion checking are each large; the
state model, plane view, drag-along, face-face test, payload and bridge are
each medium. The placement, closure check, plane partition and chord check are
Edit's, so there is less new code than the earlier draft's own walk and
planes. It is still the largest piece of engine work since the Fold kernel
itself, and Phase 0 is there to find out early whether it holds.

### Decisions

Every decision is made. D12 is settled by D0 (my call, which the owner can
overrule). "Size" was how much the answer changed the plan.

| # | Question | Recommendation | Size |
|---|---|---|---|
| D0 | What counts as a valid 3D state? | **Decided (owner, 2026-11-26): "It must produce a valid crease pattern that folds in the edit workspace."** Edit's 3D gate is the test, run on every state. | — |
| D1 | What may follow a 3D state? | **Decided (owner, 2026-11-26): "Need full 3D folding."** Valley and Mountain on any plane, carried paper, coplanar contact. | — |
| D1′ | Must a fold's motion be collision-free, or is a clean end state enough (as for compound folds)? | **Decided (owner, 2026-11-26): check the motion,** "when feasible from a performance perspective, as the idea of the fold space is to basically have a digital version of the paper that folds like paper would." Exact checking, never sampling; Phase 0's timings go to him. | — |
| D2 | Paper standing on the fold line inside the sweep: stop the fold at contact, or push it along? | **Decided (owner, 2026-11-27): "Stop at contact."** The fold stops where it meets the standing paper ("until it touches"), and that paper is folded first. Pushing it along is "Later". | — |
| D3 | What does the file store for a line fold: the turn of the moving paper, or the angle the new crease ends at? | **Decided (owner, 2026-11-27): "Store the turn."** The same for every layer, so a line through both fresh paper and bends needs no refusal. Today's flat fold is this turn at 180°: one fold folds fresh paper and opens a bend on the line (`oristudio-fold/src/fold/apply.rs:163-172`). A fold that stands is changed by a target angle, resolved to a turn on replay. The angle control still shows the crease's angle. Fixed in files once shipped. | — |
| D4 | Store every 3D op with a reference face and a front-relative letter? | **Decided (owner, 2026-11-27): "Every 3D step."** Every op with an angle or a 3D parent stores a point in its reference face and the letter read from that face's front, the side the crease pattern is read from, so it means the same on any parent. A standing flap is edge on in the step's view, so "as seen in the view" has no answer for it, and the camera can't be the answer, since orbiting never changes a step. Flat ops keep today's bytes. | — |
| D5 | When a 3D model lies flat again, does the paper that stayed still keep its place, or is the root face pinned for good? | **Decided (owner, 2026-11-27): "Keep what stayed."** The paper that stayed still keeps its place (today's convention: the flat engine keeps a root that stays, `oristudio-fold/src/fold/apply.rs:125-134`), and the plane it lies in becomes the table. Its top is the side that faced the camera when the fold was made; replay has no camera, so the step records it (`up`). The camera follows the re-base so nothing jumps, then eases to the top view. Example: fold the rest of the model up flat against a flap standing at 90°; the flat model stands where the flap stood and becomes the new table. | — |
| D6 | First-release scope on 3D parents beyond Valley/Mountain | **Decided (owner, 2026-11-27), across two answers:** the compound tools and Adjust order are greyed out on 3D states ("Im okay with graying out the others to descope"), and come later on paper lying in one plane ("we will eventually support all of them on coplanar faces even in 3d mode"); Unfold to step and Import CP work on 3D states; Repeat is greyed out there ("Repeat later"). Precrease (storing `on`, D4), Divide line, tucks at flat landings, Turn over and Rotate keep working: that was the recommended set he answered, and he questioned only the greyed-out tools. Sizes: Import CP small (`oristudio-fold/src/import/mod.rs:163-206`, re-based as D5 says); Unfold to step back to a flat step small, back to a 3D step medium (`oristudio-fold/src/reversal.rs:79-260`). Repeat later: its symmetry test and its check of each mirrored result are flat (`fold/repeat/repeatGeometry.ts:198-239`, `repeatVerification.ts`). | — |
| D7 | What control sets the angle? | **Decided (owner, 2026-11-28), revised:** "lets start with the slider, i don't want to clutter up the UI. But there needs to be an input, so idk maybe some way to expand and enter an exact fold value?" One Fold angle slider with detents (0, 45, 90, 135, 180 and where paper touches); its readout opens a field for an exact angle (my design for "some way to expand", shown in the mockup). His first answer (2026-11-27) was "Presets and a field"; it cost two more rows in every Valley and Mountain window. | — |
| D8 | What draws the 3D pane? | **Decided (owner, 2026-11-28), by his answers:** "It feels like there is enough similarity between the functionality (panning, rendering, lighting, etc) that it makes sense to share. what about the pose view in diagram? … I want a clean architecture", then, after the research, "D14-17 all look good", which assume the shared core. One shared 3D paper core in `apps/web/src/paper3d/`, extracted from the GPU stack Edit's folded figure, Pose, the Diagram's 3D capture and Edit's export already share; Fold composes it with its own pane shell ("The 3D paper core"). The earlier "Edit's stack has no picks" was wrong: `pickSpatialMesh` exists, tested, with no production caller yet (`folded3dSpatialScene.ts:127`). | — |
| D9 | Starting camera and gestures | **Decided (owner, 2026-11-28): "As planned."** The first time a sequence goes 3D the camera tweens to a 35–40° tilt about the newest raised hinge, then keeps the user's orbit and never re-aims by itself. A plain drag orbits on 3D steps and pans on flat ones; ⌘-drag and middle-drag pan on both; a click inside 4 px picks; touch: one finger orbits, two pan and pinch, a tap picks. **Amended by the owner's QA (2026-11-30):** the default view is the mockup's turntable view, not the hinge tilt ("show a view from angle looking down so the not-moving face still looks like its on the "table" … please do what it has"), and the drag is a turntable orbit with no roll ("make sure that rotating feels good as well, like the "up" direction should be handled properly"). The rest stands. **Superseded (owner, 2026-12-03), then walked back (owner, 2026-12-08):** he had the held face stand upright and facing you, then took it back ("keep it the way it was before. the table should be the ground plane"), so the table look above stands, now with a semi-transparent floor under the model (`implementation-plans/fold-3d-hold-still.md`, section 15). | — |
| D10 | Diagram 3D in the first release? | **Decided (owner, 2026-11-28):** "diagram can already picture 3d steps, so it shouldn't be too hard, but yes, the first release should wait until we can import 3d steps properly into the diagram workspace." Release after Phase 4. Diagram's `folded-3d` render already serves crease-pattern sources (`diagramFile.ts:883`); fold-step sources gain it (`FOLD_RENDER_MODES`, `diagramFile.ts:857`), with 3D FOLD export alongside. | — |
| D11 | Send to Edit with fold angles? | **Decided (owner, 2026-11-28): "definitely send the angles".** Edit opens the same shape in its 3D figure; flat sends stay byte-identical. Edit blocks exporting such a pattern to `.cp`, `.ori`, `.orh`, `.dxf` and `.obj` until its creases are flat (`lib/supersetFeatures.ts:141, 209-216`) and solves the layer order itself. Amended after Phase 0 (my call; the owner can overrule): the send also carries Fold's layer order, since Edit's own search gives up or returns paper through paper on some states ("Send to Edit"). | — |
| D12 | Thresholds for flat and coplanar | **Settled by D0 (my call, 2026-11-28; the owner can overrule):** Edit's (`Fold3dTolerances::DEFAULT`). Edit's gate judges every state, so any other threshold could let Fold call a state flat or coplanar that Edit's gate does not. A near-coplanar refusal offers the exact contact angle as a fix. | — |
| D13 | Moving the view cube's shared CSS block | **Decided (owner, 2026-11-28): "Its own PR first."** The first PR into the feature branch, before Phase 2 (AGENTS.md: a shared block moves only in its own PR). `SimulatorViewCube`'s block lives in `styles/theme.css` and other components' tests find it by class (`SimulatorPanel.test.tsx`, `SimulatorViewport.test.tsx`); the move gives it a placement prop in its own module, used by `SimulatorViewport` (the simulator panel and Pose) and by Fold's pane. | — |
| D14 | Light on 3D states | **Decided (owner, 2026-11-28): "D14-17 all look good."** Use the paper style's light, as Edit's folded figure and the Diagram's `folded-3d` do (`lib/paper/paperStyleResolve.ts:70-74`: "the flat figure's pens under the light"). Fold's flat steps keep no light (step diagrams, D7 of that plan). The earlier "shade by tilt, table keeps its flat colour" was a third lighting model that nothing implements. | — |
| D15 | Projection on 3D states | **Decided (owner, 2026-11-28): "D14-17 all look good."** Edit's perspective: the spatial path forces perspective depth (`paper3d/foldedMeshSource.ts:129`) and Edit chose it on purpose. At the top view, paper on the table is only scaled, so a zoom correction keeps it in place (inferred). Alternative: orthographic, as the plan had, a new camera option in the core. | — |
| D16 | Parity at the 2D ⇄ 3D switch | **Decided (owner, 2026-11-28): "D14-17 all look good."** Geometry and colours identical, with a crossfade during the entry tween; tests pin the vertices, not the pixels. Alternative: pixel parity, by painting resting frames with the core's CPU picture. | — |
| D17 | Layer spread on 3D states in the first release | **Decided (owner, 2026-11-28): "D14-17 all look good."** Yes: with the shared core it is a uniform on the same mesh, as Pose uses it. Adjust spread's drag still yields to the orbit. | — |
| D18 | Importing a 3D crease pattern into Fold | **Decided (owner, 2026-11-30):** asked "have we made import work? Like importing a 3d cp from edit into the fold workspace", told that Import CP read Edit's creases by colour only (this plan's side note "Import CP keeps reading angles by colour" had never been put to him), he answered "Yes, add it" to adding it to the first release. Import CP reads fold angles; a pattern short of flat lands 3D through Edit's gate, with the order the source carries (Send to Edit's), else Edit's search with a time limit, else a plain refusal; the step stores its order for replay. | — |
| D19 | On a 3D model, does a crease picked in Existing crease mode choose its moving side and layers, or always turn the flap clicked? | **Decided (owner, 2026-12-01):** asked why picking a precrease on his box gave no Swap and no Layers ("i want to make a symmetric 90 degree fold on this side, but when i select the crease, i dont have an option to swap the side that moves", "i also can't select layers"), then "in 3D mode … there's just a bunch of faces and each face can still do stuff that 2D mode can do … It just has connected components that constrain it on other faces … I want the full fix … I want this to work foundationally correctly and be robust", and to the design below, "sounds good, build it". Existing crease mode on a 3D model is a line mode like the others (see "Swap and Layers along a crease"): Swap and Layers everywhere, a precrease folded as a line, a crease folded already turning the flap clicked by default, Swap on a crease that stands picking it from its other plane. The angle stays the crease's (D3). Wave 2 of Phase 3 had made every crease a fold that stands, which was my call, not his. | — |

### Risks

- **Flat regression.** Any change to flat `Debug` output, fs1, fh1, file bytes
  or summaries is a bug. The seam refactor is where it could happen; the
  ignored campaigns must print identical digests, and the equivalence test
  pins the 3D path against the flat one at 180°.
- **Sign and winding slips.** Mirrored stacks and arrival sides look plausible;
  Edit hit exactly this (`3d-folded-state.md`, risk R20). Mitigated by the
  hinge check against Edit's placement and two chirality pins.
- **Exact motion checking.** Tangencies, degenerate roots, and cost near the
  face cap. The owner wants the motion checked wherever performance allows
  (D1′); Phase 0's timings decide with him what happens past that. Never a
  silent fallback.
- **Edit's gate on every answer.** Closure is linear in vertices; the census
  and the chord check are the unmeasured part at the face cap, and Phase 0
  times them.
- **Edit's re-trace.** If Edit traced a Fold crease pattern into different
  faces, every check would speak about the wrong faces. The face map refuses on
  any mismatch, and the 3D kernel-scene test pins it.
- **Band refusals.** Real models folded at arbitrary angles may hit the
  near-coplanar band or the ambiguity alarm. Fixes offer exact contact angles.
- **The shared core's budgets** (D8): more than 5,000 faces, 250k ordered
  pairs or 2M triangle draws are refused, and the spatial renderer draws once
  per face, unmeasured near 4,096 faces. Deep stacks may fall back to the skins
  mesh. Phase 2 measures it. One digest-sample state already has 1.49M
  stacked pairs (Scene payload, "Cost on deep stacks"), so a deep flat model
  with one flap raised is the case to measure first.
- **Cost near 4,096 faces.** Per-plane problems and O(F²) crossing tests need
  broad phases; CPU projection per orbit frame is unmeasured, with Edit's GPU
  mesh as the fallback and a main-thread path for WebKitGTK.
- **Re-basing the frame** when a 3D model flattens off the table (D5) could
  make the camera jump. The camera takes the re-base into its orbit at the
  switch, so the picture is unchanged, and a test pins that.
- **Plausible wrong pictures.** A flat consumer reading a 3D state draws
  nonsense: empty flat fields, the union type and one predicate.
- **Two meanings of drag.** A drag pans on flat steps and orbits on 3D steps;
  ⌘-drag pans on both.
- **Near-flat angles** (1°, 179°) put two planes almost together: snaps and the
  band, plus detents in the UI.
- **Older builds** lock every step from the first 3D one on.
- **i18n.** New whole sentences and partial axiom variants in 8 locales.

## Affected Areas

- `crates/oristudio-fold/src/state/` — `SpatialState`, `SpatialParts`,
  normalisation, the face map, plane views, validity.
- `crates/oristudio-fold/src/fold/` — the `Layers` seam (closure, line, seed),
  the 3D fold, drag-along and held paper, landing, motion, refusal codes.
- `crates/oristudio-fold/src/` `score.rs`, `section.rs`, `partial.rs`,
  `landmarks.rs`, `scene.rs`, `summary.rs`, `kernel.rs`, `fold_file.rs`.
- `crates/oristudio-layer-order/` — used per plane; no change expected.
- `crates/oristudio-cp/src/folding3d/` — called by Fold: admission, placement,
  planes, census, `interleavings`, `render_model`. One seam: `render_model`
  with an order Fold supplies.
- `crates/oristudio-fold-wasm/src/` — `Held` as an enum, routing, wire
  (`PlainOp`, key check), `canonical.rs` (fs1), Send to Edit entry point.
- `apps/web/src/fold/document/` — `angle` and `on`, reader, writer, digests.
- `apps/web/src/fold/engine/foldEngineWire.ts` — scene union, summary, wire.
- `apps/web/src/fold/session/`, `fold/canvas/useFoldStateView.ts` — the 3D
  predicate and the pending-node hint.
- `apps/web/src/fold/tools/`, `components/fold/FoldToolWindow.tsx` — Fold
  angle row, valid range, plane-fixed picks, fold-that-stands mode, gating,
  `selectTool`.
- `apps/web/src/fold/canvas/` — the 3D layer and camera adapter (D8), orbit
  store, placed `FoldPaneSpreadMap`, 3D snapping, overlays, CP-pane angle strokes.
- `apps/web/src/cp-workspace/surface/cpSurfaceInput.ts` — opt-in orbit mode.
- `apps/web/src/simulator/`, `cp-workspace/folded/` — the 3D paper core's
  current home, moved to `paper3d/` (D8); `useOrbitCamera` extracted from
  `SimulatorViewport`.
- `apps/web/src/paper3d/orbit/viewCube/` — placement prop, CSS module.
- `apps/web/src/components/fold/canvas/` — 3D pane mounting, view cube, ⋯ menu.
- `apps/web/src/paper3d/` (new, if D8 is accepted) — the 3D paper core moved
  from `cp-workspace/folded/` and `simulator/`; its callers in Edit, Pose and
  the Diagram's capture follow the move.
- `apps/web/src/components/ui/fieldRows/SliderRow.tsx` and its module — the
  editable readout prop for exact angles (D7).
- `apps/web/src/fold/sequence/`, `fold/stepSentence*.ts`, `stepWords.ts`,
  `i18n/` — cards, frames, sentences, Step pane.
- `apps/web/src/diagram/fold/`, `diagram/document/` — capture gate, then
  `folded-3d` fold-step pictures.
- `apps/web/src/keyboard/` — Top view, Reset view, Face this paper.
- `apps/web/src/analytics/` — `fold_angle`, `fold_plane`, view events.
- `implementation-plans/fold-workspace.md` — the lifted non-goal.

## Checklist

### Phase 0 — spike and pre-work
- [x] D1 answered: full 3D folding
- [x] D0 answered: every state is a crease pattern Edit's 3D fold accepts
- [x] D1′ answered: check the motion, where performance allows
- [x] D2 answered: stop at contact
- [x] D3 answered: store the turn
- [x] D4 answered: every 3D step stores its face and the paper-side letter
- [x] D5 answered: the paper that stayed still keeps its place
- [x] D6 answered: compound tools, Adjust order and Repeat greyed out on 3D
  states; Unfold to step and Import CP work there
- [x] D7 answered: a slider whose readout opens an exact field (revised from
  presets and a field, 2026-11-28)
- [x] D8 researched: one shared 3D paper core (report in "The 3D paper core")
- [x] D8 decided: the shared 3D paper core
- [x] D9 answered: camera and gestures as planned
- [x] D10 answered: the first release waits for Phase 4 (3D steps in Diagram)
- [x] D11 answered: send the angles
- [x] D14 to D17 answered: light, perspective, crossfade, spread on 3D states
- [x] D12 settled by D0: Edit's tolerances
- [x] D13 answered: the view cube's CSS block moves in its own PR first
- [x] Feature branch `claude/fold-3d-folds` cut from `main`, this plan its
  first commit (674306ce3)
- [x] Spike: equivalence at θ = 180 against the flat kernel, bit for bit
  (`spike/fold-3d-engine` 1cb7de18a: 8,519 landed folds, 0 mismatches)
- [x] Spike: round trips (34,020 of 34,076 raises exact; the 56 slivers are
  now accepted by validity 5)
- [x] Spike: named cases, each with the right verdict (case 11 needs the motion
  check, wired in Phase 1)
- [x] Spike: every state passes Edit's gate; the thick-layer oracle agrees
- [x] Spike: exact motion checking against sampling; timings to the owner
  (`spike/fold-3d-motion` 7c69951f9)
- [x] `SimulatorViewCube` CSS block into a module with a placement prop (own PR)
- [x] `fold-workspace.md` non-goal lifted, pointing here

### Phase 1 — engine and file
- [x] `Layers` seam; campaign digests unchanged (#667: four digests and a new
  queries digest identical)
- [x] `SpatialState`, `SpatialParts`, normalisation to flat, re-based per D5
  (#669)
- [x] Edit's admission, placement, planes and census on every 3D state; face map
  (#669)
- [x] 3D fold: drag-along, held paper, departure and angular rules (#673)
- [x] Landing: integer hinges, prediction, arrival side, tucks at flat landings
  (#673)
- [x] Validity 1–8b, the 3D state's refusal codes (#669); the fold's codes
  (#673)
- [x] Motion (per D1′): the exact check (#668)
- [x] Motion wired into the fold: named case 11, one stop rule shared with
  the angular rule, the reach each way, the detent, the turn swept the way
  its hinge ended, a campaign sample in wasm (#677; `angular.rs` deleted)
- [x] Sliding per sheet: the departure rule's sliding pairs move into the
  motion check, with walls at standing hinges and folded edges (#682)
- [x] Order chooser on 3D parents: the placement search on a flat landing's
  plane view, and the bridge's order selection taking a 3D parent (#681)
- [x] Precrease and Divide line on 3D parents, on the plane view (D6)
  (#680)
- [x] `spatial` payload in `KernelFrame`, `validate()`d; flat fields empty;
  the two chirality pins (#675)
- [x] Bridge routing, `Held` enum, wire with key check, summary, fs1; Turn
  over and Rotate on 3D states; the scene union in TypeScript (#676)
- [x] The reach each way and the detent across the wire (#679)
- [x] Document `angle`, `on` and `up`: reader, writer, locking, fh1 (#666)
- [x] Return from and to 3D states; Import CP after a 3D state, re-based (D6)
  (#672)
- [x] Equivalence test; random 3D campaign through Edit's gate and the
  thick-layer oracle (#673)
- [x] From the wave 2 reviews: a campaign draw with carried paper in a plane
  through ℓ (the random campaign never builds one); the plane's own movers
  past a half turn; a carried face straddling ℓ; #673's states through
  `payload::checked`; pin 1 with a stored root pose; #668's three loose
  edge-on tests tightened (#677)
- [x] From wave 3: a fold that stands checks its stored `moving` against the
  flap at `on`; Unfold and Refold's work on a 3D state shown through a fold
  that stands (#679, one flap per fold)
- [x] From wave 4: a layer-aware tuck on the plane view, so a precrease-split
  target layer is offered as on flat paper; placements for a crease set to
  180° on a 3D parent; the reach names paper met at the hinges' own limit
  (`WayReach` carries that stop); the cost of many sliding sheets at the
  face cap (#689)
- [x] A campaign draw that stacks paper in a plane perpendicular to ℓ: the
  strip chains (#705) reach sliding, walls and edge-on stops

### Phase 2 — the 3D pane
- [x] (D8) Core moved to `paper3d/` (#686); `useOrbitCamera` extracted, orbit
  code in `paper3d/orbit/` (#687)
- [x] Core options (principal point, per-face fills, camera per frame,
  rest-pose mesh) with CPU/GPU parity tests (#702); core queries and screen
  index (#703)
- [x] The core's visibility mask scales with display layers (#704)
- [x] The fill, ink and draw plans and the vector scene scale with display
  layers too, so a precreased model at the face cap takes the material path
  (#708; the ink's cost still follows face order across planes)
- [x] The order budget counts each pair once (26 campaign states) (#708)
- [x] A plane view's tuck completes, so hand-picked targets land where flat
  paper's do (#707)
- [x] 3D paper layer in `PaperPane`; the switch per D16 (test) (#709)
- [x] Orbit store; opt-in orbit mode in `cpSurfaceInput` (#709)
- [x] Entry tween and default view; back to 2D, following a re-base (D5),
  Unfold to step across a re-base included (a return reports none, so the
  client composes the steps' `rebase`) (#709)
- [x] View cube; Top view, Reset view, Face this paper (bar, ⋯ menu, shortcuts)
  (#709)
- [x] Turn over and Rotate tween on 3D states; Face this paper on the skins
  fallback
- [x] Picks on the 3D model: placed map, visible landmarks, plane-scoped snapping
  (#712)
- [x] A `needs_up` retry (#714)
- [x] The `needs_up` retry's side (wave 2 of Phase 3): the side of the face
  at `on` that lands on the camera's side of the staying paper's plane, read
  from which side of each plane the eye saw at the first pick
- [x] Picks on the skins fallback; the fold's arrow on 3D states (wave 2 of
  Phase 3); ~~the located line and the moving tint never draw over spread
  paper, since the pane rests while a pick is in hand~~ the 3D viewport keeps
  the spread while picking, with the line and tint on the paper as drawn
  (owner QA, 2026-11-30)
- [x] Per-face fills on the skins fallback (Phase 4)
- [x] Layer spread on 3D states through the core's spatial spread (D17) (#711)
- [x] Main-thread fallback; frame rate measured near 4,096 faces, with the
  GPU calls per frame (#708: up to 7,841) and the ink's face-order cost
  (#711: about 19 ms per frame at the cap, accepted)
- [ ] Later: cut the ink's GPU calls across planes so the face cap draws
  under 16 ms; a cheaper orbit picture on the no-GPU path
- [x] A 3D scene of a deep stack measured in wasm against the core's budgets;
  the 3D fold at the face cap measured in wasm (#688; see "The 3D paper
  core", Measured)
- [ ] Edit's `stack_of` made faster with the same output if it shows
- [x] Tucks and axiom lines on 3D parents, on the plane view; the Precrease
  tool's preview queries (analyse, action, depth choices, cross-section)
  routed on 3D parents, with their wire shapes (#705; the picks themselves
  are the "Picks on the 3D model" item)

### Phase 3 — making 3D folds
- [x] Fold angle slider in Extent's slot: detents, valid range, editable
  readout (a `SliderRow` prop); one-shot; defaults
- [x] Posed preview and held answer (#715)
- [x] Picks fixed to a plane; valley read from the side seen (#712)
- [x] A point where planes meet snaps the next pick on every plane it touches,
  the earlier points taken again on the plane picked (owner feedback,
  2026-12-03)
- [x] A refused line's last click taken again by the next click on a target,
  the picks before it kept, its refusal on show until the new answer; Esc
  still starts it over (owner decision, 2026-12-03; checked on the owner's
  file in the browser)
- [x] A refused line's retake: only snapped targets (a free end that snapped,
  no flap rule in Existing crease mode), the last pick's own target picking
  layers; one refusal on show for clicks, Enter and the lit planes; the
  replaced refusal the window's alone, let go when nothing is coming; the
  retry hint in the notice (9 locales); the retaken pick on the CP echo
  (review of the first cut, 2026-12-03; checked on the owner's file in the
  browser)
- [x] Changing a fold that stands (click in 3D or CP pane) (wave 2)
- [x] Give back the tool's letter the user chose after changing a fold that
  stands (Phase 4: after the commit, Esc or another line mode, the letter
  chosen before the pick comes back)
- [x] Tool gating in the rail and `selectTool`; refusals with fixes; Repeat
  refuses a range through a 3D state (#714; a flat-paper tool in hand when a
  3D state lands is put down with a toast; Collapse is greyed too, as the
  bridge refuses it)
- [x] Unfold and Refold on 3D states store a fold that stands per flap (wave 2)
- [x] CP-pane angle strokes; strip cards; badges, Step pane, sentences (8 locales)
  (#716)
- [x] Send to Edit with magnitudes, Edit taking Fold's order (wave 2)
- [x] Edit's figure of a send on touching paper uses Fold's cell stacks, not
  Edit's own `cell_index` (Phase 4; where the cells alone would pass the
  order's 1 MiB budget the send leaves them out); the Diagram's capture of a
  3D pattern folds with a given order (Phase 4)
- [x] Import CP of a pattern with fold angles lands as a 3D state (D18,
  owner, 2026-11-30): angles read, the 3D constructor, the carried order then
  Edit's search then a refusal, a `spatial` jump replayed with no search,
  the round trip through Edit's real wasm at the same `fs1`, `fold_state` on
  `fold cp imported`
- [ ] Later: Import CP's carried orders from a FOLD file's `foldedForm` frame (Edit's
  3D figure export writes its `faceOrders` there, over folded geometry; only
  a root frame's are read today), and Edit's folded figure as a 3D source
- [x] Analytics: `fold_angle`, `fold_plane`, `fold 3d view shown`, `fold view orbited`
  (#709, #716)

### Phase 4 — Diagram and FOLD in 3D
- [x] `folded-3d` fold-step renders; capture from the `spatial` payload; a
  pull's notice names the 3D steps it left out (Phase 4)
- [x] Pose orbit through `DiagramPose3dView` (Phase 4)
- [x] 3D FOLD step frames (Phase 4)
- [ ] Later: a fold line and arrow on the Diagram's 3D pictures
- [x] Before the final PR: the native-against-wasm campaign comparison, run
  by hand on the final tree (2026-11-30). 744 draws each way; in the 725
  where both folded the same side, every verdict matched (stops within
  1.6e-12 rad, the same detents and faces). In the other 6, an axis-aligned
  line came out oriented the other way, so the random side named the other
  side: 3 refused differently, 3 made different folds, and the 13 draws after
  them in their chains fold other states. The feature tip before `main` was
  merged gives the same lines.
- [ ] Later: the comparison's harness draws its moving side from a point, as
  the app does, so both sides fold one fold every time

### Owner QA (2026-11-30)
- [x] The Fold angle row: a narrower readout and label, a wider track
- [x] Back to 2D when what the pane shows is flat; no latch; no re-pose at
  an angle that lands flat
- [x] The mockup's default view (50° or 38° up, ±30° toward the flap; a front
  flap from behind) and the camera's frame kept one fold apart
- [x] The turntable orbit: no roll, the tilt held between straight down and
  straight up; no roll ring on Fold's cube
- [x] The spread kept in the 3D viewport while picking and previewing
- [x] The moving tint and refused ink as clipped face fills, on the GPU and
  no-GPU drawers
- [x] Picks right after committing a fold that stands
- [ ] Later: the arrow and a partial precrease's extent marks placed on
  spread layers
- [ ] Later: no re-pose of two planes into one at the touch angle
- [ ] Later: a new camera frame when a long chain of 3D folds has shrunk the
  model well inside the kept one

### Owner QA (2026-12-01)
- [x] Swap and Layers along an existing crease on a 3D model (D19): the
  engine's `crease_fold_moving` and the bridge reading `moving` and `seed`;
  the window's Moving side and Layers; a precrease folded as a line; a
  crease folded already turning the flap clicked until the side or layers
  are chosen; Swap on a crease that stands picking it from its other plane;
  flat paper's Layers at an angle honoured
- [x] Checks: the external corpus and the owner's two 3D files replayed
  before and after, 0 of 3,201 steps changed; the 3D campaigns' 744
  verdicts byte for byte the same, and every fold that stands the old path
  makes made the same by the new; his box folded symmetrically in the
  browser (Swap and Layers shown, the small side by default, 90° committed)
