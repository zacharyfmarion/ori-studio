# 3D view performance

Status: plan, 2026-12-01. Base: `main` at `ba2207034` (the tree #724 merged as
`b5708a1cd`). Every number comes from four measurement reports on the owner's
`bodo_slow.osf` (13 MB, never committed): a browser run of the app
(`browser-frames`), a Node bench of the engine and the app's TypeScript
(`model-cpu`), and two code maps with Node measurements (`fold-pane-map`,
`diagram-map`). Nothing was re-measured for this plan; where the reports
disagree, the code was read and the choice is stated under "Where the time
goes".

Notation: **M** = measured (runs and 1-minute load average from `uptime` are
given where the number first appears); **E** = estimate, with its basis.
Paths are relative to the repository root.

## Goal

The owner, 2026-12-01: "rotating around this in 3d is incredibly slow. its slow
in the diagram workspace too if i import the 3d step there. Please benchmark +
measure and come back with a plan to optimize. ideally interactions are 60fps".

On `bodo_slow.osf` and models like it, in Chrome and in the desktop app
(WebKit on macOS):

- **Fold's 3D pane: orbit, zoom and pan** at 60 fps: a frame within 16.7 ms,
  aiming at 12 ms on the M1 Max these numbers come from, for headroom.
- **Hover and click on the paper**, including the first ones after an orbit:
  no freeze (no main-thread task over 50 ms), hover feedback within a frame.
- **The fold-angle slider's preview** at 60 fps while dragging.
- **Diagram: importing the 3D step** never freezes the page (no task over
  50 ms); the step and its picture arrive within about a second.
- **Diagram: the Pose view** orbits at 60 fps, including the moment the view
  rests or is let go (today the picture is re-captured on the main thread).
- **Diagram: page redraws** (zoom, scroll, edits) with no task over 50 ms.

Not a goal: changing any picture. Every item below leaves the pixels as they
are and says how that is proven.

## Decisions

| # | Question | Status |
|---|---|---|
| P1 | Should a state too deep to draw at 60 fps fall back to a simpler picture (the skins mesh, no layer spread)? | **Owner, 2026-12-02:** "I never want to show a simpler / incorrect picture, worse performance is better than wrong." No fallback: item 9 is dropped. A state the waves leave slow stays exact; visibility by rank (Later) is the route for it. |
| P2 | Does Wave 1 go to main on its own? | My call, under the owner's standing rule to go with my recommendations unless the design forks: yes. Wave 1's PR goes into main for his QA; Waves 2–4 continue on this branch, which merges main first. |
| P3 | Is the desktop app held to the same 60 fps bar? | **Owner, 2026-12-02:** "Yes desktop performance is important as well." Every wave's bench runs WebKit beside Chrome; Wave 1 measures WebKit's baseline, which no run has yet. |

## Baseline

**Setup (browser).** Apple M1 Max (8P+2E), 64 GB, macOS 26.6.2. Chrome 156 in
the agent's Browser pane, WebGL2 on ANGLE Metal, MSAA 4×, DPR 2, against the
dev server. Fold's 3D pane 519×1031 device px at 31% zoom. The pane was hidden
for almost every run, so input was sent at 120 Hz from a worker timer: presented
frames, the simulator worker's frame time, GL call counts, the GPU timer and
long tasks are valid; the main thread's own frame cadence is not (one partly
visible run: rAF p50 25 ms, p95 49 ms while orbiting). The desktop app
(WebKit) was not measured at all.

**Fold's 3D pane**

| Interaction | Median (worst) | fps | GPU commands / WebGL calls per frame | Runs · load |
|---|---|---|---|---|
| Orbit | 61.6 ms (76.2) worker frame | 15.6 | 59,723 / 1,347,831 | 3 × 3 s · 2.25–2.32 |
| Orbit, busier machine | 84.5 ms (109) | 11.3 | same | 10 · 3.5–4.4 |
| Zoom (ctrl+wheel) | 62.1 ms (62.6) | 15.3 | same | 3 · 2.31 |
| Pan (middle-drag) | 62.4–62.8 ms | 15.6 | same | 3 · 2.18 |
| Hover over the paper (index built) | full redraws, gap p95 303 ms; main thread 23–24% busy | 10.3 redraws/s | 59,723 each | 2 · 3.11 |
| First hover or click on the paper after an orbit | **2,965 ms (3,053), one main-thread task** | frozen | — | 6 · 2.2–3.1 |
| Release off the paper (settle) | 40.7 ms (54.4), one task | — | — | 6 · 2.2–2.7 |
| Fold-angle slider | not reached in the browser; Node: 59.0 ms main + 44.6 ms worker per slider frame, before a mesh load and a frame | E ≤ 9 | 59,723 + a mesh load | Node 5 · 3.0–3.2 |
| Open the 3D step (fresh load) | 4,535 ms (4,638) to the first frame, then a 790–854 ms task | — | — | 5 · 2.7–5.6 |
| Back to the 3D step (states cached) | 450 ms (502), a 173–188 ms task at the click | — | — | 3 · 4.0 |
| Larger pane, 1021×1729 px | 87–89 ms (84–85 small, same session) | 11.0 | same | 3 · 3.26 |

**Diagram**

| Interaction | Median (worst) | fps | Draws per frame | Runs · load |
|---|---|---|---|---|
| Import the 3D state: Add → picture stored | 1,505 ms (1,507), a 917–1,011 ms task | — | — | 3 · 2.93 |
| Pose open → first frame | 806 ms, tasks 186 + 210 ms | — | — | 1 · ~3.0 |
| Pose orbit (no spread, so the skins mesh) | 0.3 ms worker frame | 124 | 6 | 3 · 3.02 |
| Pose rest or release (re-capture) | **1,089 ms (1,139), one task** from ~444 ms after pointer-up | frozen | — | 3 · 3.02 |
| Pages zoom (ctrl+wheel, 3 s) | longest task 79 ms; 525 ms busy per 3.4 s | — | Canvas 2D | 2 · 3.16 |
| Pages scroll | longest task 21.5 ms | — | — | 1 · 3.16 |

**One Fold frame, split.** The worker issues GL calls for 60.9 ms of the
61.6 ms frame (M, p50, load 2.2–2.3). With the draw calls turned into no-ops it
takes 28.0 ms (M, 1 run): the 57,803 draws cost ~33 ms, 0.57 µs each. The
frame's JavaScript with a GL whose calls cost nothing is 16.1 ms (M, Node,
median of 5, load 3.0–3.2; 17.5 ms fastest of 3 in another run), so the ~1.29M
state calls and 1,920 clears cost the remaining ~11–12 ms (E, by difference
across Node and Chrome). The GPU timer reads 14.2 ms p50 (an upper bound: it
read 14–16 ms on 6-draw Pose frames presented every 8 ms). With a forced
readback the GPU side finishes 26.9 ms after the last call (M, 1 run). 3.4× the
pane area added 3–4 ms: the cost is the calls, not the pixels.

**The state.** Step 1 (a 90° valley; step 0 imports the crease pattern): 956
faces in 2 planes (940 + 16), 1,237 cells, all stacked, deepest stack 86;
47,267 layer relations against a budget of 50,000; 182,165 mask triangles a
frame against 2,000,000; a rest mesh of 1,543 triangles.

