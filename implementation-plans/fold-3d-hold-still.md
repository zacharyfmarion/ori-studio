# Hold still on 3D models

## Goal

Let people stand a 3D model the way they want it in Fold, both when a 3D
crease pattern is imported and at any later 3D step.

Before merging #723, the owner asked: "extend it to work for 3d models as
well - that's basically the machinery we want by "stand on face" right?" The
answer is partly.

- **Yes, for models that rest on a face.** #723's pick, Pin and words carry
  over. The model turns so the face you pick lies on the table. That is a
  rigid motion. Edit's gate re-admits it exactly, and the layer order does not
  change (investigation §5, ran).
- **No, for his penguin.** Set upright in Edit, the penguin rests on no face.
  The hull facets nearest its "down" are 51° to 64° off, and no face lies in
  any of them. Standing it on a face gets one of two results:
  - at best 10.7° off, on a face in plane 6, with the table through the
    model (14.1° on the middle face, the picture Turn over gives today);
  - 64.5° off, on the only face that has all its paper on one side
    (investigation §4, ran).

  Edit already records the up he chose: "Set folded model upright" writes it
  into the 3D figure's camera. The import should carry that direction, not a
  face.

So there are two pieces, matching his two cases ("either when imported or
just in general"):

1. **Import CP keeps Edit's upright.** It is automatic and exact, with no new
   UI (Wave 1).
2. **Hold still on 3D states.** It is a stored step: pick a face, and the
   model stands on it (Wave 2).

Evidence and every number below come from the 2026-12-02 investigation, kept
outside the repository with the probe that produced them, as the other 3D
plans' investigations are. Each claim there is marked read, ran or inferred.
A browser check agrees with its frame result: on main before #723, the
penguin imports upside down, and Turn over shows it head up, as Edit does.

## Approach

### What a 3D import holds today

- **The root is the face under the sheet's middle.** The import uses
  `root_face` (`crates/oristudio-fold/src/import/mod.rs:1299`). The root lies
  on the table, front up, with its pose `Pose::embed` of its isometry.
- **#723's held spot can replace the middle, in two cases only.**
  - The spot must come from Edit's sheet.
  - The import must land on the start sheet (`import/mod.rs:374-390`,
    `crates/oristudio-fold-wasm/src/io/wire.rs:110-121`).
  - Edit's 3D figures are never an import source
    (`apps/web/src/fold/io/foldEditFigure.ts:27-32`).
- **Nothing else of Edit's 3D view carries over.** That includes its held face
  and its upright.
- **There is no dialog and no pin.** A 3D import has one order and commits at
  once (D18; `foldImportFlow.ts:11-12, 446-447`).

On the owner's penguin, the import holds face 44, the middle, front up. The
table cuts the model: 55% of its height lies below. Edit's up lands 165.9°
from Fold's up, so the penguin is upside down and 14° off.

### How Edit's upright maps to Fold's table

1. **Edit's up.** Edit draws a 3D figure as `Pitch·Yaw·orient·p`. Its
   turntable turns about `orientᵀ·(0, 1, 0)`, the orient's second row
   (`apps/web/src/paper3d/orbit/simulatorOrbit.ts:217-250`). With no orient,
   that axis is the paper's normal. A stored figure camera also folds any roll
   into its orient (`:235-250`), so the orient always names the axis Edit's
   turntable spins the figure about, whether "Set folded model upright" set
   it or a roll did.
2. **Edit's world to its kernel.** A folded figure maps kernel `(x, y, z)` to
   world `(x, z, −y)`. So the kernel up is `(o₃, −o₅, o₄)`, where `o` is the
   row-major orient.
3. **The kernel to Fold's face frame.** Edit's kernel keeps its starting face
   where the crease pattern draws it, with y down. Fold's face frame has y up
   and z on the face's front. So the map from kernel to face is `(x, −y, z)`.
   - It was checked on the penguin: this map lands all 21 of Edit's planes on
     Fold's to 8.7e-15. The rotation alternative misses by 5e-2 (ran).
4. **The result.** In the starting face's own frame, Edit's up is
   `(o₃, o₅, o₄)`. Fold places that face by its pose, so the up lands in
   Fold's model frame whatever the root is.

Fold also needs to know which face is Edit's starting face. A figure records
`startingFaceId` and `heldAt` (`apps/web/src/engine/oristudioCpTypes.ts:1286-1301`).
The face's point is found from these:

| The figure's `heldAt` | The starting face's point |
|---|---|
| A spot | The spot itself |
| `null` (the middle) | The middle face's interior point, from `starting_face_at` (`crates/oristudio-cp-wasm/src/lib.rs:513`) |
| Absent (saved before held faces) | The interior point of face `startingFaceId`. No CP kernel call returns this yet; it is new and small. |

**The penguin, step by step (ran).**

- **Edit's figure.** It holds face 1, the old default corner triangle, with no
  `heldAt`. Its up in face 1's frame is `(0.4076, −0.9131, 0.0058)`. In Fold's
  model frame that is `(0.176, 0.168, −0.970)`.
- **Turning that up to +z.** Turn it to +z, then lift the lowest paper to
  z = 0. The result:
  - it passes the gate in 5.2 ms;
  - the order is unchanged;
  - every pose is within 6e-16 of the rigid image;
  - no plane lies on the table.
- **Hold still alone, for comparison.**

  | Pick | Edit's up ends this far from +z |
  |---|---|
  | Face 12, on plane 3, seen from outside. Plane 3 is the only plane with all the paper on one side, and holds 3.9% of the paper. | 64.5°, with all paper above the table |
  | Face 44, front down (the side seen in today's view) | 14.1° |
  | A face in plane 6, the plane whose normal is nearest Edit's up line | 10.7°, the closest any face gets |
  | #723's held spot inside face 12 | Equals standing on face 12 |

### 1. One levelling rule, shared with D5 (engine)

- **Extract D5's rotation into one helper.** D5's `re_base`
  (`crates/oristudio-fold/src/spatial/flat.rs:170-214`) brings a chosen
  direction to +z (−z under a turned-over view):
  - by the least rotation;
  - or, for paper that is level by Edit's bar, by the identity or a half turn
    about x.

  The helper is that rotation part, taken out of `re_base`, so D5 and the two
  new motions use one rule. Every D5 landing stays identical, and a
  before/after replay proves it (Validation).
- **`SpatialState::upright(on, direction)`** (Wave 1):
  1. Find the face at `on`, and take `direction` through that face's pose.
  2. Level it (the helper).
  3. Lift the lowest paper to z = 0 (under a turned-over view, the highest).
  4. Keep the root, and set `root_pose = M ∘ root_pose`.
  5. Rebuild through `SpatialState::make` (D0).

  It returns None when the rotation is the identity, so nothing is stored. It
  refuses when `on` lies in no face.
- **`SpatialState::stood(on, down)`** and **`stand_motion(on, down)`** (Wave 2):
  1. Take the face F at `on`. The side opposite `down` is brought to face the
     viewer: +z, or −z under a turned-over view (the helper).
  2. Lay F's pose exactly at z = 0, and make F the root (H3).
  3. Rebuild with `make`.

  `stand_motion` is the same motion without the gate. Hover previews call it.
  Both refuse when `on` lies in no face. `stood` also refuses with `Unchanged`
  when the rotation is the identity. Both report the motion M for the camera.

### 2. Import CP keeps Edit's upright (Wave 1, H9, H12, H13)

- **Which figure.** `foldEditUpright` picks Edit's figure the way
  `foldEditGivenOrders` ranks figures (`foldEditFigure.ts:69-97`):
  - the active 3D figure folded from the imported lines, if it is current;
  - else the newest such figure.

  It reads the figure's orient (absent means identity) and its starting face's
  point (the table above). It sends `{ on, direction }`:
  - `on` is measured as the held spot is (`apps/web/src/fold/io/foldHeldSpot.ts`).
  - `direction` is `(o₃, o₅, o₄)`.
- **When the engine applies it.** The import applies it after landing, and
  only when the import lands on the start sheet (`lands_on_the_sheet`,
  `crates/oristudio-fold-wasm/src/io/imports.rs:1063`). That is the held
  spot's rule, for the held spot's reason: after any other step, the model
  continues from that step (D5).
- **Reporting and storing.** The engine reports whether it applied the
  upright. The cp-jump stores
  `upright: { on: SheetPoint, direction: [x, y, z] }` only then. Every other
  import keeps today's bytes.
- **Replay.** Replay lands as today, then applies the stored upright. Nothing
  reads Edit's live figure.
- **When Edit's held spot and upright differ.** A spot picked on Edit's sheet
  still chooses the root (`heldAt`). The upright then turns the whole model,
  so the spot changes nothing on screen. In the normal case the two name the
  same face anyway: a figure follows its sheet's spot.

### 3. Hold still on 3D states (Wave 2, H2 to H7, H14)

- **The step.** The step is `{ kind: 'stand', on, down }`, D4's form:
  - `on` is the picked face's interior point. Like #723, it is never the raw
    click.
  - `down` is the side that goes on the table: the side you see.

  Replay needs no camera, as D5's `up` does not.
- **The tool.** It is a one-step rail tool beside Turn over and Rotate. It uses
  #723's Pin icon and the word "Hold still", with the tip "Pick the face the
  model stands on. The side you see goes down." On flat paper it is greyed,
  with the reason "Only on a 3D model." Its window holds that line and Cancel.
  There is no Apply button: a click adds the step, as the pin's click does.
- **The pick, on both panes** (H7). Fold's canvas has a folded pane and a
  crease-pattern pane (`FoldPaneId`, `apps/web/src/fold/canvas/foldPicking.ts`).
  - **Crease-pattern pane.** Pointing at a face previews, in the 3D pane, the
    model standing on it, as the dialog's pin previews. The side that goes
    down is the side of that face facing the 3D camera.
  - **3D pane.** Pointing highlights the face, using Fold's pick tint. A live
    preview there would move the face out from under the pointer.
  - **A click adds one step.** Undo removes it, and the tool puts itself
    down.
  - **A pick that changes nothing** (the face is already on the table with
    that side down) shows "Already standing on this face" and adds nothing.
- **The preview is exact.** A stand moves the whole model rigidly, so its
  picture is the current mesh drawn with the camera composed with M. If
  Fold's light turns with the camera, that is the whole picture. If the light
  is fixed to the model frame, the light also turns by M⁻¹, which is exact for
  a directional light. Which of the two the renderer does is unverified, and
  it is the first check of Wave 2. A test compares the preview's frame with
  the committed state's.
  - The owner's rule applies here: "worse performance is better than wrong".
- **The camera.** A stand is shown the way Turn over and Rotate are on 3D
  (`apps/web/src/fold/canvas/placed/foldPaneSwitch.ts:1-30`, `turnFrom`). The
  model turns from the picture on screen to the kept orbit (`foldFollowingOrbit`,
  then `foldOrbitTurnAt`, `foldPlacedViews.ts:434, 500`).
  - The engine reports it as `FoldStepLanded.stand`, separate from `rebase`
    (`apps/web/src/fold/engine/foldEngineWire.ts:510-529`).
  - It is never composed by `foldFrameMotionBetween` (`foldPlacedViews.ts:407`),
    which holds a re-base's picture still. Holding the picture would hide the
    step.
- **The words.**
  - Fold's step sentence is "Stand the model on the picked face."
    (`apps/web/src/fold/stepSentence.ts:409`).
  - The Diagram uses Fold's words, as it does for a turn
    (`apps/web/src/diagram/fold/foldDiagramSentence.ts:224`).

### 4. Downstream

- **FOLD export.** It writes the home camera composed with each pose,
  `oristudio:faces_matrix3d` included
  (`crates/oristudio-fold/src/fold_file.rs:339-403`). So it follows a stand or
  an upright with no code (C14).
- **fs1 and Diagram links.**
  - `v:` is the home camera after the pose of the face with the smallest
    witness (`crates/oristudio-fold-wasm/src/canonical.rs:42-43, 152-168`). A
    stand changes it for its own state and every later one. So Diagram links
    to later steps go out of date, which is right: their pictures changed.
  - Two faces in one plane give one fs1 (C3).
  - Only new imports carry an upright, so no existing link changes.
- **Diagram.**
  - A Fold 3D step is pictured from its state (`foldStateDiagramCamera`,
    `apps/web/src/diagram/fold/foldStep3dCamera.ts:42`), so pictures follow
    the state.
  - A stand ends a merge group like a turn
    (`apps/web/src/diagram/fold/foldStepMerge.ts:36`).
  - Pose gains nothing (H8).
- **Send to Edit.** It is unchanged: it sends the crease pattern, Fold's order
  and the bounds, with no pose (`crates/oristudio-fold-wasm/src/io/export.rs:36-60`;
  C15). Carrying the stand to Edit is Later.
- **Unfold to step.** It lands in the target's frame
  (`crates/oristudio-fold/src/reversal.rs:1-15`), so returning before a stand
  undoes it (C13).
- **Repeat.** A stand in a range is `repeat_unsupported`
  (`apps/web/src/fold/repeat/repeatOperation.ts:287-291`) (H15).
- **Older builds.** A node with an unknown op or key stays as written and is
  locked, with its subtree (`apps/web/src/fold/document/foldSequenceFile.ts:12-17`).
  So `stand` and `upright` need no file version. `FOLD_ENGINE_VERSION` stays
  8: no existing input lands differently (`crates/oristudio-fold/src/lib.rs:220-223`).
- **Analytics.** See H16. Every value is an enum.

### 5. Work in flight

- **Repeat on 3D** (`claude/fold-3d-repeat`; Wave 1 merged there as #732).
  - R11 undoes each step's `rebase` from the engine's reports
    (`implementation-plans/fold-3d-repeat.md:222-242` on that branch).
  - A stand reports `stand`, not `rebase`, and is refused inside a range, so
    R11 needs nothing now.
  - Whichever lands second adds `'stand'` to the refused ops. Wave 2 touches
    no other Repeat file.
- **3D view performance** (`claude/3d-view-perf`, decisions `fe2c7b95c`).
  - Its Wave 1 changes `sheetFaceAt` (`foldPicking.ts`) and the mesh runtime's
    camera and load pumps (`implementation-plans/3d-view-performance.md:256-300`
    on that branch).
  - Wave 2 picks through `sheetFaceAt` and `pickSpatialMesh` as that wave
    leaves them, and starts once it is in main.
  - The stand's preview is a camera change, which that wave still draws.
  - Wave 1 here touches none of its files.
- **3D Layer order dialog** (assessment only;
  `research/2026-12-02-3d-layer-order-dialog/assessment.md` in the
  `3d-layer-order-modal-c6bf87` worktree).
  - It lists "hit tests that return the face, the cell, the plane and the side
    seen" as new work.
  - Wave 2's face-and-side pick is that hit test for Fold's pane. It is
    written as a pure function beside `pickSpatialMesh`, so the dialog can
    take it.
  - Nothing else of the dialog is built here.

### 6. The binding decisions this keeps

- **D0.** Every stood or upright state goes through `SpatialState::make`, with
  no shortcut for "only a rigid motion".
- **D4.** The stand stores `on` and a side letter read on that face's front.
- **D5.** D5 is unchanged, and its rotation is shared without changing a
  landing.
  - A stand is not a re-base: it is reported separately, and the camera shows
    it.
  - After a stand the root lies on the table. So Import CP after it needs no
    `up` (`flat.rs:229-238`), and neither does a fold that lands flat while
    the root stays still (C10).
- **D6.** Turn over and Rotate keep working on 3D. Repeat stays greyed out on
  3D on main.
- **D9.** The camera stays a turntable with no roll. A free tilt is H10.
- **D18.** A 3D import still has one order and commits at once, with no
  dialog and no pin. The upright comes from Edit with no UI.
- **D19.** "each face can still do stuff that 2D mode can do": Hold still is
  #723's verb, given to 3D faces. Existing crease mode, Swap and Layers are
  untouched.
- **#723.** These carry over:
  - the same Pin and the same word;
  - the same pick contract: preview from the crease pattern, a click keeps,
    undo undoes;
  - the held spot's rule (the start sheet only), reused for the upright.

  #723's D5 resets Edit's Rotation and Side on a pick. It has no counterpart
  here: Fold's view belongs to the Turn over and Rotate steps, and a stand
  leaves it alone.

## Decisions

Statuses: "Owner's words" quotes him; "My call" gives the reason; "Open" needs
his answer. H9 and H10 are open.

| # | Question | Status | Recommendation |
|---|---|---|---|
| H1 | What repositions a 3D model? | Owner's words: "land this first: … #723. The extend it to work for 3d models as well - that's basically the machinery we want by "stand on face" right?" | #723's Hold still, as a step on 3D states: pick a face, and the model stands on it. H9 as well, because a model like the penguin rests on no face. |
| H2 | Which side of the picked face goes down? | My call: it is the gesture "put it down on the face I'm looking at". It also reaches poses that rest on edges, such as a tray turned upside down, because no table is drawn. Replay has no camera, so the step stores the side, as D5 stores `up`. | The side you see. From the crease-pattern pane, the side facing the 3D camera. Considered and rejected: "the side with no paper beyond it", which never lets a tray turn over. |
| H3 | Which face holds the model afterwards? | My call: Import CP after a 3D state keeps the root's place and lays the root's plane on the table (`flat.rs:216-246`). A kept old root would undo the stand at the next import. | The picked face becomes the root, laid exactly on the table. |
| H4 | Where is the table after standing on a face with paper on both sides? | My call: imports already leave paper below the table (penguin: 55%). No table is drawn, and the camera pivots on the mesh, so it never shows. With the root on the table, Import CP after it needs no `up`, nor does a flat landing that keeps the root still. | The picked face's plane, at z = 0. Paper below it is allowed. |
| H5 | Which picks are offered? | My call: tool UX, "only valid choices". | Every face of a 3D state, except one the model already stands on with that side down. Not offered on flat states, where Turn over and #723's import pin cover it. |
| H6 | Where it lives in Fold | My call: the catalog's own rule, "A rotation has its amount and direction to choose, so it is a tool" (`apps/web/src/fold/tools/foldToolCatalog.ts:230-235`). Same concept, same icon. | A one-step rail tool beside Turn over and Rotate, with the Pin icon and "Hold still". Greyed on flat paper, with its reason. No shortcut. |
| H7 | How a pick works | Owner's words (#723 D2, D3): "generally you will be selecting a face on the crease pattern not the folded figure"; "i don't think esc should be involved, but undo should undo it". | Both panes pick. Pointing at the crease pattern previews the stood model. Pointing at the 3D pane highlights the face. A click adds one step, and undo removes it. |
| H8 | Where it lives in the Diagram's Pose | My call: a Fold step's 3D picture follows its state, so a stand reaches the Diagram with no code. Pose's Set Upright already re-poses a picture. | Nothing new in Pose. A Pose Hold still is Later. |
| H9 | Should Import CP keep Edit's upright? | **Open** | Yes, automatically, on the import that lands on the start sheet. The model stands as Edit's 3D figure of those lines shows it, with the lowest paper on the table. The penguin comes out exact: 0°, against 10.7° at best by a face. If no: Wave 1 shrinks to the shared rule, and the penguin needs Hold still, which leaves it leaning 11° or more. |
| H10 | A free tilt in Fold: his three-axis Rotate, or a by-eye Set upright like Edit's? | **Open** | Later. H9 covers models set upright in Edit, exactly, and Hold still covers models that rest on a face. Fold's turntable has no roll (D9, his QA), so a by-eye upright needs a second gesture. Three angle fields would add rows for a rare need. |
| H11 | The stored step | My call: D4's form ("Every 3D step"). A build that does not know the op locks it. | `{ kind: 'stand', on, down: 'front' \| 'back' }`. No file version bump, and no `FOLD_ENGINE_VERSION` bump. |
| H12 | The import's stored upright | My call: the held spot's rule and shape (`io/wire.rs:110-121`). Every other import keeps today's bytes. | cp-jump `upright: { on, direction }`. `direction` is in that face's frame: x and y are the sheet's, z is its front. Written only when it moves the model, and read only on the start sheet. |
| H13 | Which of Edit's figures | My call: the way imports already rank Edit's figures (`foldEditFigure.ts:69-97`). | The active 3D figure folded from the imported lines, if it is current; else the newest such figure. If there is none, there is no upright, as today. |
| H14 | What the camera does on a stand | My call: the step exists to move the model, so the picture must not be held still the way a re-base holds it. | Shown as Turn over is on 3D: from the picture on screen to the kept orbit. Reported as `stand`, separate from `rebase`. |
| H15 | Repeat | My call: Repeat is not offered on 3D on main (`foldToolCatalog.ts:312-330`), and R11 undoes only `rebase`. | A stand inside a range is refused. A range after one works as without it. Mapping a stand by a mirror is Later. |
| H16 | Analytics | My call: one event per action (AGENTS.md). | `fold step added` gets `op_kind: 'stand'` and `stand_face: 'outside' \| 'inside'` (whether all the paper lies on one side of the face). `fold cp imported` gets `upright: 'edit' \| 'none'`. No `held face changed` event for a step. |

## Cases

All cases are synthetic, built in tests. Faces are unit-square based. "Seen
from" names the camera side at the pick.

| # | Model | Do | Expected |
|---|---|---|---|
| C1 | Flap: a valley at x = 0.75 folded to 90°. L (x < 0.75) lies on the table; R stands, its front toward L. | Hold still on R, seen from outside (+x) | R at z = 0, back down, is the root. L stands, with z in [0, 0.75]. The order is unchanged, and poses are within 1e-12 of the rigid image. |
| C1b | C1 | Hold still on R, seen from inside | R lies front down and L hangs below, with z in [−0.75, 0]: C1's picture turned over. |
| C2 | Tray: a base with walls at 90°, in a form Edit's gate admits | Hold still on a wall from outside; on the base from inside; on the base from below | Wall: the tray lies on its side, all paper z ≥ 0. Base from inside: the tray is upside down, base at z = 0, walls below. Base from below: not offered ("Already standing on this face"). |
| C3 | C2 with one wall split by a 0° precrease | Hold still on either half, same side | The same vertices (≤ 1e-12) and the same fs1. Only the root differs. |
| C4 | Z: a strip of three faces, creases at +90° and −90° | Hold still on the middle face | The middle face is at z = 0, one end above it and one below. The table is that face's plane. |
| C5 | Tent: a square folded to 120° on a crease | Import with an Edit figure set upright, crease at the bottom; then Hold still on either face | Import: the crease lies on z = 0 and both faces are above; no plane is on the table. Hold still offers both faces, and each lays one face down. Only the direction reaches the tent. |
| C6 | C1's pattern as an Edit 3D figure, its orient set by `setUprightView` | Import into an empty sequence | Edit's up goes to +z (≤ 1e-12). The cp-jump stores `upright`, and replay gives the same fs1. Edit's planes land on Fold's through the starting face (the investigation's anchor check, as a test). |
| C6b | The same figure with no orient, held by the middle | Import | No `upright` is stored. The bytes and fs1 equal today's. |
| C7 | A figure saved before held faces (`startingFaceId` 1, no `heldAt`, with orient); and one with `heldAt: null` | Import | `on` is face 1's interior point (the new kernel call) or the middle face's (`starting_face_at`). Fold's up matches Edit's. |
| C7b | A figure saved before held faces with no orient (`startingFaceId` 1, no `heldAt`) | Import | Edit's up is face 1's normal, the axis Edit's turntable spins it about. Fold stands the model that way and stores `upright`, so the import differs from today's, which lays the middle face down. This follows H9's rule ("as Edit's 3D figure shows it"); it is not special-cased away. |
| C8 | A `stand` step, and a cp-jump with `upright` | Write and read in this build; read with each key unknown | Both round-trip. A reader that lacks them locks the step and its subtree. |
| C9 | A sequence with a stand | Repeat over a range holding it (on the Repeat branch) | `repeat_unsupported`. A range after the stand repeats as without it. |
| C10 | C1 after Hold still on R | Fold L down onto R, moving L; then Import CP | It lands flat on R's plane with no re-base and no `needs_up`. Import CP has the root on the table, so it needs no `up`. |
| C10b | C6 (an upright import, root off the table) | Import CP after it | `needs_up`, retried with the camera's side as today (`apps/web/src/fold/tools/needsUpRetry.ts`). |
| C11 | C1 standing on R's back | Point at R's back from below | Not offered. The engine refuses with `Unchanged` if asked anyway. |
| C12 | C1 on a sheet started Back (view turned over) | Hold still on R; and C6's import | The seen side goes to +z, away from a viewer at −z, and the picture is C1's through the turned-over camera. The upright goes to −z. Replay is equal. |
| C13 | C1 after Hold still | Unfold to the step before the stand | It lands in that step's frame, with the stand undone, and the camera turns back. |
| C14 | C1 after Hold still | FOLD export | The coordinates and `oristudio:faces_matrix3d` are the stood poses: the pre-stand export moved by M. |
| C15 | C1 after Hold still | Send to Edit | The same crease pattern, order and bounds as before the stand. |
| — | The penguin (owner's file, read in place, never committed) | Import from Edit; Hold still on face 12 seen from outside, and on face 44 | Before: Edit's up is 165.9° from Fold's. After Wave 1: within 1e-9 of +z. Hold still gives 64.5° (all paper above), 14.1° (face 44) and at best 10.7° (plane 6). Browser check only. |

## Validation

- **Rust, each wave.**
  - `cargo fmt --check`.
  - `CARGO_INCREMENTAL=0 cargo clippy -p oristudio-fold -p oristudio-fold-wasm -p oristudio-cp -p oristudio-cp-wasm --all-targets -- -D warnings`.
  - `CARGO_INCREMENTAL=0 cargo test -p oristudio-fold -p oristudio-fold-wasm -p oristudio-cp`. These hold the engine half of every case.
- **D5 untouched.** Run a before/after replay of every Fold fixture in the
  repository, the external corpus and the owner's five files, read in place. It compares the
  base with the working copy, locally, with no goldens. Every step must have
  an identical fs1.
- **Wasm.** Run `npm --workspace @treemaker/web run build:oristudio-fold-wasm`,
  plus `build:oristudio-cp-wasm` in Wave 1. Then run the `*.wasm.test.ts`
  suites for imports, the placed pane and the tool.
- **Web.**
  - `npm run lint:web`, `npm run typecheck:web` and `npm run i18n:check`.
  - Vitest on the touched suites, under Node 22, from the web workspace.
- **Browser (the author's own check, Chrome and WebKit).** Take before/after
  shots of:
  - the penguin import at the default view;
  - Hold still on C1 and C2 from both panes: the preview, the turn and undo;
  - phone width;
  - a Fold sequence with a stand, brought into the Diagram.
- **Timings.** Time `stood` and the preview on the 3D view performance plan's
  956-face model, read in place, and report them. A slow result is reported,
  never made simpler.
- **Diagram corpus.** `npm run diagram-corpus` is not needed. No existing
  step's picture, layout or staleness changes; only new ops and keys do.

## Affected Areas

- **Engine.**
  - `crates/oristudio-fold/src/spatial/flat.rs`: the shared levelling rule.
  - A new `spatial/stand.rs`: `upright`, `stood` and `stand_motion`.
  - `spatial/mod.rs`: refusals.
- **Fold wasm.**
  - `crates/oristudio-fold-wasm/src/io/wire.rs`: `CpJump.upright`.
  - `io/jump.rs` and `io/imports.rs`: apply the upright and report it.
  - `keys.rs`.
  - `wire.rs`: `StandOp`.
  - The step dispatch, and `FoldStepLanded.stand`.
- **CP kernel.** `crates/oristudio-cp` and `crates/oristudio-cp-wasm/src/lib.rs`
  get `starting_face_point`. `apps/web/src/engine/oristudioCpTypes.ts` and the
  CP engine client get its type.
- **Import.** `apps/web/src/fold/io/foldEditFigure.ts` (`foldEditUpright`),
  `foldHeldSpot.ts` (reused) and `foldImportFlow.ts`.
- **Document.** `apps/web/src/fold/document/foldSequenceDocument.ts` and
  `foldSequenceFile.ts`; `apps/web/src/fold/engine/foldEngineWire.ts` and
  `foldEngineIoWire.ts`.
- **Tool.**
  - `apps/web/src/fold/tools/foldToolCatalog.ts`.
  - A new `fold/tools/holdStill/`: the tool and its window descriptor.
  - `apps/web/src/components/fold/FoldToolGlyph.tsx`: the Pin.
- **Pane.** In `apps/web/src/fold/canvas/placed/`:
  - `foldPlacedPicking.ts`: the face-and-side pick;
  - `useFoldPlacedPane.ts`: the preview camera;
  - `foldPaneSwitch.ts` and `foldPlacedViews.ts`: a stand as a turn.
- **Words.** `apps/web/src/fold/stepSentence.ts`,
  `apps/web/src/diagram/fold/foldDiagramSentence.ts`, `foldStepMerge.ts`, and
  `apps/web/public/locales/en/` (tools, panels).
- **Repeat.** `apps/web/src/fold/repeat/repeatOperation.ts`: one list.
- **Analytics.** `apps/web/src/analytics/events.ts` and `trackFold.ts`.
- **Plans.** This plan, plus a follow-up line in
  `implementation-plans/fold-3d-folds.md` and in `hold-still-face.md`.

## Waves

Each wave is one PR into main, for his QA. Wave 1 alone fixes his penguin.

| Wave | Contents | Size | Starts |
|---|---|---|---|
| 1. Import keeps Edit's upright | The shared rule, `upright`, the cp-jump key, `starting_face_point`, `foldEditUpright`, the import flow and file, analytics, C5 (import), C6, C6b, C7, C7b, C8 (upright), C10b, C12 (import), the penguin check | 5 to 6 agent-days. Engine 1.5, wasm 1, CP call 0.5, web 1.5, checks 1. | Now: no file shared with the Repeat or performance work. Waits on H9. |
| 2. Hold still | `stood` and `stand_motion`, the op and its replay, words, the Diagram and Repeat lists, the pick on both panes, the tool, the exact preview, the camera turn, analytics, the other cases, timings | 6 to 8 agent-days. Engine and op 1.5, words and lists 1, pick 1 to 1.5, tool 0.5 to 1, preview and camera 1 to 1.5, checks 1 to 1.5. | After the performance plan's Wave 1 is in main. |

The total is 11 to 14 agent-days, about 12 likely. Confidence is medium. The
engine part is proven by the probe; the pane and camera work in Wave 2 carries
the uncertainty.

## Checklist

Wave 1:

- [ ] Extract the levelling rule from `re_base`, keeping every D5 landing (tests, plus a before/after replay)
- [ ] `SpatialState::upright(on, direction)`: level, lift, `make`; None for the identity; a refusal off the paper
- [ ] cp-jump `upright`: wire, key check, `land_after` applying it on the start sheet only, and the import reporting whether it applied
- [ ] CP kernel `starting_face_point(document, lines, face)` for figures saved before held faces
- [ ] `foldEditUpright`: the figure (H13), its starting face's point, Edit's up in that face's frame
- [ ] Import flow, document type, file reader and writer; the op stores `upright` only when applied
- [ ] `fold cp imported` with `upright`
- [ ] Cases C5 (import), C6, C6b, C7, C7b, C8 (upright), C10b, C12 (import)
- [ ] The penguin in Chrome and WebKit, before/after shots
- [ ] PR into main

Wave 2:

- [ ] Check which frame Fold's light is in. That sets how the preview is exact.
- [ ] `stand_motion` and `stood`, with refusals for "not in a face" and `Unchanged`
- [ ] `stand` op: wire, key check, replay, `FoldStepLanded.stand`
- [ ] Op type, file reader and writer, Fold and Diagram words, `ENDS_A_GROUP`, the Repeat refusal
- [ ] The face-and-side pick, pure, beside `pickSpatialMesh`; on the crease-pattern pane, the side facing the camera
- [ ] Hold still tool: catalog (3D only, greyed on flat with its reason), Pin glyph, window words, i18n
- [ ] The crease-pattern hover preview, exact, with a test comparing it with the committed frame
- [ ] The camera turn from the picture on screen to the kept orbit, never composed as a re-base
- [ ] `op_kind: 'stand'` and `stand_face`
- [ ] Cases C1 to C4, C5 (Hold still), C8 (stand), C9 to C11, C12 (Hold still), C13 to C15; both panes, both browsers, phone width; timings on the 956-face model
- [ ] PR into main
- [ ] Follow-up lines in `fold-3d-folds.md` and `hold-still-face.md`

## Later

- **A free tilt in Fold** (H10), if he wants one.
- **Edit's upright on later imports.** In a sequence of 3D imports, only the
  first is upright today. Carrying it on later imports needs its own design
  with D5.
- **Send to Edit carries the stand.** The root would become the figure's
  `heldAt` and the up its orient, so Edit shows what Fold shows.
- **Import CP of a FOLD file that Fold exported** keeps its pose
  (`oristudio:faces_matrix3d`).
- **"Update available" on an Edit-linked import** when Edit's upright changes,
  with #723's own follow-up for the held face.
- **A Hold still in the Diagram's Pose.**
- **A stand inside a Repeat range,** mapped by the mirror (R11, R13).
- **A drawn table,** which then has to settle where a model rests.
- **The 3D Layer order dialog** reuses the face-and-side pick.
- **A Held face pick on Edit's 3D figure,** which has none (#723's build
  decision 9).
