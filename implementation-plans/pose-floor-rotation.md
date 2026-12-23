# Pose: the floor under a step's model, and turning the model

## Goal

Bring Fold's floor and Fold's Rotate rings to the Diagram's 3D Pose view, for Edit-linked and Fold-linked steps shown folded in 3D:

- **The floor** shows where the table is under the step's folded model, as Fold's 3D pane shows it.
- **Turn Model** is a toggle in Pose's toolbar. It shows Fold's three rings on the model, and the Step pane shows three angle fields, so a step's model can be stood, tipped and spun freely.

Both are built once and shared with Fold, not copied.

Two bars hold throughout:

- **Nothing that exists today changes.** These stay identical before and after, proven by before/after runs on demand, never by goldens:
  - Fold's 3D pane, the floor and the rings included;
  - every stored Diagram picture, Fold-linked cards included;
  - Pose's pictures;
  - the Simulated and Spread views.
- **The floor is never in a picture.** It is a layer on screen. What Pose captures at a camera is what it captured at that camera before.

## Approach

### 0. Before any code

- **Line numbers** are at 34883531a. That is the head of #773's branch (`claude/fold-3d-hold-still`) and of this branch when this plan was written. #773's merge and main's merge into this branch will shift some of them, so re-find a line by its symbol.
- **#773 merges first.** Everything here stands on it:
  - the floor and its source (`apps/web/src/fold/canvas/placed/foldFloor.ts`);
  - the rings (`apps/web/src/fold/tools/rotate/`);
  - the frame callback's `drawn` argument, which says which mesh and settings a frame was drawn from (`apps/web/src/paper3d/useFolded3dMeshRuntime.ts:174`, :315).

  Once #773 is on main, the lead merges main into `claude/pose-floor-rotation` before Wave 1 starts.
- **The feature branch** `claude/pose-floor-rotation` holds only this plan when it is pushed. It is never force-pushed.
- **Owner models are read in place.** This covers the penguin, the 956-face bench model, and his Diagram files with Fold-linked cards. None of them ever enters the repo or becomes a fixture.
- **This plan supersedes two lines of `implementation-plans/fold-3d-hold-still.md`:**
  - L34 (:170) keeps the floor out of Pose;
  - the deferral at :793 lists "A floor anywhere but Fold's 3D pane (the Diagram, Pose, cards, OBJ)".

  Pose's 3D view now gets the floor. Cards, the Pages view, the exports and the OBJ export stay without it (L2). Wave 1 adds a pointer in that plan.

### 1. Decisions: the owner's words

Only these are decisions.

| When | His words | What it decides |
| --- | --- | --- |
| 2026-12-08 | "Can you tell me how large of a task it would be to add the floor rendering and like rotation to the three D pose view in the diagram workspace? And like whether we could like kind of cleanly do that without duplicating a bunch of code." | The scope: the floor and turning the model, in Pose's 3D view. Fold's code is shared, not copied (section 3). |
| 2026-12-08 | "Okay makes sense, yes please plan it." | His go-ahead to plan the sizing's approach: the floor first, then turning the model, after #773 merges. It is not a yes to each of the sizing's defaults. He answered two of them in the rows below; the rest are the lead's calls in section 2. |
| 2026-12-08, after #773 merged | Asked how a turn in Pose is saved: as you go, as an orbit already is, or held until Apply, as in Fold. He answered "As you go". | L3. Each ring drag is one undo step ("Adjust pose"), with no Apply and no Cancel. Until 2026-12-09 the plan read L13 from it, so after Set Upright the fields read the whole turn from the rest pose. His answer below replaced that. |
| 2026-12-08, after #773 merged | Asked whether the Simulated view gets the floor and turning in this plan. He answered "Leave it for later". | L5. The Simulated pose stays out (section 12). Its frames carry no camera, and on the GPU path no positions (`SimulatorFrameView`, `apps/web/src/simulator/useSimulatorRuntime.ts`), so it needs work in the simulator's worker, sized on its own first. |
| 2026-12-09, QA on the draft PR | Asked "Make Pose's Set Upright count like Fold's?" He answered "Yes, like Fold". He turned down the other way to it, saving the zero with the step (option A in the QA fixes). | L6, L11, L12 and L13 as they now read. The fields count from the pose the model had when the count started, as Fold's window counts from the pose it opened on: when Turn Model comes on, when another step opens, and when Set Upright runs; Reset starts it at the rest pose (View From Above did too, until QA round 3 took it out of Pose). Nothing new is saved. |
| 2026-12-09, QA round 3 | He asked "the view from above button seems to flip models upside down - waht is the point of it?" Asked "Remove View From Above from Pose?", he answered "Yes, remove it". | Pose drops View From Above on every step kind (QA round 3). The view cube's Top looks down instead, and Reset Pose followed by the cube's Top gives the view it gave. It reverses `fold-3d-hold-still.md` L15 for Pose only: Fold keeps its Top view, and `foldStateSeenFromAbove` (L20 there) still applies when the cube lands on a Fold state's top view. |
| 2026-12-08 (Fold) | "I think its not clear to me where the "table" is - can you actually render a semi-transparent floor plane? that way set upright actually looks like its changing something other than just the orientation of the 3 axis tools" (`implementation-plans/fold-3d-hold-still.md:61`) | Context, not a new decision: what the floor is for. Pose's floor is Fold's floor. |
| standing | "I never want to show a simpler / incorrect picture, worse performance is better than wrong" (`implementation-plans/fold-3d-hold-still.md:63`) | The floor and the rings are placed exactly, from the camera of the frame on screen. A cost is measured, never traded for an approximation. |

### 2. The lead's calls (he may overrule any of them)

The first five are the sizing's recommendations. He decided L3 and L5 (section 1). L1, L2 and L4, like every call after them, are the lead's. The investigators found nothing against any of them; what they found is handled by L11, L12 and L25.

- **L1 — The turn is stored in the step camera's existing `orient`.** There is no file format change. A turn of the model and an orbit are both written as a camera, the way the step already stores one (`FoldedFigureCamera`).
- **L2 — The floor is a layer on screen in Pose's 3D view, and nothing else.**
  - It never enters the worker's frame, a capture, a card, the Pages view, an export or the bench's paper pictures.
  - Cards are vector scenes rebuilt from the stored camera (`apps/web/src/diagram/capture/captureFolded.ts:411-439`), so a layer on screen cannot reach them.
- **L3 — A turn applies as you go.** His answer (section 1).
  - Each ring drag is one undo step.
  - Field edits that land within the view's 450 ms rest of each other are one step (`apps/web/src/diagram/capture/poseController.ts:154`, `apps/web/src/diagram/capture/settledTask.ts:30-33`).
  - There is no Apply and no Cancel.
- **L4 — Pose keeps its free orbit.** The floor and the rings are drawn from the camera with its roll folded into the orient (`withRollAbsorbed`, `apps/web/src/paper3d/orbit/simulatorOrbit.ts:247-255`). So a Shift-drag roll turns the model on a level floor, and nothing jumps when the view comes to rest (section 4).
- **L5 — The scope is the 3D Pose view of Edit-linked and Fold-linked folded-3d steps.** The Simulated pose is out, by his answer (section 1). The connected Spread view's perspective camera is out too, the lead's call.
- **L6 — A turn is measured from the count's zero (L13).**
  - The zero is the pose the model had when the count last started: where Turn Model came on, where another step opened, after Set Upright, or at the rest pose that Reset brings. The fields read 0 there.
  - An Edit-linked step's rest pose is no orient: the identity, where the held face's plane is the table.
  - A Fold step's rest pose is the orient of its state's home camera (`FoldStep3dView.home`, `apps/web/src/diagram/fold/foldStep3dView.ts:23-27`, :42).
- **L7 — Turn Model is a toggle in Pose's toolbar.**
  - It comes after Set Upright and wears Fold's Rotate icon, `RotateCw`.
  - Its state is a Diagram-scoped store field. It is off when a step opens from the list, and kept while walking steps.
  - It never waits on a capture.
- **L8 — The three fields show in the Step pane only while Turn Model is on and the step is open in Pose's 3D view.**
  - They are disabled until the live view is up, so they never pop in as it loads.
  - They come after the step's other Pose rows.
  - They never show in the Pages view's Layers inspector (`main`, `apps/web/src/components/diagram/DiagramStepPose.tsx:60-63`).
- **L9 — No keyboard shortcut.** R is Annotate's Rectangle (`apps/web/src/keyboard/shortcuts.ts:809`). A toggle used this rarely does not earn a key.
- **L10 — Escape.**
  - The gesture rung moves above Annotate's block (`apps/web/src/diagram/actions/diagramShortcuts.ts:300-301`), so it drops a ring drag in hand.
  - A second rung then puts Turn Model down before the detail closes, as Escape puts Annotate's tool down first (:312-316).
  - The Spread view's reveal-drag cancel (`apps/web/src/components/diagram/DiagramSpreadView.tsx:188-198`) comes alive in Pose by the same move. The PR names it.
- **L11 — A turn back to zero writes the zero's own camera.**
  - When the zero is the rest pose, that is the rest pose itself: an Edit-linked step gets no orient; a Fold step gets the home orient's own numbers.
  - When the count started at the step's stored camera, it is that camera's own orient; elsewhere, the orient the count started at (`poseTurnZero`). It is never a product that differs in the last bit.
  - Without this, `isDefaultRender` (`apps/web/src/diagram/actions/diagramLinkedPoseActions.ts:513-522`) and `sameCamera` (`apps/web/src/diagram/capture/poseController.ts:1790-1795`) treat an identity orient as different from none, and Reset would stay lit.
- **L12 — A memo keeps what the fields read at each pose they showed, and the zero then.** The angles cannot always be read back from the stored matrix: `foldTurnOf` reads left/right only in [−90°, 90°] (`apps/web/src/fold/tools/rotate/foldTurnGimbal.ts:113`). And once the zero has moved, an orient alone no longer says what the fields read at it.
  - The pose on screen keeps its angles while its orient matches within 1e-9: an orbit, the view cube's Top, the Other Side, a capture's echo. A roll is read again, from the same zero.
  - An undo or a redo brings back the angles the fields showed when the model was last in that pose, with the zero then. At a pose they never showed since the step opened in the view, the count starts again at 0.
  - The step's rest pose, come back to from outside (Reset, or an undo to it), always reads 0, even where the fields once read it otherwise from another zero.
  - It holds 100 poses, as many as the undo history holds steps (`MAX_HISTORY`, `apps/web/src/store/workspaceStore/slices/historySlice.ts:67`). It lives with the view and is never saved.
- **L13 — The count starts again at 0 where the model is, as Fold's window does.** His answer, "Yes, like Fold" (section 1).
  - It starts at the pose on screen, the model unmoved, when Turn Model comes on, when another step opens while it is on (L7 keeps it on while walking), and when Set Upright runs. Set Upright holds the picture and re-lays the floor as before; then the fields read 0, 0, 0 and the rings sit level.
  - Set Upright keeps its toast and saves the camera it saved before: the restart saves nothing.
  - Reset takes the model to the step's start, as before. The fields read 0 there.
  - The view cube's Top, the Other Side and a plain orbit keep the turn: the fields don't change.
  - The zero is not saved (he turned down saving it with the step). A turn is still a camera (L1).
- **L14 — Analytics.** `diagram picture posed` gains the action `turn_model`, with an `input` property: `rings`, `fields` or `mixed`. It is sent once per capture. The toggle itself sends no event.
- **L15 — Words.** Three new keys, `panels:diagram.pose.turnModel`, `turnModelNeedsView` and `turnHint`, go into all nine locales. The rings' and the fields' words reuse `tools:fold.rotate.*`.
- **L16 — Names.**
  - Shared modules drop the `fold` prefix.
  - `data-fold-*` attributes, `--ring-*` custom properties and i18n keys are kept through the moves.
  - `foldPlacedCamera.ts` and `foldPlacedSpread.ts` re-export what moved out of them under the old names, so none of their importers change.
- **L17 — Lint.**
  - `src/paper3d/` may not import `fold/`, `diagram/` or `components/`.
  - `src/components/paper/` may not import `fold/` or `components/fold/`.
- **L18 — The floor's look is a prop of the shared component, `ground`.**
  - `'pane'` is Fold's look, unchanged.
  - `'stage'` has no ground fill and a rim faded to transparent, with ink that reads on Pose's white stage and on `--bg-secondary`, in both themes.
- **L19 — Layering.**
  - The stage gets an underlay, under a positioned canvas, only when it is given one. The floor goes there, then the rings' far halves.
  - The near halves and the pill go through the viewport's overlay slot, under the view cube.
  - The annotation ghost stays over everything, as today.
- **L20 — The far-half coverage test runs on the CPU against the posed mesh,** as Fold's does (`apps/web/src/fold/canvas/placed/useFoldPlacedPane.ts:1083-1100`). Pose's GPU path has no picking (`apps/web/src/simulator/SimulatorViewport.tsx:210`).
- **L21 — `posedSpatialMesh` calls the shared posed-mesh helper** (`apps/web/src/cp-workspace/folded/folded3dSpread.ts:59-74`). This is a commit of its own, proven byte-identical.
- **L22 — Workflow.**
  - One feature branch.
  - Agent branches per wave, with one review and one fix per wave, and no loops.
  - An integration PR per wave into the feature branch, on local green.
  - He QAs the final PR into main, which merges once.