**Caveats for every number.**
- Main cannot open the file as saved: step 0 carries `heldAt` from the
  unmerged hold-still-face build (#723), so main locks both steps. Every run
  removed the key in memory. The held face picks which paper stays still, a
  rigid motion: faces, cells and stacks are the same.
- "Spread unavailable" in Fold, because the step's layer spread is refused
  ("non-convex spatial cell piece", 232 ms, M Node) independently of `heldAt`.
  So every Fold number is the rest mesh, and Pose draws the skins mesh.
- The browser runs used the dev server. The worker's frame has no React in it;
  main-thread numbers may carry some dev-mode overhead.

## Where the time goes

Ranked by what the owner feels.

**1. Every frame issues ~60,000 GPU commands** (Fold orbit, zoom, pan, hover
redraws; Pose on any model whose spread solves).
- Evidence: 57,803 draws + 1,920 stencil clears at every camera sampled (M,
  browser, every frame of every run; Node, 12 cameras), equal to the count the
  plan sizes predict; ~23 WebGL calls per draw. The worker's CPU is the limit
  (the split above): ~33 ms of draw calls, ~16 ms of JavaScript, ~12 ms of
  state calls and clears.
- Why: a group's blocker mask is drawn as its faces' index runs, which "never
  bridge a gap" (`apps/web/src/paper3d/spatialDrawPlan.ts:239-259`). Here every
  display layer is one face whose blockers lie scattered through the
  topological layout (`apps/web/src/paper3d/spatialDrawLayout.ts:23-51`), so a
  mask is ~29 runs (median 27, max 107). The fill draws each mask
  (`apps/web/src/paper3d/spatialMeshRenderer.ts:157-164`) and the ink draws the
  same masks again per face ring (`:222-243`). Each run is a whole
  `MeshRenderer.render`, which sets framebuffer, viewport, masks and depth
  (`packages/origami-simulator/src/webgl/meshRenderer.ts:1209-1219`), blend
  (`:1261-1270`), the caller's state, and resets it all after the draw
  (`:1431-1440`).
- Why nothing stopped it: the budgets count layer relations and mask
  triangles (`apps/web/src/paper3d/folded3dMaterial.ts:101-102`, `:252-257`;
  the `draws` of `apps/web/src/paper3d/spatialDrawWork.ts:16-22` are
  triangles), never commands.
- The desktop app: not measured. WebKit sends each GL call to its GPU process;
  Edit's spread frames took 28 ms p50 for 68k calls in WebKit against 8 ms in
  Chromium (PR #570). At that rate this frame is about 0.5 s (E, ~2 fps).

**2. The pick index is rebuilt after every orbit: a ~3 s freeze** on the first
hover or click on the paper, which follows almost every orbit since an orbit is
a drag on the paper.
- Evidence: 2,965 ms median, one task (M, browser, 6 runs); the wrapped
  `picking.index(plane 0)` 3,059 ms. In a Node CPU profile, 3,733 of 4,012 ms
  is `sheetToScene` → `sheetFaceAt`.
- Why: the plane index keeps the crease-pattern points that lie on the plane,
  89,231 of them here, each through `sheetToScene`
  (`apps/web/src/fold/canvas/placed/foldPlacedPicking.ts:196`), and
  `sheetFaceAt` scans every face's outline
  (`apps/web/src/fold/canvas/foldPicking.ts:326-343`);
  `creasePatternPickIndex` does the same lookup twice per crease
  (`foldPicking.ts:610-625`). Built indexes live in the per-settle `picking`
  memo (`apps/web/src/fold/canvas/placed/useFoldPlacedPicking.ts:131-151`), so
  every settle starts empty. The build runs inside the hover's rAF, so it
  holds up the 3D frames too, and Existing crease mode builds every plane in
  an effect (`useFoldPlacedRefusedLines.ts:56-57`).

**3. The Diagram re-captures the 3D picture on the main thread** each time the
Pose view rests for 450 ms, even with the button still down, and on import.
- Evidence: 1,089 ms per rest (M, above); import 1,505 ms with a ~1 s task. In
  Node the capture with no spread takes 1,157 ms (M, 5 runs), 905 ms with the
  skins mesh cached; it builds 94,431 items, of which 92,565 are hidden and
  dropped before storing.
- Why: every camera is offered to a 450 ms settled task
  (`apps/web/src/diagram/fold/useFoldStep3dPose.ts:100-133`,
  `apps/web/src/diagram/capture/settledTask.ts:25-33`) that runs a full
  capture (`apps/web/src/diagram/fold/foldStepActions.ts:284-287`) and is never
  cancelled. The unspread scene is built synchronously
  (`apps/web/src/cp-workspace/folded/folded3dStoredScene.ts:113-135` →
  `apps/web/src/paper3d/folded3dScene.ts:120-154`) by a BSP over every layer
  of every cell. The engine is read through uncached `withState` calls
  (`apps/web/src/diagram/fold/foldStepCapture.ts:167-179`), so each capture
  gets a new model object and the per-model caches miss
  (`folded3dStoredScene.ts:303-328`). The refused spread is retried on each
  capture that asks for it, and reported to Sentry each time
  (`apps/web/src/diagram/fold/foldStep3dPicture.ts:93-100`).

**4. 3D frames at an unchanged camera.**
- Evidence: hovering the paper with no tool drew 31 full frames in 3 s and
  kept the main thread 23–24% busy (M, browser, 2 runs, load 3.1).
- Why: every 2D redraw calls `onFrame` → `push`
  (`apps/web/src/fold/canvas/placed/useFoldPlacedPane.ts:929-935`, `:611-615`)
  and `setCamera` sends whatever it is given
  (`apps/web/src/paper3d/useFolded3dMeshRuntime.ts:271-285`). Fills change on
  hover only for a tool's hovered flap
  (`apps/web/src/fold/canvas/placed/useFoldPlacedOverlays.ts:101-105`,
  `:126-134`), so with no tool these frames are redundant (E: the browser run
  did not trace them).

**5. The fold-angle slider rebuilds the mesh every frame.**
- Evidence: 59.0 ms of main thread (re-pose 0.46 ms, the rest
  `foldPlacedMesh` with `prepareSpatialMaterial`) and 44.6 ms of worker plans
  per slider frame, before shader compiles and the frame (M, Node, 5 runs). Not
  reached in the browser: driving the angle from a script drew nothing. The
  worker's ~45 ms of plans plus a ~62 ms frame per step put the slider near
  9 fps at best (E).
- Why: each angle makes a new scene
  (`apps/web/src/fold/canvas/placed/useFoldPosedPreview.ts:102-112`), so
  `foldPlacedMesh` reruns (`useFoldPlacedPane.ts:278`) and a full mesh load
  follows; a superseded load still runs
  (`useFolded3dMeshRuntime.ts:215-236`). A re-pose turns whole planes rigidly
  (`apps/web/src/fold/canvas/placed/foldReposedScene.ts:9-13`): no cell,
  stack or plan changes.

**6. Opening the 3D state.** 4.5 s to the first frame on a fresh load, most of
it the fold worker's replay (M, Node: 2.48 s warm, 3.3 s cold, 2.13 s of it
step 0's import), then an unattributed 790–854 ms main-thread task. A cached
switch is 450 ms. The engine's `scene()` takes 144 ms per showing, warm equal
to cold (M, Node). On a state whose spread solves, the rest mesh and the
spread mesh are two loads
(`apps/web/src/fold/canvas/placed/useFoldPlacedSpread.ts:34-50`); every load
compiles two programs (`meshRenderer.ts:1137-1138`), and the schedule is
built on both threads (`folded3dMaterial.ts:255`,
`apps/web/src/paper3d/foldedMeshSource.ts:134`).

**7. Plane landmarks on the fold worker.** 1,434 ms per side of the big plane
(3,592 ms cold) and a 16.0 MB answer, 15.1 MB of it point sources, 158 ms to
clone (M, Node). Off the main thread, but the first pick after entering a state
waits for it.

**8. Smaller, or not yet measured.** Each wheel event redraws synchronously and
re-renders FoldCanvas for the zoom readout
(`apps/web/src/cp-workspace/surface/cpSurfaceInput.ts:273-295`,
`apps/web/src/components/fold/canvas/FoldCanvas.tsx:469`); pan and zoom ran at
the frame's rate, so the frame hides it today. Pose forces a layout and React
renders per move (`apps/web/src/simulator/SimulatorViewport.tsx:517-531`,
`apps/web/src/components/diagram/DiagramPose3dView.tsx:105-132`). Pages
recompose each visible page per edit, 14–16 ms compose plus 21–24 ms encode
(M, Node), and a 79 ms task while zooming pages is unattributed. The no-GPU
path takes 874 ms per orbit picture (M, Node; WebKitGTK only, accepted in the
3D plan).

**Where the reports disagree, and what this plan uses.**
- *Frame rate.* Two code maps projected ~300 ms a frame (~3 fps) by scaling
  the 3D plan's ~19 ms frame at 3,845 GPU calls
  (`implementation-plans/fold-3d-folds.md:421-424`). The browser measured
  61.6 ms. This plan uses the measurement: it is direct, repeated, and its draw
  count equals the predicted one exactly. The plan's 19 ms frame was taken with
  a forced readback and carried ~0.85M mask triangles (`:422-423`), so its
  per-call figure was mostly GPU work this frame does not have (182k
  triangles). Here a command costs ~1.0 µs (61.6 ms / 59,723).
- *Raster or vector.* Two reports say the Diagram stores this capture as a
  raster, 18.4 MB against the 2 MB budget. The code drops hidden items before
  the budget check (`apps/web/src/diagram/capture/captureGeometry.ts:73`,
  inside `storeScene`, `apps/web/src/diagram/capture/captureFolded.ts:177-182`),
  and the harness that ran `storeScene` stored 1,866 items (256–261k chars) as
  a vector scene. This plan uses that; 18.4 MB is the scene before filtering.
- *First pick.* 2,965 ms in the browser against 4,007–4,196 ms in Node: same
  profile, same cause. The browser number is the baseline; the gap (side
  asked, load) does not change the fix.
- *Import.* The browser clocked Add → stored. The From Fold… card captures the
  same step before that (~1.5 s in Node), so the whole flow captures twice.

## Approach

In wave order. Each item: what changes, the gain and its basis, cost and risk,
what could change on screen and the proof that it does not.

**1. Sheet lookups by grid** (Wave 1)
- Change: `sheetFaceAt` (`apps/web/src/fold/canvas/foldPicking.ts:326-343`)
  finds candidate faces in a per-scene grid of face boxes, then tests them in
  index order, so it returns the scan's own first face. The plane filter
  (`foldPlacedPicking.ts:196`) and `creasePatternPickIndex`
  (`foldPicking.ts:610-625`) get it for free. Reuse `sheetGrid`
  (`apps/web/src/fold/canvas/placed/foldPlacedMap.ts:237`) if its boxes fit.
- Gain: first hover or click after an orbit, ~3 s → ≤ 0.4 s (E: in Node the
  filter is 3,821 of 4,007 ms; the rest, `foldPickIndex` 272 ms,
  `foldSeenLandmarks` 127 ms and `foldPlaneScene` 9 ms, is an upper bound,
  since `foldPickIndex` makes the same lookups).
- Cost: hours. Risk: low. Confidence: high.
- On screen: nothing (same answers). Proof: a unit test that the grid and the
  scan agree for every crease-pattern point and 10k random points on the 3D
  fixtures; the bench's 1,000 picks equal on both sides.

**2. No 3D frame at an unchanged camera** (Wave 1)
- Change: `setCamera` (`useFolded3dMeshRuntime.ts`) drops a request equal,
  number for number (view, width, height, principal), to the camera of the
  frame in flight or on screen, while no settings or fills are pending, on
  the same mesh; a different camera waiting behind it is dropped with it.
- A frame stops counting as on screen, so the same camera draws again, when
  its reply fails or has no picture, when it is drawn smaller than the worker
  draws that camera (the request's own size, or past the 2,048 px cap the
  cap's fit: `fitRenderWithin` in `simulatorLimits.ts`), when a mesh loads,
  and when the caller calls `invalidate()`. A caller whose canvas loses its
  frame says so: the Fold pane when a flat preview clears its 3D canvas or
  drops a frame, when its canvas has no 2D context, and when the browser
  restores a lost 2D context (blank). A camera dropped as the equal of one in
  flight is sent once after it if that frame does not count.
- The rule this sets for later items: a frame is drawn only when the camera,
  settings, fills or mesh change. Any other input a frame is drawn from
  (items 13 and 16) must mark the runtime pending, as settings and fills do,
  or call `invalidate()` and push the camera again; otherwise the previous
  frame stays on screen at an unchanged camera.
- Gain: hovering with no tool, 10 full frames a second → none (M baseline);
  the settle's extra frame goes, and with it up to one frame (62 ms today) of
  delay before the next real orbit frame. Hover frames that change fills still
  draw. Confidence: high for no-tool hover; how much of the measured hover was
  this is E.
- Cost: hours. Risk: low.
- On screen: nothing. Proof: a runtime test that equal cameras send once and
  that fills, settings and reloads still draw; the sim-perf readout
  (`localStorage['oristudio:sim-perf']='1'`) shows 0 camera messages a second
  while hovering.

**3. One mesh load in flight** (Wave 1)
- Change: the load effect (`useFolded3dMeshRuntime.ts:207-269`) keeps one
  load in flight and only the newest waiting, as the camera pump does
  (`:153-205`). The gate is each load's own: a load abandoned with its client
  (StrictMode's remount in dev lets the worker go, and a call to a terminated
  worker never answers) neither holds it shut nor opens it for another.
- Gain: a slider drag no longer queues a load per frame in the worker (each
  ~45 ms of plans plus compiles, M Node). Latency, not frame rate; item 13
  fixes the rate.
- Cost: hours. Risk: low. On screen: nothing.

**4. Pose captures after the view rests with no pointer down** (Wave 1; my
call, recorded for the owner)
- Change: the 450 ms rest (`ORBIT_SETTLE_MS`,
  `apps/web/src/diagram/capture/poseController.ts:132-133`) starts at
  pointer-up, not at each pause; wheel and keys still start it on their own; a
  new pointer-down cancels a capture in flight (an AbortSignal through
  `capture3dPicture`, `captureFolded.ts:347-371`; the spatial capture already
  takes one, `apps/web/src/layer-spread/spatialCapture.ts:19`).
- Gain: no 1.0–1.1 s freezes during a drag that pauses (M baseline). The
  freeze after release stays until items 10–11. One drag becomes one undo
  step, as `poseController.ts:132` says it should be.
- Cost: hours to a day. Risk: low to medium (undo granularity).
- On screen: nothing (same stored picture for the same camera). Proof: stored
  scenes byte-identical for a fixed camera; a test that one drag with pauses
  makes one undo entry.
- Built for both Poses, a Fold step's and a linked pattern's: a drag of the
  canvas, the view cube or its roll ring holds the capture, a press stops the
  one running (its camera waits for the release), and a press whose capture is
  lost with no release to come lets go. The abort lands between stages: the
  ~1 s scene build itself runs to its end until Wave 3.

**5. The Diagram reads through the cached scene query** (Wave 1)
- Change: `readFoldStepCapture` (`foldStepCapture.ts:157-234`) and
  `readFoldStep3dView` (`apps/web/src/diagram/fold/foldStep3dView.ts:30-40`)
  read the state with `session.query(state, FOLD_SCENE_QUERY)`, as Fold does
  (`apps/web/src/fold/canvas/useFoldStateView.ts:192`), and read the parent's
  scene only when the capture uses it. One model object means the model-keyed
  caches hit.
- Gain per capture and per Pose open (M, Node, n=3): 170–250 ms of fold-worker
  reads, ~20 ms of main-thread deserialising, 135–174 ms of skins mesh on the
  main thread, and 58–82 ms of material when a spread is asked. A Pose release
  ~1.1 s → ~0.9 s (E).
- Cost: a day. Risk: low (the answer cache holds 48 per query).
- Built: what a Fold state's pictures build here (its skins mesh, 4 MB on
  the model; its spatial captures) is kept only while the state is one of the
  four the Diagram drew from last (`borrowFolded3dModel`), not for as long as
  the session keeps its scene, which would be up to 48 states (~190 MB here).
  Fold's own per-state caches (`folded3dSpread.ts`) are unchanged.
- On screen: nothing. Proof: stored scenes byte-identical; `npm run
  diagram-corpus` unchanged.

**6. Spread refusals kept; no unused skins mesh** (Wave 1)
- Change: the spread service keeps a refusal per content key
  (`apps/web/src/layer-spread/spreadService.ts:58`, `:152-160` today stops the
  worker and keeps nothing), the capture reports it to Sentry once per key
  (`foldStep3dPicture.ts:93-100`), and Pose builds `legacyMesh` only when it
  draws it (`DiagramPose3dView.tsx:70-75`).
- Gain (M, Node): 220–250 ms of worker and ~70 ms of main thread per capture
  that asks for a spread after the first refusal; 135–174 ms per Pose open
  with a spread; one Sentry event per state instead of one per capture.
- Built: only a refusal the solver makes before its QP is kept (invalid
  geometry, a resource limit, an input it cannot read: `isSolverRefusal`).
  Both QPs run under a wall-clock `time_limit` that Clarabel keeps in wasm, so
  a failed or stopped solve (`Spread solve failed: …`), and a flat solution
  that fails the check, can turn on a busy machine; they are asked again, as
  before. The Diagram reports its own error with the kept one as its cause,
  since Sentry drops an error object another surface reported first.
- Cost: hours. Risk: low. On screen: nothing.

**7. One draw per mask** (Wave 2)
- Change: at mesh load (`FoldedMeshSource.create`,
  `apps/web/src/paper3d/foldedMeshSource.ts:117-193`) copy each distinct mask's
  triangles, per plane side, into one run of a second element buffer, behind a
  second VAO (the face VAO holds only an element buffer; positions come from a
  texture by `gl_VertexID`, `meshRenderer.ts:1140-1145`). Fill masks
  (`spatialMeshRenderer.ts:157-164`), the ink owners' masks, which are the same
  side masks (`:223-242`), and cyclic coverage (`:139-146`) then draw a mask in
  one call. Rank-field values are left as they are: the layout lays each out
  as one run already (`spatialMaskCopy.test.ts:127-142` holds that over five
  fixtures).
- Gain, counted from the plan sizes: draws 57,803 → ~3,900, GPU commands
  59,723 → ~5,800 (−90%), WebGL calls 1.35M → ~0.1M at today's 23 per draw.
  Time (E, each measured part scaled by its own count): draws 33 → ~2.2 ms,
  JavaScript 16 → ~1.6 ms, state and clears 12 → ~1 ms, so the worker's issue
  ~61 → ~5 ms. The GPU draws the same 182k mask triangles; its time is unknown
  but under the timer's 14 ms.
- Memory: ~2.2 MB of indices per side here (E: 181k triangles × 12 B), at
  most ~24 MB per side at the 2M mask-triangle budget; past a set size, keep
  today's runs for the rest.
- Cost: 2–3 days. Risk: low to medium (a new buffer path in the shared
  package; its `dist` must be rebuilt for the app to see it). Confidence: high
  for the counts, medium for the time.
- On screen: nothing. A mask is a union written with stencil REPLACE, depth
  test off and colour and depth writes off (`spatialMeshRenderer.ts:104-112`,
  `:231-241`), so which call carries a triangle cannot change a sample. Proof:
  the frame emulator (`apps/web/src/paper3d/spatialFrameEmulator.testSupport.ts`)
  holds the new path to today's frame and to `perFacePlans` on every fixture
  its tests use; the browser pixel diff (see Bench) shows 0 differing pixels at
  12 cameras on the model and the 3D fixtures, with a control.

**8. Lean GL state inside a draw batch** (Wave 2)
- Change: inside `withDrawBatch` (`meshRenderer.ts:1106-1122`) a draw sets
  framebuffer, viewport and depth function once per batch, skips the per-draw
  reset (`:1431-1440`), and keeps a JavaScript copy of colour and depth masks,
  enables, stencil and blend state, so it sends only what changes.
  `renderSpatialMesh`'s clear (`spatialMeshRenderer.ts:44-52`) goes through the
  same copy. Outside a batch, `render` keeps its full set and reset, which the
  solver relies on (`meshRenderer.ts:1435-1438`).
- Gain (E): WebGL calls ~0.1M → ~25–40k (about 20 a group). In Chrome ~1 ms,
  since state calls are cheap there. In WebKit it is the main lever: at the
  rate PR #570 measured, ~0.1M calls cost 30–40 ms and ~30k cost 10–13 ms.
- Cost: 1–2 days. Risk: medium (a stale copy draws wrong; the context is
  shared with the solver and other meshes; the batch-end reset stays).
- On screen: nothing. Proof: as item 7, with fixtures that exercise tints,
  clips, translucent faces, the highlight path and a synthetic cyclic plane.

**9. A command budget** (**dropped**, P1: the owner never wants a simpler
picture shown; kept here as the record of what was weighed)
- Change: `spatialDrawWork` (`spatialDrawWork.ts:44-141`), which walks the same
  schedule, also counts commands per frame, and `prepareSpatialMaterial`
  refuses a state over a cap to the skins mesh (`folded3dMaterial.ts:252-257`),
  the path states over today's budgets already take.
- Gain: a floor for states the full renderer cannot draw fast. The skins mesh
  draws this model in 6 draws at 124 fps in Pose (M). The cap is set after
  items 7–8 from the measured cost per command in the slower runtime, so a
  state under it draws within 12 ms; this model (~5,800 commands after item
  7) may or may not fall under a WebKit-based cap, and the bench says which
  models a cap catches before it ships.
- Cost: a day, plus i18n in 8 locales if the refusal needs its own words.
  Risk: low (an existing path).
- On screen: states over the cap draw the skins mesh, show "Spread
  unavailable" and use skins picks. That trade is the owner's.

**10. The Diagram's 3D capture in a worker** (Wave 3)
- Change: the unspread capture (`folded3dStoredScene.ts:113-135` →
  `folded3dScene.ts:120-154`) runs in one persistent capture worker that keeps
  the mesh per state; the spatial capture, which spawns a worker per call
  (`spatialCapture.ts:28`), uses the same one; captures take an AbortSignal.
- Gain: the 0.9–1.1 s main-thread task on Pose release and on import goes
  (M baseline); the picture lands in the background about a second later (E).
- Cost: 2–3 days. Risk: medium (transfer, worker lifetime, ordering with the
  per-step pose queue).
- On screen: nothing. Proof: stored scenes byte-identical; `npm run
  diagram-corpus` before and after.

**11. Capture only what can show** (Wave 3)
- Change: the capture hands the BSP the layers that can show (the skins'
  slots) and keeps each crease's ink attributed from the full stack, so no ink
  becomes an orphan drawn plainly (`apps/web/src/paper3d/folded3dMesh.ts:782-796`).
- Gain: a what-if that cut each stack to its ends ran in 121 ms against
  1,209 ms (M, Node, n=1 each) but drew extra crease lines; the real fix's
  time is unknown until built (E: 5–10× faster).
- Cost: 2–3 days. Risk: medium (picture parity). Proof: stored scenes
  byte-identical to the full build on the 3D fixtures and this model; `npm run
  diagram-corpus` 0 changed.

**12. Add reuses the card's capture** (Wave 3)
- Change: `pullFromFold` (`apps/web/src/diagram/fold/foldBrowserActions.ts:74-135`)
  takes the From Fold… card's capture under its key
  (`apps/web/src/diagram/fold/foldPull.ts:122-127`, plus the diagram's style
  key) instead of capturing again.
- Gain: one capture per imported 3D step instead of two (E: −1.5 s, from
  Node's 1,506–1,648 ms per capture). Cost: a day. Risk: low to medium (a
  style or session change between card and Add must invalidate).

**13. Slider frames without a new mesh** (Wave 3; can be built beside Wave 2)
- Change: since a re-pose turns whole planes rigidly
  (`foldReposedScene.ts:9-13`), the slider keeps the material, its order and
  every plan, and sends new vertex positions only; `useFoldPosedPreview`
  (`useFoldPosedPreview.ts:102-112`) stops making a new mesh per frame.
- The runtime draws nothing at an unchanged camera unless the camera,
  settings, fills or mesh changed (item 2). New positions are none of these,
  so they mark the runtime pending (sent with the next message, as fills
  are) or call `invalidate()` and push the camera again; otherwise the slider
  leaves the old frame on screen while the camera holds still.
- Gain: per slider frame, main thread 59 ms → ~1 ms (M: the re-pose is
  0.46 ms) and worker plans 45 ms → 0, so the slider runs at the orbit's rate
  (E: ~60 fps after Wave 2).
- Cost: 2–3 days. Risk: medium (picks, the screen index and the arrow must
  read the posed positions at settle; CPU/GPU parity tests cover it).
- On screen: nothing at a given angle. Proof: pixel diff at 3 fixed angles,
  old path against new: 0 pixels.

**14. The pick index off the hover path** (Wave 3, only if item 1 leaves the
first hover above 50 ms)
- Change: keep what does not depend on the camera across settles, keyed by
  state, plane, side and marks (`foldPickIndex` already reuses a base's
  crease-pattern half, `foldPicking.ts:586`), and build the rest at idle after
  the settle, in slices, so the hover finds it built.
- Gain: hover after an orbit within a frame (target). Cost: 1–2 days. Risk:
  medium (a stale index picks wrong; the key must hold everything the camera
  changes, such as `map.visible` and `map.seen`).

**15. Zoomed-in frames** (Wave 4, if the zoom sweep shows the frame growing
with zoom at the same call count)
- Change: scissor each group's clear, mask and paint to its box on screen and
  skip groups off screen, as PR #570 did for Edit's corrected passes (there,
  frames at deep zoom took 10× the time of the fitted view with the same
  calls). Today each clear covers the whole pane (`spatialMeshRenderer.ts:47`).
- Gain: unknown until the sweep. Risk: low to medium (box math). Proof: pixel
  diff as item 7.

**16. One mesh load per state** (Wave 4)
- Change: when the spread mesh lands, vertex for vertex the rest mesh, update
  the displacement in place instead of building a new `FoldedMeshSource`
  (`useFoldPlacedSpread.ts:34-50`); compile one program pair per worker
  (`meshRenderer.ts:1137-1138`); build the schedule once. First attribute the
  790–854 ms task after the first 3D frame with a trace.
- The displacement updated in place changes the picture with the camera,
  settings, fills and mesh unchanged, so, as in item 13, it marks the runtime
  pending or calls `invalidate()` and pushes the camera again (item 2).
- Gain: the cached switch 450 ms → ~250 ms (E: one load, compile and frame
  fewer). Risk: low to medium.

**17. The engine per state** (Wave 4)
- Change: cache `scene()` per state (144 ms a showing;
  `crates/oristudio-fold/src/spatial/scene.rs:142-244`); profile
  `plane_landmarks` and trim its answer (point sources are 15.1 of 16 MB).
- Gain: the first pick after entering a state comes seconds sooner (E, after
  profiling). Risk: low for the cache; the trim depends on what reads sources.

**18. Pan and zoom off React** (Wave 4, if a production-build profile shows
over 4 ms of React per wheel event)
- Change: coalesce wheel redraws to one a frame (`cpSurfaceInput.ts:273-295`),
  show the last bitmap moved by CSS until the new frame lands (a pan only moves
  the principal point), and move the zoom readout out of FoldCanvas's state
  (`FoldCanvas.tsx:469`).
- Gain: input at display rate whatever the frame costs. Risk: low (one soft
  frame while zooming).

**19. Diagram per move, and pages** (Wave 4, each if measured)
- Pose: take the viewport size from its ResizeObserver instead of a forced
  layout per move (`SimulatorViewport.tsx:517-531`) and write the readout once
  a frame (`DiagramPose3dView.tsx:105-132`).
- Pages: attribute the 79 ms zoom task first; then keep each cell's markup
  across layouts (`apps/web/src/diagram/pages/useDiagramPages.ts:44-122`).

## Bench

Local and on demand, never in CI (CI only typechecks the harness), no goldens.
Each run measures a base commit and the working copy on the same machine, saves
each side's results under `artifacts/perf/<sha>/` (ignored) for reuse, and
prints the two side by side. Run in the foreground, note `uptime` before each
run, and compare medians only at a similar 1-minute load, re-running above 4:
here a run at load above 3 was ~35% slower, and background jobs were starved
200–4,000×.

Today the scripts are uncommitted prototypes (a Node bench and a browser
driver). Wave 1 commits them as `scripts/perf-3d/`,
taking the model path as an argument; outputs derived from the owner's model
stay under `artifacts/`.

**Each side.** Base is the merge-base with main (or `--base <ref>`), in its own
worktree (`scripts/setup-worktree.sh`); after is the working copy. In each,
build the wasm (`npm --workspace @treemaker/web run build:wasm`) and the
simulator's `dist` (`npm --workspace @treemaker/origami-simulator run build`):
the app imports the `dist`, so a renderer change in `packages/origami-simulator`
is invisible until it is rebuilt.

**Node: counts and CPU** (Node 22, `~/.nvm/versions/node/v22.14.0/bin/node`):
1. `setup.mjs --repo <checkout> --label <sha>`: copies the wasm, bundles the
   app's modules unchanged.
2. `engine.mjs --build <build> --osf <model> --out artifacts/perf/<sha> --reps 5 --landmarks`:
   replay, `scene`, `planeLandmarks`.
3. `client.mjs --build <build> --state artifacts/perf/<sha>/seq0-step1 --reps 5`:
   material, plans, one frame's draws, clears and WebGL calls at 12 cameras
   with its JavaScript on a free GL, the settle map, the plane index, a slider
   frame, the Diagram capture.

Counts are exact and machine-independent, so they are Wave 2's first check
(draws 57,803 → ~3,900). Running the after build's `client.mjs` on the base's
saved scene separates a TypeScript change from an engine change.

**Browser: frames.**
- Serve a production build per side (`npm run build:web`, then `vite preview`
  on its own port).
- Chrome: Playwright Chromium headless with the GPU, as
  `scripts/large-osf-perf.mjs:186-194` launches it (`--enable-gpu
  --ignore-gpu-blocklist --use-angle=metal`). No hidden pane, so the main
  thread's cadence is real.
- WebKit: headed Playwright WebKit on the same preview build (module workers
  fail under the dev server in WebKit). The desktop app itself, when needed, by
  pointing the Tauri shell's `devUrl` at the preview.
- The driver drops the model through the real drop path as the file is on
  disk, step 0's `heldAt` included (nothing on disk changes), then
  runs: orbit, zoom and pan (3 × 3 s, input at 120 Hz), settle, first pick
  after an orbit, hover, step switch; Diagram import (From Fold… → Finished →
  Add), Pose open, orbit and release, Pages zoom and scroll. It records
  presented fps, the worker's frame (`getPerfStats`,
  `apps/web/src/simulator/simulatorSession.ts:1981`), GL calls through a WebGL
  wrapper in the worker, the GPU timer, long tasks and rAF cadence, plus one
  Chrome trace per side for the GPU process's busy time against the worker's.
