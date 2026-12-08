# Hold still on 3D models: Facing you, the Rotate rings and Set upright

## Goal

Let a 3D model in Fold be repositioned, right after Import CP and at any 3D step. Turns are free on every axis. Each turn is recorded as a step that replays without a camera, so the pane, the Diagram and the exports all show the same turned model.

Frame the held face upright and facing you, the 3D equivalent of the flat sheet, instead of lying on a table. Add Set upright, as Edit has it. Then, in Wave 2, let a 3D model change which face holds still.

Two bars hold throughout:

- **The preview is the landing.** A pending turn is drawn by turning the camera, which matches turning the model pixel for pixel. The landed step is drawn with that same camera.
- **Nothing that exists today changes.** These stay identical before and after:
  - flat states;
  - every stored Diagram picture;
  - every flat Repeat row;
  - every old file's replay.

  This is shown by before/after runs on demand, never by goldens.

This plan replaces the one committed as 2a5d71909:

- Its Wave 1, where Import keeps Edit's upright, was dropped by the owner.
- Its "no free tilt" was overruled.
- Its "the diagram corpus is not needed" no longer holds.

## Approach

### 0. Before any code

- **Line numbers.** Line numbers below are main at 57ee89c5c. The snap branch shifts some of them, so re-find a line by its symbol.
- **The snap branch is merged in at the start.** `origin/claude/fold-3d-snap-every-face` (draft PR #751, d7a8e270f) touches many of the files this wave touches:
  - `FoldCanvas.tsx`, `foldPicking.ts`, `foldPlacedMap.ts`, `foldPlacedOverlays.ts`, `foldPlacedPicking.ts`;
  - `useFoldPlacedOverlays.ts`, `useFoldPlacedPicking.ts`, `useFoldPlacedTools.ts`, `useFoldCanvasVerbs.ts`, `useFoldToolPreview.ts`, `foldToolState.ts`;
  - the four analytics files, `docs/analytics.md`, `fold-3d-folds.md` and the `tools` locales.

  So the feature branch merges it before any agent starts, rather than waiting for #751 to land. Fixes made on #751 after the owner's QA are merged in again. Whichever of #751 and the final PR lands second merges main first.
- **The feature branch.** `claude/fold-3d-hold-still` already exists on the remote, with one commit, 2a5d71909, which holds only the superseded plan. It is reused and never force-pushed: main and the snap branch are merged into it, and this plan replaces the old one in the same file.
- **#747 is on main** (0834f17de). It makes cells and spread the same whichever face is held, which Wave 2 needs.
- **Owner models are read in place.** This covers the penguin (`artifacts/hold3d/penguin.osf` in the lead's worktree) and the 956-face bench model. Neither ever enters the repo or becomes a fixture. Tests use synthetic sequences.
- **Mockup v3 (`fold-upright.html`) is the interaction reference.** The lead hands it to branch C. The function names below (`facingDefault`, `gimbalOf`, `ringFrames`, `ringAt`, `setUpright`) are the mockup's. Its record format (`recordOf`, 0.01° precision, kind `rotate`) must not ship. Two of the owner's notes on v3 change it: Set upright moves into the Rotate window and leaves its turn to Apply, and Reset view after it goes to the new upright (section 6).

### 1. Decisions: the owner's words

Only these are decisions.

| When | His words | What it decides |
| --- | --- | --- |
| 2026-12-02 | "I want to be able to reposition 3d models, either when imported or just in general." | A 3D model can be turned right after Import CP and at any 3D step. |
| 2026-12-02 | "i think i want free tilts regardless." | Turns are free on every axis. D9's no-tilt rule goes. |
| 2026-12-02 | "How would it do that? I assummed that info was tied to a folded figure, not the crease pattern right? If thats the case it doesn't really make sense to me to do that" | Import CP does not copy Edit's upright. |
| 2026-12-03 | "for the tild / and spin stuff, yeah that looks fine" | The ring gizmo: two tilts and a spin. |
| 2026-12-03 | "I actually think the held face should probably be upright and facing us instead of on the table. I think thats the equivalent of the 2d case." Then, after trying mockup v2: "facing you." | Facing you. This reverses his 2026-11-30 note in `fold-3d-folds.md` (the D9 amendment): "treat the part not moving as staying fixed on the bottom ... looking down so the not-moving face still looks like its on the table". |
| 2026-12-03 | "i also want a "set current view as upright" like edit has." | Set upright in Fold. |
| 2026-12-03 | "i don't like incrments of 15 degrees for rotation and +/- though can you just amke it smooth by degrees? Then shift + dragging on on of the handles should be 15 degree increments." | Ring drags and the − / + buttons move by whole degrees. Shift with a ring drag snaps to 15°. |
| 2026-12-03 | "Also reduce the hitslop, right now if im way off to the side of one of the handles it snaps to it but im really just trying to rotate the view" | A much smaller grab distance. A drag that grabs no ring orbits the view. |
| 2026-12-03 | "if i press set upgright then reset view, it doesn't reset to the new upright." | After Set upright, Reset view goes to the new upright. |
| 2026-12-03 | "also set upright should still kind of like be part of the tool - settting it should reset all the tild numbers but the button should still say "apply" or somethign and allow for applying the rotation if that makes sense." | Set upright lives in the Rotate window. A press resets the three fields to 0, and the turn waits for Apply, which adds it as one step. |
| 2026-12-03 | "Lets keep the turn separate for now to keep things simpler." | A turn right after Import CP is a step of its own (Q1). |
| 2026-12-03 | "Please build" | Wave 1 is to be built. |
| standing | "I never want to show a simpler / incorrect picture, worse performance is better than wrong"; "Yes desktop performance is important as well" | An exact preview. Performance is measured on desktop (WebKit) too. |

Context, not new decisions: with #723 (per-sheet held face, Hold still) and #747, both a change of held face and a turn of the model are purely rigid.

### 2. The lead's calls (he may overrule any of them)

- **L1 — Gimbal order.** Front/back, then left/right, then spin, about the room's fixed axes.
  - In display axes (x right, y up, z toward the eye at straight on): G = Ry(spin)·Rz(−leftRight)·Rx(frontBack).
  - +frontBack tips the top toward you.
  - +leftRight tips the top to the right, which is clockwise on screen (`TurnRotation` 'cw').
  - +spin turns the model counterclockwise, seen from above.
- **L2 — Shift and typed values.**
  - Shift also steps the − / + buttons and the arrow keys by 15°. His words named only Shift with a ring drag.
  - A typed value keeps its decimals to 1e-6°, so 22.5 stays 22.5.
- **L3 — What Shift snaps.** Shift snaps the ring's absolute angle to a multiple of 15°, not the amount swept (mockup: `round(v/15)*15`).
- **L4 — Grab distance.** 6 px for mouse and pen, 22 px for touch, decided per pointer event (`pointerType`).
- **L5 — Which part of a ring grabs.**
  - A ring's far half does not grab where the paper covers it. The test is the CPU `frontmostFaceAt` on the shown mesh, so it never waits for the pick map.
  - A near half wins a tie: far halves score +3 px.
  - A ring seen nearly edge-on (|eye·axis| < 0.22) drags along its screen tangent.
- **L6 — Ring names.**
  - Spin: about the vertical, the paper's up.
  - Tilt front/back: about the screen's horizontal.
  - Tilt left/right: about the line of sight. On a flat sheet this is today's Rotate.
- **L7 — Cancel, apply, undo.**
  - Esc, or the window's Cancel, cancels the pending turn. During a drag, Esc cancels only that drag.
  - Enter, or the window's Apply button, applies the turn. The button says Apply on a 3D state (owner, 2026-12-03).
  - Undo removes a step. An undone turn animates back, as Turn over's undo does, except right after a Set upright (L10).
- **L8 — When a pending turn is dropped.** When the step the pane is on changes (Undo, Redo, a timeline click) or the tool changes.
- **L9 — Facing you's default view.**
  - Straight on when nothing is raised.
  - Otherwise yaw 30° toward the side that the newest raised flap's lifted face looks. Pitch is 20° above level, or 20° below when that face looks down.
  - The old 50° elevation, the 38° raised elevation, and the 30° yaw rule (`leanYaw`) all go.
  - A `rotate-3d` state's default view is the front view, straight on (L28).
- **L10 — Set upright, in the Rotate window (from the owner's 2026-12-03 note).**
  - The picture does not move at the press. The press folds the eye's turn, and any pending ring turn, into the pending turn, resets the three fields to 0, and brings the eye level at yaw 0.
  - It records nothing by itself. Apply records the whole pending turn as one `rotate-3d` step, so Set upright followed by a ring tweak is one step.
  - It counts every press, as Edit's surfaces do, but shows no toast (L29).
  - Until the user next moves the eye, Cancel, or Undo right after the Apply, puts the eye back where it was before the press, so the picture returns exactly (Q5, built as mockup v3 did it).
- **L11 — Answered (Q1): a turn right after a spatial Import CP is a step of its own** (owner, 2026-12-03). Joining it into the import step is deferred.
- **L12 — The stored form.**
  - A new op `rotate-3d` holds three angles in degrees, kept to 1e-6°.
  - In the engine it is a view-only tilt of the home camera.
  - Pure ring turns are not saved as `turn` or `rotate` ops.
  - There is no format or engine version bump.
- **L13 — Landing flat after a tilt.** A tilted model that lands flat, or has a pattern imported on it, first lays back to the nearest face-on view.
- **L14 — The camera frame across a turn.**
  - The pane keeps its camera frame across a 3D turn.
  - A tilted state's pivot is placed by the untilted home.

  So a turn happens in place, and Set upright holds the picture.
- **L15 — Front view.**
  - "Top view" (Home) is renamed "Front view". Its shortcut id and action id are unchanged.
  - Reset view goes to the new default view.
  - Front view wears one icon wherever it is offered: Fold's 3D view menu and a Fold step's Pose (`FrontViewIcon`, lucide's `RectangleVertical`, the held face standing upright). The arrows they wore looked down on a table, and Fold's sink tools draw the same arrows. The icon is provisional: the owner picks at QA.
- **L16 — Analytics.**
  - A new event, `fold model turned`, with the enum properties `input` and `axes`.
  - `fold step added` gains `rotate_3d`.
  - Set upright sends `model upright set` through `countUprightSet`, the count half of `announceUprightSet`, without its toast (L29).
- **L17 — Names (provisional).** The op kind is `rotate-3d` and its payload `turn`.
- **L18 — The flat Rotate window steps like the 3D one (Q6).** Its degrees field steps by 1°, and by 15° with Shift, so one tool has one set of keys. The Diagram's Rotation slider keeps its steps.
- **L19 — Diagram cards for turns.**
  - A pure 3D turn draws its existing 2D symbol.
  - Any other turn gets a card with its picture and words, and no symbol.
- **L20 — Letters on straight-on cards.** A Diagram card drawn straight on reads its Valley/Mountain letters at that camera, not at the default view.
- **L21 — Repeat.** Repeat refuses a range that holds a `rotate-3d` step until mirroring a 3D turn is designed.
- **L22 — Ring colours.** Ring colours are module-local custom properties built from existing theme tokens. New global tokens are added only if none fit.
- **L23 — `NumberField`.** `NumberField` gains a `bigStep` prop, rather than a 3D-only field being written.
- **L24 — Wave 1 shape.**
  - Four agent branches in two stages.
  - The snap branch is merged into the feature branch at its start.
  - The feature branch is the existing remote branch, with main merged in.
- **L25 — The Pose fix rides along.** The Pose Set Upright announce fix (`useFoldStep3dPose.ts:147`) goes in with branch D.
- **L26 — Removed.** It worded the join into an import step, which is not built (L11).
- **L27 — Wave 2.** Picking a face re-holds it, and the face comes upright and facing you through a `{on, up}` op. This waits on Q4.
- **L28 — A turn is seen straight on (from the owner's 2026-12-03 note).**
  - Reset view on a `rotate-3d` state goes to the front view: the turn chose the model's front. So does Reset view while a turn is pending, so after Set upright it comes back to the new upright.
  - Every other state keeps L9's default view, read from the home after earlier turns.
- **L29 — No toast for Set upright in Fold's 3D Rotate window (stage 3, 2026-12-07).**
  - The shared toast, "Up direction set — drag to turn around it", comes up bottom-right (`App.tsx:245`) for 4 s. There it covered the window's own Set upright, Cancel and Apply row, as branch C's screenshot after a press on the penguin showed.
  - The window answers the press itself: the three fields read 0 from the new up, and the rings are drawn as the eye now sees them, straight on.
  - So the press is counted without the toast. `apps/web/src/lib/uprightFeedback.ts` splits `countUprightSet()` out of `announceUprightSet(t)`, which calls it. The window's verb calls only the count (`useFoldPlacedTurn.ts`). Every other surface keeps its toast, and every press on every surface still sends `model upright set` once.
  - The toaster does not move, no other toast changes, and nothing is restyled.

### 3. Facing you (Wave 1, branch B)

**The frame today.** The 3D pane's orbit is relative to `FACE_ON = viewRotation(0, 0)` (`apps/web/src/fold/canvas/placed/foldPlacedCamera.ts:56`):

- the top view `{0, 0, 0}` (:168) looks down the table's normal;
- yaw spins the model like a turntable on the table (:1-29).

**The frame under Facing you.**

- Swap that one constant for `FACING = viewRotation(0, −π/2)`, which is diag(1, 1, −1).
- Replace the top view with `FOLD_FRONT_VIEW = {yaw 0, pitch −π/2, roll 0}`.
- `foldOrbitRotation = Roll·VR(yaw, pitch)·FACINGᵀ` (:214-216) is the identity at `FOLD_FRONT_VIEW`. So straight on is today's top-view camera, to about 6e-17.
- Because of that, these see the camera they see today:
  - the 2D⇄3D hand-off (`foldPaneSwitch.ts`);
  - D15's table shrink (:284-287);
  - D16;
  - the flat homography (:412-459) and `isIdentityHomography` (:468).

**What the angles mean now.**

- The orbit-frame direction for a display direction (x, y, z) is (x, y, −z) (`displayToOrbitDirection`, :157-159).
- Yaw turns the eye about display y, the paper's up on screen. Positive yaw moves the eye to display +x.
- Pitch 0 is above the paper's top edge, −π/2 is straight on, and −π is below.
- `FOLD_TURNTABLE` (:181) keeps its limits. Its poles become the view cube's Top and Bottom, and straight on becomes its Front.
- The orbit is never saved (`foldOrbitStore.ts:3-8`), so nothing stored needs converting. A reload starts at the front view.

**Hard-coded top views.** These are convention-free and need no change:

- `foldOrbitRotation`;
- `foldOrbitAnglesOf`, which is exact and keeps roll (:219-238);
- `foldFollowingOrbit`;
- `foldPictureKeptOrbit` (`foldPlacedViews.ts:452-454`).

These hard-code the top view and move to `FOLD_FRONT_VIEW`:

- `isTop` (`foldPaneSwitch.ts:142`);
- the enter cases (:167, :179);
- `orbitViewRef` (`useFoldPlacedPane.ts:373`);
- `useOrbitCamera`'s initial view (:646-653);
- `topView`'s `lookFrom([0,1,0])` (:987-994), which becomes the orbit direction of display +z;
- the Diagram's `'top'` (`apps/web/src/diagram/fold/foldStep3dCamera.ts:35-54`), which keeps the same absolute camera;
- the bench (section 9).

**Default view (L9).** `foldDefaultView` (`foldPlacedViews.ts:272-276`) becomes mockup v3's `facingDefault`:

- No raised hinge: `FOLD_FRONT_VIEW`.
- Otherwise:
  - yaw = sign(`hinge.seen[0]`) · 30°, or 0 when |seen x| < 1e-6;
  - pitch = −90° + 20° (that is, −70°), or −90° − 20° (−110°) when `seen[1] < −0.2`.

These go:

- `leanYaw` (:285-290);
- the constants at :41, :48 and :56;
- `FoldRaisedHinge.lean` and `.raised` (:64-80), which are read only at :274-275.

Both paths that reach the rule change together:

- the pane (`useFoldPlacedPane.ts:320`, through `foldRaisedHinge`);
- `foldStateDefaultView` (:326-328), which feeds the words, Repeat's eye and the Diagram.

The fixtures at `foldPlacedPicks.fixtures.ts:124` follow.

**Verbs (L15).**

- Home is "Front view": look straight at the held face as the step shows it.
- Shift+Home, "Reset view", turns to the new default view: the front view on a 3D turn's state or while a turn is pending (L28).
- P, "Face paper" (:959-982), keeps its behaviour.
- The shortcut ids (`shortcuts.ts:248-250`, :935-937) and the action ids (`foldViewVerbs.ts`) keep their names, so no binding and no test id breaks.
- The i18n keys move with their meaning: `view3d.front*` replaces `view3d.top*`.
- The view cube's mapping (`foldSnapAt` :465, `foldOrbitTurnAt` :500-507) is checked: Front must give straight on, and Top must give pitch 0.

**Picking and overlays.** Picks and overlays map through the drawn camera (`foldPointerInDrawnFrame` :365-375, `foldPlacedBounds` :385-397). At a given absolute camera they are therefore what they are today. A unit test pins `foldPlacedCamera` at `FOLD_FRONT_VIEW` against main's camera at `{0, 0, 0}`. In the test, main's `FACE_ON` is copied in as a constant, the comparison is to 1e-12, and it runs over several frames, pivots, zooms and 2D turns.

### 4. The stored form of a 3D turn (Wave 1, branch A)

**The op.**

```
{ kind: 'rotate-3d', turn: { frontBack, leftRight, spin } }
```

- Values are degrees, each in (−180, 180], kept to 1e-6° (`DEGREES_PRECISION`, `apps/web/src/lib/steps/turn.ts:68`).
- The turn is G from L1, in the display axes of the parent state. So it means the same with any orbit, and replays without a camera.
- Pure turns, for reference:
  - Turn over about the vertical axis = spin 180.
  - Turn over about the horizontal axis = frontBack 180.
  - A clockwise Rotate by θ = leftRight θ.

**In the engine: a view-only tilt of the home camera.**

- `SpatialParts` (`crates/oristudio-fold/src/spatial/mod.rs:160-181`) gains `tilt: Option<Pose>`, a rotation in the model frame with zero translation.
- The home camera is H = E·tilt, where E = `Pose::embed(view.transform())` (`crates/oristudio-fold/src/view.rs:67-76`).
- A `rotate-3d` step sets tilt' = E⁻¹·G·E·tilt, so H' = G·H.
- Turn over and Rotate still change only E. `turned_over` and `rotated` (`view.rs:88-105`) compose in the display frame, so after a tilt they still turn the model as it is seen: H' = F·H.
- Folds carry the view and the tilt to their result.
- A tilt within 1e-12 of the identity is stored as None.
- The step shares every derived fact with its parent through `Arc`, as `with_view` does (`spatial/view.rs:23-31`). So a turn runs no gate and raises no new prompt.
- On a flat parent the step is refused with a typed refusal. The UI never offers it there.

**Why this form.**

1. **It replays without a camera.** The Diagram, the exports and Repeat all read the same turn.
2. **It is view-only.** No pose moves, so:
   - the root stays on the table (z = 0);
   - every plane, cell, contact and order is the parent's;
   - no later landing asks for `up` because of a turn.
3. **fs1 spells the turn.** The `v:` part of the canonical key (`crates/oristudio-fold-wasm/src/canonical.rs:152-168`) becomes (E·tilt)·pose(ref). It is byte-identical when the tilt is None.
4. **Old files cannot tell the difference.** A tilt of None:
   - prints nothing in `SpatialParts`' Debug, as `marks` does (:185-205);
   - changes no key, no export and no picture.

**Rejected alternatives.**

- **Saving pure ring turns as `turn` or `rotate`.**
  - Those ops turn the model about the sheet's middle c: the display offset c − V(c) (`apps/web/src/fold/canvas/foldPaneScenes.ts:71-93`).
  - They also re-take the camera frame (`foldCameraFrame.ts:144-145`).
  - The rings turn the model about the pane's pivot, so the landing would slide away from the preview.
  - The Diagram still maps pure turns to their symbols (section 8).
- **A model motion (poses turned by G).**
  - It takes the root off the table, so later landings need `up`.
  - Every derived fact re-derives in a new frame.
  - Every later fs1 key changes.
- **A quaternion or matrix in the file.**
  - It composes exactly, but the window shows three angles, and so should a file.
  - Angles at 1e-6° land within 2e-8 rad of the preview, which is invisible.
- **Keeping the orbit as view state.** It does not replay, so the Diagram and the exports would never see it.

**Landing flat after a tilt (L13, Q3).** A flat state has no tilt. The lay-back runs:

- when a tilted state lands flat, through `to_flat` (`crates/oristudio-fold/src/spatial/flat.rs:67`);
- when a 3D fold lands flat, through `landed_root` (:116, which reads the view at :140);
- when Import CP follows a tilted state, through `root_laid` (:229, which reads the view at :244).

It replaces (view, tilt) with the nearest face-on view:

1. Let n = H·ẑ.
2. Choose the target:
   - +ẑ when n_z > TOL;
   - −ẑ when n_z < −TOL;
   - the current `flipped` side when |n_z| ≤ TOL.
3. Q is the least rotation that takes n to the target.
4. The result's view is read from Q·H, with tilt None.

`re_base` (:170) then reads that view's `flipped`, as it does today. With a tilt of None the lay-back is skipped entirely, so every existing landing stays bit-identical: there is no atan2 round trip.

**Unfold to** takes the goal's tilt by the same rule it uses for the goal's view today. Check that rule first.

**Exports.**

- The FOLD export's 3D frame takes the tilted camera (`crates/oristudio-fold/src/fold_file.rs:343`).
- The step marker (:441-446, written at :400) gains `"tilt"` only when one is present.
- So the export is byte-identical for every old file.
- The writer is reached through `crates/oristudio-fold-wasm/src/io/export.rs:103-118`.

**Versions and old files.**

- `FOLD_SEQUENCE_FORMAT_VERSION` stays 2 (`apps/web/src/fold/document/foldSequenceDocument.ts:47`), and `FOLD_ENGINE_VERSION` stays 8.
- No migration: no old file has a tilt, and replay runs the same code.
- Older builds lock a `rotate-3d` step and its subtree, as they lock every unknown op (`foldSequenceFile.ts:12`, `readOp` :447-451).

**Wire.**

- The scene's view (`HomeView`, `crates/oristudio-fold/src/view.rs:115-120`) gains `tilt` only when one is present: a row-major 3×3 rotation of the model frame.
- The tilt crosses the bridge unconverted (`SpatialParts::home_view`, `crates/oristudio-fold/src/spatial/view.rs:145-150`). The engine's model frame is the web's: sheet units, y up, z up from the table. The kernel-to-model conversion that `foldPlacedCamera` uses is for the mesh's kernel frame, and the tilt never goes through it.
- `foldHomeRotation(view)` (`foldPlacedCamera.ts:126-130`) composes the tilt. So every reader that passes it the whole view sees the turn with no code of its own:
  - `foldPlacedSides` and `foldDefaultEye` (`apps/web/src/fold/sequence/foldSeenSides.ts:71-108`);
  - the card camera (`foldPlacedPicture.ts:46-51`) and the Diagram camera (`apps/web/src/diagram/fold/foldStep3dCamera.ts:44-49`);
  - Import CP's viewed side (`apps/web/src/fold/io/foldImportUp.ts:37`).
- The pane is not one of them. It builds its home from `flipped` and `rotation` alone, and keys it on them (`useFoldPlacedPane.ts:305-308`). Branch C passes it the whole `summary.view` and puts the tilt in `homeKey` (section 5, and "Pane" in C's checklist). Until C lands, the pane shows a stored `rotate-3d` state untilted.
- A new `foldUntiltedHomeRotation(view)` returns E, for the pane's frame (section 5).

### 5. The Rotate tool on a 3D state (Wave 1, branch C)

**Where it appears.**

- On a 3D state, Rotate (`r`, `FOLD_TOOL_SHORTCUTS.rotate`) shows the rings and the 3D window. Rotate is already in `FOLD_PLACED_TOOLS` (`apps/web/src/fold/tools/foldToolCatalog.ts:312-322`).
- On a flat state it is today's Rotate, unchanged. Rings on flat sheets are deferred.

**Rings.**

- Three rings sit about the frame centre, which is the pane's pivot.
- Radius: 1.12 × the frame's radius. Each ring has 144 samples.
- They are nested as G is composed (mockup `ringFrames`):
  - Spin is about display y, and is fixed.
  - Tilt left/right is about Ry(spin)·ẑ.
  - Tilt front/back is about Ry(spin)·Rz(−leftRight)·x̂.
- **Near halves** are drawn on an over canvas at 2.5 px:
  - the hovered ring at 4 px, with a core line;
  - the dragged ring at 5 px, with a glow and a core.
- **Far halves** are drawn on an under canvas beneath the paper:
  - alpha 0.38 at 2 px;
  - alpha 0.6 at 3 px when hovered or dragged.
  - They are never dashed, because dashes mean valley folds.
- A DOM pill near the pointer names the ring and shows its angle while it is hovered or dragged.

**Grab (his "reduce the hitslop", L4 and L5).**

- A press grabs a ring only within 6 px of it, or 22 px for touch.
- A far half is not grabbable where the paper covers it. The test is `frontmostFaceAt` (`packages/origami-simulator/src/picking.ts:101-110`) on the shown mesh, at that pixel, with the drawn camera.
- A press that grabs nothing orbits, as it does today.

**Drag.**

- The angle is the sweep about the ring's axis, measured on the ring's plane. When that plane is nearly edge-on, it is measured along the ring's screen tangent instead.
- Value = the start value plus the sweep, rounded to whole degrees. With Shift held (read from the pointer event), it is rounded to a multiple of 15 instead.
- The value wraps into (−180, 180].

**Fields.**

- Three `NumberField`s (`apps/web/src/components/ui/NumberField.tsx`): Tilt front/back, Tilt left/right and Spin.
- Step 1, plus a new `bigStep` prop of 15. `bigStep` is what Shift uses with the arrow keys and the − / + steppers.
- `normalize` wraps values into (−180, 180]. A typed value is kept to 1e-6°.
- Enter in a field settles the field. It does not apply the turn.

**Window.**

- `rotateToolWindow.ts` (:129-183) gains a 3D descriptor.
- `FoldToolWindow.tsx` (:411-460) renders it through a `FoldRotate3dFields` child component.
- Lines, from mockup v3:
  - "Drag a ring, or type an angle, to turn the model."
  - "Drag empty space to look around it."
  - "Press Enter to add the turn." On touch: "Tap Apply to add the turn."
  - "Rings, − / + and the arrow keys turn by whole degrees. Hold Shift to step by 15°."
  - "Esc puts the model back without adding the turn."
- Buttons: Set upright (section 6), Cancel and Apply. Apply is disabled while no turn is pending, and Set upright during a ring drag. They are there whenever the 3D window is, so nothing shifts.

**Preview, exactly.**

- The pending turn T is composed into the camera: the orient becomes `foldHomeOrient(T·H, kernel)`. The orbit stays the user's.
- Shading is in view space (`meshRenderer.ts:719, 729`; `folded3dSpatialScene.ts:288-312`), so turning the camera matches turning the model pixel for pixel.
- Nothing is done per change: no mesh rebuild and no engine call.
- The CPU paint path (`useFoldPlacedPane.ts:545-577`) composes the same orient (check).

**Apply.**

1. Enter (`fold.commit`, `shortcuts.ts:929`) or Apply builds the engine step once. On a 3D state, Enter with Rotate in hand is the 3D window's Apply alone, the rings up or not (the turn into 3D, a state's scene loading): it never falls to the flat Rotate's commit. Esc there cancels a pending turn, rings up or not, and with none pending puts Rotate down.
2. T stays composed until the new state's scene is in.
3. In that same frame, T clears and the pane passes `shownOrbit = foldOrbitAnglesOf(foldOrbitRotation(O)·T)`. The switch's `turnFrom` (`foldPaneSwitch.ts:237-238`) is then O, and nothing moves.
4. The switch drops a `turnFrom` within 1e-9 of its target, rather than running an empty tween.

**Why the landing equals the preview.** The frame is kept:

- `foldNextFrame` (`foldCameraFrame.ts:144-150`) compares a frame key — E's key, built from flipped and rotation — instead of the full home key.
  - A 3D turn is one step from its parent (`foldOneFoldApart`, :105-110).
  - Its motion is the identity, and its paper is the parent's.
  - So the frame is kept.
- A tilted state's pivot is placed by E: `foldFramePivot(frame, foldUntiltedHomeRotation(view))` (:42-44). So:
  - the turn happens about the frame centre, in place;
  - D15's shrink reads the same height (`foldTableShrink`, `foldPlacedCamera.ts:284-287`).
- The pane's home is `foldHomeRotation` of the whole `summary.view`, tilt included, and its `homeKey` includes the tilt, so the home memo and the switch see the turn. Today it reads only `flipped` and `rotation` for both (`useFoldPlacedPane.ts:305-308`; section 4, "Wire").

All of this is bit-identical when the tilt is None, because then E = H.

**Cancel and undo (L7, L8).**

- Esc goes through the Rotate executor's `viewport.cancel`:
  - during a ring drag, it puts that ring back where the drag began;
  - otherwise, it clears the pending turn, as Cancel does, and after a Set upright press it puts the eye back (section 6).
- Undo removes the last step.
- A pending turn is dropped when the step the pane is on, or the tool, changes.

### 6. Set upright, in the Rotate window (Wave 1, branch C)

His notes on mockup v3 (2026-12-03) put Set upright inside the tool: a press resets the tilt numbers, and Apply adds the turn. Reset view after it goes to the new upright.

- **Where it lives.**
  - A button in the 3D Rotate window, beside Cancel and Apply, with Edit's icon (Axis3d) and label ("Set upright"), titled "Take the direction pointing up on screen as the model's up".
  - A registry shortcut, `fold.setUpright`, with no default key, as `simulator.setUpright` has (`shortcuts.ts:110, 594`). It acts only while the 3D Rotate window is open and its rings are up.
  - Not in the view bar.
- **The pending turn has two parts.** P is what Set upright presses made, and T is the fields' turn on top of it. The model is shown turned by T·P, and everything in section 5 that says T means T·P.
- **A press.**
  - P becomes `foldOrbitRotation(O)`·T·P, where O is the user's orbit (mockup `setUpright`). It is never the pane's 2D turn. Check whether Fold's pane can turn its 2D camera (roll in `foldPlacedCamera` :324-342); if it can, that roll stays on the camera.
  - The fields go to 0, so they and the rings measure from the new upright.
  - In the same frame the orbit becomes `FOLD_FRONT_VIEW`, so the picture does not move.
  - A second press composes again in the same way.
  - Every press calls `countUprightSet()` (`apps/web/src/lib/uprightFeedback.ts:43`, from `useFoldPlacedTurn.ts:222`). That sends `model upright set`, as Edit's surfaces do (`useInlineSimulations.ts:222`, `useFoldedFigures.ts:929`, `SimulatorPanel.tsx:417`, `useDiagramLinkedPose.ts:335`). It happens even when nothing turns. Edit's surfaces call `announceUprightSet(t)`, which also shows the toast `toasts:upright.set`; this window shows none, because the toast covered its own Set upright, Cancel and Apply (L29). Built through stage 2 with the toast; stage 3 took it out.
  - Example: the penguin seen from about 80° above gives P with frontBack 80.18°, leftRight −10.13° and spin 1.74°.
- **Apply.**
  - It records one `rotate-3d` step with `foldTurnOf(T·P)`, only when T·P is more than 1e-7 rad from the identity. Otherwise Apply is disabled.
  - The eye stays: the landing hand-off of section 5 keeps the picture.
- **Reset view (L28).** While a turn is pending, and on the landed `rotate-3d` state, Reset view goes to the front view. After a press, that is the new upright, straight on.
- **Putting the eye back (L10, Q5).**
  - A press keeps the eye from before it in `foldOrbitStore.ts`, as `{sequence, node, orbit}`. It is view state and is never saved. A second press keeps the first press's eye.
  - Cancel or Esc drops T and P and puts that eye back, so the picture is as it was before the press.
  - Undo right after the Apply removes the step and puts that eye back too: the pane uses it when the shown state goes from the new node to its parent.
  - Any later move of the eye by the user (an orbit drag, the view cube, or a view verb that moves it) clears it. Then Cancel and Undo leave the eye where it is, and the model turns back.

### 7. Import CP: a turn after it is a step of its own

- The owner's answer to Q1 (2026-12-03): "Lets keep the turn separate for now to keep things simpler."
- A turn right after a spatial Import CP adds a `rotate-3d` step of its own, as at any other 3D step. There is no cp-jump key, no join in the sequence edits, and no engine path in `jump.rs`.
- Import CP never copies Edit's upright (owner, 2026-12-02).
- Joining the turn into the import step is deferred (section 13).

### 8. Downstream: words, Repeat, Diagram, Pose, exports (Wave 1, branch D; exports in A)

**Words.**

- `foldSentenceStep.ts` gains the `rotate-3d` sentence, naming only the parts that are not zero. Example: "Rotate: tilt 20° toward the front, 10° toward the right, spin 30° counterclockwise." Negative values read toward the back, toward the left, or clockwise.
- A pure turn reads as its 2D kin: "Turn over", or "Rotate 90° clockwise". It is read once, at the precision the words say angles, a hundredth of a degree (`foldTurn3dKind` over `foldTurn3dAsSaid`), so a turn within that of a 2D turn is that turn in its sentence, its label, its badge and its Diagram card alike.
- 3D steps keep their letter rule: the letter is read as the default view shows the paper (`foldPlacedSides`, `foldSeenSides.ts:50-72`).
- The default view is now Facing you's (Q2). So letters of existing 3D steps can change, and the PR lists every one that does.

**Repeat.**

- Its R8 eye (`foldDefaultEye`, `foldSeenSides.ts:80-84`) follows the new default view and the tilt, with no code of its own (Q2).
- A range that holds a `rotate-3d` step is refused for now (L21). Mirroring a 3D turn, an R13 extension, is deferred.
- Every predicate that compares two states' cameras by flipped and rotation must compare the full home instead. Check by `rg -n "flipped|rotation|homeKey|viewTransform|view_transform" apps/web/src/fold/repeat crates/oristudio-fold/src` and classify each hit. The view transform is the view in the plane, with no tilt: a search without it missed the one comparison that reads two cameras through it, a view operation's mirror (`seen` in `mirrorOperation`).
- A view operation's mirror is read between the two displays as each home camera shows them (`displayFrameBetween`, `H_t·F·H_sᵀ`). A Turn over whose mirror tilts the line of sight has none, and a Rotate seen through a tilt is refused too (`repeat_view_axis`): which way its mirror turns is not designed, and is R13's on 3D turns, with L21. Between untilted views the plane reading stays, to the bit.
- Repeat's axis names (`repeatAxisName`) read the line through the home camera, tilt included. A sheet seen edge on has a line along the line of sight, so there each axis is named as the crease pattern shows it.

**Diagram cards.**

- In the pull (`apps/web/src/diagram/fold/foldPull.ts`, `foldBrowserCards`), a `rotate-3d` step makes a card as `turn` and `rotate` do:
  - at moment `'after'`;
  - in the place #641's grouping gives turns (check that first).
- A pure turn maps to the existing `TurnKind` and draws its symbol (`lib/steps/turn.ts`):
  - spin 180 maps to turn over about the vertical;
  - frontBack 180 maps to turn over about the horizontal;
  - leftRight θ maps through `turnRotationOfDegrees` (:88-104).
- Any other turn is a card with its picture and words and no symbol (L19, Q8).
- Either card is drawn at the turn state's default view, straight on (L28).
- A Diagram turn still never goes back to Fold.

**Diagram pictures.**

- Captures read the home through `foldHomeRotation`, so later steps' cards show the turned model.
- Stored cards keep their stored cameras (`apps/web/src/diagram/fold/foldStep3dPicture.ts:57-78`).
- A card drawn straight on reads its letters at that camera, not at the default view (L20). To do that, `foldPlacedSides` takes the card's eye (`foldStepCapture.ts:225-251`).

**Pose.**

- The Fold-step Pose's home (`foldStep3dView.ts:39`) becomes the new default view, with the tilt.
- Its "from above" verb (`'view-top'`, `useFoldStep3dPose.ts:150`) shows straight on, which is the same absolute camera as today. Its label follows Q7.
- Its Set Upright now announces as every other surface does. Today `useFoldStep3dPose.ts:147` calls `view?.setUpright()` without `announceUprightSet`; first check that `setUpright` does not already announce. The Pose of a Fold step's spread layers in perspective (`useFoldSpreadCamera.ts`) had the same gap and announces too.
- It stays a Diagram camera verb and records nothing in Fold.

**Exports.**

- The FOLD export is covered in section 4.
- Figure exports draw stored cameras.
- Send to Edit does not carry the tilt (deferred).

### 9. What stays identical, and how each is proven

All proof is before/after, run locally on demand against a main checkout; Lane 7's base is the stage-1 feature tree instead. There are no goldens and nothing runs in CI. No lane runs while another measured bench is running on the machine.

| Stays identical | Why | Proof |
| --- | --- | --- |
| Flat states: pictures, replay, words | No flat path changes, and the flat Rotate window is unchanged (L18) | Lane 3: flat rows and replay rows identical. Lane 6: every flat step pixel-identical. |
| Every stored Diagram picture | Stored cards keep their stored cameras, and a tilt of None leaves every home as it is | Lane 1: 0 changed. Lane 2: Fold-linked cards, which the corpus skips. |
| Every flat Repeat row | Repeat's flat path is unchanged | Lane 3: the harness exits 0. |
| Every old file's replay | A tilt of None prints nothing in Debug and adds nothing to fs1 or to the export | Lane 3: replay and sequence rows identical. Lane 5: FOLD export text byte-identical. |
| 3D pictures at the same absolute camera | Straight on is today's top camera, and a tilt of None leaves H | Lane 6: identical. |
| Performance with no tool in hand | The rings exist only while Rotate is in hand on a 3D state | Lane 7: within noise against the stage-1 feature tree, in Chrome and WebKit. |

**What changes on purpose.** These are listed in the PR, not failed:

- the default view, and through it the 3D letters and Repeat's 3D rows (Q2);
- Reset view;
- the 3D Rotate window;
- the flat Rotate window's degrees step (L18);
- the Front view label and icon (L15);
- the Pose of a Fold-linked 3D Diagram card captured before Facing you. Its stored camera is kept, so its picture does not move, but that camera's orient is the table convention's (`FACE_ONᵀ·toDisplay`):
  - In Pose, its view cube's Top is straight at the held face and its Front is edge-on. A drag spins it about the paper's normal, and the readout and View row (`cameraDegrees`) read its straight-on picture as pitch 0°.
  - A card captured since (`FACINGᵀ·toDisplay`) reads straight on as the cube's Front at −90°, and a drag spins it about the paper's up.
  - One document can hold both until Reset Pose or Front View captures the old card again; an orbit, or the other side, keeps its orient.
  - Old cameras are not expressed again in the new orient unless the owner asks: that generally needs a roll, which a stored camera can hold only in its orient.

**Lanes.**

1. **Diagram corpus.** Run `npm run diagram-corpus` (Node 22) on main and on the branch. Its one-line summary goes in the PR.
2. **Fold-linked Diagram cards.**
   - Check whether `scripts/diagram-dataset/run.mjs` can include them.
   - If not, write a scratchpad script, not committed. It opens Diagram files with Fold-linked cards in both checkouts and compares each card's shown picture and outdated flag. The files are the owner's, read in place.
3. **Repeat harness.** Run `node scripts/repeat-before-after.mjs --base <main checkout> --after <feature checkout>` over the external corpus and the local sequences.
   - It must exit 0.
   - Its 3D rows are listed. Its eyes come from `foldDefaultEye` (`:250-251`).
4. **Words.**
   - Diff every 3D step's words between the two checkouts.
   - If the harness rows do not carry words, add a words lane to the harness. That is a script change, not a golden.
   - The changed letters go in the PR.
5. **FOLD export.** Export every sequence's full path in both checkouts. The text must be byte-identical.
6. **Pixels.**
   - The bench's pixels phase at the 12 fixed cameras, converted to the same absolute rotations, must match exactly.
   - Run it with `--only pixels` on both sides. Across the two conventions only the 12 `fold-camera-*.png` compare. The Diagram's Pose picture is taken from the view cube's Front in each build's own orient, after an import at the default view, so it differs from main's by design (`scripts/perf-3d/README.md`, Pixels).
   - Also capture the folded pane at every step of three sequences: flat-only, mixed, and the penguin (in place). Flat steps, and 3D steps at the front view, must be identical.
7. **Performance.** Use the 956-face model, read in place, in Chrome and WebKit, base against branch.
   - The base is the stage-1 feature tree (the feature branch with A and B merged), not main. The bench's timing phases start from each build's own default view, and a drag turns the eye about the paper's normal in main's table convention but about the paper's up under Facing you. So main against the branch would time different camera paths over different pictures (`scripts/perf-3d/README.md`, Cameras).
   - Both browser sides carry the same main. The stage-1 tree sits on main c60ce1c75, and a later main replays this model to other states (at b4e6cbdd7 both steps come out `changed`, with 400 crease marks against 414). So the branch is measured at stage 2's merge, 9411f58c8, on the same main, not at a head with a later main merged in. Before any browser run, `same-state.mjs` must find both sides replaying the model to the same states: the same step statuses, crease marks and aux pieces, and every 3D scene byte for byte (`engine.mjs --reps 1` on each side; README, Lane 7).
   - What stages 1 and 2 cost against main is read from the Node bench, which compares across conventions: main against the branch with main merged, its fold bridge built from its own crates; `engine.mjs`, and `client.mjs` at its 12 converted cameras.
   - The bench's phases with no tool in hand: open, orbit, zoom, pan, pick, hover and switch.
   - A new `rings` phase, every row from one camera and one press point:
     - orbit frames per second, worker frame, a move's cost, the main thread's blocks and the present gaps with Rotate in hand, each beside the same orbit with no tool in hand. What the rings cost an orbit is the branch's in hand less its control, read on the main thread as well as in the worker (in Chromium a frame can be bound by the GPU process rather than the worker). The base's Rotate in hand shows the model turned an eighth, its 2D preview (in a taller frame on the raised flap), so its rows in hand are not set against the branch's;
     - 3D frames while hovering the rings, and across the far-half test's batches, which must stay 0;
     - ring-drag frame time against an orbit drag of the same length: the worker's frame and a move's cost, since the whole-degree steps set a ring drag's frames per second and present gaps;
     - the far-half test's cost per pointer move.
   - Base and after interleaved with the order turning about (base then after, after then base, base then after), from the measuring agent's own checkouts.
   - One manual pass in the desktop app (`npm run dev:desktop`).
   - Today's figures for reference, main's in the table convention: orbit at 48.6 fps in Chrome and 28.6 fps in WebKit; first pick after an orbit at 215 ms and 209 ms. The goal is not met today, and the rings must not move the base's numbers beyond noise.
8. **QA.**
   - Test in Chrome, Safari and a phone (touch grab, far halves), after `npm --workspace @treemaker/web run build:wasm`.
   - Take before/after screenshots of the changed items only, with a confidence level for each:
     - the rings, straight on and orbited;
     - Shift snapping;
     - a covered far half not grabbing;
     - Set upright on the penguin, then a ring tweak, then Apply: one step;
     - Reset view after Set upright: straight on at the new upright;
     - Cancel after a press, and Undo after the Apply: the eye back;
     - a tilted model landing flat;
     - both Diagram card kinds.

**Bench camera conversion (branch B).** The bench reaches its 12 cameras (`scripts/perf-3d/lib.mjs:151-159`) by dragging from Top view (`browser.mjs:442-462`). Under Facing you, a drag cannot reach a camera with roll.

- Define `CAMERA_ORBITS` once as absolute rotations in the table convention.
- Give each checkout the angles that make those rotations in its own convention. Detect the convention by whether `FACING` exists in the checkout.
- Reach the cameras by rotation rather than by drag:
  - for the records page, through its `capture` (`records.mjs:168-169`);
  - for the live pane, through a set-orbit route.

### 10. Supporting work

**Analytics.** Everything goes through `apps/web/src/analytics/`, never `posthog.capture`.

- **`fold model turned` (new).** Fired once per applied turn. Properties:
  - `input`: what made the turn: 'rings', 'fields', 'set_upright', or 'mixed' for more than one of them;
  - `axes`: 'front_back', 'left_right', 'spin' or 'several', read from the recorded turn.

  It carries no angles: an orientation is a measured value about someone's design (`uprightFeedback.ts:30-31`).
- **`fold step added`** (`trackFoldStepAdded`, `trackFold.ts:94`). `FoldStepAddedOpKind` (`events.ts:36-65`) gains `rotate_3d`. `foldTurnCommit.ts` fires it when it adds a step, as `foldCommands.ts:162-163` and `useFoldCanvasVerbs.ts:420` do.
- **`model upright set`** (`events.ts:1678`) is sent through `countUprightSet()` on every press, with no toast (L29). It gets no new property.
- **`fold view orbited`** is unchanged.
- **`docs/analytics.md`** lists the new event and the new op kind.

**i18n.** Every locale gets the new strings: de, en, es, fr, ja, ko, pt-BR, ru and zh-CN.

- The 3D window: the field labels, the five lines, Apply, and the pill. Set upright reuses Edit's strings where they fit.
- The `rotate-3d` sentence and its step label.
- Front view and its title, replacing `view3d.top*`, and the updated Reset view title.
- Set upright and its title.
- The shortcut labels.
- The Repeat refusal.
- The Pose label, per Q7.

Set upright in the window shows no toast (L29), so it adds no toast string. `npm run i18n:check` must pass.

**Keyboard.** Everything goes through the registry.

- `fold.setUpright` (no default key) sits beside `fold.facePaper` (`shortcuts.ts:937`; ids at :248-250), and acts only while the 3D Rotate window is open and its rings are up.
- Enter applies through `fold.commit` (:929), and Esc cancels through `viewport.cancel`. Both are in the Rotate executor.
- The arrow keys and the − / + steppers belong to the fields (`isShortcutEditingTarget`).
- Shift during a drag is read from the pointer event.
- No container gets a `keydown` listener.

**Tauri.**

- No shell change.
- If Fold's view verbs are in the menu bar (check `rg -n "topView|top-view" apps/web/src/commands apps/tauri`), Front view's label follows there, and `npm run check:desktop` runs.
- Make one manual pass in WKWebView: Shift-drag on a trackpad, the far halves, and performance.

**CSS modules.**

- `FoldRotateRings.module.css` and `FoldRotate3dFields.module.css` sit beside their components.
- Ring colours are module-local custom properties built from existing theme tokens (L22). The canvas reads them with `getComputedStyle` at draw time and when the theme changes.
- If no existing token fits, add light and dark tokens to `theme.css`, and raise the ceiling in `globalStylesheets.test.ts` (4769 code lines) with the reason in the PR.
- If `FoldPlacedPaper.tsx`'s global CSS, or the view bar's, needs a rule changed, move that block first, as its own commit with no visual change.
- Tests find elements by role, name or data attribute.

**Where code lives.**

- Pure modules with unit tests sit beside their concern (`apps/web/src/fold/tools/rotate/`, `apps/web/src/fold/canvas/placed/`).
- Store and gesture bindings go in `use*` hooks.
- Presentation goes in `apps/web/src/components/fold/`.
- Nothing lands in `components/panels/`.
- `FoldCanvas.tsx` gets nothing new:
  - the rings mount in `FoldPlacedPaper.tsx`;
  - Set upright lives in the 3D Rotate window's descriptor;
  - the keys go in the registry.

### 11. Branches, order, sizes, workflow

| Branch | What | Main files | Size (agent-days) |
| --- | --- | --- | --- |
| A | Engine, wire, file | `crates/oristudio-fold`, `crates/oristudio-fold-wasm`; `foldSequenceDocument.ts`, `foldSequenceFile.ts`; `foldPlacedCamera.ts:99-104` only | 2.5 |
| B | Facing you | `foldPlacedCamera.ts` (constants, docs), `foldPlacedViews.ts`, `foldPaneSwitch.ts` (top-view cases), `useFoldPlacedPane.ts` (initial view, `topView`), `foldViewVerbs.ts` copy, `foldStep3dCamera.ts`, the Pose label, `scripts/perf-3d/`, locales | 2.5 |
| C | Rotate on 3D with Set upright, the pane's turn handling | `fold/tools/rotate/*`, `foldUpright.ts`, `FoldRotateRings.tsx`, `FoldRotate3dFields.tsx`, `FoldPlacedPaper.tsx`, `FoldToolWindow.tsx`, `NumberField.tsx`, `useFoldPlacedPane.ts`, `foldCameraFrame.ts`, `foldPaneSwitch.ts` (`turnFrom`), `foldOrbitStore.ts`, `foldPlacedViews.ts` (L28 only), `shortcuts.ts`, analytics, locales | 4.5 |
| D | Downstream | `foldSentenceStep.ts`, `foldPull.ts`, `lib/steps/turn.ts`, `foldSeenSides.ts` (eye parameter), `foldStepCapture.ts`, Repeat files, `useFoldStep3dPose.ts`, locales | 2.5 |
| Integration | Lanes 1–8, fixes, the final PR | — | 2 |

**Order.**

1. A and B run in parallel. They share `foldPlacedCamera.ts`, but in different functions; merge B first.
2. C and D run in parallel on the merged feature branch.
3. Integration.

The critical path is about 9 days. Wave 1 totals about 14 agent-days, within a range of 12.5–14.5.

**Workflow.**

- Each agent works in its own worktree and pushes a branch.
- Each branch gets one review and one fix, with no loops.
- The lead merges each stage into the feature branch through an integration PR, on local green. CI does not block; whatever it finds is fixed by the final PR.
- The final PR, `claude/fold-3d-hold-still` into main, is a draft for the owner's QA. Wave 1 merges to main once.

**Agent briefs.**

- Worktree setup:
  - work in a worktree and switch to the agent's branch;
  - run `scripts/setup-worktree.sh`;
  - clone `apps/web/node_modules` too.
- Commands to avoid: rm, shell file edits, `cd ... &&`, and `npx -y`.
- Rust agents:
  - check `df -h` first;
  - use `CARGO_INCREMENTAL=0`;
  - run `cargo clean` at the end.
- Run vitest under Node 22 from `apps/web`.
- Run `build:wasm` before handing over any URL.
- Owner models are read in place.

### 12. Wave 2: Hold still on a 3D model, re-scoped for Facing you

Wave 2 starts after Wave 1 is on main and Q4 is answered. #747 is already on main.

**What it is.**

- Pick a face of a 3D model, either in the crease pattern pane or in the 3D pane, as #723's flat Hold still picks (its D2 and D3).
- That face becomes the face that holds still in later folds, upright and facing you.
- The old plan's `stand` op (`{on, down}`, a face on the table) does not fit Facing you, and goes.
- Hold still alone cannot stand the penguin: the best case is 10.7° off Edit's up (old plan). That is why free turns come first.

**The op (route B, provisional): `{ kind: 'hold-still', on: SheetPoint, up: FoldPaperSide }` on a 3D parent.**

- The face at `on` becomes the root.
- The state is re-derived through `SpatialState::make`.
- Its frame is re-based by `re_base`'s rule (`flat.rs:170`), so the side `up` names faces you.
- The tilt becomes None.
- With #747 this is a rigid re-base, and the gate, the order and the cells carry over. The old probe measured this on the penguin: 5.2 ms, order unchanged, poses within 6e-16. Re-run it.

**Preview and pane.**

- The preview is exact: the rigid re-base composes into the orient, as a pending turn does.
- The pane eases along the switch's re-base path (`foldPaneSwitch.ts:218-239`), from the picture kept to straight on.

**Downstream.**

- Words.
- A Diagram picture card.
- Repeat refuses ranges that hold it.
- The FOLD export.
- fs1, which already keys the root.

**First step.** Re-read #723's held-face mechanism: `apps/web/src/fold/io/foldHeldSpot.ts`, the per-sheet held face, and Edit's row. Confirm that a per-step op, not the per-sheet field, is right on 3D.

**Branches.**

| Branch | What | Size (agent-days) |
| --- | --- | --- |
| E | Engine, op and file | 2.5 |
| F | Picks on both panes, preview, the verb, downstream | 3.5 |
| Integration | The same lanes, the final PR | 1–1.5 |

Wave 2 totals about 7 agent-days, within a range of 6–7.5.

### 13. Deferred

- Repeat mirroring a 3D turn inside a range (an R13 extension).
- A Diagram symbol for a general 3D turn.
- Send to Edit carrying the tilt.
- Hold still in Pose.
- Diagram Refresh following upstream turns. This gap already exists in main.
- Rings on flat sheets.
- Item 14, and Waves 3 and 4, of the 3D view performance plan.
- Reusing the mesh across view-only steps (measure first).
- A drawn table.
- Import keeping Edit's upright. The owner dropped it.
- A turn right after Import CP joining that import step. The owner kept it separate for now.

### 14. Questions

**Answered by the owner.**

- Q1. A turn right after a spatial Import CP is a step of its own ("Lets keep the turn separate for now to keep things simpler.").

**Decided by the lead and built that way. He may overrule any of them.**

- Q3. A tilted model that lands flat, or has a pattern imported on it, settles at the nearest face-on view (L13).
- Q5. Undo right after a Set upright Apply puts the eye back, so nothing moves, as mockup v3 did when he tried it (L10).
- Q6. The flat Rotate window's degrees field steps by 1°, and 15° with Shift, like the 3D one. The Diagram's Rotation slider is unchanged (L18).
- Q7. "Front view" for Home, Edit's "Set upright", and "Front view" for the Fold-step Pose's "from above" (L15).
- Q8. A general 3D turn's Diagram card has its picture and words and no symbol (L19).
- L29. Set upright in Fold's 3D Rotate window counts the press and shows no toast, because the toast covered the window's own Set upright, Cancel and Apply. Every other surface keeps its toast (section 2).

**Open, for the owner.**

- Q2. Should the letters of 3D steps, and Repeat's eye on 3D, follow the new default view? Built: they follow. The final PR lists every changed letter with its picture, so he answers with the cases in front of him.
- Q4. Wave 2: does picking a face to face you also make it the face that holds still in later folds? Asked before Wave 2 starts.

## Affected Areas

**Rust engine** (`crates/oristudio-fold/src`):

- `spatial/mod.rs:160-223`: tilt, Debug, `from_state`.
- `spatial/view.rs:23-49`: turned with `Arc` sharing.
- `spatial/flat.rs:67, 116, 229`: lay-back.
- `view.rs`: read only.
- `fold_file.rs:343, 400, 441-446`: export camera and marker.
- The op dispatcher that applies `turn` and `rotate` (found in A's first step).

**Rust bridge** (`crates/oristudio-fold-wasm/src`):

- `canonical.rs:152-168`: the fs1 `v:` key.
- `io/export.rs`.
- The scene wire for `view.tilt`.

**Fold document and file** (`apps/web/src/fold/document/`):

- `foldSequenceDocument.ts:369-438`: `FoldTurn3d`, `FoldRotate3dOp`.
- `foldSequenceFile.ts:371-404, 447-451`, and the writer near :1265.
- The engine wire types in `apps/web/src/fold/engine/`.

**Fold 3D pane** (`apps/web/src/fold/canvas/placed/`):

- `foldPlacedCamera.ts`;
- `foldPlacedViews.ts`;
- `foldPaneSwitch.ts`;
- `useFoldPlacedPane.ts`;
- `foldCameraFrame.ts`;
- `foldOrbitStore.ts`;
- `foldViewVerbs.ts`;
- new: `foldUpright.ts`.

**Rotate tool** (`apps/web/src/fold/tools/rotate/`):

- `rotateToolWindow.ts`;
- new: `foldTurnGimbal.ts`, `foldRotateRings.ts`, `useFoldRotateRings.ts`, `rotate3dToolWindow.ts`, `foldTurnCommit.ts`.

**Components:**

- `apps/web/src/components/fold/canvas/FoldPlacedPaper.tsx`;
- new: `FoldRotateRings.tsx` and its `.module.css`;
- `apps/web/src/components/fold/FoldToolWindow.tsx`;
- new: `FoldRotate3dFields.tsx` and its `.module.css`;
- `apps/web/src/components/ui/NumberField.tsx` (`bigStep`).

**Fold sequence, Repeat and words:**

- `apps/web/src/fold/sequence/foldSentenceStep.ts`;
- `foldSeenSides.ts`;
- `apps/web/src/fold/repeat/`: range refusal and camera predicates;
- the Rust Repeat range check.

**Diagram:**

- `apps/web/src/diagram/fold/foldPull.ts`;
- `foldStep3dCamera.ts`;
- `foldStepCapture.ts`;
- `useFoldStep3dPose.ts`;
- the Pose action labels;
- `apps/web/src/lib/steps/turn.ts`.

**Keyboard, analytics and i18n:**

- `apps/web/src/keyboard/shortcuts.ts`;
- `apps/web/src/analytics/events.ts` and `trackFold.ts`;
- `docs/analytics.md`;
- `apps/web/src/i18n/locales/*` (9 locales).

**Tooling and plans:**

- `scripts/perf-3d/`: `lib.mjs`, `browser.mjs`, the records page, and a new `rings` phase;
- `scripts/repeat-before-after.mjs`, only if it needs a words lane;
- possibly `scripts/diagram-dataset/run.mjs`, for Fold-linked cards;
- `implementation-plans/fold-3d-folds.md`: a pointer saying D9's table look is superseded, added after the snap branch merges.

**Not touched:**

- flat Fold tools;
- `apps/tauri`, unless the menu check says so;
- `components/panels/`.

## Checklist

### Step 0 (lead)

- [x] Snap branch pushed with its review fixed (d7a8e270f), as draft PR #751 into main.
- [x] `claude/fold-3d-hold-still`: main and the snap branch merged in; this plan replaces the old one in `implementation-plans/fold-3d-hold-still.md`; pushed without force.
- [x] Agent briefs follow section 11: worktree, setup, forbidden commands, Rust disk rules, Node 22 vitest, owner models in place.

### Wave 1, stage 1

#### Branch A — engine, wire, file (≈2.5 agent-days)

- [x] Check: find where `turn` and `rotate` ops are applied for flat and 3D states (`rg -n "Rotate" crates/oristudio-fold/src crates/oristudio-fold-wasm/src`); `rotate-3d` goes beside them. It is applied in the bridge's `apply_placed` beside them, and a flat parent's is refused in `resolve.rs`.
- [x] Check: whether `SpatialParts` is serialized anywhere; if it is, `tilt` gets `serde(default, skip_serializing_if = "Option::is_none")`. It is not (`Clone, PartialEq` only); the wire's `HomeView` carries the tilt with that attribute instead.
- [x] Check: how `unfold-to` chooses the result's view; the tilt follows the same rule. It takes the goal's view, so it takes the goal's tilt (`reversal.rs`).
- [x] Check: who reads `FOLD_STEP_MARKER` (`fold_file.rs:115-116`). Nothing reads its contents: `is_step_frame` checks the key is there, and only tests read the fields.
- [x] `SpatialParts.tilt: Option<Pose>`.
  - [x] Debug prints it only when present.
  - [x] `from_state` sets None.
  - [x] PartialEq and Clone include it.
- [x] `SpatialState::turned_3d(turn)`.
  - [x] Derived facts are shared through `Arc`.
  - [x] An identity tilt is stored as None.
  - [x] It is refused on a flat parent with a typed refusal (`SpatialRefusal::FlatParent`, `flat_parent`).
- [x] The `rotate-3d` op parses, applies and round-trips. Degrees become G = Ry(spin)·Rz(−leftRight)·Rx(frontBack), and tilt' = E⁻¹·G·E·tilt.
- [x] The lay-back helper is called in `to_flat`, in the 3D fold's flat landing before `landed_root`, and in `root_laid`. It is skipped when the tilt is None. Import CP after a tilted state reads the face-on view too.
- [x] The fs1 `v:` key composes the tilt (`canonical.rs:152-168`).
- [x] The FOLD export camera composes the tilt (`fold_file.rs:343`), and the marker gains `tilt` only when present (:441-446).
- [x] The scene wire carries `view.tilt` only when present, in the web's model frame. The engine's model frame is the web's (sheet units, y up, z up from the table), so the tilt crosses unconverted.
- [x] TS document types: `FoldTurn3d`, `FoldRotate3dOp`.
- [x] `OP_KEYS`, the reader and the writer. Each angle is a finite number in (−180, 180].
- [x] `foldHomeRotation(view)` composes the tilt; `foldUntiltedHomeRotation(view)` is added.
- [x] Rust tests.
  - [x] H' = G·H for a step.
  - [x] Turn over after a tilt gives F·H.
  - [x] Two turns compose.
  - [x] An identity tilt is stored as None.
  - [x] The step is refused on a flat parent.
  - [x] With a tilt of None, Debug, fs1 and the export match the same state built without the field. Debug and the marker by unit test; fs1 and the export by the before/after replay against the base build.
  - [x] Lay-back near +z, near −z, edge-on (keeps `flipped`), and None (skipped).
  - [x] Unfold to restores the goal's tilt.
- [x] TS tests.
  - [x] File round trip.
  - [x] The strict reader locks bad values.
  - [x] A wasm test: a `rotate-3d` sequence replays and its scene view carries the tilt.
  - [x] `foldHomeRotation` matches the engine's `v:` rotation.
- [x] Validation.
  - [x] `cargo fmt --check`.
  - [x] `cargo clippy -p oristudio-fold -p oristudio-fold-wasm --all-targets -- -D warnings`.
  - [x] `cargo test -p oristudio-fold -p oristudio-fold-wasm`.
  - [x] `npm --workspace @treemaker/web run build:wasm`: `build:oristudio-fold-wasm`, the one bridge this branch changes.
  - [x] Web lint and typecheck, and vitest for the touched files.
- [x] One review, one fix; branch pushed (`claude/fold-3d-hold-still-engine`). The fix round first merged the feature branch at 7bd0734d2 (main c60ce1c75: #750, #752–#755); its one conflict, the compound-fold and `rotate-3d` arms of the bridge's `apply_placed`, keeps both. The review had no must-fix; its four should-fixes are in:
  - [x] `flat_parent` has its own words, "Needs a 3D model", in 9 locales. The unsupported-step words were wrong for it: a newer build would not fold it either.
  - [x] A `rotate-3d` step is a turn: no number (`isTurnStep`), no page (`foldStepIsNumbered`), and a preview that reads nothing of its parent (`foldPreviewWants`).
  - [x] Rust tests: a fold and a precrease from a tilted state that stay 3D keep the tilt and the home, and make the same paper as from the state unturned; a fold that lands flat after a turn is seen face-on, with `up` read in that view (`spatial_return_import.rs`).
  - [x] Section 4, "Wire", corrected: the tilt crosses unconverted, and the pane is C's to wire.

#### Branch B — Facing you (≈2.5 agent-days)

- [x] Check: `rg -n "yaw|pitch|FOLD_TOP_VIEW|lookFrom|FACE_ON" apps/web/src/fold apps/web/src/diagram/fold scripts/perf-3d`. Classify each hit as either convention-free or hard-coded, and list them in the PR.
- [x] Check: the view cube's mapping. Front must give straight on; Top must give pitch 0.
- [x] Check: whether Fold's view verbs are in the menu bar (web or Tauri).
- [x] `FACING`, `FOLD_FRONT_VIEW`, `displayToOrbitDirection`, and the module docs.
- [x] `isTop` and the enter cases in `foldPaneSwitch.ts`.
- [x] The pane's initial view, `useOrbitCamera`'s initial view, and `topView`'s `lookFrom`.
- [x] The default-view rule (L9), on both paths.
- [x] Remove `lean`, `raised`, `leanYaw` and the old constants.
- [x] Front view and Reset view copy, in 9 locales; shortcut labels.
- [x] The Diagram's `'top'` uses `FOLD_FRONT_VIEW`; the Fold-step Pose label follows Q7, built as "Front view".
- [x] `fold-3d-folds.md` points here for D9's table look.
- [x] Bench.
  - [x] Absolute `CAMERA_ORBITS`.
  - [x] Angles per checkout.
  - [x] A camera-by-rotation path for the pixels phase.
- [x] Tests.
  - [x] `foldPlacedCamera` at `FOLD_FRONT_VIEW` equals main's top camera to 1e-12.
  - [x] Default-view cases: none raised; seen +x and up; seen −x and down; |seen x| < 1e-6.
  - [x] The switch enters from and leaves to the front view.
  - [x] A re-base keeps the eye with display y up.
  - [x] Re-pinned tests are listed in the PR, with the reason for each: #760's body, "Re-pinned tests, with reasons".
- [x] Validation: lint, typecheck, vitest (Node 22, `apps/web`), and `npm run i18n:check`.
- [x] One review, one fix; branch pushed (`claude/fold-3d-hold-still-facing`, fb3cafb4c). The fix round's sync first merged the feature branch at 7bd0734d2; its conflicts were #755's formatting and `.hashes.json`, regenerated with `i18n:stamp`. The review had no must-fix; its four should-fixes are in:
  - [x] The bench's README and Lane 6 say that across the two conventions only the 12 `fold-camera-*.png` compare; the Diagram Pose picture and `captures.mjs` scenes compare within one convention.
  - [x] Lane 7's base is the stage-1 feature tree; what stage 1 costs against main is read from the Node bench.
  - [x] Front view wears one icon in Fold's 3D view menu and a Fold step's Pose (`FrontViewIcon`; provisional, L15).
  - [x] Section 9 lists the orient of Fold-linked 3D cards captured before Facing you.

#### Stage 1 integration

- [x] B merged, then A, into the feature branch on local green: lint, typecheck, vitest, the two crates' tests, and `build:wasm`. Merged on `claude/fold-3d-hold-still-s1`, which the integration PR brings into the feature branch: B at fb3cafb4c, then A at 8859d4d41, each with `--no-ff`.
  - The one conflict was `.hashes.json`, where both sides appended keys to each target locale. Both sides' keys are kept, and the file is byte-identical to what `i18n:stamp` writes over the merged catalogs. `foldPlacedCamera.ts`, its test, the nine `tools.json` and this plan merged without a conflict: A changes the home camera and B the orbit's frame, and they meet only in `foldHomeOrient(home, …)`.
  - Green: eslint on the 54 changed web files, typecheck, `i18n:check`, `format:check`, and vitest over `src/fold`, `src/diagram` and `src/components/fold` (534 files, 6,677 tests); for the two crates, fmt, clippy `-D warnings` and their tests (1,187 passed). The fold bridge was rebuilt; it is the only bridge built from a changed crate.
- Stage-1 proof, against the feature branch's head before the merge (7bd0734d2), not main:
  - Lane 1: `diagram corpus: 0 of 420 steps changed; 9 problems already broken before`.
  - Lane 3: the harness exits 0 over the fixtures and the external corpus (152 files, 123,053 rows a side). Every row is identical, the 687 3D Repeats and each run's own checks included. The default eye the harness sends moved by 10° to 54° at every one of the 77 landed 3D states, so the new default view changed no 3D Repeat answer in these files.
- [x] Integration PR into the feature branch, merged: #760, as 5fe953a08.
- Until C lands, the pane shows a stored `rotate-3d` state untilted (section 4, "Wire"), while the card and Diagram cameras and the FOLD export already compose the tilt. Only a file can hold such a step before C, since no tool makes one.

### Wave 1, stage 2

#### Branch C — Rotate on 3D and Set upright (≈4.5 agent-days)

- [x] Check: the paper layers under `FoldPlacedPaper.tsx` clear transparent. The worker's frames do; the bitmap's canvas carried the ground, so while the rings are up the under canvas carries it and the bitmap's is off.
- [x] Check: the mesh positions and topology, with the drawn camera, are on the main thread for `frontmostFaceAt`. One call on the 956-face model must cost under 0.5 ms in Chrome and under 1 ms in WebKit; if not, cache a coarse coverage grid per settled camera. Median 0.13 ms in Chromium and 0.08 ms in WebKit, 3600 calls each: no grid. That was the 956-face model itself, not a larger one: its 956 faces are 1,543 triangles (the bench's record of that state, `restMesh.triangles`), and the cost runs with the triangles. Not timed again in the fix round.
- [x] Check: how the placed overlays stay in step with the worker's frames; the rings use the same route. The pane's `paint`; the rings through `foldRingsSource`, matched to the camera asked for.
- [x] Check: whether Fold's pane turns its 2D camera. It does not.
- [x] Check: what `viewport.cancel` does for Rotate today. It puts Rotate down and cancels the session's preview.
- [x] `foldTurnGimbal.ts`.
  - [x] `foldTurnMatrix`.
  - [x] `foldTurnOf`: at gimbal lock, frontBack is 0. Only at the lock itself, cos(leftRight) ≤ 1e-12; spin is read once front/back and left/right are undone, so a turn near the lock still lands where it was made.
  - [x] Ring frames.
  - [x] Snap: whole degrees, or 15° with Shift.
  - [x] Wrap into (−180, 180].
- [x] `foldRotateRings.ts`.
  - [x] Screen polylines.
  - [x] Hit test at 6 px and 22 px.
  - [x] Far halves score +3 px. The reach and the 3 px are CSS px at any DPR; a segment crossing between the halves is on its first sample's, where it is drawn and where it grabs.
  - [x] The coverage callback.
  - [x] Tangent mode.
- [x] `useFoldRotateRings.ts`: gestures, `pointerType`, Shift, the pending turn T, drag start and drag cancel.
- [x] `FoldRotateRings.tsx` and its module: the under and over canvases and a DOM pill, mounted in `FoldPlacedPaper.tsx`. Far halves are never dashed. The under canvas is in `FoldPlacedPaper.tsx`; the over canvas and the pill sit in `FoldPane.tsx`'s status slot, above the overlays.
- [x] 3D window.
  - [x] `rotate3dToolWindow.ts`: the fields, the five lines, and Set upright, Cancel and Apply.
  - [x] `FoldRotate3dFields.tsx` and its module.
  - [x] `FoldToolWindow.tsx` renders it on a 3D state.
  - [x] `NumberField` gets `bigStep`; the flat Rotate window's degrees field steps by 1°, and 15° with Shift (L18).
- [x] Pane.
  - [x] The home is `foldHomeRotation` of the whole `summary.view`, and `homeKey` includes the tilt; both read only `flipped` and `rotation` today (`useFoldPlacedPane.ts:305-308`).
  - [x] Frame key in `foldNextFrame`.
  - [x] Pivot from E.
  - [x] T composed on both the GPU path and the CPU path.
  - [x] The landing hand-off (`shownOrbit`).
  - [x] The switch drops a `turnFrom` within 1e-9 of its target. As `isFoldOrbitStill`: no turn left over past 1e-6 rad, the threshold the turn's own axis is read to. Only where the home camera turned: across a re-base, a picture kept off the turntable turns on to it as before, however little it rolls.
- [x] `foldTurnCommit.ts`: one `rotate-3d` step for T·P, as one undo entry, with analytics.
- [x] Set upright (section 6).
  - [x] `foldUpright.ts`: P from the orbit, T and P.
  - [x] The window's button with the Axis3d icon, and `fold.setUpright`.
  - [x] A press resets the fields and brings the orbit to the front view in the same frame.
  - [x] `announceUprightSet` on every press.
  - [x] The eye memo in `foldOrbitStore.ts`, used by Cancel, Esc and Undo, and cleared by the user's next eye move.
- [x] Reset view goes to the front view on a `rotate-3d` state and while a turn is pending (L28).
- [x] Analytics: `fold model turned`; `rotate_3d` added to the op kind; `docs/analytics.md`.
- [x] i18n in 9 locales.
- [x] Tests.
  - [x] Gimbal round trips, and the gimbal-lock case. Near the lock: a typed turn a millionth of a degree short reads back as typed, and a turn made near it lands within 3e-8 rad.
  - [x] Signs: top toward the eye, top to the right, counterclockwise from above.
  - [x] Snap and wrap.
  - [x] Hit-test boundaries.
  - [x] A covered far half does not grab.
  - [x] A tie goes to the near half.
  - [x] Tangent mode.
  - [x] Preview equals landing: for random T, P and orbits, the composed camera equals the landed state's camera to 1e-12. To 1e-12 for the fields' turn (6.7e-16 measured); after a press, to 3e-8 (1.3e-8 measured), since the step keeps its angles to a millionth of a degree.
  - [x] A press holds the picture to 1e-12, resets the fields, and composes again on a second press.
  - [x] Apply after a press and a ring tweak adds one step; nothing is recorded below 1e-7.
  - [x] Cancel, Esc, and Undo after the Apply put the eye back; an eye move after the press clears the memo.
  - [x] Reset view: the front view on a `rotate-3d` state and while a turn is pending; L9's view elsewhere.
  - [x] Esc and Enter route through the registry with focus in a field, on a button, and in a portalled menu.
- [x] Validation: lint, typecheck, vitest, `npm run i18n:check`, `build:wasm`, and one screenshot per behaviour. `build:wasm` was not needed: no crate changed, and the fold, CP and layer-spread bridges hash the same as the base's. Bench pixels against the base: 0 of 12 cameras differ on two models. The flat Rotate window matches the base in 112 views but for its step.
- [x] One review, one fix; branch pushed (`claude/fold-3d-hold-still-rotate`). The feature branch had not moved past 5fe953a08, so nothing was merged. The review's must-fix and its four should-fixes are in:
  - [x] Enter with Rotate in hand on a 3D state before the rings were up (the turn into 3D, a state's scene loading after an Apply or a step picked) queued the flat Rotate's commit, which then added a flat Rotate. Apply and Cancel are now registered whenever Rotate is in hand on a 3D state, and Set upright refuses until the rings are up, so Enter there never takes the flat path. A commit queued before its preview landed is let go when another step comes on screen, since Rotate's input outlives the change.
  - [x] `foldTurnOf` locks only at a quarter turn itself, cos(leftRight) ≤ 1e-12 read with `hypot`, and reads spin once front/back and left/right are undone. A typed {30, 89.999, 0} was stored as {0, 89.999, −30}, 9e-6 rad off; it now reads back as typed. With the lock that narrow, spin read from its own entries would land a turn made near the lock, cos(leftRight) between 1e-12 and 1e-8, up to 9.5e-4 rad off (measured on products, as after a press); read this way the worst left is the angles' rounding, under 3e-8 rad.
  - [x] The rings' reach and a far half's 3 px are CSS px at any DPR; the 3 px were drawn px, 1.5 CSS px at 2×. A segment crossing between the halves is grabbed as the half that draws it, its first sample's, and a lone sample's segment is drawn once.
  - [x] The switch lets a still `turnFrom` go only where the home camera turned; across a re-base the picture kept turns on as on the base.
  - [x] The far-half cost check: its 1,543 triangles are the 956-face model's own (corrected above).

#### Branch D — downstream (≈2.5 agent-days)

- [x] Check: where `turn` and `rotate` sit in the pull's grouping (#641).
  - Both end a merge group (`ENDS_A_GROUP`, `foldStepMerge.ts`), and each is a turn card between steps. `rotate-3d` was in neither list, so since A it could merge with the folds around it. All three kinds are now one predicate, `isFoldTurnOp`, which the path, the step pages, the engine preview, the merges, the pull, Send to Diagram, the canvas's pick depth (`useFoldCanvasVerbs.ts`) and the session fixtures' fake engine all read.
- [x] Check: Repeat predicates that compare cameras.
  - `viewEye` read only `flipped`; it now reads the full home, and its five callers follow. The spatial `turned` in `mirrorOperation` compares `seenFromBelow`, never `flipped` alone.
  - `flipsView` and the verification's flipped check (`repeatVerification.ts:228`) stay: they compare flat states, which keep no tilt. The crate's hits compare no two states' cameras.
  - The search missed one, because its pattern had no `viewTransform`: a view operation's mirror (`seen` in `mirrorOperation`) compared the two displays through each state's flat view transform, which has no tilt. Where either state is tilted it now reads them through each home camera (`displayFrameBetween`, `H_t·F·H_sᵀ`), and a Turn over whose mirror tilts the line of sight is refused; so is any Rotate seen through a tilt (`repeat_view_axis`, section 8). Untilted views keep the old path, so their answers are the same to the bit. Section 8's search now takes `viewTransform`.
  - `repeatAxisName` (`repeatWords.ts`, `seenAlong`) named an axis by `flipped` and `rotation` alone. It now reads the line through the home camera, tilt included, so a turn about the line of sight names axes as the same 2D rotation does. A sheet seen edge on is named as the crease pattern shows it. Untilted names are unchanged.
- [x] Check: `view.setUpright` in the Fold-step Pose does not already announce. It does not: `useOrbitCamera`'s `setUpright` neither says nor counts it.
- [x] The `rotate-3d` sentence and step label; pure turns read as their 2D kin; 9 locales.
- [x] The Diagram card for `rotate-3d`: a pure turn maps to its `TurnKind`; any other turn gets a picture-and-words card. Both the pull (`foldPull.ts:277-297`) and Send to Diagram's `targetOf` (`foldBrowserActions.ts:227-232`) take only `turn` and `rotate` as turns today. Since A, a `rotate-3d` step is a turn with no number, so until this lands the pull gives it the generic fold card, titled "Step" with no number.
  - Both ask `foldTurnTarget`. A path that ends on a general turn's card ends on that picture, with no Finished card after it.
- [x] Repeat refuses ranges that hold `rotate-3d`, with a typed refusal and copy; camera predicates use the full home.
- [x] `foldPlacedSides` takes the card's eye; cards drawn straight on read their letters there.
  - A `rotate-3d` state's cards start straight on, and so does the next fold's "before" card and the Pose's Reset (`foldStateHomeView`, L28).
  - Whether a state is seen straight on is one predicate, `foldStepLandsStraightOn`, beside `isFoldTurnOp` in `foldSequenceDocument.ts`. `foldStateHomeView` asks it. C's change to Fold's default view and Reset view on a `rotate-3d` state (`foldStateDefaultView`, L28) must ask it too, so a strip card's letters and the Diagram card's are read at one view.
- [x] Pose Set Upright announces (`useFoldStep3dPose.ts:147`), and so does the spread-camera Pose's (`useFoldSpreadCamera.ts`).
- [x] Tests.
  - [x] Sentence cases.
  - [x] Card kinds.
  - [x] The Repeat refusal.
  - [x] A face whose letter differs between straight on and the default view.
  - [x] Pose announce.
- [x] Validation: lint, typecheck, vitest, and `npm run i18n:check`.
  - Vitest over `src/fold`, `src/diagram`, `src/components/fold`, `src/components/diagram` and `src/lib/steps`: 573 files, 7,193 tests.
  - Proof against the stage-1 head (5fe953a08). Lane 1: `diagram corpus: 0 of 420 steps changed; 9 problems already broken before`; its 235 Fold-linked steps are skipped, and all of them are flat. Lane 3: the harness exits 0 over the fixtures and the external corpus (152 files, 123,053 rows a side); every row is identical, the 687 3D Repeats included, and the 29 ready ones land. Lane 4: the 79 3D steps (all in fixtures; the external corpus has none) say the same words in the strip, and on their cards at the home view and straight on.
- [x] One review, one fix; branch pushed (`claude/fold-3d-hold-still-downstream`, 483589869). The feature branch had not moved past 5fe953a08, so nothing was merged. The review's two must-fixes and five should-fixes are in:
  - [x] A view operation's mirror is read through each state's tilt, and `repeatAxisName` reads the home camera ("Check: Repeat predicates that compare cameras", above; `repeatTurn3d.test.ts`, `repeatWords.test.ts`).
  - [x] A 3D turn's 2D kin is read once, at the words' precision (`foldTurn3dAsSaid`): a turn within a hundredth of a degree of a 2D turn is that turn in its sentence, label, badge and Diagram card (`foldTurnTarget.test.ts`).
  - [x] `foldStepLandsStraightOn` in `foldSequenceDocument.ts`, which `foldStateHomeView` asks and C's default view must ask; stage 2's integration checks that the strip and the "before" card agree.
  - [x] `isFoldTurnOp` in the canvas's pick depth and the session fixtures' fake engine.
  - [x] Tests of the spatial `turned`: a valley mirrored between a state seen from above and one tilted past edge on becomes a mountain, either way; between equal tilts it stays a valley (`repeatTurn3d.test.ts`).
  - [x] The spread-camera Pose's Set Upright says and counts itself (`useFoldSpreadCamera.test.tsx`).
  - Validation: eslint on the changed files, typecheck, `i18n:check`, `format:check`, and vitest over `src/fold`, `src/diagram`, `src/components/fold`, `src/components/diagram` and `src/lib/steps` (575 files, 7,213 tests).
  - Proof against the stage-1 head (5fe953a08). Lane 3: the harness exits 0 over the fixtures and the external corpus (152 files, 123,053 rows a side); every row is identical, the 687 3D Repeats included, and the 29 ready ones land. No input holds a `rotate-3d` step, so no state in it is tilted. Lane 4: the 79 3D steps' rows are byte-identical to the run before the fix. Lane 1 was not run again: the fix changes no capture, paint, layout or staleness code, and the Diagram code it does change reads only Fold-linked steps, which Lane 1 skips.

#### Stage 2 integration

- [x] C and D merged into the feature branch on local green. Merged on `claude/fold-3d-hold-still-s2`, which the integration PR brings into the feature branch: C at 62a5711a2, then D at 6738d6a18, each with `--no-ff`, from the stage-1 head 5fe953a08.
  - C merged without a conflict. D had two. In `.hashes.json` both sides appended keys to each target locale; it was regenerated with `i18n:stamp` over the merged catalogs, and equals the three-way union of both sides' hashes, key for key. In `useFoldCanvasVerbs.ts` both sides added `rotate-3d` to the pick depth's turns, C as a third kind check and D as `isFoldTurnOp`; D's predicate is kept. This plan merged without a conflict.
  - Green: typecheck, eslint on every changed file, vitest over `src/fold`, `src/diagram`, `src/components/fold`, `src/components/diagram`, `src/components/ui`, `src/keyboard`, `src/analytics`, `src/i18n` and `src/lib/steps` (664 files, 7,997 tests), `i18n:check`, `format:check`, and `test:scripts` (107). No crate changed, and the wasm bridges are byte-identical to the stage-1 head's.
- [x] Check: for the fold after a `rotate-3d`, the strip's words and its "before" card say the same letters. Both must read the view `foldStepLandsStraightOn` gives: C's default view and D's cards. On the merge they did not: C's pane and D's Diagram card saw such a state straight on, but the strip's words, its card picture and Repeat's eye still read L9's default view, so the fold after a turn could be a Mountain in the strip and a Valley on its card. Every reader now asks `foldStepLandsStraightOn`:
  - the strip's sides (`useFoldPlacedSides` keeps a state's sides at both of its card's eyes, `foldCardEye`);
  - its card picture, whose source says `straightOn` and whose key names it;
  - `foldPlacedCardCamera` and `foldStateDefaultView`;
  - Repeat's eye, and its preview creases' letters;
  - C's pane and Import CP, through `foldLandedDefaultView`, which takes the predicate's answer instead of an op kind.

  `useFoldSequenceView.wasm.test.tsx` pins it ("says the fold after a 3D turn by the letters its Diagram card reads"): it failed on the merge and passes now.
- Stage-2 proof, against the stage-1 head (5fe953a08):
  - Bench pixels (`scripts/perf-3d`, `--only pixels`, Chromium): 0 of 12 captures differ on `raise-flap-3d.osf`, the bench model and the penguin.
  - A browser pass of the merged build (Chromium) on `raise-flap-3d.osf` and the penguin, with no console errors. A ring drag and Apply add one `rotate-3d` step, which the strip and the Step pane say, and on the penguin it lands as previewed, pixel for pixel. Set upright, Apply, then Undo puts the eye back, and Reset view after Set upright goes to the new upright, both with 0 pixels changed. Repeat over the turn is refused with its notice; where the range's start has no matching pair of sides, the window says that first. The Diagram's Add from Fold shows the turn as a picture-and-words card. A fold after the turn keeps the model turned, on `raise-flap-3d.osf`.
- [x] Integration PR into the feature branch, merged: #770, as 9411f58c8.

### Wave 1, stage 3 — proof and the final PR (≈2 agent-days)

- [x] The perf bench's `rings` phase and Lane 7's runbook (`claude/fold-3d-hold-still-perf`, 18acf79d4), merged into `claude/fold-3d-hold-still-s3`; only `scripts/perf-3d` and this plan.

- [x] Main merged into the feature at b4e6cbdd7, with `--no-ff`, on `claude/fold-3d-hold-still-s3` (188bdb55c). One file conflicted, `.hashes.json`, where both sides appended keys to each target locale. It was regenerated with `i18n:stamp` over the merged catalogs, and equals the three-way union of both sides' hashes, key for key (55,767 keys).
  - Where main's PRs meet stages 1 and 2, tests run both sides' code (bdd5e6870, c00f3ee12):
    - #759's Import CP Side, with stage 1's `rotate-3d` and Facing you: "Import CP’s dialog Side where 3D models face you" in `foldImportLayerOrder.wasm.test.ts`. After the sheet, a flat fold, a 3D fold and a 3D turn, an Apply showing the back lands showing the back, and the front the front; only the import whose Side was pressed stores `turnedOver`. After a standing root, the import keeps the side the folder sees, the turned model's after a turn, as stage 2's `foldImportUp.wasm.test.ts` asks of a turned model seen straight on. A sequence holding an import turned over and a `rotate-3d` step saves, reads back byte for byte, and replays to the same states.
      - After review, the Side test and the save, read and replay test also run after a 3D turn that shows the table's underside: spin 150°, with the root on the table and with it standing. There the import lays back face on from below (L13), so its Side composes with a view turned over. The quarter turns leave the table edge on, and the lay-back keeps the unturned view, so before this no test ran both sides' code on a lay-back turned over. Each import, with its Side undone, must land turned over in exactly these two cases. A mutation, since reverted, made `jump::land_after` read a stored turn-over as a side instead of a turn; an import's own landing and its replay both run that function. The two new cases failed and the file's 21 other tests passed.
    - #761's near miss, with stage 2's canvas verbs and Repeat: both sides' tests pass unchanged, among them "a near miss’s fix" and "never takes Rotate’s Enter on a 3D state down the flat path" (`useFoldCanvasVerbs.test.tsx`), `src/fold/repeat`, and `near_miss_scope.rs`.
    - #762's squash: the crate tests, `squash_drawn_plies.rs` among them.
    - #758's `NumberField` width, with stage 2's `bigStep`: "keeps its room while Shift steps a fractional field by its big step" (`NumberField.test.tsx`). `globalStylesheets.test.ts` and `liveSelectors.test.ts` pass, and `docs/analytics.md` lists both PRs' events.
    - #757's menu-bar text editing, with Enter and Esc in the 3D Rotate window: a focused angle field owns the menu bar's text editing and its own Enter and Escape; blurred, both keys are the window's (`useFoldCanvasShortcuts.test.ts`).
  - Green: `cargo fmt --check`; clippy with `-D warnings` and the tests of `oristudio-fold` and `oristudio-fold-wasm` (1,192 passed, 27 ignored); the fold bridge rebuilt; typecheck; eslint on the 186 `.ts`/`.tsx` files that differ from either parent; vitest over `src/fold`, `src/diagram`, `src/layer-order`, `src/components/fold`, `src/components/diagram`, `src/components/ui`, `src/keyboard`, `src/menus`, `src/analytics`, `src/i18n`, `src/lib`, `src/styles` and `src/workers` (888 files, 11,045 tests), and after L29 again with `SimulatorPanel.test.tsx`, `src/cp-workspace/folded` and `src/cp-workspace/inlineSimulation` added, Edit's surfaces that keep the toast (963 files, 12,059 tests); `i18n:check`; `format:check`; `test:scripts` (107).
- [x] L29: Set upright in Fold's 3D Rotate window counts the press and shows no toast (`countUprightSet`, 65e24af66). Every other surface keeps its toast.
- [x] Checked, not changed: stage 2's Valley fold by Axiom 2 on the last state of the penguin and of `raise-flap-3d.osf`, the paper's bottom-left corner onto the bottom edge's midpoint, both clicked on the crease-pattern pane. Main (b4e6cbdd7) does the same as the feature, so it is not this branch's to fix.
  - This is a different state from stage 2's proof line "A fold after the turn keeps the model turned, on `raise-flap-3d.osf`", and that proof stands. There, the model was turned 17° toward the back from step 1. The Valley fold by Axiom 2 after the turn committed: the strip read Sheet, Valley 90°, Rotate, 2 Valley, and the screenshot keeps the turned camera, its view cube as it was after the turn. That evidence is stage 2's browser record `s2-raise-b-record.json` and its screenshots, none committed. The engine pins keeping the tilt in `a_fold_from_a_state_turned_in_3d_that_stays_3d_keeps_the_tilt` (`spatial_return_import.rs`). Here, on the last state, the two picks lie on different planes, and stage 2's record of the last state with no turn (`s2-raise-noturn-record.json`) shows the same fold not taken there either.
  - The first pick is taken. The second, where the corner should land, is never offered: the pointer does not light over it, and neither a click nor an Option-click is taken. Nothing is said, and Enter adds nothing.
  - Why: the first pick fixes the plane (`foldPlacedPicking.ts:230-231`). After it, only planes whose paper touches every pick stay open (`foldPlacedOpenPlanes`, :378-412, asked at :529-534). On `raise-flap-3d.osf` the corner stands on the raised corner flap and the midpoint lies on the hinge between the halves, so no open plane has paper there. The hit then has no pick (:535-549), and the canvas's click returns without a word (`useFoldCanvasVerbs.ts:1127`; main's :1106). No refusal is made, so none is swallowed.
  - Picked the other way round, the midpoint first, on main's build: on `raise-flap-3d.osf` the corner is not offered either. On the penguin it is, and the line is refused with "This part is still joined along the marked crease, so it can’t fold on this line."
  - Open, for the lead: whether a click on paper no open plane holds should say so, as `fold-tools-on-3d-steps.md` asks of the 3D compound tools ("A later pick on another plane explains which pick to change", line 56).

Lanes 1–6 and 8 ran against main b4e6cbdd7 on stage 3's head b8723d427, which also passed `lint:web`, every web unit test (1,611 files; 20,462 tests passed, 1 expected failure, 30 skipped) and `build:web` with its scripts.

- [x] Lane 1: diagram corpus, 0 changed: `diagram corpus: 0 of 420 steps changed; 9 problems already broken before`. The 9 are one kind, on both sides: an aux line added inside its sheet leaves the picture as it was, but the step reads out of date. The corpus skips Fold-linked steps (235 here), which Lane 2 covers.
- [x] Lane 2: Fold-linked cards, 0 changed. 235 cards in 13 files, all folded flat, the only kind the inputs hold: 0 pictures changed (every bitmap and screenshot byte-identical) and 0 outdated flags; both builds show the same 3 cards out of date. Chromium at DPR 1. No input holds a Fold-linked 3D card, so section 8's changes to 3D cards and Pose rest on Lane 8 and the unit tests.
- [x] Lane 3: the Repeat harness exits 0, over the fixtures and the external corpus (152 files): 123,053 rows a side, every one identical. 3D rows: 687, all from `tests/fixtures/fold-examples`, 29 ready and 658 blocked on both sides, 0 differ, and the 29 ready recipes replay and land.
  - The default eye differs at all 77 3D parent states (Q2). A Repeat reads it only in R8, which sets an `up` in one recipe on each side (`raise-flap-3d.osf`, steps 1..1), and both sides set the same one.
  - No input holds a tilt, so the changes that act only on a tilt (`throughTilt`, `repeat_turn_3d`, the tilt-aware eye) rest on their unit tests.
  - The harness sets its exit code from `identical` alone, though its header also asks for `replaysLand`. Main has the same gap, and it made no difference here.
- [x] Lane 4: changed 3D letters listed: none. 81 3D steps (79 in nine fixtures, plus the penguin's Collapse and the bench model's fold) were compared on the letter, the strip's and the Step pane's sentences, the badge, the Operation row, the card sentence and the card words: 0 differ.
  - Only 3 letters depend on the view, all on one state of `raise-flap-3d.osf` (steps 2–4), and that face is seen from the front at both default views. Across the 34 3D states the default eye moved 15–54° (median 20°).
  - The inputs cannot show a letter changing: none holds a 3D Rotate step, and the external corpus has no 3D step.
- [x] Lane 5: FOLD export text byte-identical: 192 of 192 exports from 150 files (3,567 path steps; 45 exports have frames off the plane), and 2 of 2 for the owner models.
- [x] Lane 6: pixels identical at the converted cameras: 0 of 12 differ on `raise-flap-3d.osf`, the bench model and the penguin, at threshold 0. At the front view, every 3D card's bitmap and pane are identical after Home and Fit. Flat steps are identical, 22 of 22 across the flat-only, mixed and penguin sequences and `raise-flap-3d.osf`. Only the 3D default views differ, on purpose (L9).
- [ ] Lane 7: performance table against the stage-1 feature tree, Chrome and WebKit, with the `rings` phase; the desktop pass is done.
  - Measured with 18acf79d4's bench: base 5fe953a08 against 9411f58c8, both on main c60ce1c75 (`same-state.mjs` passed), 3 runs a side in ABBA order. Every phase with no tool in hand is within noise in both engines, except Chromium's switch back to 3D: +3 ms, with the two ranges 1 ms apart. The rings' control rows match the base.
  - Not met: in Chromium, an orbit of the bench model with Rotate in hand blocks the main thread for 627 ms a second more than the same orbit with no tool, with blocks up to 69 ms, and its present gap p95 is 67 ms against 21 ms. WebKit shows neither. Hover on a ring and the far-half batches draw no 3D frame in either engine. The rings redraw about twice per painted frame. Stage 4, below, fixes it.
  - The Node bench, main b4e6cbdd7 against b8723d427: the same states (the 3D scene byte for byte) and every timing's range overlaps. The Diagram capture's item count differs (94,151 against 94,127); each build takes its camera from its own default view, so stage 4 checks it at one camera.
  - Met after stage 4 (#772), in Chromium and WebKit: see its measurement below. What keeps this lane open is the desktop pass.
  - The desktop pass is the owner's.
- [x] Lane 8: QA in Chrome, Safari and a phone; before/after screenshots with a confidence level for each item. 15 items, none failed, in Chromium, WebKit, WebKit with the iPhone 14 profile, and Chromium with real touch: 180 pictures on a private page. No uncaught page errors; the only console error, on main too, is the update check's 403 from GitHub's rate limit.
- [x] Stage 4: the rings' cost on an orbit in Chromium.
  - [x] A Chrome trace of the orbit with Rotate in hand finds where the main thread's time goes: 2,063 ms of a 2,952 ms drag waiting on the GPU process inside the 2D canvases' flushes (1,124 flushes against 148 with no tool), as both rings canvases were drawn again the same at every pointer move besides once a frame (`--trace-rings`).
  - [x] The fix: the rings are drawn only when what they show changes (`foldRingsSource`, `FoldRotateRings`). What was run against 62466f666, every picture diff at threshold 0:
    - The implementer's run, at 980c7c2c8: 5 states (straight on, orbited, a ring hovered with its pill, a far half lit, a ring mid-drag with its glow) on the raise flap and the bench model, in Chromium and WebKit. The pane is byte-identical in all 20 pairs, and the pill (its ring, text, box and transform), the cursor and the window's field values are equal. The whole page is identical in WebKit. In Chromium it differs only inside two of the Rotate window's field rows, which differ between two runs of one build as well.
    - The review's run, at 20a606dd2, in Chromium on the raise flap: 16 states, 0 differ, with the pill's text and transform and the field values equal. The states: front, orbited, hovered, a far half lit, mid-drag, released, pending, a middle-drag pan, Set upright, Esc, a Shift drag (snapped to 15°), its pending turn, the window's Cancel, Spin typed 30 with Enter, Reset view with the turn pending, and Apply (the strip gains the Rotate step). Its script is `s4-review/pictures.mjs` and its captures are in `s4-review/pic5/chromium/raise-flap-3d/`, in the lead's scratchpad, none committed.
    - The bench's rings rows, in both engines, dropped none: the grab, hover, the far-half test, and Esc putting the turn back.
    - Unit tests: the source tells no one of a frame drawn already, and does tell of a Set upright, a pan, a zoom and a new turn or radius. Each canvas draws again for a frame that moves the rings, the ring lit or in hand, a theme change, its width on screen and a restored context, and never for the pointer moving along a ring. Moving the cache into a ref, or dropping the width from it, each fails one case (mutations, since reverted).
    - The verification's run, at 42077412e: on the raise flap and the penguin, from the set-orbit route's camera, 11 states in Chromium and in WebKit (straight on, orbited, a ring hovered with its pill, mid-drag with its glow, released with the turn pending, a Shift drag in 15° steps and its release, a covered far half neither lit nor taken, a clear far half lit and taken) and 6 in Chromium at a phone size with real touch events (straight on, orbited, a touch 12 px from a ring that takes it, and a mouse press there that orbits instead). 56 pairs, all byte-identical, with the pill, the field values and the pointer places equal, and no console error in either build.
    - Not run in a browser: WebKit for 7 of the 11 states the review added (the pan, Set upright, Esc, Cancel, a typed Spin, Reset view, Apply), and touch in WebKit. They rest on code reading: the gesture code is unchanged and reads the same `drawn` values.
  - [x] One review, one fix. Nothing had to change before measuring, and its three should-fixes were taken: test cases for a theme change and for the canvas's width on screen, the evidence above, and the open line below.
  - Open, for the lead: a ring drag in Chromium still blocks the main thread. On the bench model, one run a side against 62466f666, blocks over 12 ms went from 377.5 to 69.9 ms a second, the longest from 54.7 to 24.3 ms, in the implementer's run (980c7c2c8). In the review's run (20a606dd2) they went from 390.9 to 89.2 ms a second, the longest from 54 to 17.5 ms. The after trace of a 2,979 ms ring drag has 67 tasks over 12 ms, the longest 22.6 ms, and 1,381.5 ms of script in the main thread's 1,832.4 ms busy, with no GPU waits on the main thread. WebKit's ring drag did not change (43.9 to 45.3 ms a second). None of this is in the rings' canvases.
    - The likely cause, by code reading only: the rings take the press before the orbit (`FoldPane.tsx:248-252`), so `pressedViewRef` stays null (`useFoldPlacedPane.ts:1218-1221`). `checkSettled` (`:609-645`) therefore settles the frame at every whole-degree step of the drag, and each new `settled` rebuilds the picks' map (`useFoldPlacedPicking.ts:134-137`). The implementer's profile put about 600 ms of self time in that rebuild (`projectSpatialMesh`, the layer-spread package's `spatialVisibility`, `spatialScreenGrid`), and about 200 ms in the pill's layout effect, with the layout it forces.
    - The lead decides whether a ring drag should, like an orbit, wait for release before its frame settles. This goes into the final PR's open questions, and the performance table does not list the ring drag as fixed.
  - [x] Measured again: in hand less the control within noise in Chromium and WebKit, and no phase with no tool in hand moved. The Diagram capture compared at one camera.
    - 62466f666 against 42077412e, both on main b4e6cbdd7 (`same-state.mjs` passed), 3 runs a side in ABBA order, the 1-minute load 0.96–2.95 at each run's start. In Chromium the orbit with Rotate in hand blocks the main thread 0 ms a second, as its control does (613 before), and its present gap p95 is 21.1 ms against the control's 21.2 (68.2 before); in WebKit both stay within noise of the control. Every phase with no tool in hand is within noise in both engines. The ring drag in Chromium, still open: 99.5 ms a second in blocks over 12 ms (410 before), the longest 19.4 ms (53). The Diagram capture is identical to main's, items and digest, at each of three cameras (main's default view, the head's, and main's top view); each build at its own default differs, as the default view does (L9).
  - [x] Integration PR into the feature branch, merged: #772, as d71b8451c.
- [x] Final draft PR from `claude/fold-3d-hold-still` into main, with:
  - [x] the corpus line;
  - [x] the harness result;
  - [x] the letters list: none changed (Lane 4), so Q2 is asked without a changed case;
  - [x] the performance table, with the ring drag in Chromium as open, not fixed (stage 4);
  - [x] the screenshots;
  - [x] the open questions, stage 4's ring drag among them.
- [ ] The owner QAs it; `build:wasm` runs before any URL is shared.

### Wave 2

- [ ] Q4 answered; Wave 1 on main (#747 already is).
- [ ] Branch E: the `hold-still` op on a 3D parent.
  - [ ] Re-derived through `SpatialState::make` with the levelling rule from `re_base`.
  - [ ] The file reader and writer.
  - [ ] fs1.
  - [ ] Export.
  - [ ] Probe re-run on the penguin, in place.
- [ ] Branch F.
  - [ ] Picks on both panes, as #723 has them.
  - [ ] An exact preview by camera composition.
  - [ ] The verb, through the registry and the analytics layer.
  - [ ] Words, the Diagram card, and Repeat's refusal.
- [ ] Integration: the same lanes, then a final PR into main for the owner's QA.