- **L23 — A ring has no cursor of its own, as in Fold.** The lit ring and the pill answer a hover.
- **L24 — The rings are centred where the view's orient turns the model.** They are sized at `FOLD_RING_RADIUS` (1.12, `apps/web/src/fold/tools/rotate/foldRotateRings.ts:41`) times the radius the view frames by. Agent E confirms both against the runtime: a ring drag must leave the rings where they are.
- **L25 — Past the top, the floor is drawn upside down with the model.**
  - The free orbit wraps pitch (`apps/web/src/paper3d/orbit/simulatorOrbit.ts:112`). Past the top the eye is still above the table, so the picture is correct.
  - No extra fade is added unless he asks.
  - From below the table, the floor fades out as Fold's does.
- **L26 — Real Safari and the desktop app are not gates.**
  - He waived the Safari check for #773 ("im fine without the safari check, kill it", 2026-12-08).
  - Both open windows on his screen, so each runs only if he agrees at the time.
  - Without them, Playwright's WebKit covers the compositing, and its compositor frames show the floor's perspective (Step 0).

### 3. The shared code: what moves, and where (Wave 1 Agent A, Wave 2 Agent C)

**The rule.**

- A module that moves whole is imported from its new home by every caller, Fold's included, and the old file goes.
- A Fold module that keeps Fold code re-exports what moved out of it, under its old names (L16). This covers `foldPlacedCamera.ts` (68 importing files) and `foldPlacedSpread.ts` (which the bench imports, `scripts/perf-3d/setup.mjs:75`).
- Every move is a commit of its own with no logic change, and its tests move with it.
- The exception is tests that need Fold's frames (`FOLD_TOP_VIEW`, `foldHomeOrient`, `FoldKernelFrame`, as `apps/web/src/fold/canvas/placed/foldFloor.test.ts:21-35` imports them). These stay beside Fold's code and import the moved module, because L17 keeps paper3d's tests from importing `fold/`.
- Fold's pane is proven pixel-identical after each wave (section 8, Lane 1).

About 1,700 lines of TypeScript move, plus their stylesheets.

**Wave 1 (Agent A): the floor.**

| From (at 34883531a) | To |
| --- | --- |
| `apps/web/src/fold/canvas/placed/foldPlacedCamera.ts`: `Vec3` :55, `IDENTITY` :57, `FACE_ON` :63 (exported now), `applyMat3` :65, `dot` :73, `cross` :77, `normalize` :81, `rotationAbout` :87, `displayToOrbitDirection` :197-199, `FoldOrbitAngles` :202-206, `rollMatrix` :257-261, `foldOrbitRotation` :267-272, `FoldHomography` :485, `foldHomographyMatrix3d` :614-617 | `apps/web/src/paper3d/roomCamera.ts`. Its names are `OrbitAngles`, `roomRotation`, `Homography`, `homographyMatrix3d`; the rest keep theirs. Re-exported from `foldPlacedCamera.ts`. |
| `apps/web/src/fold/canvas/placed/foldAskedCameras.ts` (68 lines, no imports) | `apps/web/src/paper3d/askedCameras.ts` |
| `apps/web/src/fold/canvas/placed/foldFloor.ts` (317 lines) | `apps/web/src/paper3d/paperFloor.ts` (`paperFloorSource`, `floorUp`, `floorHeight`, `PAPER_FLOOR_EXTENT`, and so on) |
| `foldPosedMesh` (`apps/web/src/fold/canvas/placed/foldPlacedSpread.ts:37-44`) | `apps/web/src/paper3d/posedMesh.ts` (`posedMesh`), re-exported |
| `apps/web/src/components/fold/canvas/FoldFloor.tsx` (60 lines) with `FoldFloor.module.css` (48 lines) | `apps/web/src/components/paper/PaperFloor.tsx` with `PaperFloor.module.css`. Agent A moves the `'pane'` look unchanged; Agent B adds `'stage'`. |

Then `posedSpatialMesh` calls `posedMesh` (L21). That commit's test compares the positions byte for byte. `posedSpatialMesh` keeps its own `null` for no spread.

**Wave 2 (Agent C): the turn.**

| From | To |
| --- | --- |
| `apps/web/src/fold/tools/rotate/foldTurnGimbal.ts` (194 lines, 21 importing files) | `apps/web/src/paper3d/turn/turnGimbal.ts` (`turnMatrix`, `turnOf`, `turnSnap`, `turnKept`, `TURN_RINGS`, `TurnRing`, `Turn3d`). `FoldTurn3d` stays in `foldSequenceDocument.ts` as an alias of `Turn3d`. |
| `apps/web/src/fold/tools/rotate/foldRotateRings.ts` (310 lines) | `apps/web/src/paper3d/turn/turnRings.ts` |
| `apps/web/src/fold/tools/rotate/foldRingsSource.ts` (129 lines) | `apps/web/src/paper3d/turn/turnRingsSource.ts` |
| `apps/web/src/fold/canvas/placed/useFoldRotateRings.ts` (214 lines) | `apps/web/src/paper3d/turn/useTurnRings.ts`. Its writes to Fold's pending turn (`foldTurnPending`, `cancelFoldRingDrag`: :14, :147, :182) become a target the caller passes; Fold passes its pending store, which stays in `fold/`. |
| `foldPointerInDrawnFrame` (`foldPlacedCamera.ts:446-457`) | `apps/web/src/paper3d/roomCamera.ts`, re-exported |
| `foldRingLabel`, `rotate3dControls`, `FoldRotate3dField`, `FoldRotate3dControls` (`apps/web/src/fold/tools/rotate/rotate3dToolWindow.ts:48-124`), with the degree steps they use (`rotateTool`) | `apps/web/src/paper3d/turn/turnFields.ts`. The window's own builder stays in Fold. |
| `apps/web/src/components/fold/canvas/FoldRotateRings.tsx` (304 lines) with its module | `apps/web/src/components/paper/TurnRings.tsx` with its module. The pill's angle comes in as a prop instead of from `useFoldTurnPending` (:14). |
| `apps/web/src/components/fold/FoldRotate3dFields.tsx` (67 lines) with its module | `apps/web/src/components/paper/TurnFields.tsx` with its module |
| `FoldPaneGesture` (`useFoldRotateRings.ts:17-21`) and `PaperPane`'s inline `gesture` type (`apps/web/src/cp-workspace/surface/PaperPane.tsx:120-125`) | `PointerGesture` in `apps/web/src/lib/pointerGesture.ts`. The lead adds the file before C and D fork; C retypes Fold's two uses, and D uses it for the viewport. |

**The bench.** Two of its paths need care:

- It tells a build with the rings by whether `apps/web/src/components/fold/canvas/FoldRotateRings.tsx` exists (`scripts/perf-3d/rings.mjs:29`, `scripts/perf-3d/browser.mjs:826-832`, `scripts/perf-3d/rings.test.mjs:116`). Agent C makes it accept the old path or the new one, so a base checkout from before the move still measures.
- Its selectors (`data-fold-rings`, `data-fold-ring-pill`, `browser.mjs:256-259`) are kept by L16.

### 4. The floor in Pose (Wave 1, Agent B)

**What is drawn.** Fold's floor, from Pose's camera. All of its rules come with it:

- Its height is the lowest point of the paper as drawn (`foldFloorHeight`, `foldFloor.ts:77-91`).
- Its extent is a disc of 1.6 r, and a frame whose corner comes within 0.1 of the eye draws none (:43, :46).
- It is not drawn within 5° of straight down, and is full from 20° (:49).
- It is drawn only while the eye is above its plane, fading from 6° to 1° (:52).

**The up axis, per step kind.** The floor's up in the model's frame is `orientᵀ·FACE_ONᵀ·ẑ` (`foldFloorUp`, `foldFloor.ts:67-69`), read from the step camera's orient:

- **An Edit-linked step** with no orient: the identity, which is the axis Pose's yaw already spins about (`apps/web/src/paper3d/orbit/simulatorOrbit.ts:13-17`). That is the held face's plane, as Edit lays the figure.
- **A Fold step**: its home orient, from `foldStateDiagramCamera` (`apps/web/src/diagram/fold/foldStep3dCamera.ts:55-71`). So the floor is the table Fold's pane shows for that state.
- A turn (Wave 2) or Set Upright changes the orient, and the floor lies under the new up.

**The roll, folded in (L4).** Pose writes a camera without roll. A Shift-drag, or the cube's ring, is kept in the orient (`DiagramPose3dView.tsx:148-153`), and the floor is placed from that kept camera:

- `kept = withRollAbsorbed(view)`;
- `room = roomRotation({ yaw: kept.yaw, pitch: kept.pitch, roll: 0 })`;
- `up = floorUp(kept.orient ?? IDENTITY)`.

The worker draws R = Roll·C·orient, with C the yaw-and-pitch rotation. That equals C·orient′, where orient′ = Cᵀ·Roll·C·orient (`simulatorOrbit.ts:243-244`). So R·up = room·ẑ:

- the floor stays level on screen while a roll turns the model on it;
- at rest, the stored camera places it exactly where the last live frame did.

A unit test pins both.

**The wiring.** It is the same route Fold's pane takes (`useFoldPlacedPane.ts:699-727` paints, :845-934 pushes).

- `pushCamera` (`apps/web/src/components/diagram/DiagramPose3dView.tsx:139-160`) works out the kept camera first, which is pure. It then asks the floor with the rotation the worker will draw, its room and its height, and only then calls `setCamera`.
- `present` (:93-96) tells the floor the camera and scene each frame was drawn at, in the same task as `presentBitmap`.
- The source matches a frame to its ask by rotation, within 1e-12, and by scene (`askedCameras`). So the floor moves with the frame on screen and never runs ahead of the paper.
- This lives in a hook, `apps/web/src/diagram/capture/usePoseFloor.ts`. The view stays a composition.

**Its height.**

- It is the least `up·(p − c)` over the mesh posed at the drawn spread: `posedMesh(mesh, drawn.settings.displacementScale)`, the amount Pose sets (`DiagramPose3dView.tsx:103-113`).
- It is cached by mesh, amount and orient, as Fold caches it (`useFoldPlacedPane.ts:819-832`).
- An orbit reuses the cached height. A roll changes the orient every frame, so the pass runs each frame during a roll. Wave 1 measures that (section 8, Lane 6). If it costs, the remedy is the exact one: the same least value taken over the posed mesh's convex hull, built once per pose.

**Where it is not drawn.** These follow from Fold's fade and are what the geometry says:

- From the Other Side the eye is under the table: `antipodalCamera` keeps the orient and turns the eye to the other side (`apps/web/src/paper3d/folded3dCamera.ts:135-146`). So the floor is not drawn there.
- From straight above, the view cube's Top, it is within 5° of straight down, so it is not drawn.
- Past the top it is drawn upside down with the model (L25).

**The `'stage'` look (L18).**

- Fold's floor sits on the pane's ground: `.floor` is filled with `--bg-primary`, and the disc's rim fades into it (`FoldFloor.module.css:8-14`, :31-32).
- Pose's stage is white whenever the step has a picture, whatever the theme, and `--bg-secondary` when it has none (`apps/web/src/components/diagram/DiagramStepDetail.module.css:33-46`; the hint's note, `DiagramPoseStage.module.css:39-44`).
- So `ground="stage"` has:
  - no fill;
  - a rim faded to transparent by a mask rather than painted in a colour;
  - a fixed thin ink, a module-local custom property, that reads on white in both themes, and is checked on `--bg-secondary` too.
- No token is added. The look is a data attribute inside `PaperFloor.module.css`, set by the prop.

### 5. The stage's layering (Wave 1, Agent B; Wave 2, Agents D and E)

**Today.** The stage (`apps/web/src/components/diagram/DiagramPoseStage.tsx:65-99`) is the positioned `.view`, holding in order:

- the final picture, if any (only the Spread view passes one: `DiagramSpreadView.tsx:329-339`);
- the viewport's fragment:
  - the canvas, which is not positioned (`DiagramPoseStage.module.css:21-27`);
  - the marquee, only with tool input;
  - the view cube, last, deliberately without a `z-index` (`apps/web/src/simulator/SimulatorViewport.tsx:988-1008`, `apps/web/src/paper3d/orbit/viewCube/SimulatorViewCube.module.css:9-11`);
- the annotation ghost, the readout and the hint.

**After (L19).** From the bottom up:

1. **The underlay**, a new `under` prop on `DiagramPoseStage`, rendered first:
   - the floor (Wave 1);
   - then the rings' far halves (Wave 2).

   While an underlay is given, the view carries `data-under`, and `.view[data-under] .canvas { position: relative; }` puts the canvas over it. The 3D view's canvas is transparent where there is no paper (`transparentBackground`, `DiagramPose3dView.tsx:197`).

   The floor's box is the view's, the frame its square is placed in, but nothing clips the square to it (`.floor[data-ground='stage'] { overflow: visible; }`): the view stops 56 px above the stage's foot to leave room for the toolbar, and the floor runs on under the toolbar to the stage's edges, which clip it as Fold's pane clips its floor. The toolbar, later on the stage, paints over it.
2. **The canvas.**
3. **The near halves and the pill**, through the viewport's new overlay slot (section 7), after the marquee and before the cube.
4. **The view cube.**
5. **The ghost, the readout and the hint**, as today.

**The Simulated and Spread views** pass no underlay, so their stage's markup and rules are unchanged by construction. The pixel lane still checks both (section 8, Lane 5). The Spread view's final picture is positioned, and today it paints over the unpositioned canvas (`DiagramSpreadView.module.css:15-24`).

### 6. Turning the model in Pose (Wave 2, Agent E)

**Turn Model, the verb (L7).**