- Still to write: the slider through the tool's own flow (pick, pick, layers,
  drag the Fold angle row; a store-driven angle drew nothing), and a zoom
  sweep (31%, 100%, 400%, 1,600%) at a fixed orbit to tell call-bound from
  fill-bound.

**Pixels.** At the Node bench's 12 cameras (and 3 slider angles for item 13),
save the 3D layer's bitmap on both sides and count differing pixels: 0 for
every item that changes nothing on screen. Each comparison carries a control
build that changes the picture on purpose (skip one group's mask), to show the
diff can see a change, as PR #570 did. Diagram items: stored scenes compared
byte for byte on the 3D fixtures and the model, and `npm run diagram-corpus`
(Node 22) on both sides, its one-line summary in the PR.

**Other models.** `tests/fixtures/fold-examples/raise-flap-3d.osf` and the 3D
plan's face-cap campaign states (3,845-call frames with ~0.85M mask
triangles) run on both sides too, so a fix for deep stacks costs shallow ones
nothing.

**Report.** One table per wave: interaction, base, after, load; changed items
only, with a confidence per fix.

## Affected Areas

- **Shared renderer:** `packages/origami-simulator/src/webgl/meshRenderer.ts`
  (second element buffer and VAO, batched draws with a state copy);
  `apps/web/src/paper3d/` `spatialMeshRenderer.ts`, `spatialDrawPlan.ts`,
  `spatialInkPlan.ts`, `spatialInkRank.ts`, `foldedMeshSource.ts`,
  `spatialDrawWork.ts`, `folded3dMaterial.ts`; tests through
  `spatialFrameEmulator.testSupport.ts`, `spatialFrameCalls.testSupport.ts`,
  `spatialMeshRenderer.test.ts` and
  `apps/web/src/fold/canvas/placed/foldPlacedFrame.measure.test.ts`.
- **Runtime:** `apps/web/src/paper3d/useFolded3dMeshRuntime.ts` and its test.
- **Fold picks:** `apps/web/src/fold/canvas/foldPicking.ts`;
  `apps/web/src/fold/canvas/placed/` `foldPlacedPicking.ts`,
  `useFoldPlacedPicking.ts`, `useFoldPlacedRefusedLines.ts`,
  `foldPlacedMap.ts`.
- **Fold slider and states:** `apps/web/src/fold/canvas/placed/`
  `useFoldPosedPreview.ts`, `foldReposedScene.ts`, `foldPlacedMesh.ts`,
  `useFoldPlacedPane.ts`, `useFoldPlacedSpread.ts`;
  `apps/web/src/cp-workspace/folded/folded3dSpread.ts`.
- **Diagram:** `apps/web/src/diagram/fold/` `useFoldStep3dPose.ts`,
  `foldStepCapture.ts`, `foldStep3dView.ts`, `foldStep3dPicture.ts`,
  `foldPull.ts`, `foldBrowserActions.ts`, `useFoldPullPreview.ts`;
  `apps/web/src/diagram/capture/` `settledTask.ts`, `poseController.ts`,
  `captureFolded.ts`; `apps/web/src/components/diagram/DiagramPose3dView.tsx`;
  `apps/web/src/cp-workspace/folded/folded3dStoredScene.ts`;
  `apps/web/src/paper3d/folded3dScene.ts`, `folded3dMesh.ts`;
  `apps/web/src/layer-spread/spreadService.ts`, `spatialCapture.ts`, and a
  persistent capture worker beside them.