- It is a new catalog id, `'turn-model'`, in `DiagramLinkedPoseActionId` (`apps/web/src/diagram/actions/diagramLinkedPoseActions.ts:55-68`). It is left out of the pose verbs, as `'set-upright'` is (:70-71).
- It sits in the folded-3d list right after Set Upright (:432-440), as a toggle, pressed while on. It is held, with the `turnModelNeedsView` hint, while no live view shows, as Set Upright is (:338-346).
- It never waits on a capture. Today `action()` refuses every run while a capture runs (:275, :302), so it gains an option for a verb that changes no picture. Read-only still disables it.
- Its icon is `RotateCw` in `LINKED_POSE_ICONS` (`apps/web/src/components/diagram/DiagramLinkedPoseControls.tsx:29-43`). That is Fold's Rotate icon (`apps/web/src/components/fold/FoldToolGlyph.tsx:194-195`; `apps/web/src/components/fold/FoldActionIcon.tsx:36-38`, "one icon for the one concept"). Pose's Rotate Right also wears it (:31), but only on a flat step's bar, never beside Turn Model. It renders as Spread Layers' toggle does (:125-127).
- **Its state.** A store field, `diagramPoseTurnModel`, sits beside `diagramAnnotateTool`:
  - type at `apps/web/src/store/types.ts:2543-2549`;
  - in `DIAGRAM_SCOPED_KEYS` (`apps/web/src/store/diagramState.ts:36-61`), initially false (:366);
  - setter beside :561 in `apps/web/src/store/slices/diagramSlice.ts`;
  - turned off by `openDiagramStep` when a step opens from the list (:810-826, :823).
- **Both kinds from one place.** An Edit-linked step's toolbar comes from the catalog through `useDiagramLinkedPose` (`apps/web/src/diagram/capture/useDiagramLinkedPose.ts:386-403`), and a Fold step's through `useFoldStep3dPose`, which builds the same catalog (`apps/web/src/diagram/fold/useFoldStep3dPose.ts:182-221`).

**The rings.** While Turn Model is on and the live view is up, the view draws Fold's rings:

- the far halves in the stage's underlay, over the floor;
- the near halves and the pill through the viewport's overlay slot.

They are asked before `setCamera`, as the floor is and as Fold asks them (`useFoldPlacedPane.ts:903-911`), and told each painted frame. The gesture comes from `useTurnRings` through the viewport's gesture slot, ported as it is:

- A press within reach of a ring takes it: 6 px for a mouse or a pen, 22 px for a finger (`foldRotateRings.ts:43-45`).
- A press that grabs none orbits, as today.
- Shift snaps a ring to 15°.
- A second finger drops the drag (`useFoldRotateRings.ts:141-166`).
- A covered far half does not grab (L20).

Each move sets the view's orient to the turn, keeping yaw, pitch and zoom, through the viewport's `setView`. The drag's hold joins the orbit's (section 7), so no capture starts while a ring is in hand. While the rings are up, the stage's hint says `turnHint` instead of the orbit hint (`DiagramPoseStage.tsx:96-98`).

**The fields (L8).**

- `TurnFields` shows three rows: Tilt front/back, Tilt left/right and Spin, each in its ring's colour. They go in the Step pane's Pose section, after a folded-3d step's other rows (`DiagramStepPose.tsx:189-207` for a Fold step, :231-298 for an Edit-linked one).
- A field commits as every `NumberField` does: on Enter, a blur or a step. A step moves by 1°, and by 15° with Shift.
- The open view publishes its turn, its readiness and a setter in a module store, `apps/web/src/diagram/capture/openPoseTurn.ts`, shaped like `openLinkedPose.ts:23-39`. The Step pane reads it by step id. So the pane needs no live view of its own, as it already does for the linked pose (`DiagramStepPose.tsx:82`).

**The turn's maths (L6, L11, L12, L13).** These live in `apps/web/src/diagram/capture/poseTurn.ts`, pure and unit-tested.

- G = Rz(spin)·Ry(leftRight)·Rx(frontBack), in the table's axes: Fold's gimbal (`turnMatrix`).
- `poseTurnOrient(turn, zero) = FACE_ONᵀ·G·FACE_ON·(zero ?? I)`. A zero turn returns `zero` itself (L11).
- `poseTurnOf(orient, zero)` is the gimbal's `turnOf` applied to `FACE_ON·(orient ?? I)·(zero ?? I)ᵀ·FACE_ONᵀ`.
- `poseTurnZero(orient, rest, stored)` is the zero of a count started at `orient`: the rest pose itself, or the stored camera's own orient, when `orient` is either within 1e-9; `orient` otherwise (L11).
- The memo (L12) is a list of `PoseTurnMemo` — an orient, the angles read there, the zero then, and whether it was the stored camera — with the pose on screen first.
  - `poseTurnRead` says what the fields read at an orient. While the orient is the head's, the head's angles. Where nothing is read yet, a count started there. For the stored camera come from outside the view: 0 at the rest pose; otherwise the angles and zero last read at that orient, or a count started there. Otherwise (a roll), the orient read from the head's zero.
  - `withPoseTurnRead` puts a reading first. A head that was never the stored camera gives way to it, so a drag's passing poses do not pile up, and an older reading of the same orient goes.
- `usePoseTurn` starts a count (`poseTurnStart`) when Turn Model comes on and when Set Upright runs (`restart`), and empties the memo when the view's step changes.
- `FoldStep3dPose` (`useFoldStep3dPose.ts:54-65`) gains the rest pose, `held.home.orient`. An Edit-linked step's rest pose is undefined.

**Commit and undo (L3).** Nothing new is added to the commit path; a turn is a camera, as an orbit is.

- **An Edit-linked step:**
  1. The view's `onCamera` calls `controller.orbit(camera, stored)` (`useDiagramLinkedPose.ts:308-311`).
  2. The view rests 450 ms (`poseController.ts:154`).
  3. `drainOrbit` (:1327-1355) runs the capture.

  While a ring is held, so is the orbit (`pressOrbit`, :1381-1395).
- **A Fold step:**
  1. `onCamera` offers the camera to the settled queue (`useFoldStep3dPose.ts:136-175`).
  2. `orbitDiagramFoldStep` (`apps/web/src/diagram/fold/foldStepActions.ts:367-379`) captures it.
  3. `poseAs` labels the undo step 'Adjust pose' (:271-297).

  A press holds the queue (`settledTask.ts:5-9`).
- So one drag is one capture and one undo step, and field edits within the rest are one.

**Escape (L10).** The ladder becomes:

1. the browser;
2. the anchor pick;
3. **the gesture in hand**: a ring drag goes back to where it began;
4. **Turn Model, if on**: off;
5. Annotate's rungs;
6. close the detail;
7. deselect.

Nothing is committed by a dropped drag:

- the camera then equals the stored one, so `controller.orbit` returns at once (`poseController.ts:1374-1379`), and the Fold queue cancels (`useFoldStep3dPose.ts:168-171`);
- a Fold step's capture is skipped when nothing changed (`foldStepActions.ts:282`).

**Registering the cancels.**

- The ring drag's cancel is registered through `registerDiagramGestureCancel` (`apps/web/src/diagram/useDiagramShortcuts.ts:137-142`), which holds one cancel at a time. That is enough here: the 3D view and the Spread view never mount together (`DiagramStepDetail.tsx:418-496`), and Annotate's canvas mounts only in Annotate (:393).
- `keyState` (`useDiagramShortcuts.ts:42-72`) gains Turn Model's state.

**Set Upright, Reset and the Other Side (L13).** Each moves the camera as before. Set Upright and Reset now start the count.

- **Set Upright** turns the live view (`useFoldStep3dPose.ts:212-216`, `useDiagramLinkedPose.ts:410-414`; `DiagramPose3dView.tsx:224-236`) and announces itself (`apps/web/src/lib/uprightFeedback.ts:33-36`). The view's registered `setUpright` then calls the turn source's `restart`, so the count starts again at 0 at the upright pose, the rings level. The restart reports no camera: the view's next rest captures the upright camera, as before. On a view already upright the press moves nothing, and the fields still read 0 after it.
- **Reset** writes `defaultCaptureCamera('front')` on an Edit-linked step (`apps/web/src/diagram/capture/linkedPose.ts:585-586`), and the state's home view on a Fold step (`foldStateHomeView`, `foldStep3dCamera.ts:79-81`). Either way the model goes to the step's start, where the fields read 0.
- **View From Above** left Pose in QA round 3, by his answer (section 1). Looking down is the view cube's Top.
- **The view cube's Top** keeps the orient (`useOrbitCamera.ts:329-334`), and so keeps the turn.
- **The Other Side** keeps it too (`folded3dCamera.ts:135-146`).

**Analytics (L14).**

- The view says why each camera moved: a ring drag or a field.
- Each commit path keeps the union of causes since the last capture and passes it to that capture's count: `trackPose` (`poseController.ts:220-240`) on an Edit-linked step, `poseAs` (`foldStepActions.ts:294-295`) on a Fold step.
- A capture is counted as `turn_model` when any turn fed it, and as `orbit` when none did.
- It is sent through `trackDiagramPicturePosed` (`apps/web/src/analytics/trackDiagram.ts:293-315`). `DiagramPoseAction` gains `'turn_model'` (`apps/web/src/analytics/events.ts:446-479`), and the `diagram picture posed` row gains `turn_model` and `input` (`docs/analytics.md:396`).
- Never an angle: the privacy contract keeps measured values out.

**Words (L15).** `panels:diagram.pose.*` sits in `apps/web/public/locales/en/panels.json:1571-1689`. Drafts:

- `turnModel`: "Turn Model".
- `turnModelNeedsView`: "Its live view isn't showing, so there is no model to turn" (beside `setUprightNeedsView`, :1627).
- `turnHint`: "Drag a ring to turn the model · Drag elsewhere to turn the view".

The fields' labels, tooltips and pill reuse `tools:fold.rotate.frontBack`, `leftRight`, `spin`, their `*Title`s and `ringPill`. All nine locales are translated, and `.hashes.json` is stamped (`npm run i18n:stamp`).

### 7. The viewport's optional input and overlay slots (Wave 2, Agent D)

`SimulatorViewport` is drawn at eight places in seven files:

- `DiagramPose3dView.tsx:190`, `DiagramPoseSimulatedView.tsx:153`, `DiagramSpreadView.tsx:358`;
- `SimulatorPanel.tsx:502`;
- `Folded3dWindowLayer.tsx:277`, `InlineSimulationLayer.tsx:565`;
- `ObjSpreadPreview.tsx:139`, :215.

Both new props are optional. With neither given, every path runs as today, and a test says so.

- **`gesture?: PointerGesture`.** It is asked first on each pointer event, before the tool input and the orbit:
  - down (`SimulatorViewport.tsx:841-895`), move (:897-914) and end (:916-938);
  - a lost pointer capture ends it as it ends the orbit (:944-946);
  - a double-click whose presses the gesture took does not reset the view (:950-952).

  This is the shape `PaperPane` already gives Fold's rings (`PaperPane.tsx:120-125`, :515-539).
- **`overlay?: ReactNode`.** It is rendered after the marquee and before the cube (:1006-1007), so the near rings sit over the paper and under the cube.
- **An outside hold in `useOrbitCamera`.** `sayHeld` (`apps/web/src/paper3d/orbit/useOrbitCamera.ts:261-267`) covers the orbit and the cube's ring today, and gains a hold the gesture sets. So `onGesture`, and through it `onOrbitGesture`, says a drag is held while a ring is. Both `pressOrbit` and the settled queue take one boolean, so the union is made in one place.
- **The Escape rung moves** above Annotate's block (`diagramShortcuts.ts:300-301`), with its tests: an Annotate drag still cancels first, and the Spread view's reveal drag now cancels in Pose.

### 8. What stays identical, and how each is proven

All proof is before/after, run locally on demand. The base is the feature branch before the wave's agents merge, which is main with #773; the after is the wave's integration head. There are no goldens and nothing runs in CI. No lane runs while another measured bench is running on the machine.

| Stays identical | Why | Proof |
| --- | --- | --- |
| Fold's 3D pane, with the floor and the rings in view | The moves change no logic (section 3), and Fold keeps its own layering and look (`ground="pane"`) | Lane 1, each wave |
| Every stored Diagram picture | The floor is a layer on screen; no capture path changes; a step without a turn keeps its camera | Lane 2 |
| Fold-linked cards | The same, and the Fold step's home camera is unchanged | Lane 3 (the corpus skips them, `apps/web/src/diagram/dataset/datasetCapture.ts:42`) |
| Pose's pictures, Chromium and WebKit | The floor and the rings never enter the worker's frame or the stored scene (L2) | Lane 4 |
| The Simulated and Spread views | They pass no underlay (section 5); with no `gesture` and no `overlay`, the viewport runs as today (section 7) | Lane 5 |
| Performance with Turn Model off | The floor costs a style write per painted frame and a cached height; the rings exist only while Turn Model is on | Lane 6 |

**What changes on purpose.** These are listed in the PR, not failed:

- the floor in Pose's 3D view;
- Turn Model, its rings and its fields;
- the `turn_model` count;
- Escape dropping a ring drag and putting Turn Model down;
- the Spread view's reveal drag now cancelling with Escape in Pose (L10).

**Lanes.**

1. **Fold's pane.**
   - Playwright drives Chromium and WebKit, base against after, through main's own drag path to the bench's 12 cameras, with the floor in view.
   - Wave 2 adds Rotate in hand (the rings), a hovered ring with its pill, and a ring drag stopped halfway.
   - Whole-page screenshots must be identical at threshold 0.
   - The bench's Fold phases with no tool in hand, and its `rings` phase, must be within noise. They run interleaved base and after, with the order turning about (`implementation-plans/fold-3d-hold-still.md:589-602`).