- **Engine (Wave 4):** `crates/oristudio-fold/src/spatial/scene.rs`, the plane
  landmarks query, `crates/oristudio-fold-wasm/src/lib.rs`.
- **Bench:** `scripts/perf-3d/` (new).
- **Plans:** `implementation-plans/fold-3d-folds.md`: its "Later: cut the
  ink's GPU calls across planes" (`:1979-1980`) points here.
- **Copy, analytics, Sentry:** no new strings unless item 9 needs a reason of
  its own (then 8 locales); no new analytics events, since no new verb ships;
  one Sentry report per refused spread state instead of one per capture.

## Waves

Following the owner's rule for large features, one feature branch from main
(`claude/3d-view-perf`) with this plan as its first commit; each wave's
branches combine into one integration PR merged on local green; the owner QAs
the final PR into main. Whether Wave 1 goes to main on its own instead is the
owner's call. Waves 1 and 2 touch different files and can be built at the same
time. Expected numbers below are estimates until the bench re-runs.

**Wave 1: freezes and wasted frames** (items 1–6 and the bench; ~2–3 days; low
risk). Branches: the bench; item 1; items 2–3; items 4–6.
- After: orbit, zoom and pan unchanged (~16 fps in Chrome). First hover or
  click after an orbit ~3 s → ≤ 0.4 s. Hover with no tool: no 3D redraws.
  Pose: no freeze during a drag; the freeze after release ~1.1 → ~0.9 s.
  Import ~1.5 → ~1.2 s. The slider stops queueing loads.
- Measured (2026-12-02): base `fe2c7b95c`, after `646ad5a5a`, production
  builds, the owner's model, Chromium 148 and WebKit 26.4 headless, 3 runs a
  side interleaved, medians (`scripts/perf-3d/`, `compare.mjs`).

  | | Chrome before | Chrome after | WebKit before | WebKit after |
  |---|---|---|---|---|
  | First pick after an orbit: longest block | 2,748 ms | 217 ms | 3,113 ms | 198 ms |
  | Hover over the paper, tool in hand: 3D frames a second | 9.3 | 0 | 5.7 | 0 |
  | Orbit / zoom / pan: frames a second | 12.0 / 8.7 / 10.0 | 12.3 / 8.7 / 9.6 | 5.3 / 5.0 / 5.7 | 5.6 / 5.0 / 5.7 |
  | Pose drag resting 800 ms: longest block during | 928 ms | 0 | 762 ms | 0 |
  | Pose release: longest block after | 978 ms | 886 ms | 806 ms | 682 ms |
  | Pose open: first frame | 407 ms | 133 ms | 444 ms | 128 ms |
  | Import: Add to picture stored | 1,736 ms | 859 ms | 1,567 ms | 698 ms |

  While hovering, the worker gets no camera message (the counter the
  `sim-perf` readout prints) in any repetition, against 27–29 in 3 s before
  in Chrome and 17–18 in WebKit.

  The same pictures: 0 differing pixels at the 12 cameras and in the stored
  Pose picture, on the model and on `raise-flap-3d`, every run pair in both
  engines, where each control differs in all 13; stored scenes byte-identical
  over the fold fixtures and the model; in Node, the draws, clears and WebGL
  calls a frame, the 1,000 picks' answers and the Diagram capture's digest
  are equal. An import still makes two captures (item 12). The first pick
  still blocks ~0.2 s, so item 14 is due in Wave 3.

  After merging main (`686ecf140`): main against the merged branch
  (`b7c76b148`), the same model, builds and engines, 2 runs a side in ABBA
  order with the load gate at 4 (1-minute load 1.2–3.6 at each run's open,
  1.5–4.0 at each phase's start), median [min–max] of the runs.

  | | Chrome main | Chrome merged | WebKit main | WebKit merged |
  |---|---|---|---|---|
  | First pick after an orbit: longest block | 2,840 [2,795–2,884] ms | 215 [210–219] ms | 3,188 [3,103–3,272] ms | 209 [206–211] ms |
  | Hover over the paper, tool in hand: 3D frames a second | 10.8 [10.7–11.0] | 0 [0–0] | 5.5 [5.3–5.7] | 0 [0–0] |
  | Orbit: frames a second | 12.2 [12.0–12.3] | 12.2 [12.0–12.3] | 5.5 [5.3–5.7] | 5.5 [5.3–5.7] |
  | Zoom: frames a second | 8.7 [8.7–8.7] | 8.7 [8.7–8.7] | 5.0 [5.0–5.0] | 5.2 [5.0–5.3] |
  | Pan: frames a second | 8.2 [8.0–8.3] | 9.0 [8.0–10.0] | 5.9 [5.7–6.0] | 5.7 [5.6–5.7] |
  | Pose drag resting 800 ms: longest block during | 83 [76–90] ms | 9 [0–18] ms | 63 [63–63] ms | 0 [0–0] |
  | Pose release: longest block after | 102 [101–102] ms | 106 [101–112] ms | 71 [69–72] ms | 45 [44–46] ms |
  | Pose open: first frame | 600 [595–604] ms | 256 [237–274] ms | 791 [781–801] ms | 423 [420–425] ms |
  | Import: Add to picture stored, the first of three | 3,008 [2,999–3,016] ms | 2,568 [2,541–2,595] ms | 3,073 [3,054–3,092] ms | 2,570 [2,570–2,570] ms |
  | Import: the next two | 2,662–2,691 ms | 61–74 ms | 2,646–2,725 ms | 47–60 ms |

  Both sides now open the model as it is on disk, and its held face moved
  the Pose and import rows away from the table above. With it the default
  view sees the paper's other side (the 12 cameras' counts trade places
  between the upper eight and the lower four), the state has 1,235 cells,
  not 1,237, and its layer spread, refused above, solves; the merged build
  with `heldAt` removed in memory is refused as before. So Pose draws and
  stores the spread on both sides (56,910 draws a frame, not the skins
  mesh), and its release blocks at most 0.11 s on both, not 0.7–1 s; the
  first import solves the spread, and on the merged side the next two reuse
  what the first built (the session's shared scene, `borrowFolded3dModel`),
  where main builds each again. The Fold rows are within 7% of the table
  above, except main's pan (8.2 against 10.0) and hover (10.8 against 9.3)
  in Chrome. While hovering, the merged side's worker gets no camera
  message, against 33–36 in 3 s on main in Chrome and 18–19 in WebKit.

  The same pictures: 0 differing pixels at the 12 cameras and in the stored
  Pose picture, on the model and on `raise-flap-3d`, both run pairs in both
  engines (the control was not re-run). In Node, the draws, clears and WebGL
  calls at the 12 cameras, the 1,000 picks' digest and the Diagram capture's
  digest are equal on both models, and the first pick's plane index (940
  faces) takes 242 ms against 4,156 on main.