2. **The Diagram corpus.** Run `npm run diagram-corpus` (Node 22) on base and after. Its one-line summary goes in the PR. Expected: 0 changed.
3. **Fold-linked cards.** A scratchpad script, not committed, opens his Diagram files with Fold-linked cards in both builds. It compares each card's shown picture and its outdated flag, as `fold-3d-hold-still.md`'s Lane 2 does (:573-575). The files are read in place.
4. **Pose's pictures.**
   - The bench's stored Pose picture after its fixed drag (`scripts/perf-3d/browser.mjs:1274-1305`) must be identical in Chromium and WebKit:
     - Wave 1, with the floor in view through the drag;
     - Wave 2, with Turn Model on and no ring touched.
   - Pose's own canvas, at the same cameras, must be identical too. The floor lies outside it.
5. **The Simulated and Spread views.**
   - Stage screenshots must be identical in Chromium and WebKit for:
     - a Simulated step at rest;
     - a connected spread at rest, with its final picture;
     - a connected spread mid-drag.
   - Wave 2 adds the viewport's other users, each opened and orbited, identical: Simulate's pane, Edit's 3D window, the inline simulation and the OBJ preview.
6. **Performance.**
   - The 956-face model is read in place and timed in Chrome and WebKit, base against after.
   - Pose's `poseOrbit` and `poseRest` rows (`browser.mjs:1258-1273`) must be within noise with the floor in view.
   - Two new rows report their cost, with a control:
     - `poseRoll` (Wave 1): a Shift-drag, which runs the height pass each frame;
     - `poseRingDrag` (Wave 2): a ring drag, against an orbit drag of the same length.
   - One manual pass in the desktop app (`npm run dev:desktop`), only with his OK (L26).

### 9. New behaviour checks

- **Both themes.** The floor and the rings in light and dark:
  - on the white stage of a step with a picture;
  - on `--bg-secondary`, for a step with none.

  On Fold's pane the ring inks come from theme tokens (`TurnRings.module.css:9-18`). On Pose's stage, white whatever the theme, a dark theme's success and warning all but vanished (Wave 2's review), so there the rings, their pill and the fields' swatches take `ground="stage"`, as the floor does (L18), and wear fixed inks of the same hues (:34-40). Both themes are still checked on white and on `--bg-secondary`.
- **Touch.** WebKit with the iPhone profile, and Chromium with real touch:
  - a 22 px grab;
  - a press off the rings orbits;
  - a second finger drops a ring drag;
  - Turn Model off gives back every press to the orbit.
- **Real Safari, only with his OK (L26).** Safari on the iOS Simulator, on the dev server: the floor's plane, the rings, a ring drag and a roll.
- **WebKit's pictures come from its compositor frames.** Playwright's WebKit `page.screenshot` is a software paint that drops CSS perspective (`implementation-plans/fold-3d-hold-still.md:1432`), but its screencast frames keep it, as Chromium's do (Step 0). So a WebKit picture of the floor or the rings is read from the screencast.
- **The desktop app, only with his OK (L26)**, once per wave.
- **Pictures.** Before/after screenshots of the changed items only, with a confidence level for each, after `npm --workspace @treemaker/web run build:wasm`:
  - Wave 1:
    - an Edit-linked step and a Fold step at their default view, with the floor;
    - a Shift-drag roll mid-drag and at rest, with no jump;
    - after Set Upright;
    - from the Other Side, no floor;
    - from above, no floor;
    - past the top, upside down (L25).
  - Wave 2:
    - Turn Model on, at the default view and orbited;
    - a ring in hand with its pill;
    - a Shift snap;
    - a covered far half not grabbing;
    - a field typed, then Undo;
    - a turn back to 0 and Reset greyed out;
    - Escape mid-drag;
    - Set Upright with Turn Model on;
    - a phone's Step drawer with the fields;
    - Turn Model on in the dark theme, on a step with a picture and on one without, and a ring in hand there.

### 10. Supporting work

**Analytics.** Section 6 covers it. The event is placed by hand, because Pose's toolbar is not a menu action. There is no new event: `turn_model` is one more action on `diagram picture posed`. Its tests sit beside `trackPose` and the Fold step's `poseAs`.

**i18n.** Section 6 covers it: three keys in nine locales, and the stamp.

**Keyboard.** No shortcut (L9). Escape is section 6's ladder, implemented in the Diagram's shortcut executor (`diagramShortcuts.ts`), never as a `keydown` on a component.

**Tauri.** No shell change. Pose's verbs are not in the menu bar: there is no hit for `set-upright` or `view-top` in `apps/web/src/commands`, `apps/web/src/menus` or `apps/tauri/src-tauri/src`.

**CSS modules.**

- Every component that moves takes its module with it: `PaperFloor.module.css`, `TurnRings.module.css` and `TurnFields.module.css`.
- `DiagramPoseStage.module.css` gains the `[data-under]` rule.
- Each is a one-owner module already, so nothing moves out of global CSS and the ratchet does not move.
- Tests find the floor and the rings by their data attributes, never by a module class.

**Where code lives.**

- Pure geometry and sources go in `src/paper3d/`: `roomCamera.ts`, `askedCameras.ts`, `posedMesh.ts`, `paperFloor.ts` and `turn/`.
- Shared components go in `src/components/paper/`.
- The pointer gesture type goes in `src/lib/pointerGesture.ts`.
- Pose's bindings go in `src/diagram/capture/`: `usePoseFloor.ts`, `poseTurn.ts`, `usePoseTurn.ts` and `openPoseTurn.ts`.
- `DiagramPose3dView.tsx` and `DiagramStepDetail.tsx` only compose.

**Lint (L17).**

- `noPaper3dWorkspaceImports` (`apps/web/eslint.config.js:66-78`) gains `fold`, `diagram` and `components`. paper3d imports none of them today.
- A block for `src/components/paper/**` bans `fold/` and `components/fold/`. It already imports `diagram/` and `cp-workspace/`, so those stay allowed.

### 11. The build: steps, waves, sizes, workflow

**Step 0 (lead), before any wiring.**

1. Once #773 is on main, merge main into `claude/pose-floor-rotation`.
2. Run the WebKit compositing check. Pose's paper arrives as an `ImageBitmap` presented through a transparent `bitmaprenderer` canvas (`bitmapPresent`, `transparentBackground`; `SimulatorViewport.tsx:455-468`). Fold's floor has only ever been composited under a 2D canvas that draws the bitmap (`useFoldPlacedPane.ts:699-716`). So a scratch page, not committed, composes exactly what Pose will: a worker's bitmap with soft paper edges, over a DOM square placed by `matrix3d`, both updated in the same task each frame. It is checked in Playwright's WebKit for everything but the perspective, and in Chromium as the control. Safari on the iOS Simulator adds the perspective, only if he agrees at the time (L26). It passes when:
   - the paper's opaque pixels cover the floor, and its clear pixels show it;
   - the paper's soft edges show no fringe over the floor that they do not show over the plain stage;
   - a marker drawn at one point in both layers stays aligned in 20 screenshots taken mid-motion, so the floor never runs a frame ahead of the paper;
   - the floor never vanishes for a frame.

**If Step 0 fails, nothing is wired.** The lead brings him the pictures and one way to keep the rest of the plan: Pose draws its frames into a 2D canvas, as Fold's pane does, behind a viewport prop, proven pixel-identical to today's present. That adds about 0.5 agent-day, and it is his decision before Wave 1 goes on.

**Waves and sizes (agent-days).**

| Wave | Part | What | Size |
| --- | --- | --- | --- |
| 1 — the floor | Step 0 (lead) | Merge main after #773; the WebKit compositing check | 0.25 |
| 1 | Agent A | The floor's extraction (section 3), the posed-mesh dedupe, the lint, the plan pointer | 0.5–0.75 |
| 1 | Agent B, on A's head | The floor in Pose: `usePoseFloor`, the `'stage'` look, the stage's underlay, the `poseRoll` row | 0.75–1.25 |
| 1 | Review and fix | One review of A and B, one fix | 0.5–0.75 |
| 1 | Verification | Lanes 1–6 with the bench's floor capture; the floor's new-behaviour checks | 0.75–1 |
| 1 | **Total** | | **2.75–4** |
| 2 — the turn | Lead | Merge Wave 1; add `lib/pointerGesture.ts` | inside review time |
| 2 | Agent C | The turn's extraction, the shared rings, fields and hook, and the bench's either-path check | 1–1.75 |
| 2 | Agent D, beside C | The viewport's gesture and overlay slots, the outside hold, the Escape rung | 0.5–1 |
| 2 | Agent E, on C and D | Turn Model in Pose: the toggle, the rings, the fields, the turn's maths, Escape, analytics, words, the `poseRingDrag` row | 2–3 |
| 2 | Review and fix | One review of C, D and E, one fix | 0.5–0.75 |
| 2 | Verification | Lanes 1–6 with the bench's ring captures; the rings' new-behaviour checks | 1–1.25 |
| 2 | **Total** | | **5–7.75** |
| | **Both waves** | | **7.75–11.75** |

That is 1.5 agent-days over the single-pass figure he was given (6.25–10.25):

- 0.75 for building in two waves, each with its own review and verification;
- 0.25 for Step 0;
- 0.5 for the bench captures and rows the investigators found missing.

Agent E is likely toward its upper end, for the seams in section 6.

**The critical path** is about 7.25–10.75 days: Wave 1 runs in sequence, and in Wave 2 C and D run side by side before E.

**Workflow (L22).**

- Each agent works in its own worktree and pushes a branch:
  - `claude/pose-floor-rotation-a`, `-b`, `-c`, `-d`, `-e`;
  - B is cut from A's head, and E from C and D merged.
- Each wave gets one review and one fix, with no loops.
- The lead merges each wave into the feature branch through an integration PR, on local green. CI does not block; whatever it finds is fixed before the final PR.
- The final PR, `claude/pose-floor-rotation` into main, is a draft for his QA. It merges once.

**Agent briefs.**

- Worktree setup:
  - work in a worktree and switch to the agent's branch;
  - run `scripts/setup-worktree.sh`;
  - clone `apps/web/node_modules` too.
- Commands to avoid: rm, shell file edits, `cd ... &&`, and `npx -y`.
- Run vitest under Node 22 from `apps/web`.
- Run `npm --workspace @treemaker/web run build:wasm` before handing over any URL.
- Owner models and his Diagram files are read in place.

### 12. Deferred

- The floor in any picture: cards, the Pages view, the exports, the OBJ export (L2).
- The Simulated pose ("Leave it for later", L5) and the connected Spread view's perspective camera (L5). The Simulated pose would need the floor and the rings together, because without a floor a turn looks exactly like an orbit. It is sized on its own before anything is built.
- A turn stored apart from the camera (L1).
- A pending turn with Apply and Cancel (his "As you go", L3).
- A turntable for Pose (L4).
- A keyboard shortcut for Turn Model (L9).
- A switch to hide the floor, as in Fold (`implementation-plans/fold-3d-hold-still.md:793`).
- Renaming Fold's callers of the re-exported helpers (L16).
- The convex-hull height pass, unless `poseRoll` or `poseRingDrag` asks for it (section 4).

### 13. Unknowns

- How WebKit composites a transparent `bitmaprenderer` canvas over a `matrix3d` layer (Step 0).
- The point the view's orient turns the model about, and the radius it frames by. Agents B and E confirm both against the runtime (L24). The floor's extent and the rings' size hang on the radius.
- Whether `drawn.settings.displacementScale` is the amount the floor must pose the mesh at. It is expected from `DiagramPose3dView.tsx:103-113` and `useFolded3dMeshRuntime.ts:315`; Agent B's test checks it.
- Whether the upside-down floor past the top reads well (L25, a QA picture).
- Whether a 22 px touch grab leaves enough of a phone's stage to orbit (section 9).
- The height pass's cost on a large model during a roll or a ring drag (Lane 6).

### 14. Questions

Asked and answered on 2026-12-08: how a turn saves (L3) and the Simulated view (L5). Section 1 has his words. None are open. Every other fork has a default in section 2, which he may overrule.

## Affected Areas

**The shared 3D core (`apps/web/src/paper3d/`)**

- New: `roomCamera.ts`, `askedCameras.ts`, `posedMesh.ts`, `paperFloor.ts`, and `turn/` with `turnGimbal.ts`, `turnRings.ts`, `turnRingsSource.ts`, `useTurnRings.ts` and `turnFields.ts`, with their tests.
- `orbit/useOrbitCamera.ts`: the outside hold.

**Shared components (`apps/web/src/components/paper/`)**

- New: `PaperFloor.tsx` with `PaperFloor.module.css`, `TurnRings.tsx` with `TurnRings.module.css`, and `TurnFields.tsx` with `TurnFields.module.css`, with their tests.

**Shared helpers (`apps/web/src/lib/`)**

- New: `pointerGesture.ts`.

**The simulator viewport**

- `apps/web/src/simulator/SimulatorViewport.tsx`: the gesture and overlay slots, with tests for each user.

**Fold (moves only, no behaviour change)**

- `fold/canvas/placed/`: `foldPlacedCamera.ts` (re-exports), `foldPlacedSpread.ts` (re-export), `foldFloor.ts` and `foldAskedCameras.ts` (gone), `useFoldRotateRings.ts` (gone), `useFoldPlacedPane.ts`, `useFoldPlacedTurn.ts`, and the tests that keep Fold's frames.
- `fold/tools/rotate/`: `foldTurnGimbal.ts`, `foldRotateRings.ts` and `foldRingsSource.ts` (gone); `rotate3dToolWindow.ts`, `rotateTool.ts` and `foldTurnPending.ts` (imports).
- `fold/document/foldSequenceDocument.ts`: `FoldTurn3d` as an alias.
- `components/fold/canvas/`: `FoldFloor.tsx` and `FoldRotateRings.tsx` with their modules (gone); `FoldPlacedPaper.tsx` and `FoldPane.tsx` (imports).
- `components/fold/`: `FoldRotate3dFields.tsx` with its module (gone), and the Rotate window's importer.