**Wave 2: the frame** (items 7–8; ~1 week; low to medium risk). Branches:
item 7; item 8 on it.
- After: Fold orbit, zoom and pan ~16 → ~60 fps in Chrome (the worker's issue
  ~5 ms; the GPU under a 14 ms timer that over-reads). The desktop app measured
  for the first time, 30–60 fps (E). Hover frames that change fills, and Pose
  on models whose spread solves, at that cost.
- Measured (2026-12-03): base `b7c76b148` (Wave 1 with main merged), after
  `ee076de0e` (items 7 and 8 merged on it), production builds through `vite
  preview`, Chromium 148 headless with the GPU flags and WebKit 26.4
  headless, 3 runs a side in B A, A B, B A order with the load gate at 4
  (1-minute load 1.2–3.2 at each run's open, 1.1–3.8 at each phase's start;
  the face-cap states through the records page, 1.3–3.3 at each record),
  median [min–max] of the runs (`scripts/perf-3d/`, `compare.mjs`). The
  owner's model unless a row says otherwise; changed rows only.

  | | Chrome before | Chrome after | WebKit before | WebKit after |
  |---|---|---|---|---|
  | Orbit: frames a second | 12.3 [12.3–12.3] | 48.6 [48.6–49.0] | 5.7 [5.6–5.7] | 28.6 [28.6–29.0] |
  | Zoom: frames a second | 9.0 [8.7–9.0] | 47.6 [46.9–48.2] | 5.0 [5.0–5.0] | 30.3 [29.6–30.3] |
  | Pan: frames a second | 10.0 [9.6–10.0] | 39.2 [37.2–43.6] | 5.7 [5.7–6.0] | 29.6 [25.3–30.3] |
  | Orbit: the worker's frame | 78.6 ms | 20.1 ms | 134 ms | 8.5 ms |
  | Orbit: draws, WebGL calls a frame | 56,910, 1,327,285 | 3,882, 38,489 | the same | the same |
  | Orbit: GPU timer p50 (an upper bound) | 23.8 ms | 14.9 ms | – | – |
  | Orbit: GPU wait after the last call | 33.8 ms | 22.7 ms | 39.9 ms | 21.1 ms |
  | Orbit, one trace a side: GPU process, worker busy a frame | 86, 85 ms | 23, 22 ms | – | – |
  | Orbit, zoom, pan: the main thread's rAF gap p95 | 9.5–9.9 ms | 25.0–26.8 ms | 18–19 ms | 18–26 ms |
  | Zoom and pan: main-thread blocks over 12 ms in 3 s | 0 | 0 | 1 (longest 18 ms) | 23–36 (longest 32 ms) |
  | Open the 3D step: first frame | 4,115 ms | 4,048 ms | 3,274 ms | 3,121 ms |
  | Pose open: first frame | 272 ms | 219 ms | 428 ms | 292 ms |
  | Pose orbit: frames a second | 10.3 | 28.0 | 4.7 | 17.0 |
  | Pose orbit: the worker's frame | 92.6 ms | 34.8 ms | 142 ms | 11.4 ms |
  | Face-cap states (5): a frame to its pixels | 16.3–19.8 ms | 14.9–19.4 ms | 24–31 ms | 35–47 ms |
  | Face-cap states: WebGL calls a frame | 43,529–73,081 | 12,691–22,187 | the same | the same |

  Confidence per fix:
  - Item 7, one draw per mask: high. Draws 56,910 → 3,882 at each of the 12
    cameras in Node (fill masks 27,118 → 952, ink masks 27,840 → 978, the same
    mask triangles), the same pixels everywhere, and most of the gain above;
    not split from item 8 by a build of item 7 alone. It copies no mask on
    `raise-flap-3d` (it has none) or on the face-cap states
    (`foldPlacedFrame.measure`: 0 masks, the same 2,276–3,845 GPU calls), and
    takes `box_90` from 49 to 46 draws.
  - Item 8, lean state: high for the calls (the model 1.33M → 38k a frame
    with item 7, `raise-flap-3d` 345 → 153, the face-cap states 43–73k →
    13–22k) and for the pixels; not proven for time. In Chrome the frame is
    the GPU process's now (below), and the face-cap states lose nothing to
    their pixels (the render call 0.1–0.2 ms longer). In WebKit it costs the
    face-cap states 11–16 ms a frame (+46–52%), item 7 changing no call
    there: in a worker with every WebGL call a no-op, their JavaScript goes 4
    → 11 and 6 → 17–18 ms (Chromium 0.3 → 0.8–0.9 and 0.4 → 1.3 ms), while
    the whole frame's WebGL calls cost 2–4 ms on either side. Not diagnosed:
    this harness runs the frame's JavaScript 13–15× slower in WebKit than in
    Chromium on both sides, where the app's orbit on the model is at most
    ~2.3× (an 8.5 ms worker frame against 3.6 ms of JavaScript in Node), so
    how much of the loss reaches the app is open.

  Shallow models: `raise-flap-3d` stays within the runs' spread in every row
  in both engines (orbit, zoom and pan 124 fps in Chrome on both sides;
  WebKit 84.5, 78.6, 84.8 → 84.7, 78.3, 84.3 fps, the worker's frame 3.7 ms
  on both), and a frame's JavaScript in Node goes 0.01 → 0.04 ms. So the deep
  model's gain costs shallow ones nothing in Chrome; in WebKit it costs the
  face-cap states as above.

  Side effects, not attributed: in Chrome the main thread gets 160–237 rAF
  callbacks in a 3 s gesture instead of ~360, with no task on it over 12 ms;
  in WebKit, zoom and pan (not orbit) put 23–36 blocks over 12 ms on the main
  thread in 3 s (longest 32 ms, none over 50 ms). Headed WebKit (2 clean runs
  a side) matches headless within the runs' spread: orbit, zoom and pan
  5.6–5.7, 5.0–5.3, 5.7–6.0 → 28.9–29.2, 30.2–30.6, 29.2–29.3 fps, the
  worker's frame 130–132 → 7.6–8.6 ms.

  The same pictures: 0 differing pixels at the 12 cameras and in the stored
  Pose picture on the model and on `raise-flap-3d` (9 run pairs an engine),
  at the 12 cameras on the 5 face-cap states (60 captures, 9 pairs an
  engine), and on `box_90`, whose masks draw from the copy (1 pair an
  engine); each control differs (the model 5 of 13 captures,
  `raise-flap-3d` 13 of 13, the face-cap states 40 of 60, `box_90` 5 of 13).
  Stored Diagram scenes byte-identical over the model and the 14 fold
  fixtures (340 compared); `npm run diagram-corpus` 0 of 420 steps changed;
  in Node the 1,000 picks' digest and the Diagram capture's digest are equal
  on both models.

  The Goal, from the medians: not met. Chrome's orbit, zoom and pan frames
  are 20.6, 21.0 and 25.5 ms, WebKit's 35, 33 and 34 ms, against 16.7 ms
  (12.7 ms with the stop rule's 4 ms to spare), so Waves 3 and 4 go on. What
  bounds them now: in Chrome the GPU process, busy 83% of the traced orbit
  (~23 ms a frame) running the frame's WebGL calls, the worker's tasks
  spanning the same time; in WebKit the GPU, 21 ms of wait after the last
  call against the worker's 8.5 ms.

**Wave 3: the Diagram off the main thread, and the slider** (items 10–14;
~1–1.5 weeks; medium risk). Branches: item 10; item 11 on it; item 12; item
13; item 14 only if Wave 1 left the first hover above 50 ms.
- After: Pose release and import with no main-thread task over 50 ms; one
  capture per import; the slider at the orbit's rate (~60 fps in Chrome).

**Wave 4: headroom** (items 15–19, each only when the bench shows its
trigger).
- After: zoomed-in frames near the fitted view's; switching to the 3D step
  ~0.45 → ~0.25 s; the first pick after entering a state sooner.

**Stop rule.** After each wave, re-run the bench. When every Goal holds in
Chrome and WebKit with 4 ms to spare, the rest of Wave 4 and Later wait.

## Checklist

- [x] Feature branch `claude/3d-view-perf` cut from `main`, this plan its first commit

Wave 1
- [x] The owner's three calls answered (P1 no simpler picture; P2 Wave 1 to
  main on its own; P3 the desktop app held to the same bar)