**The CP workspace**

- `cp-workspace/surface/PaperPane.tsx`: `gesture` typed as `PointerGesture`.
- `cp-workspace/folded/folded3dSpread.ts`: `posedSpatialMesh` calls `posedMesh` (L21).

**The Diagram: Pose**

- `components/diagram/`: `DiagramPose3dView.tsx`, `DiagramPoseStage.tsx` with `DiagramPoseStage.module.css`, `DiagramStepDetail.tsx`, `DiagramStepPose.tsx`, `DiagramLinkedPoseControls.tsx`.
- `diagram/actions/diagramLinkedPoseActions.ts`: the toggle, and the option that never waits.
- `diagram/capture/`: new `usePoseFloor.ts`, `poseTurn.ts`, `usePoseTurn.ts` and `openPoseTurn.ts`; `useDiagramLinkedPose.ts` and `poseController.ts` (the cause of a camera).
- `diagram/fold/`: `useFoldStep3dPose.ts` (the rest pose, the cause) and `foldStepActions.ts` (the cause in `orbitDiagramFoldStep`).

**The store**

- `store/types.ts`, `store/diagramState.ts` and `store/slices/diagramSlice.ts`: `diagramPoseTurnModel`.

**Keyboard**

- `diagram/actions/diagramShortcuts.ts`: the Escape rungs.
- `diagram/useDiagramShortcuts.ts`: `keyState` and the ring drag's cancel.

**Analytics**

- `analytics/events.ts`, `analytics/trackDiagram.ts` and `docs/analytics.md`: `turn_model` and `input`.

**i18n**

- `apps/web/public/locales/*/panels.json` (nine locales): three keys.
- `apps/web/public/locales/.hashes.json`: the stamp.

**Lint**

- `apps/web/eslint.config.js`: the paper3d and components/paper boundaries.

**The bench (`scripts/perf-3d/`)**

- `rings.mjs`, `browser.mjs` and `rings.test.mjs`: the either-path check, `poseRoll`, `poseRingDrag`, and Pose's floor and ring captures.
- `README.md`: the new rows.

**Plans**

- `implementation-plans/pose-floor-rotation.md`: this plan.
- `implementation-plans/fold-3d-hold-still.md`: a pointer at L34 and the deferral at :793.

## Checklist

### Step 0 (lead)

- [x] #773 is on main; main is merged into `claude/pose-floor-rotation` and pushed without force. #773 merged as 63fbd6227; main merged in as 391601cc5, which differs from main by this plan alone (2026-12-08).
- [x] The WebKit compositing check (section 11) passes in Playwright's WebKit and in Chromium, with pictures (Safari on the iOS Simulator only with his OK, L26). If it fails, stop and bring him the pictures and the 2D-canvas fallback. All four criteria hold in WebKit 26.4 and Chromium 148 at device scale 1 and 2, on a scratch page that is not committed: a worker's bitmap with soft edges, presented through a transparent `bitmaprenderer` canvas over a `matrix3d` floor, both written in one task. No fringe, lag or missing floor was seen in any frame. Two WebKit results rest on a second measure, chosen after the first missed by about a level, all within 2 px of the paper's edge, in compressed frames: opaque and clear paper by an exact JPEG block test (the preset bound was 4 levels; 6 to 8 edge pixels came out at 4.1 to 5.3), and the soft edges at scale 2 over all 64 JPEG block phases (at most 4.1; one pixel was 6.1 against a bound of 6 on the preset 16). WebKit was judged on its compositor frames (its screencast), which draw CSS perspective as Chromium does. It is Playwright's WebKit `page.screenshot`, a software paint, that drops the perspective: a square tilted 60° under `perspective(400px)` comes out with edges of 200 and 200 px there, and 166 and 254 px in both engines' compositor frames. Safari was not run (L26).
- [x] Agent briefs follow section 11: worktree, setup, forbidden commands, Node 22 vitest, `build:wasm` before a URL, owner files read in place. Wave 1's briefs carried each: a worktree and branch per agent; build inputs cloned copy-on-write from a base tree whose nine wasm bridges were built from its own sources; no rm, shell edits, `cd` or `npx -y`; vitest under Node 22 in the web workspace; the penguin, the bench model and the Diagram corpus read in place. The wave changes no Rust, so the bridges every agent served were current.

### Wave 1 — the floor

#### Agent A — the floor's extraction (0.5–0.75 agent-days)

- [x] `paper3d/roomCamera.ts`: the helpers from `foldPlacedCamera.ts` (section 3), re-exported there under their old names. No logic change. bc5648697; the bench reads `FACE_ON` in either file (`scripts/perf-3d/lib.mjs`, with a test of both layouts).
- [x] `paper3d/askedCameras.ts` from `foldAskedCameras.ts`; `foldFloorSource` and `foldRingsSource` import it from there. ad55408f7; the floor's source is `paperFloorSource` since the next commit.
- [x] `paper3d/paperFloor.ts` from `foldFloor.ts`, with unprefixed names. Its tests move, except those needing Fold's frames, which stay in `fold/` and import it. fb5573887: the source's 3 tests moved to `paperFloor.test.ts`; the 8 in Fold's frames stay in `fold/canvas/placed/foldFloor.test.ts`, sharing `paperFloor.testSupport.ts`'s cameras.
- [x] `paper3d/posedMesh.ts` from `foldPosedMesh`, re-exported from `foldPlacedSpread.ts` (the bench's `setup.mjs:75` keeps working). 241c66cf8; the bench's entry bundles with all 54 of its exports.
- [x] `components/paper/PaperFloor.tsx` with its module, from `FoldFloor`. `ground="pane"` is the only look, and `data-fold-floor*` is kept. `FoldPlacedPaper.tsx:64` and `FoldPane.tsx:245` mount it. 697f09773; on `raise-flap-3d` at the default camera the floor's placement, the paper and the floor-hidden pane match `pose-base-dist` in every run, and a pair matches at threshold 0, though the floor's rim rasterizes up to 2 levels differently from run to run on either build.
- [x] `posedSpatialMesh` calls `posedMesh`, in its own commit, with a byte-for-byte test (L21). d35a7372c: two fixtures at four amounts, and the test passes on the code before the change too.
- [x] Lint: the paper3d boundary gains `fold`, `diagram` and `components`; `components/paper` bans `fold/` and `components/fold/` (L17). fe3913028: 33 import probes behave as meant, `diagram/fold/` stays open to `components/paper`, and both folders lint clean.
- [x] The pointer in `implementation-plans/fold-3d-hold-still.md` at L34 and :793. 8f0b5a2c9, one sentence appended to each of the two lines.
- [x] Each move is a commit of its own. Lint, typecheck and the moved tests pass. Push `claude/pose-floor-rotation-a`. Typecheck and eslint clean; vitest 2073 passed and 3 skipped in 165 files over the five folders, and 87 in `fold/tools/rotate` and `styles`; `test:scripts` 137 of 137; `format:check` clean.

#### Agent B — the floor in Pose (0.75–1.25 agent-days, on A's head)

- [x] `PaperFloor`'s `ground="stage"`: no fill, a rim masked to transparent, and its own thin ink (L18), as a data attribute in its module. 5b302934d: the ink is `rgb(128 134 142 / 0.24)`, a line's contrast 1.30 over white and 1.25 to 1.40 over every theme's `--bg-secondary`; Fold's pane floor's computed style matches `pose-base-dist` in light and dark.
- [x] `DiagramPoseStage`'s `under` prop and `data-under`; `.view[data-under] .canvas { position: relative; }` (section 5). 03e9947ba: the floor, then the canvas, then the cube, the ghost, the readout and the hint, in the order they come.
- [x] `diagram/capture/usePoseFloor.ts`: the source, the ask before `setCamera` with the kept camera's room and up (section 4), and painted frames from `onFrame`'s camera and `drawn`. 41681ce17: the posed mesh is cached by mesh and amount, and its height by posed mesh and up, so an orbit reuses the height and a roll measures it again.
- [x] `DiagramPose3dView`: `pushCamera` works out the kept camera before `setCamera`; `present` tells the floor; the floor mounts in the underlay. 84e74ed3e. Its check measured the view, not the stage, and missed that the floor stopped in a hard line at the view's foot, 56 px above the stage's, where the toolbar sits (the review). 35c192ead lets it run on to the stage's edges (section 5). Measured again over the whole stage, the toolbar's band included, in Chromium at 1440x900 and DPR 2, on `raise-flap-3d` and an Edit-linked folded-3d step, in light and dark, with a stored picture and without one (`--bg-secondary`, by taking the stage's `data-picture` off in the page): every pixel that differs from `pose-base-dist`'s lies inside the floor's projected square; none differs from the Other Side or above; the floor's lines carry on across the view's foot; inside the view no pixel moved by more than one level from the build before the fix, bar one on the cube's edge. The stage's scrollable size grows past its box, and it never scrolled (`scrollTop` and `scrollLeft` 0 in every shot, and after tabbing through the toolbar). e5692d1d7: while the view is down the floor goes with its stage (`PoseFloor.hide`), so a stage that comes back shows none until its first frame.
- [x] Confirm the radius the view frames by, for the floor's extent (L24), and that `drawn.settings.displacementScale` is the spread drawn. The worker frames by `folded3dMeshPayload(mesh).radius`, which is `folded3dFrameRadius(model)`, at `camDist = 3.2·r` (`camera.ts:216`, `:257`), so the floor's half-extent is 1.6 r; `drawn.settings` is the settings the frame's message carried, whose `displacementScale` the shader multiplies the field by (`meshRenderer.ts:662`, `:797`). `usePoseFloor.test.ts` pins both.
- [x] Tests:
  - [x] The placement from the stored camera equals the last live frame's after a roll (L4). `usePoseFloor.test.ts`, with the floor level through the roll and under the paper after Set Upright.
  - [x] The floor's up per step kind: no orient, and a Fold home orient. The Fold state as folded, turned over and tilted.
  - [x] Not drawn from the Other Side or from above. For both kinds of step.
  - [x] Drawn upside down past the top (L25). Its corners are those of `(yaw + π, −pitch)` turned half a turn.
  - [x] The Simulated and Spread views' stage has no `data-under`. `DiagramPoseSimulatedView.test.tsx` and `DiagramSpreadView.test.tsx`.
  - [x] A capture's scene is unchanged with the floor mounted. `DiagramPose3dView.test.tsx`, with the shared mesh's positions.
  - [x] No floor on a stage that comes back after the view was down, until a frame is painted into its canvas; the camera last asked is asked again. `DiagramPose3dView.test.tsx` (ready, the worker's error, then a new model loading) and `usePoseFloor.test.ts`, e5692d1d7.
- [x] The bench: Pose's floor capture, and the `poseRoll` row. 96f42b5b2: the fixed drag goes down the stage, so the floor shows at its end; Pose's canvas and stored picture match `pose-base-dist` at threshold 0 on `raise-flap-3d` in Chromium; on the 956-face model a roll's pointer move is 0.2 ms, as its control's (one run). 141a33e46 keeps the floor's layer before and after `poseOrbit` and `poseRest` (`poseOrbitFloor`, `poseRestFloor`, the review); in one run of the diagram phase on `raise-flap-3d` in Chromium, its timings not read, all four are shown at opacity 1 on this branch and null on `pose-base-dist`.
- [x] Push `claude/pose-floor-rotation-b`. Typecheck and eslint clean; vitest 1766 passed and 2 skipped in 125 files over `diagram/capture`, `components/diagram`, `components/paper`, `paper3d` and `styles`; `test:scripts` 137 of 137; `format:check` clean.

#### Review and fix (0.5–0.75 agent-days)

- [x] One review of A and B together. One must-fix: in Pose the floor stopped in a hard line at the view's foot, above the toolbar. Two should-fixes: the floor kept the last mesh's placement on a stage that came back after the worker failed, and the bench did not record the floor around `poseOrbit` and `poseRest`.
- [x] One fix. No second review. 35c192ead, e5692d1d7 and 141a33e46, pushed to `claude/pose-floor-rotation-b`. Fold's pane, which the new rule does not match (`ground="pane"`), differs from `pose-base-dist`'s in 7 px by one level on `raise-flap-3d` at the default camera, with the same floor placement; Agent A's repeated runs of one build differ by up to 2. Typecheck and eslint clean; vitest 3131 passed and 3 skipped in 242 files over `components/paper`, `diagram/capture`, `components/diagram`, `paper3d`, `styles`, `components/fold`, `fold/canvas/placed` and `cp-workspace/folded`; `test:scripts` 137 of 137; `format:check` clean.

#### Verification (0.75–1 agent-days)

- [x] Lane 1: Fold's pane identical, with the floor in view, in Chromium and WebKit; its phases within noise. f6ddbc92c against `pose-base-dist`, base–head–head–base, the whole page at the 12 cameras by the pane's own drags from Top view, the floor shown at 8: `raise-flap-3d` and the 956-face model 0 px in every pair in both engines; the penguin 0 px across builds but for one run an engine that differs from its own build's other run as much (a Chromium base run's floor rasterized 21,471 px apart at one camera, a WebKit head run without the hover marker, 1,399 px, at another); paper bitmaps and floor styles identical everywhere. Lane 6's Fold phases and rings within noise in WebKit; in Chromium Zoom came out beyond (−1% fps, +2% worker frame) and three more runs a side of open, orbit and zoom put it within (46.9 against 46.8 fps, 20.6 against 20.7 ms).
- [x] Lane 2: the Diagram corpus. Its one-line summary goes in the PR. `diagram corpus: 0 of 420 steps changed; 9 problems already broken before` (Node 22; before 63fbd6227, which differs from 7bed8fd2c by this plan alone).
- [x] Lane 3: Fold-linked cards, by the scratchpad script, with his files read in place. 235 of 235 cards in 13 files: pictures and bitmaps identical; chips, statuses and outdated flags unchanged (232 current and 3 stale in both builds).
- [x] Lane 4: Pose's stored picture and canvas identical, in Chromium and WebKit. The bench's diagram phase on `raise-flap-3d` and the 956-face model: the canvas (2048×1424) and the stored picture (512×512) 0 px in both engines, with the floor shown at the fixed drag's end and through `poseOrbit`, `poseRest` and the roll after (no floor layer before).
- [x] Lane 5: the Simulated and Spread views' stage identical. A Simulated step at rest, and a connected spread at rest with its final picture and mid-drag, base–head–head–base: 0 px in all six pairs in Chromium and WebKit; neither stage has a floor layer.
- [x] Lane 6: `poseOrbit` and `poseRest` within noise; `poseRoll` reported; the desktop app pass if he agrees (L26). The 956-face model, 3 runs a side interleaved, 1-minute load 2.2–4.0 at each phase: Pose orbit 25.0 against 25.3 fps in Chromium and 15.9 against 15.9 in WebKit, its release and the resting drag within, the floor shown through both drags after; the roll 29.6 fps against its control's 27.6 in Chromium and 17.9 against 16.9 in WebKit, as on the base (29.6 and 27.6; 18.0 and 17.0). The desktop app was not run (L26).
- [x] Section 9's Wave 1 pictures, with a confidence level for each, in both themes (Safari on the iOS Simulator only with his OK, L26). 64 before/after pairs, Chromium and WebKit, light and dark, a Fold step and an Edit-linked step, with and without a picture: from the Other Side and from above identical; the default view, the roll mid-drag and at rest (the floor unmoved on release), Set Upright and past the top differ, in Chromium only inside the floor's square (high confidence). These WebKit pictures are `page.screenshot`s, which drop CSS perspective (its compositor frames keep it: Step 0), so their floors read for presence and layering only (medium; low for Set Upright and past the top). Safari and the iOS Simulator were not run (L26).

#### Integration

- [x] An integration PR from A and B into `claude/pose-floor-rotation`, merged on local green: lint, typecheck, unit tests and `build:web`. #784, merged as dd7c5d019 on the verification's full checks of f6ddbc92c; the commits after it change only this plan. CI was still running.

### Wave 2 — turning the model

#### Lead, before forking

- [x] Wave 1 is merged into the feature branch. dd7c5d019.
- [x] `apps/web/src/lib/pointerGesture.ts` is added and pushed, so C and D fork from one definition. The file already held the app's pointer-gesture helpers (the drag threshold and the pointer count), so `PointerGesture` joins them there rather than starting a new file.

#### Agent C — the turn's extraction (1–1.75 agent-days)

- [x] `paper3d/turn/turnGimbal.ts`, `turnRings.ts` and `turnRingsSource.ts` from Fold's modules, with unprefixed names. `FoldTurn3d` becomes an alias of `Turn3d`. 436a83478, 7c5381add and 3bf2bd2bd. `FoldTurn3d = Turn3d` is in `foldSequenceDocument.ts`. 30 tests moved beside the core (15, 10 and 5). The 9 that need Fold's named views or file format stay in `foldTurnGimbal.test.ts` (3) and `foldRotateRings.test.ts` (6), sharing helpers from `*.testSupport.ts`.
- [x] `paper3d/turn/useTurnRings.ts` from `useFoldRotateRings.ts`. The pending turn becomes a target the caller passes; Fold passes `foldTurnPending`. 03250af32. The target is `TurnRingsTarget`, with `dragging()` and `cancelDrag()`. Fold passes `FOLD_TURN_RINGS_TARGET` (`foldTurnPending.ts`), which reads the pending store and calls `cancelFoldRingDrag` where the hook did. Fold's 7 tests stay beside Fold's code with that target, and 4 new tests drive the hook with a fake one.
- [x] `foldPointerInDrawnFrame` moves to `roomCamera.ts`, re-exported. c5beab469. It is now `pointerInDrawnFrame`, and `foldPlacedCamera.ts` re-exports it as `foldPointerInDrawnFrame`. Its test moved to `roomCamera.test.ts` with every assertion intact.
- [x] `paper3d/turn/turnFields.ts`: the ring label, the field descriptors and the degree steps. i18n keys unchanged. 78ebd5bcc. It holds `turnRingLabel` and `turnControls`, and the keys are still `tools:fold.rotate.*` (`i18n:check` passes). The window's builder stays in `rotate3dToolWindow.ts`. The degree steps went to `turnGimbal.ts` instead (`TURN_DEGREES_STEP`, `TURN_DEGREES_BIG_STEP`), because `turnSnap` takes the big step and the fields import the gimbal. `rotateTool.ts` re-exports them under their old names for the flat window.
- [x] `components/paper/TurnRings.tsx` and `TurnFields.tsx` with their modules. `data-fold-*` and `--ring-*` are kept, and the pill's angle is a prop. 5846f48ba and 38b991cfe. `TurnRingsOver` takes `turn`. Fold passes its pending turn through `FoldTurnRingsOver`, so a turn renders the near half and the pill, never the pane. New tests cover the pill, `FoldTurnRingsOver` and the fields.
- [x] `FoldPaneGesture` and `PaperPane`'s `gesture` are retyped as `PointerGesture`. a445e874e. The two had the same shape, and `FoldPaneGesture` is gone.
- [x] The bench's either-path ring check (`rings.mjs:29`, `browser.mjs:826-832`, `rings.test.mjs:116`). 7388e5734. `RINGS_SOURCES` names both paths, and `checkoutHasRingsOf` accepts either. A test covers both layouts and a checkout with neither. `test:scripts` 138 of 138.
- [x] Each move is a commit of its own. Fold's tests pass unchanged. Push `claude/pose-floor-rotation-c`.
  - Ten commits. In every Fold test only names, imports and line breaks changed; no assertion did. Tests that need no Fold frame moved beside the core.
  - Typecheck and eslint clean. Vitest over `fold`, `components/fold`, `paper3d`, `components/paper`, `cp-workspace/surface` and `cp-workspace/folded`: 4206 passed, 10 skipped and 1 expected fail, in 420 files. `test:scripts` 138 of 138; `format:check` clean.
  - Pixel proof on `raise-flap-3d` with Rotate up: at rest, a ring hovered with its pill, and a drag stopped at −13°. Five runs per build, interleaved with `pose-w2-base-dist`.
  - With the floor hidden, all ten runs are identical at rest and hovered.
  - Every other difference is at most a level, or a tool-window row drawn a px off. Each also shows within one build, and in every state some base and head runs match at threshold 0.
  - Floor styles, pills, fields and paper digests are identical in every run.

#### Agent D — the viewport's slots (0.5–1 agent-days, beside C)

- [x] `SimulatorViewport`'s `gesture` prop: asked first on down, move and end; a lost capture ends it; a double-click it took does not reset. On a press it is asked after the `interactive` gate, as `PaperPane` asks Fold's after `blocked` (`SimulatorViewport.tsx:901-910`), then first on move (:966), release (:985-988) and lost capture (:1017-1020); a double click on either of the last two presses it took keeps the view (:1028-1032). Eight tests in `SimulatorViewport.slots.test.tsx`.
- [x] `SimulatorViewport`'s `overlay` prop, after the marquee and before the cube. Rendered at `SimulatorViewport.tsx:1087`, with no box of its own; two tests read the layers' order.
- [x] `useOrbitCamera`'s outside hold, joined in `sayHeld`. `setOutsideHold` (`useOrbitCamera.ts:214`, :450-456) is joined with the orbit and the ring at :277-282 and let go on unmount (:463); the viewport sets it on a press the gesture takes and clears it when that pointer is released, cancelled or loses its capture, whatever the gesture answers (`SimulatorViewport.tsx:862-878`). The hold and double-click tests fail with the change taken out.
- [x] The Escape gesture rung moved above Annotate's block, with its tests. `diagramShortcuts.ts:306`; Annotate's rung tests unchanged; four new tests, of which the three ladder and hook ones fail on the old rung. In Chromium, Escape in a flat connected spread's reveal drag closes the detail on the base and keeps it open on the head, whose release then commits nothing (0 px against before the drag).
- [x] Tests: with neither prop, each of the eight render sites behaves as today. `SimulatorViewport.slots.test.tsx` drives the viewport with each site's props (ten rows: the eight, a flat spread, Simulate under Orbit), and the sites' own suites pass unchanged. In Chromium against `pose-w2-base-dist`, base–head–head–base, the Simulated and Spread views and Simulate's pane, at rest and orbited, are 0 px in every pair; Simulate folded to 60% is 0 px in 9 of 10 runs, the tenth a head run that differs from the other head run by as much as from the base.
- [x] Push `claude/pose-floor-rotation-d`. f03135b22, 00fa35d46 and 1ce91b60d, then this tick.

#### Agent E — Turn Model in Pose (2–3 agent-days, on C and D)

- [x] The store: `diagramPoseTurnModel`, scoped, reset when a step opens from the list. 41a057ad9. It is one of the Diagram's scoped keys (`diagramState.ts:49`). `openDiagramStep` puts it down only when the detail was closed (`diagramSlice.ts:828`), so walking the steps and switching between Pose and Annotate keep it. It is view state: never history, never unsaved work (`store.test.ts:11592`). Escape asks `isDiagramTurningModel` (`diagramState.ts:97`), not the flag.
- [x] The catalog: the `'turn-model'` toggle after Set Upright; never waits; held without a live view. The `RotateCw` icon. e5d0a7581, `diagramLinkedPoseActions.ts:367-380`.
  - It sits between Set Upright and Spread Layers, on a folded-3d step only, with `waits: false`.
  - It is held only from turning on while no live view shows, never from turning off, as Spread Layers is, so it can always be put down.
  - `DiagramLinkedPoseControls.tsx:43` gives it `RotateCw`.
- [x] `diagram/capture/poseTurn.ts`: `poseTurnOrient`, `poseTurnOf`, the zero rule (L11), the memo (L12). Unit-tested, round trips included. e5d0a7581.
  - `poseTurnOrient` (:41) returns `rest` itself for a zero turn.
  - `poseTurnShown` (:67) keeps the angles last set while `poseTurnOrient(memo, rest)` matches the orient to 1e-9. Replaced on 2026-12-09 by the memo of readings, `poseTurnRead` (QA fixes).
  - 13 tests in `poseTurn.test.ts`, including round trips from no orient and from a rest pose.
- [x] The rest pose: none for an Edit-linked step, `held.home.orient` for a Fold step (`FoldStep3dPose` gains it). e5d0a7581. `FoldStep3dPose.rest` (`useFoldStep3dPose.ts:65`) is `held?.home.orient` (:268), and the Edit-linked hook passes none. `DiagramStepDetail.fold3d.test.tsx:345` checks that the view is handed the state's home orient.
- [x] `diagram/capture/usePoseTurn.ts` and `openPoseTurn.ts`; the view's rings through the underlay and the overlay slot; the gesture slot; the CPU coverage test (L20); the stage hint. 293dbf4bc, on 09d7765ab.
  - `pushCamera` asks the turn source before `setCamera` (`DiagramPose3dView.tsx:185`), and the source is told of each presented frame (:132). So the rings are drawn at the frame on screen, as the floor is.
  - The far halves go in the stage's underlay after the floor (:239). The near halves and the pill go in the viewport's `overlay` (:276-279), and the press in its `gesture` (:275).
  - The coverage test is Fold's CPU test, moved to `paper3d/paperCoverage.ts` and asked of the posed mesh.
  - While the rings are up, the hint replaces the orbit's (:245-252). Like the orbit's, it shows for a mouse only.
  - The open view publishes its turn and its setter by step id (`openPoseTurn.ts`).
- [x] Confirm the rings' centre and radius against the runtime (L24). The worker frames by `folded3dMeshPayload(mesh).radius`, about `mesh.center`. The rings are drawn at the frame the worker presents, at 1.12 times that radius, in the room of the kept camera's yaw and pitch.
  - `usePoseTurn.test.ts:206-278` checks this with the runtime's own camera (`drawnCamera`, `toViewSpace`, `projectViewPoint`):
    - the model's centre is drawn at the same px under every turn;
    - the spin ring, seen face-on, is round about that centre;
    - every vertex lies inside the radius;
    - a front/back or a left/right drag leaves the rings it should where they are.
  - Chromium, my build, on step 7 of the Diagram corpus's `box.osf`, an Edit-linked 3D step:
    - after a −6° front/back turn, the rings' canvases are the same px for px;
    - after a +5° left/right turn, left/right keeps 99.8% of its px and spin 99.97%, losing only where front/back, which turns with the model, crosses them. Front/back keeps 3.5%.
- [x] The Step pane's fields after the step's other Pose rows, disabled until the live view is up (L8). d260d5154.
  - `DiagramPoseTurnFields` reads `useOpenPoseTurn(stepId)`. It shows after a Fold step's rows (`DiagramStepPose.tsx:209`) and an Edit-linked step's (:304-305), only while Turn Model is on.
  - The fields are held and empty (`value: null`) until a frame is on screen.
  - A field commits through the open view's setter.
  - The Layers inspector never lists them.
- [x] Escape: the ring drag's cancel registered; Turn Model's rung (L10). 7221700de.
  - While Turn Model is on, `usePoseTurn.ts:339` registers `cancelDrag` through `registerDiagramGestureCancel`.
  - The next rung (`diagramShortcuts.ts:321-323`) puts Turn Model down when `isDiagramTurningModel` (`useDiagramShortcuts.ts:57`, :132).
  - In Chromium, Escape with a ring in hand puts the turn back (−20° to −15°), the release commits nothing, and Turn Model stays on.
- [x] Analytics: `turn_model` with `input`, through both commit paths; `events.ts`, `trackDiagram.ts`, `docs/analytics.md:396`. f78174cd6.
  - `DiagramPoseAction` gains `turn_model` (`events.ts:464`). `DiagramTurnModelInput` is `rings`, `fields` or `mixed` (:504), and `trackDiagramPicturePosed` sends it as `input` (`trackDiagram.ts:319`).
  - With every camera, the view says what turned the model since it last showed the stored camera.
  - The Edit-linked path carries that through `controller.orbit` (`poseController.ts:1403-1412`) to `trackPose` (:233-259).
  - The Fold path carries it through the settled queue (`useFoldStep3dPose.ts:148-188`) to `orbitDiagramFoldStep` (`foldStepActions.ts:381-395`) and `poseAs` (:277-310).
  - Only an enum is sent, never an angle.
- [x] Words: three keys in nine locales; `i18n:stamp`. 3ad578e10. `turnModel`, `turnModelNeedsView` and `turnHint` are under `panels:diagram.pose`. `.hashes.json` is stamped.
- [x] Tests, for both step kinds: 58 new tests in 14 files, from e5d0a7581 to cfdb1c198.
  - [x] One ring drag is one undo step. Edit-linked: `poseController.test.ts:1711`. Fold step: `DiagramStepDetail.fold3d.test.tsx:365`, one capture, which `poseAs` makes the one 'Adjust pose' step.
  - [x] Escape mid-drag leaves no step. The same two tests, and `usePoseTurn.test.ts:385`.
  - [x] A field commit within the rest is one step. `poseController.test.ts:1747` and `DiagramStepDetail.fold3d.test.tsx:402`.
  - [x] A turn back to 0 writes no orient on an Edit-linked step, and the home orient on a Fold step. `usePoseTurn.test.ts:334` and :345, `poseController.test.ts:1779`, and `DiagramStepDetail.fold3d.test.tsx:425`, where Reset Pose is held again.
  - [x] Reset drops the turn; the cube's Top and the Other Side keep it. `usePoseTurn.test.ts:562` and :546. Since 2026-12-09 it starts the count at the rest pose (L13, QA fixes). View From Above did the same until QA round 3 took it out of Pose.
  - [x] Set Upright re-reads the fields. `usePoseTurn.test.ts:478`. In Chromium on `raise-flap-3d`, after Set Upright from a −15° front/back turn, the fields read −60.9047°, 22.521° and −159.6394°. Superseded on 2026-12-09: Set Upright starts the count at 0 (L13, QA fixes).
  - [x] The count is sent once per capture. `poseController.test.ts:1622` and `foldStepPose.test.ts`, with the Fold step's capture tests above.
- [x] The bench: the `poseRingDrag` row and Pose's ring captures. 1b3dc550e.
  - Three ring drags and three control orbits, in turn (`poseRingRows`, `browser.mjs`). Each starts from Reset Pose and is checked by the Step pane's angles (`poseRingRowProblems`).
  - While Turn Model is on, Lane 4's fixed drag presses at the empty point nearest the middle.
  - Pixel checks on `raise-flap-3d` in Chromium:
    - base against head, 0 px on the canvas and on the stored picture;
    - head against head, 0 px with both ring captures.
  - Ring rows ran in Chromium on `raise-flap-3d` and the 956-face model, and in WebKit on `raise-flap-3d`. None was dropped.
  - One run each: the ring drag ran at 12.6, 25.0 and 13.7 fps, against 124, 25.9 and 43.6 for its control. A ring drag's frames are set by how often it crosses a whole degree.
  - `test:scripts` 142 of 142.
- [x] Push `claude/pose-floor-rotation-e`. Ten commits from 41a057ad9 to 1b3dc550e, then this tick.
  - Typecheck clean, and eslint clean on the 40 changed web files.
  - Vitest over `diagram`, `components/diagram`, `store`, `analytics`, `paper3d`, `components/paper`, `simulator` and `keyboard`: 7810 passed and 7 skipped, in 515 files.
  - `i18n:check` passes, `test:scripts` 142 of 142, and `format:check` is clean.

#### Review and fix (0.5–0.75 agent-days)

- [x] One review of C, D and E together. No must-fix. One should-fix: in a dark theme Pose's rings all but vanished on its white stage, since their colours came from the theme. One Dark's near halves read 2.02:1 and 1.73:1 on white, and its far halves, at 0.38, 1.28:1 and 1.22:1. The WebKit floor check passed with no findings in 32 views, so nothing is added under Wave 1.
- [x] One fix. No second review. 72954fab8, pushed to `claude/pose-floor-rotation-e`.
  - `TurnRingsUnder`, `TurnRingsOver`, the pill and `TurnRingSwatch` take `ground`, `'pane'` unless told. It is typed by `PaperGround` (`components/paper/paperGround.ts`), which `PaperFloor` takes too.
  - On `'stage'` the module gives them fixed inks of the same hues, as dark as the purple, which no theme changes (`TurnRings.module.css:34-40`): front/back `#3d8c40`, spin `#a87410`, the core `#ffffff`. Their near halves read 4.06:1 to 4.23:1 on white, and at least 2.38:1 on every theme's `--bg-secondary` (Nord's; 2.81:1 in every other theme).
  - Pose passes `'stage'` to its rings and to the Step pane's fields. Fold passes nothing.
  - The review asked for the inks on the rings only. The pill and the swatches take them too: a fixed ink keeps a theme's hue only roughly (Rosé Pine's success is a teal), and a field's swatch is its ring's colour.
  - Fold's pane against `pose-w2-base-dist` on `raise-flap-3d`, by Agent C's script, 3 runs a build interleaved, in light and in dark. With the floor hidden, every run is identical at rest and hovered. Every other difference is a level or less on the pane, or in the Rotate window its rows drawn a px off or a number field shaded up to 21 levels apart, and each also shows within one build. In both themes the window's swatches keep the theme's colours.
  - Pose in Chromium, step 7 of the corpus's `box.osf` with Turn Model on, in both themes: the near canvas's solid pixels are `#3d8c40`, `#8b5cf6` and `#a87410`, but for 6 where two rings cross. Before, they were One Dark's `#98c379` and `#e5c07b`, and Atom One Light's `#50a14f` and `#986801`. The pill's ring and the swatches match. Agent E's 16 pictures, taken again, show the same angles, pills and readouts, and L24's ring check is unchanged.
  - Typecheck and eslint clean. Vitest over `components/paper`, `components/diagram`, `components/fold`, `styles`, `diagram/capture`, `paper3d/turn` and `DiagramStepPanel`: 1485 passed in 118 files. `format:check` clean. No script or locale changed, so `test:scripts` and `i18n:check` were not run.