- [x] WebKit baseline on the base commit (P3), beside Chrome's
- [x] Bench committed as `scripts/perf-3d/` (Node, Chrome and WebKit drivers,
  model path as an argument); base results saved for the base commit
- [x] `sheetFaceAt` by grid, same face as the scan (unit test over fixtures)
- [x] No 3D frame at an unchanged camera (runtime test; sim-perf readout at 0
  messages a second while hovering)
- [x] One mesh load in flight, the newest waiting
- [x] Pose captures after the view rests with no pointer down, cancellable;
  one undo entry per drag (test)
- [x] The Diagram reads through `FOLD_SCENE_QUERY`; the parent's scene only
  when used
- [x] Spread refusals kept per content key, reported once; Pose builds the
  skins mesh only when it draws it
- [x] Wave 1 bench table: first pick after an orbit, hover frames, Pose rest,
  import

Wave 2
- [x] One draw per mask; the emulator holds the frame equal; counts test
- [x] Lean state in draw batches; emulator fixtures with tints, clips,
  translucency, highlight and a cyclic plane. Tints, clips, synthetic cycles
  and partial orders, with opaque, faded and aux pens and as a wireframe:
  `apps/web/src/paper3d/spatialDrawState.test.ts`. Translucent faces and the
  highlight (the spatial path forces face alpha to 1 and passes no highlight),
  faded and aux ink, the solver refused while a batch is open:
  `packages/origami-simulator/tests/drawBatchState.test.ts`
- [x] Simulator `dist` rebuilt on both sides before browser runs
- [x] Pixel diff at 12 cameras on the model and the 3D fixtures: 0 pixels; the
  control differs
- [x] Bench: orbit, zoom and pan in Chrome and WebKit; one GPU-process trace
  per side; the face-cap campaign states

Wave 3
- [ ] Persistent capture worker with an AbortSignal
- [ ] Visible-only capture; stored scenes byte-identical; `npm run
  diagram-corpus` 0 changed, its summary in the PR
- [ ] Add reuses the card's capture
- [ ] Slider positions update; pixel diff at 3 angles 0; picks at settle read
  posed positions
- [ ] Slider driven through the tool's flow in the bench
- [ ] Pick index cache and idle build, if Wave 1 left the first hover above
  50 ms

Wave 4
- [ ] Zoom sweep; scissoring and off-screen skipping if fill-bound
- [ ] The 790–854 ms task after the first 3D frame and the 79 ms Pages task
  attributed
- [ ] One mesh load per state; programs shared; schedule built once
- [ ] `scene()` cached per state; `plane_landmarks` profiled
- [ ] React per wheel event and per Pose move profiled in a production build;
  fixed if over 4 ms

Close
- [ ] The 3D plan's "Later: cut the ink's GPU calls" item points here
- [ ] Final before/after table in the PR (Chrome and WebKit), a confidence per
  fix

## Later

- **Visibility by rank** (fold-pane-map's B1e): per plane, one pass writes each
  pixel's highest layer rank into a target and one paints the face whose rank
  matches, so commands scale with planes, not layers. The route to 60 fps at
  any stack depth with spread, but high risk (exact at rest; under spread two
  unrelated layers can meet on screen; MSAA edges; parity with the CPU's
  `spatialScreenIndex`), about a week. Only if Waves 2–4 leave the face-cap
  states or the desktop app under 60 fps.
- **Ink with the fill:** draw each face ring's ink right after its group's
  paint, reusing the mask already in the stencil, so a layer costs 4 commands
  instead of 6. Medium to high risk; only if needed before visibility by rank.
- **The no-GPU path** (874 ms per orbit picture, WebKitGTK only): a cheaper
  orbit picture, as the 3D plan already lists.
- **Page markup cache** beyond item 19.
- **A bucketed frame-time property** on the orbit event
  (`apps/web/src/analytics/trackFold.ts:279`), to see frame rates on owners'
  machines; enums and buckets only.
- **This state's refused spread** ("non-convex spatial cell piece") is a
  correctness question outside this plan. Once such a spread solves, Pose draws
  the spatial mesh, which is Wave 2's frame, instead of the skins mesh it draws
  at 124 fps today.
- **`WEBGL_multi_draw`:** not needed; item 7 gets one draw per mask without an
  extension, and WebKit support is unverified.