#### Verification (1–1.25 agent-days)

- [x] Lane 1: Fold's pane identical with Rotate in hand and mid ring drag; the `rings` phase within noise. 52ca99d99 against `pose-w2-base-dist`, base–head–head–base: the whole page at the bench's 12 cameras by the pane's own drags from Top view (the floor shown at 8), then Rotate in hand at rest, a ring hovered with its pill, and a ring drag stopped halfway (−13°, −14° and −16°). WebKit: `raise-flap-3d` and the 956-face model 0 px in every pair; the penguin too, but for one head run without the hover marker at one camera (1,399 px), as far from the other head run as from the base runs. Chromium: every difference also shows between two runs of one build, as large: the floor's layer at one or two cameras (`raise-flap-3d` up to 33,463 px at 31 levels, each build showing both pictures; the penguin 29,277 px at 52 levels in one head run), a hover marker left in one head run of the 956-face model (1,380 px), and the Rotate window's rows drawn a px off with its number fields shaded up to 21 levels (up to 5,696 px across builds and within one; four more runs a build of the 956-face model put base and head runs 0 px apart). Pills, fields, floor styles and paper bitmaps identical in every run. The `rings` phase's timing was not run in this lane, which takes no measured runs: it goes with Lane 6.
- [x] Lanes 2 and 3: the corpus summary, and Fold-linked cards. `diagram corpus: 0 of 420 steps changed; 9 problems already broken before` (Node 22, `--base 63fbd6227`). The cards, by the scratchpad script with his files read in place: 235 of 235 cards in 13 files, pictures and bitmaps identical; chips, statuses and outdated flags unchanged (232 current and 3 stale in both builds); no page errors.
- [x] Lane 4: Pose's pictures identical with Turn Model on and no ring touched. The bench's diagram phase on `raise-flap-3d` and the 956-face model, base against head; on the head Turn Model is on before the fixed drag, which presses at the empty point nearest the middle, and no ring is touched before either picture: the canvas (2048×1424) and the stored picture (512×512) 0 px in Chromium and WebKit.
- [x] Lane 5: the Simulated and Spread views, plus Simulate's pane, Edit's 3D window, the inline simulation and the OBJ preview. Base–head–head–base, 11 views each as a clip and as the whole page: a Simulated step at rest, a connected spread at rest with its final picture and mid-drag, and the four others each opened and after the same drag (the Diagram corpus's `test-sim-diag.osf` for the Simulated step and Simulate's pane, `perspective-3d-clipping.osf` for the spread, `stanford-logo.osf` for Edit's 3D window and the OBJ preview; `tests/fixtures/simulation/iguana_24.osf` for the inline simulation). WebKit 0 px in all 88 pairs across builds and all 44 within one. Chromium 0 px in 84 of 88 across; the other four are Edit's 3D window's clip against one base run, which differs from the other base run as much (194 px at one level), and its whole page is identical in every pair. No floor, rings or Turn Model in any of these views; no page errors.
- [ ] Lane 6: `poseRingDrag` reported; `poseRoll` again; the desktop app pass if he agrees (L26). Chromium only so far, on the 956-face model, 3 runs a side, e0dd58295 against 797498dd6:
  - **Pose:** every row is within noise. Orbit is 25.3 against 25.0 fps, the roll 29.9 against 29.6, release 104 against 105 ms.
  - **`poseRingDrag`:** 24.6 fps, set by its whole-degree steps, with a 21.0 ms worker frame and no main-thread blocks over 12 ms. That is 1.7 fps under its control orbit, and no ring rows were dropped in 3 runs.
  - **Fold:** every row is within noise but Pan, 43.9 against 40.6 fps, with its worker frame within (22.3 against 23.9 ms). Head runs 38.2/39.6/40.7, 40.6/40.6/41.5 and 41.3/42.9/43.2; base runs 38.9/45.2/44.6, 43.9/43.5/44.0 and 43.3/42.6/44.0, the second redone 40 minutes later.
  - Wave 2's Fold changes are moves, and its one change to the shared orbit camera (`setOutsideHold`) runs only at a drag's start and end. So whether the Pan row is real is open.
  - **Not run:** WebKit's runs. The lane stopped on 2026-12-09 after one WebKit run, when a corpus run took the load to 17. The branch went to his QA without it.
  - **Still to do, before the merge into main:** all of WebKit, plus more Chromium Pan runs, on a quiet machine.
- [x] Section 9's Wave 2 pictures, with a confidence level for each: both themes and touch (Safari on the iOS Simulator only with his OK, L26). 172 before/after panels, each against the base at the same camera with no Turn Model, on the two built bundles (no wasm rebuilt: Wave 2 changes no Rust): Chromium and WebKit, light and dark, a Fold step (`raise-flap-3d`, From Fold) and an Edit-linked step (`box.osf` step 7), and a phone in each engine. Turn Model at the default view and orbited, a ring in hand with its pill, a Shift snap to −15°, a covered far half pressed (no ring taken, an orbit), 30° typed then Undo, a turn back to 0 with Reset Pose greyed out again, Escape mid-drag (the turn put back, Turn Model still on, nothing committed on release), Set Upright with Turn Model on, and a stage with no picture, on `--bg-secondary`, with a ring in hand there. 104 of 104 pairs expected identical are 0 px: Pose's canvas against the base's after the same orbit, the same press on the far half and Set Upright; against itself after Undo, the turn back to 0 and Escape; and, Turn Model off, the stage against the base's but for the toolbar and its shadow. Touch: a finger 14–15 px off a ring takes it, where a mouse at the same point orbits; a finger where no ring is orbits to the base's camera; a second finger on the canvas drops the ring drag, the fields reading 0 after; with Turn Model off a finger on the ring orbits. On step 7 at its default view, 62% of the 390×665 phone stage (Chromium) and 50% of the 390×485 one (WebKit's iPhone 14) lie beyond 22 px of every ring (section 13). 143 panels high confidence, 29 medium: the stage with no picture is the step's own stage with `data-picture` taken off in the page, and WebKit's touch drags are pointer events dispatched in the page, since Playwright moves a WebKit finger only by taps. WebKit's pictures are its screencast frames. Safari, the iOS Simulator and the desktop app were not run (L26).

#### Integration

- [x] An integration PR from C, D and E into `claude/pose-floor-rotation`, merged on local green.
  - #789, merged as 0d0297ebf on the verification's full checks of 52ca99d99; 797498dd6 only ticks the plan.
  - Main at 39f0659a2 (#781, #782, #783 and #786) merged in after, as be0311d4d. The locale hashes were merged key by key against the common base: this branch's 24 beside main's.
  - Then green on the merge: typecheck, `lint:web`, `i18n:check`, `format:check`, `build:web` and vitest (20,807 passed).

### Final PR

- [x] `claude/pose-floor-rotation` into main, as a draft, opened 2026-12-09 for his QA. Lane 6's WebKit runs and the Pan recheck are still to come. Its body carries:
  - both waves' corpus lines;
  - the identical lanes;
  - the performance rows;
  - the pictures;
  - the changes on purpose, the Spread view's Escape among them.
- [ ] His QA; one merge.

### QA fixes (2026-12-09)

His two reports from QA on the draft PR, checked in Chromium on PR head 7e3bcd8b6 with his two files opened through the app. Neither was a code fault. The second changed by his choice of C, Fold-style counting. The pictures stay in the session's scratch folder, since they show his files.

- [x] **"The floor does not show up when I first press Pose on a 3D step from a saved file."** No first-open fault. On both files the floor is told the stored camera, with the mesh, before the worker's first frame, and that frame matches it. On `set_upright_bug_3d.osf` the floor shows at first open with no input. On `milk_bodo_haag.osf` the floor's own rules hide it at the stored cameras, on purpose (L25, Fold's rules):
  - The 37th, 44th, 45th and 48th steps in file order look straight down, within 5° of the floor's normal.
  - The 38th to 43rd look up from under the floor's plane: 4–16° under it, 10.8° on the 38th.
  - One drag up brings the floor back, and so does Reset Pose.
  - Why those six look from under: each stored orientation stands the model about 94–99° away from the table Fold shows the state on, so its floor lies under the carton standing on end. Each eye is 21–32° under its own turntable's horizon, but 21–28° above Fold's table.
  - That fits cameras written while the hold-still branch's interim "held face faces you" frame was live: the file was saved at 2026-12-08 01:22 UTC, and main never had that frame.
  - The 49th step has no live view because its Fold step is gone ("Step missing from Fold"), so Pose shows the stored picture.
- [x] **"Set Upright doesn't update the axis guides."** Reproduced exactly; it did what section 6 and L13 then said. By "axis guides" he most likely meant Turn Model's rings: they are the one thing Fold's Set upright would change in his view, since the view cube and the floor already show an upright view.
  - His saved camera is already upright (yaw 0, pitch −90° exactly), so the press changes nothing but the toast.
  - After an orbit, the press keeps the picture and makes screen up the turntable's axis. The fields jumped from 67.0687°, 64.1638° and 149.062° to 58.4711°, 30.2181° and 96.6257°, because they read the whole turn from the step's rest pose, where Fold's read 0.
  - The options put to him:
    - A: Fold's behaviour, with the zero stored on the step.
    - B: keep L13, and say "already upright".
    - C: the turn counts from where Turn Model was switched on.
  - He chose C, like Fold ("Yes, like Fold", section 1), and turned down A. L6, L11, L12 and L13 now read so, and section 6 with them. Built in 652240151:
    - `poseTurn.ts`: the turn is read from and written to the count's zero. `poseTurnShown` gave way to the memo of readings: `PoseTurnMemo`, `poseTurnRead`, `withPoseTurnRead`, `poseTurnStart` and `poseTurnZero`.
    - `usePoseTurn.ts`: the count starts again when Turn Model comes on and on `restart`, and the memo empties when the view's step changes. A turn is written from the zero of the reading on screen.
    - `DiagramPose3dView.tsx`: the live view's Set Upright calls `restart` after the viewport's own.
  - The result in Chromium, his two files read in place, base 7e3bcd8b6 against 652240151 at the same framing:
    - `set_upright_bug_3d.osf`, Turn Model on at first open: 67.0687°, 64.1638° and 149.062° before; 0, 0, 0 with the rings level after.
    - The same file, an orbit then Set Upright: the orbit kept the fields on both. The press read 58.4711°, 30.2181° and 96.6257° before, and 0, 0, 0 after. Both stored the same upright camera, to 6 decimals.
    - The same file, the left/right ring dragged, then Undo: 64.1638° to 47° and back before; 0 to 15° and back to 0, 0, 0 after.
    - The head alone, on the same file. A ring drag, an orbit and Set Upright, then three Undos read 15°, 15° and 0; three Redos read 15°, 15° and 0 again. Reset Pose read 0, 0, 0; a spin typed to 30° and back to 0 wrote no orient, and Reset was held again.
    - `milk_bodo_haag.osf`, Turn Model on at the 38th step in file order, then Next Step twice: each read 0, 0, 0 after. Before, they read 93.5993°, −1.6993°, −94.2156°; 98.2025°, 4.6077°, −92.3198°; and 98.5709°, 3.2157°, −95.6716°.
    - The same file, Set Upright on the 40th step: 85.9179°, −20.3081° and −60.7625° before; 0, 0, 0 after, with the same stored camera.
  - What a gesture stores. An orbit, the cube, the Other Side, Reset, View From Above and Set Upright store the cameras they stored before, and the restarts store nothing. A ring drag still stores the camera the rings turn the model to. But once the zero is not the rest pose, the front/back and left/right rings sit where the count puts them, not where a count from the rest pose would, so the same pointer path can turn the model about another axis than before. The spin ring is the same either way. That is what counting like Fold means.
  - The memo lives with the view. Walking to another step and back starts that step's count afresh, so an undo there to a pose shown before the walk reads 0 at that pose.
- [x] Tests for the count, synthetic geometry only: 18 new, 6 rewritten, and 2 removed with `poseTurnShown`.
  - `usePoseTurn.test.ts`. The count starts at 0 when Turn Model comes on at a turned camera, when a Fold step's view opens, when the view walks to another step, on Set Upright (exactly one camera reported, and the same camera again on a view already upright), and at the rest pose on Reset, on both step kinds (View From Above's half went with it in QA round 3). An orbit, the cube's Top and the Other Side keep it, and a roll is read from the zero.
  - The same file: Undo and Redo of ring turns, Undo and Redo of Set Upright, and a pose the fields never showed. A turn back to 0 writes the stored camera's own orient, the one Set Upright set, and the rest pose itself: no orient, or the home orient's own array.
  - `poseTurn.test.ts`: `poseTurnZero`; `poseTurnRead`'s rules (the ±90° keep, the 1e-9 match, a roll, recall, the rest pose); `withPoseTurnRead` (a head never stored gives way, an older reading of an orient goes, 100 kept).
  - `DiagramPose3dView.test.tsx`: Turn Model on at a turned camera reads 0, and the registered live view's Set Upright reports the upright camera once, the count at 0 after it.
  - Run: those three files (73 passed); `diagram/capture`, `components/diagram`, `paper3d` and `fold/tools/rotate` (1,841 passed, 2 skipped); typecheck, and eslint and Prettier on the changed files. No strings changed, so `i18n:check` was not needed.
- [x] The diagram corpus does not apply: nothing here changes how a picture is captured, painted or laid out, or how one is marked out of date. Only what the fields and the rings read changed, and with it the axes a ring drag turns about.

### QA round 3 (2026-12-09)

His third round of QA on the draft PR: one question, settled by taking the button out, and a fault on main in the same view, where the cube's Top and a Shift-drag roll never saved on a flat step in Perspective 3D. Built on `claude/pose-floor-qa-3` from the PR's head, 89cdf42b5, and checked in Chromium against it. The pictures stay in the session's scratch folder, since they show his files.

- [x] **"the view from above button seems to flip models upside down - waht is the point of it?"** View From Above jumped to one fixed view of the paper: Fold's Top view on a Fold step, straight at the crease pattern's held face on an Edit-linked step. Either way it dropped the step's pose: Set Upright, Turn Model's turn, rolls and zoom.
  - On a step stood up with Set Upright it showed the paper's other side. That is the flip he saw.
  - The view cube's Top already looks down the way a reader expects, and View From Above was Reset Pose followed by the cube's Top.
  - Asked "Remove View From Above from Pose?", he answered "Yes, remove it" (section 1). That reverses `fold-3d-hold-still.md` L15 for Pose only.
- [x] **View From Above taken out of Pose, ce47652b4.** On every step kind: Fold steps, Edit-linked steps, and flat steps in Perspective 3D.
  - The verb: `'view-top'` left `DiagramLinkedPoseActionId` and both of the linked catalog's 3D lists (`diagramLinkedPoseActions.ts`). Its camera and case left `linkedPose.ts`, its analytics entry `poseController.ts`, and its icon `DiagramLinkedPoseControls.tsx`. A Fold step's `FoldStep3dPoseVerb` lost it (`foldStepActions.ts`, `useFoldStep3dPose.ts`, `useFoldSpreadCamera.ts`).
  - The toolbar was its only place. The menu bar, the keyboard registry and the help never listed it, Pose has no context menu, and the web app has no command palette.
  - Turn Model's restarts are Reset, Set Upright, Turn Model coming on and another step opening. The docs and tests in `usePoseTurn.ts`, `poseTurn.ts` and `usePoseFloor.test.ts` no longer name View From Above.
  - Words: `panels:diagram.pose.viewTop` left all 9 locales through `i18n:extract`, and its 8 hashes left through `i18n:stamp`. No other string changed.
  - Analytics: `view_top` is retired. `docs/analytics.md` marks it so (2026-12-09), and `DiagramPoseAction` drops it, since nothing else sends it.
  - Kept: Fold's own Top view and its mark (`FoldViewportToolbar.tsx`); `foldStateSeenFromAbove` and the `'top'` camera it needs, which `foldStepRenderFor` still takes though no verb asks for it now; the Other Side, Set Upright and Reset Pose. The bench's `resetPose` (`scripts/perf-3d/browser.mjs`) waits on the Other Side's button instead.
  - Tests: the catalog's 3D lists, with a new one for a flat step in Perspective 3D. `linkedPose.test.ts` and `poseController.test.ts` take the Other Side where they took View From Above. `foldStep3d.wasm.test.ts` loses its View From Above part, and its undo count no longer counts that step.
- [x] **The cube's Top and a Shift-drag roll now save on a flat step in Perspective 3D, 8a4084be4.** The fault is on main since about 2026-10-30, not from #790. A cube face press or a Shift-drag turned the live view but never saved. The toast said "The picture couldn't be captured", with "The capture made a link the file cannot read" on a Fold step and "The pose made a link the file cannot read" on an Edit-linked one. Every later move failed until Pose was opened again.
  - The cause: the cube's face press leaves `roll: 0` on the orbit view (`useOrbitCamera.ts`), and `withRollAbsorbed` keeps the field. The Spread view reported that whole object, and the step stored it as given (`layer-spread/presentation.ts`). The file's reader takes a camera with a key it does not know for a newer build's (`FOLDED_FIGURE_CAMERA_KEYS`), so the step's source read back as nothing and the capture threw.
  - The fix: `foldedFigureCameraOf` (`paper3d/folded3dCamera.ts`, beside `FoldedFigureCamera`) turns an orbit view into the stored camera. It folds the roll into the orient, then keeps yaw, pitch, zoom and the orient when there is one, never a `roll`. The Spread view reports through it. The hand-written copies in `DiagramPose3dView.tsx`, `useDiagramSimulatedPose.ts`, `usePoseTurn.ts`'s stored-camera compare and `foldStateDiagramCamera` (`foldStep3dCamera.ts`) use it too; they already wrote the same fields.
  - Tests: `folded3dCamera.test.ts`, the helper's fields, its roll and a read-back. `DiagramSpreadView.test.tsx`, driven by the real orbit camera: no roll after the cube's Top or after a Shift-drag, and a Fold step and an Edit-linked step stored with what it reports read back through the file's reader.
- [x] Checks, with Node 22: typecheck clean; `eslint .` clean; `i18n:check` passes; `format-changed --check` clean. Vitest over the touched suites plus `diagram`, `components/diagram`, `paper3d`, `layer-spread`, `analytics`, `keyboard`, `commands`, `styles` and `components/fold/canvas`: 6,324 passed and 7 skipped, in 423 files.
- [x] The diagram corpus does not apply: no captured picture can change.
  - The helper stores the fields the hand-written copies stored.
  - A camera with a `roll` key never reached a saved step: its capture failed.
  - A roll folded into the orient is drawn as none (`viewRotationFor` ignores a roll of 0), and no capture reads `roll`.
  - Taking a verb away only removes one way to a camera that Reset Pose and the cube's Top still reach.
- [x] Browser, headless Chromium: :5239, the PR's head, beside :5240, this branch. His files were read in place and never saved, with the repo's `Crane.osf` example beside them.
  - (a) Pose's toolbar has no View From Above on a Fold step folded in 3D (`Christmas Gift.osf`, step 38), a Fold step flat in Perspective 3D (step 28), an Edit-linked step folded in 3D (`milk_bodo_haag.osf`, step 47), or an Edit-linked flat step made Default spread and Perspective 3D (the Crane example's step 20). :5239 has it on all four. No menu lists it on either server: File, Edit, View and Help, opened with their submenus, hold 34 items.
  - (b) Step 28, the cube's Top: one "Adjust pose", the stored camera at yaw 0, pitch 0 and zoom 1, no toast, and the same after Done and reopening. On :5239: no undo entry, the stored camera still at yaw 32.09° and pitch −53.86°, and the toast.
  - (c) Then a Shift-drag roll: a second "Adjust pose", the stored camera with its orient, kept after Done and reopening. On :5239: the toast again.
  - (d) The Crane example's step 20: the same on :5240, and the toast on :5239 for both gestures.
  - (e) The lead's Turn Model check (Set Upright, undo, redo, Reset Pose) on :5240: 7 of 7.
  - (f) No page errors in any completed run.
