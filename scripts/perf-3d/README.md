# 3D view performance bench

The before/after bench for `implementation-plans/3d-view-performance.md`: what
a 3D Fold state costs, in Node (counts and CPU) and in a browser (frames, the
main thread, pixels), on any checkout and any model. Local and on demand,
never in CI (CI runs only the unit tests, `*.test.mjs`, through `npm run
test:scripts`), no goldens: each side's results are saved under
`artifacts/perf/<label>/` (ignored by git) and `compare.mjs` prints two
labels side by side.

Node 22 throughout (`~/.nvm/versions/node/v22.14.0/bin/node`; vitest and these
scripts are not run on 26 here). Paths below are from the repository root.

```sh
NODE=~/.nvm/versions/node/v22.14.0/bin/node
MODEL="/path/to/model.osf"   # read-only; never copied into tracked paths
```

**The model stays read-only.** Every script reads it as it is on disk
(`lib.mjs`, `readModel`) and writes nothing back. Outputs derived from a
private model (scenes, pictures) stay under `artifacts/`.

**Load.** Other work on the machine moves every number: a run at a 1-minute
load above 3 was ~35% slower here, and background jobs were starved
200-4,000x. Run in the foreground, read `uptime` before each run, re-run when
the 1-minute load is above 4, compare medians only at a similar load, and
interleave base and after runs. Every result file records the load at its
start and at each phase.

## Each side

The label names the app code measured; by convention the commit it is built
from (`git rev-parse --short HEAD`). Base is the merge-base with main in its
own worktree (`scripts/setup-worktree.sh`); after is the working copy. In each,
build what the app imports, since a renderer change in a package is invisible
until its `dist` is rebuilt:

```sh
npm --workspace @treemaker/web run build:wasm             # when crates changed
npm --workspace @oristudio/layer-spread run build
npm --workspace @treemaker/origami-simulator run build
```

## Node: counts and CPU

```sh
$NODE scripts/perf-3d/setup.mjs --repo <checkout> --label <label>
$NODE scripts/perf-3d/engine.mjs --label <label> --osf "$MODEL" --reps 5 --landmarks
$NODE scripts/perf-3d/client.mjs --label <label> --model <model name> --reps 5
```

- `setup.mjs` bundles the checkout's app modules unchanged (its own esbuild)
  and copies its fold and layer-spread wasm to
  `artifacts/perf/<label>/node-build/`; `build.json` records the checkout's
  HEAD, its app, packages and crates trees, every wasm's hash, and its orbit
  convention (see Cameras below).
- `engine.mjs` replays every Fold sequence 5 times on a fresh engine through
  the app's reader, replayer and engine calls: each step, `summary`,
  `fingerprint`, `scene` cold and warm, the scene's clone, and with
  `--landmarks` every plane's `planeLandmarks`, front and back. It saves each
  3D state (`seq<S>-step<I>.{scene,report,op,landmarks}.json`) for client.mjs.
- `client.mjs` runs the app's TypeScript on each saved 3D state: the material
  (`prepareSpatialMaterial`, its budgets), the rest and skins meshes, the
  worker's four plans, one frame at the 12 fixed cameras (`cameras.mjs`)
  counted by kind (fill masks, paints, ink masks, strokes, clears)
  and by WebGL call on a counting GL, the frame's JavaScript on a free GL, the
  settle's map, 1,000 picks (with a digest of the answers), each plane's pick
  index, a fold-angle slider frame, and the Diagram's capture (with a digest of
  the stored scene). `--from <label>` runs this build's TypeScript on another
  label's saved scenes, which separates a TypeScript change from an engine
  change. `--cpu-fallback` adds the no-GPU picture. On a build with the
  mask copy (`spatialMaskCopy`, which `setup.mjs` exports only where the
  checkout has it) the mesh load makes it and every frame draws from it, as
  the worker does.

The counts are exact and machine-independent: they are the first check of a
change to the renderer's plans. The digests are the check that a faster path
answers the same.

## Browser: frames, the main thread, pixels

A production build served by `vite preview`, never the dev server: what
ships is minified with React in production mode, and the plan records that
WebKit's module workers fail under the dev server. One build per side, each on
its own port:

```sh
npm --workspace @treemaker/web run build --ignore-scripts      # after the builds above
npm --workspace @treemaker/web run preview -- --port 5310 --strictPort   # in the background; kill it after
```

Then, three runs per engine, interleaved and with `uptime` before each.
`--max-load 4` holds each phase until the 1-minute load is at or under 4
(idle, up to 20 minutes; the wait is recorded), since one phase of a run can
otherwise start in another job's spike:

```sh
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5310/ --osf "$MODEL" --engine chromium --run 1 --max-load 4
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5310/ --osf "$MODEL" --engine webkit --run 1 --max-load 4
# ... --run 2, --run 3
```

- **Chromium**: Playwright's, headless, with hardware WebGL (`--enable-gpu
  --ignore-gpu-blocklist --use-angle=metal`, as `scripts/large-osf-perf.mjs`
  launches it). **WebKit**: Playwright's, headless (WebGL2 and workers work
  headless on macOS; `--headed` shows the window). WebKit is the desktop
  app's engine; the shell itself is not driven.
- The label defaults to the commit `vite.config.ts` stamps into the build
  (`--dist`, default `apps/web/dist`): pass `--label` when the app code is
  the same as another commit's (say, a branch that only adds scripts).
- The viewport is 1440x900 at DPR 2 (`--viewport`, `--dpr`), the same on
  both sides. Service workers are blocked, so a build cannot be served from
  another build's cache.
- Phases (`--only a,b`): `open`, `orbit`, `zoom`, `pan`, `gl`, `trace`,
  `settle`, `pick`, `hover`, `switch`, `rings` (below), `pixels`, `diagram`.
  The header of
  `browser.mjs` says what each measures; input is synthetic pointer and wheel
  events dispatched on the pane at 120 Hz from a worker timer. `settle`,
  `pick` and `hover` aim at the paper, so they start from the fitted default
  view with the paper found again (`paperBeforePicks`): zoom and pan leave the
  view moved, by a zoom that varies from run to run.
- Instruments (`browser/inject.js`, `browser/gl-shim.js`): frames presented to
  each canvas; the simulator's own `getPerfStats()` (asked over comlink's wire
  protocol: keep the `oristudio:sim-perf` flag off, since it reads and
  resets); a WebGL wrapper in the simulator worker (its script is served with
  the wrapper prepended) for draws, clears, triangles and the issue time per
  frame, and on request every call, the GPU timer (Chromium only: WebKit has
  no `EXT_disjoint_timer_query_webgl2`), draws as no-ops, or a readback;
  main-thread blocks from the gaps of a 4 ms worker ticker (WebKit has no Long
  Tasks API; Chromium's `longtask` entries are kept beside them); the rAF
  cadence; and, in the `rings` phase only, the clears of 2D canvases
  (`watchOverlays`). A timing run's WebGL wrapper wraps only draws and
  clears; `--no-shim` serves the worker unchanged through the same route
  (results under `<model>-noshim/`), to show what the wrapper costs. The
  route stays either way: loaded straight
  from `vite preview`, WebKit refused the simulator worker under the page's
  COEP and the 3D view drew nothing.
- The worker's frames are placed on the page's clock by their arrival
  (`skewMs` in each row): in one Chromium run the worker's clock was seconds
  off the page's, and the frames all fell outside their windows.
- `trace` (Chromium only) records one 3 s orbit under a Chrome trace of every
  process (`trace.json` beside the results, tens of MB) and keeps each
  thread's busy time from it (`trace.mjs`: the union of its top-level tasks).
  In Chromium the GPU process's main thread (`CrGpuMain`) runs again every
  WebGL call the simulator worker issues, so the two busy times say which of
  them a frame waits on. `node scripts/perf-3d/trace.mjs <trace.json>` prints
  the busiest threads of any trace. A top-level task misses what the page's
  main thread does after it, in the task observers: a 2D canvas's flush to
  the GPU process and any wait there. The `rings` phase's traces
  (`--trace-rings`, below) are read for those too.
- Output: `artifacts/perf/<label>/<engine>/<model>/run-<n>/results.json`,
  `pixels/*.png` and a screenshot per phase.

### Pixels

Every run saves the 3D layer's bitmap at the 12 fixed cameras (see Cameras
below), and two pictures after a fixed drag from the view cube's Front: the
Diagram's stored Pose picture, as the Steps view paints it
(`diagram-pose-picture.png`), and Pose's own canvas at the end of the drag
(`diagram-pose-canvas.png`). The drag goes down the stage, so the eye rises
0.32 rad above the table and Pose's floor is in view through it (Pose's floor,
below). Diff two runs of one engine:

```sh
$NODE scripts/perf-3d/pixels.mjs artifacts/perf/<base>/chromium/<model>/run-1 artifacts/perf/<after>/chromium/<model>/run-1 --expect same --out artifacts/perf/<after>/diff-chromium
```

Across the two orbit conventions (Cameras below) only the 12
`fold-camera-*.png` compare: run both sides with `--only pixels`, since
`pixels.mjs` diffs every capture the two runs share. The Pose picture
(`diagram-pose-picture.png`) differs between a table build and a facing build
by design. The view cube works in the stored camera's orient, which Facing you
changed, so its Front is edge-on to the held face in a table build and straight
at it in a facing one; and the step it poses was imported at the state's
default view, which Facing you changed too. It compares only between two builds
of one convention, as a 3D step's stored scenes from `diagram/captures.mjs` and
`client.mjs`'s Diagram capture do.

Exact by default (any channel). The control shows the diff can see a change:
a run with `--control 400` skips the blocker mask of one group in every 3D
frame (the group after the 400th stencil-1 clear) and ends the Pose drag a
pixel further:

```sh
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5310/ --osf "$MODEL" --engine chromium --only pixels,diagram --control 400
$NODE scripts/perf-3d/pixels.mjs artifacts/perf/<label>/chromium/<model>/run-1 artifacts/perf/<label>/chromium/<model>-control400/run-1 --expect different
```

A model whose frames draw no fill masks has no group to skip:
`raise-flap-3d`'s 3D layer comes out the same under `--control 0`. There
`--control-draw 0` skips each frame's first draw instead (results under
`<model>-controldraw0/`).

A crease pattern opens through Fold's Import CP instead: `--import` drops the
`--osf` file (a `.fold`) on the Fold workspace's empty sequence, and a pattern
with creases folded short of flat lands as a 3D step. `box_90` is a committed
one whose mesh draws masks from its mask copy (`spatialMaskCopy`):

```sh
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5310/ --osf tests/fixtures/fold-angle-3d/box_90.fold --import --engine chromium --run 1 --only open,orbit,pixels,diagram
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5310/ --osf tests/fixtures/fold-angle-3d/box_90.fold --import --engine chromium --only pixels,diagram --control 3
```

Each pixels row carries its camera's last worker frame (`frame`: the draws,
the clears, and the draws a control skipped). Group 3's mask is two runs of the
face buffer at cameras 0-7, drawn from the copy in one draw, so `--control 3`
skips one draw there (two on a build before the copy). Its pictures differed
at cameras 05, 07, 10 and 11 (1-2 pixels each) in both engines, and the Pose
picture through the longer drag; a build before the copy, under the same
control, came out the same in Chromium.

The 3D layer at the 12 cameras came out the same in Chromium and WebKit here;
the stored Pose picture did not (5.7% of its pixels), so diff within one
engine.

### Pose's floor

Pose's 3D view lays Fold's floor on its stage, under the canvas
(`implementation-plans/pose-floor-rotation.md`, section 4). It is a layer on
the page and nothing else, so neither Pose picture has it: both compare,
`--expect same`, with a build that has no floor, when both runs come from
this version of the bench. The drag went up the stage before it, which took
the eye under the table, where no floor is drawn; a run from before then
posed another picture and does not compare. `results.json` keeps the floor's
layer at the end of the drag (`phases.diagram.poseFloor`: `shown` and its
`opacity`; null on a build with no floor in Pose).

The Pose orbit and resting-drag rows (`poseOrbit`, `poseRest`) are timed
with the floor in view, and each keeps the floor's layer before and after it
(`poseOrbitFloor` and `poseRestFloor`: `before` and `after`, each as
`poseFloor` is, null on a build with no floor in Pose), so a run shows from
its own output that the floor was on the stage as each row began and ended.

Then the phase opens Pose again, from the camera the drag stored, and times a
roll beside its control, three of each in turn: a 3 s Shift-drag
(`poseRoll`), which turns the model on the floor, and the same drag with no
Shift (`poseRollControl`), an orbit. A roll moves the floor's up every frame,
so the floor measures the paper again each frame, where an orbit reuses the
height it measured. Its cost is in the pointer move: the move's handler asks
the floor before the worker. Each roll row keeps the floor's layer at its
end (`floor`), and the floor before the first (`poseRollFloor`). The rows
come after the stored picture, so the orient a roll leaves never reaches it.
`compare.mjs` prints them under Diagram, with the roll less its control.

### Turn Model in Pose

Pose's toolbar has Turn Model on a 3D step, which puts Fold's rings up on
the model (`implementation-plans/pose-floor-rotation.md`, section 6). Whether
a build has it is read from the page (its button, `aria-label="Turn Model"`)
and checked against `--repo` (`apps/web/src/diagram/capture/usePoseTurn.ts`,
rings.mjs `poseTurnBuildOf`), so a run is refused rather than measured as the
other build. The phase turns it on from its button, as a user turns it; the
app has no hook for the bench. `results.json` keeps which build it was
(`phases.diagram.turnModel`).

On a build with it, Turn Model is on for the fixed drag and the stored
picture, and no ring is touched: from Front the spin ring lies edge-on
across the middle, so the drag is pressed where no ring is, nearest the
middle (`poseFixedDragAt`), with the same moves. An orbit turns by the
drag's moves, not by where it was pressed, so both Pose pictures compare,
`--expect same`, with a build without Turn Model, which still presses in the
middle. The rings' two canvases there, with no ring lit, are kept as
`pixels/diagram-pose-rings-near.png` and `-far.png`, with where the rings
lie (`poseRings`). They are a layer on the page, in neither Pose picture; a
build without Turn Model writes none, and `pixels.mjs` compares the pictures
both runs have, so two runs of a build with it compare them too.

The rows before the fixed drag, and the rolls, run with Turn Model off, so
they time what they always timed (opening a step from the list puts it
down). After the rolls it is turned on again for its rows: a 3 s drag of one
ring (`poseRingDrag`) beside the same drag pressed where no ring is
(`poseRingDragControl`), an orbit, three of each in turn, both with the
rings up and the rings' redraws counted (`overlays`). Every row starts from
the step's starting pose (Reset Pose, from the toolbar), with no ring lit,
the rings where they were first found (`poseRingLayout`, from their own
canvases as the `rings` phase finds Fold's) and the Step pane's three angles
all 0, or is refused. After it, those angles say whether it did what its
label says (rings.mjs, `poseRingRowProblems`): a ring drag turns the ring
pressed and no other, and its control turns none. A row that did not is
kept aside with its reasons (`poseRingDropped`), out of the medians, with
the ring the pill named after it (`pill`) and the angles (`angles`) on every
row. A ring drag turns the model in whole degrees, so its frames a second
are set by how often the drag crosses one, as the `rings` phase's are.
`compare.mjs` prints them under Diagram, with the ring drag less its
control and the rows dropped.

### Cameras

The 12 fixed cameras (`cameras.mjs`) are rotations of the display frame:
eight around from above the table at two tilts and four from below, as the
bench first set them. A checkout's Fold orbit angles mean one of two things.
Main's orbit turns from the top view (`FACE_ON`, the "table" convention). Hold
still's stages 1–4 (`implementation-plans/fold-3d-hold-still.md`, "Facing
you") turned it from the front view, the held face upright (`FACING`,
"facing"); stage 5 went back to the table (section 15). The same angles are
another camera in each, so every script gives a checkout the angles that draw
the 12 rotations in its own convention, read from whether its
`foldPlacedCamera.ts` has `FACING` (`lib.mjs`, `orbitConvention`; `FACE_ON`
is now in `paper3d/roomCamera.ts`, which is read too). Two
checkouts' 3D-layer pictures, and `client.mjs`'s frames, then compare at the
same cameras.

- `client.mjs` and `engine.mjs` read the convention from `build.json`; run
  `setup.mjs` again for a build that has none.
- `records.mjs` hands the angles to the records page's `capture`.
- `browser.mjs` drags a table build to each camera from Top view (`-yaw/0.01`
  by `pitch/0.01` CSS px, the orbit's sensitivity): none of them rolls in
  that convention. In the facing convention ten of the twelve roll, which no
  drag reaches, so a facing build is set through its set-orbit route
  (`window.__oriFoldOrbit`, that build's `foldOrbitBenchRoute.ts`, which went
  with Facing you, L36). The route exists only while localStorage's
  `oristudio:perf-3d` is `1`, which the driver sets before the app loads.
- A build kept outside `<checkout>/apps/web/dist` takes `--repo <checkout>`,
  the checkout it was built from. A build whose route does not match its
  checkout's convention is refused.

In `browser.mjs` only the `pixels` phase is set by rotation. Every other phase
starts from the default view of the build's own convention, which Facing you
changed, or from where a drag from it left the eye. The pane turns to it as it
first enters 3D. The timing phases (`orbit`, `zoom`, `pan`, `gl`, `trace`,
`settle`, `pick`, `hover`) go back to it through Fit and then Shift+Home. The
`diagram` phase poses a step imported at it, and `client.mjs`'s Diagram
capture draws one there too. A drag is the same pointer move on both sides,
but it turns the eye about the paper's normal in a table build and about the
paper's up in a facing one. So between a table build and a facing build these
phases time different camera paths over different pictures. Measure a change
against a base in its own convention: for Hold still on 3D models, stages 1–4
against the feature branch with Facing you merged, and from stage 5, in main's
frame again, against main (`implementation-plans/fold-3d-hold-still.md`, Lane
7 and L36).

### Rotate in hand: `rings`

The `rings` phase takes Rotate in hand on the 3D step (`r`, as a user does)
and times what it costs there. Which Rotate the build has is read from the
page: the 3D window with the rings' two canvases
(`canvas[data-fold-rings="near"]` over the paper, `"far"` under it), or, on a
build from before the rings, the 2D Rotate window. The checkout given to
`--repo` must agree (it has the rings' component or not:
`components/paper/TurnRings.tsx`, or `components/fold/canvas/FoldRotateRings.tsx`
in a checkout from before it moved, `RINGS_SOURCES`), or the run is refused
(`rings.mjs`, `ringsBuildOf`). On a facing build every row starts
from one camera, `RINGS_CAMERA` (30° round from the front view and 20° above
it, a raised flap's default view there), set through the set-orbit route; a
table build has no route, and starts each row from its default view instead.

Three rounds, each of these rows in turn:

- **The control** (`noTool`): Rotate put down, then the orbit phase's 3 s
  drag from that camera, pressed where the next row presses. The same
  figures as `orbit`.
- **Orbit with Rotate in hand** (`orbit`): Rotate taken in hand again, then
  the same drag from the same camera and point, where no ring is (the pane's
  middle on a build without the rings). The same figures; on a build with
  the rings, how often each rings canvas was redrawn. On the branch, this row
  less the control is what the rings cost an orbit: frames a second, the
  worker's frame, a move's cost, the main thread's blocks and the present
  gaps, read within the one build. Read it on the main thread too, not in
  the worker's frame alone: in Chromium a frame can be bound by the GPU
  process rather than the worker (`trace.mjs`). On a build without the
  rings, Rotate in hand shows the model turned an eighth of a turn, the
  tool's preview of its default amount (on the raised flap, in a taller
  frame too): another picture, so its rows in hand are not set against the
  branch's (each row records the frame it presented, `present.size`).
- **Ring drag** (`ringDrag`, a build with the rings): the same 3 s path
  pressed on one ring, at a point clear of the other rings and of every far
  half. The same figures, the ring the pill names, and that a turn is
  pending; Esc puts the turn back before the next round. A ring turns the
  model by whole degrees, and those steps set when a frame is presented:
  compare a ring drag with its orbit by the worker's frame and a move's
  cost, not by frames a second or the present gaps.

Then, on a build with the rings:

- **Hover on that ring**, 3 times: 3 s of hover moves in a 3 px figure about
  the point. The 3D view's frames (`frames3d`: presented, the worker's
  renders, its frame records), which should be none; each rings canvas's
  redraws; and clears of any other 2D canvas (`overlays.other`), which should
  be none too.
- **The far-half test** (`farTest`): hover moves at fixed points of six kinds
  (`FAR_TEST_CLASSES`): empty, on a near half and on a far half, each off the
  paper and over it, up to 4 points of each. Each point takes one move alone,
  timed (`firstMovesMs`; the first on a far half readies the pose for the
  test), then 5 rounds of 50 moves back to back, timed together
  (`browser/inject.js`, `hoverBatches`). A move where the last one was
  changes nothing on screen, so a batch is the app's work for a move. The
  test's cost is a far half's move less a near half's, off the paper and over
  it (`rings.mjs`, `farTestSummary`). The batches are measured as a row is,
  so the 3D view's frames across them are counted as for a hover
  (`farTest.frames3d`): the coverage test and a far half lit should cost
  none.

Each row is checked, as the build is. With Rotate in hand a row starts with
no ring lit and no turn pending: the end of a ring drag leaves its ring lit,
which neither Esc nor the route's camera clears, so the pointer leaves the
pane first, and a row that would still start otherwise refuses the run. The
rings must lie where they first lay each time Rotate is taken in hand again.
A row that did not do what its label says is dropped with its reasons
(`phases.rings.dropped`; `rings.mjs`, `ringsRowProblems`): an orbit after
which a turn is pending (its press took a ring), a ring drag whose pill names
another ring or after which no turn is pending, a hover that lit no ring.
compare.mjs counts the dropped rows; a turn still pending after Esc, which
would carry into the next row, refuses the run.

With `--trace-rings` (Chromium only), the phase ends with three more drags
from the same camera and press: an orbit with no tool, an orbit with Rotate
in hand and, on a build with the rings, a ring drag, each under a Chrome trace
of every process (`rings-trace-control.json`, `-inHand`, `-ringDrag` beside
the results, tens of MB each). They are kept apart from the measured rows, in
`phases.rings.traced`, since a trace slows what it records. Each keeps the
threads' busy time, as `trace` does, and where the page's main thread spent
the drag, from its first pointer move to the end of its last (`trace.mjs`,
`traceMainThread`): every event's self time once, by the kind of work its
name says (`TRACE_KINDS`: script, style, layout, paint, compositing, raster,
image, GC, a 2D canvas's flush, a wait on the GPU process); by what ran each
task (a pointer move, a message such as the worker's frame, the page's frame),
with the canvas flushes in them; the canvas flushes between two of the page's
frames; style and layout run inside script, by the script that ran them; each
thread's time waiting on the GPU process; and the long tasks. The bench's
pointer moves are dispatched from its ticker (`inject.js`), so a style or
layout a move's handlers force is laid to the ticker's script unless the
trace has the stack.

The app gets no hook for this. The rings are found in what the page draws:
their canvases are copied and the copies read, never the page's own canvases
(`ringsSnapshot` in `browser.mjs`); each painted pixel is given the ring whose
ink it wears, and the paper's bitmap says where the paper covers
(`ringsLayout` in `rings.mjs`). Redraws are counted by wrapping
`clearRect` while the phase runs (`watchOverlays`), on both sides alike: the
rings clear a canvas before each draw. A canvas drawn without a clear, or a
WebGL one, is not counted that way; the 3D view's are counted as frames.

What it cannot measure:

- the time from a pointer move to its picture on screen. The instruments see
  a frame handed to a canvas, not displayed, and Event Timing reports neither
  `pointermove` nor synthetic events, which are all the bench dispatches;
- what React's share of a move is: a timed move is all its synchronous work;
- the far-half test by itself: only as the difference of two kinds of point.
  Every move also pays the pane's other handlers, so where the paper is small
  the difference can be within the batches' spread: read it on the 956-face
  model, beside each kind's spread (`farTest.classes`; the timer's step is
  recorded, `timerResolutionMs`);
- the compositor's work to show the two rings canvases, and in WebKit the
  GPU's time at all (no timer query);
- the desktop app: WebKit stands in for its engine, and Lane 7's desktop pass
  is by hand.

## Campaign records: the face-cap states

States no document opens, such as the 3D plan's face-cap states (4,096 faces,
`implementation-plans/fold-3d-folds.md`), come as campaign records:
`crates/oristudio-fold/tests/spatial_measurements.rs` output, the input of
`foldPlacedFrame.measure.test.ts`. `records.mjs` draws them in a browser with
one checkout's renderer, so a renderer change is measured on them too:

```sh
$NODE scripts/perf-3d/records.mjs --repo <checkout> --label <label> --records <records.jsonl> --engine chromium --run 1 --max-load 4
$NODE scripts/perf-3d/records.mjs --repo <checkout> --label <label> --records <records.jsonl> --engine chromium --control-draw 14
$NODE scripts/perf-3d/pixels.mjs artifacts/perf/<base>/chromium/facecap/run-1 artifacts/perf/<after>/chromium/facecap/run-1 --expect same
```

- The checkout's modules are bundled for the browser with its own esbuild
  (they import its packages' `dist`: build them first) and served from a
  routed origin with `browser/records-page.js` and `browser/gl-shim.js`: no
  server. Each record is laid out as the folded pane does it and loaded as the
  simulator worker loads a mesh (`FoldedMeshSource.create`, plans and mask
  copy included) on a WebGL2 OffscreenCanvas, 1600x1000 device px, at the
  face-cap measurement's camera with the pane fitted to the model (that
  measurement's own pane suits a unit sheet; a record's 400-unit sheet lands
  off it).
- Per record: the 12 cameras saved as PNGs with the frame's draws and clears
  and the pixels painted (a frame that drew nothing is reported); every WebGL
  call of one frame a camera; in Chromium the GPU timer; then `--frames`
  frames a camera, each waiting for the GPU before its snapshot (a 1 px
  readback, as the 3D plan timed the face-cap frames), timed from the render
  to its pixels, with the render call alone beside it.
- `--control <group>` and `--control-draw <k>` change the picture on purpose,
  as in `browser.mjs`. On the face-cap states a skipped fill mask changes
  nothing (`--control 3` and `--control 10` came out the same: the layers
  above paint over what it let through); `--control-draw 14` skips each
  frame's 15th draw (at camera 0 the first plane's top layer, which is drawn
  without a mask) and changed 40 of the 60 captures in Chromium.
  Results: `artifacts/perf/<label>/<engine>/facecap[-control...]/run-<n>/`.

## Compare

```sh
$NODE scripts/perf-3d/compare.mjs --base <base label> --after <after label> --model <model name>
```

Browser rows: each run's value is the median of its repetitions (the first
pick after an orbit: the worst of three, beside how many blocked, since some
repetitions do not block at all); a side shows the median of its runs and
[min-max] across them, with each run's load. Then the change of the medians,
and the noise verdict (`lib.mjs`, `noise`): `within` when the two sides'
ranges over their runs overlap, `beyond` when every run of one side lies past
every run of the other. With three runs a side that is a coarse rule and a
generous one; read a `beyond` beside the load of each run. Node
rows: the medians each script saved, the exact counts, and the digests. With
`--base` alone it prints one side. `--after-model` reads the after side from
another variant of a label, say what the WebGL wrapper costs:

```sh
$NODE scripts/perf-3d/compare.mjs --base <label> --after <label> --model <model name> --after-model <model name>-noshim --engine chromium
```

The `rings` phase's rows are under "Rotate in hand". A build without the
rings has only its control and orbit rows there. The rows in hand, and in
hand less the control, show each build's own value with no change and no
verdict (`n/a`): the two builds' Rotate shows different pictures. The rings'
cost is the branch's in hand less its control. The frame each kind of row
presented is printed beside it, and the rows dropped by a failed check are
counted over every run.

## Lane 7: Hold still on 3D models

The performance lane of `implementation-plans/fold-3d-hold-still.md` (§9),
on the 956-face model read in place. Two comparisons, each against its own
base:

- **Browser**, Chromium and WebKit: the stage-1 feature tree (Facing you,
  before the rings) against the branch. Both are in the facing convention,
  so the timing phases time the same camera paths (Cameras, above).
  - **Both carry the same main.** A branch that has merged a later main can
    replay a model to other states through main's own engine changes; the
    timing phases would then time different work on another picture and lay
    main's change at the branch's door. So the branch is measured at a
    commit of its own on the base's main (for Hold still, stage 2's merge,
    whose main is the stage-1 tree's), and before any browser run
    `same-state.mjs` must find both sides replaying the model to the same
    states: the same step statuses, crease marks and aux pieces, and every
    3D scene byte for byte.
  - The phases with no tool in hand (`open`, `orbit`, `zoom`, `pan`, `pick`,
    `hover`, `switch`) should be within noise of the base. `rings` times
    Rotate in hand: what the rings cost an orbit is read on the branch alone,
    its orbit in hand less its control, since the base's Rotate shows
    another picture (Rotate in hand, above).
- **Node**: main against the branch with main merged (its fold bridge built
  from its own crates), where the plan reads what the feature costs against
  main across the two conventions: `engine.mjs`, and `client.mjs` at the 12
  cameras converted to each convention.

The noise rule is the one under Load, above: foreground, `uptime` before
each run, `--max-load 4`, and no lane while another measured bench runs on
the machine. Base and after are interleaved, and their order turns about
from pair to pair (base then after, after then base, base then after), so
drift over the session (heat, caches, load) does not land on one side. Three
browser runs a side and engine; the Node scripts take `--reps 5`.

Run every side from checkouts of the measuring agent's own: a worktree
another agent works in can change or go away under the runs, and
`artifacts/perf/`, which git ignores, goes with its checkout. Copy each
label's `artifacts/perf/<label>/` to a folder that is kept after its runs.

```sh
NODE=~/.nvm/versions/node/v22.14.0/bin/node
MODEL="/path/to/the-956-face-model.osf"   # read in place
BASE=<checkout at the stage-1 feature tree>
AFTER=<checkout of the branch on the base's main>
MERGED=<checkout of the branch with main merged>
MAIN=<checkout at main>
OUT=<a folder outside every checkout>
```

Each checkout's wasm and packages are built from its own source first (Each
side, above). The two browser builds go to folders of their own, never a
checkout's `apps/web/dist`. `npm --prefix <checkout> --workspace
@treemaker/web exec` runs vite in that checkout's `apps/web`, so each build is
stamped with its own commit, which is its label (a commit that only adds
scripts to the app code measured takes `--label` with that app code's
commit):

```sh
npm --prefix "$BASE" --workspace @treemaker/web exec -- vite build --outDir "$OUT/dist-base" --emptyOutDir
npm --prefix "$AFTER" --workspace @treemaker/web exec -- vite build --outDir "$OUT/dist-after" --emptyOutDir
npm --prefix "$BASE" --workspace @treemaker/web exec -- vite preview --outDir "$OUT/dist-base" --port 5363 --strictPort    # in the background; kill it after
npm --prefix "$AFTER" --workspace @treemaker/web exec -- vite preview --outDir "$OUT/dist-after" --port 5364 --strictPort  # in the background; kill it after
```

The check before any browser run: both sides replay the model to the same
states. It exits 1, listing each difference, when they do not:

```sh
$NODE scripts/perf-3d/setup.mjs --repo "$BASE" --label <base label>
$NODE scripts/perf-3d/setup.mjs --repo "$AFTER" --label <after label>
$NODE scripts/perf-3d/engine.mjs --label <base label> --osf "$MODEL" --reps 1
$NODE scripts/perf-3d/engine.mjs --label <after label> --osf "$MODEL" --reps 1
$NODE scripts/perf-3d/same-state.mjs --base <base label> --after <after label> --model <model name>
```

Then, from this checkout, base and after in turn order, `uptime` before each:

```sh
PHASES=open,orbit,zoom,pan,pick,hover,switch,rings
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5363/ --osf "$MODEL" --engine chromium --run 1 --only $PHASES --max-load 4 --dist "$OUT/dist-base" --repo "$BASE"
$NODE scripts/perf-3d/browser.mjs --url http://localhost:5364/ --osf "$MODEL" --engine chromium --run 1 --only $PHASES --max-load 4 --dist "$OUT/dist-after" --repo "$AFTER"
# --run 2 after then base; --run 3 base then after; then all six again, in that order, with --engine webkit
$NODE scripts/perf-3d/compare.mjs --base <base label> --after <after label> --model <model name>
```

The Node bench, main against the branch with main merged, in the same
turning order, `uptime` before each:

```sh
$NODE scripts/perf-3d/setup.mjs --repo "$MAIN" --label <main label>
$NODE scripts/perf-3d/setup.mjs --repo "$MERGED" --label <merged label>
$NODE scripts/perf-3d/engine.mjs --label <main label> --osf "$MODEL" --reps 5 --landmarks
$NODE scripts/perf-3d/engine.mjs --label <merged label> --osf "$MODEL" --reps 5 --landmarks
$NODE scripts/perf-3d/client.mjs --label <merged label> --model <model name> --reps 5
$NODE scripts/perf-3d/client.mjs --label <main label> --model <model name> --reps 5
$NODE scripts/perf-3d/compare.mjs --base <main label> --after <merged label> --model <model name>
```

The plan's one desktop pass is by hand (`npm run dev:desktop`), on the same
model: no script drives the desktop shell.

## Files

| File | What |
|---|---|
| `lib.mjs` | Arguments, statistics, load, the checkout's identity and orbit convention, the model (read-only, as it is on disk), the browser launch |
| `cameras.mjs` | The 12 fixed cameras as rotations, and their orbit angles in each convention |
| `setup.mjs`, `engine.mjs`, `client.mjs` | The Node bench |
| `browser.mjs`, `browser/inject.js`, `browser/gl-shim.js` | The browser driver and its page and worker instruments |
| `rings.mjs` | The `rings` phase's pure parts: which Rotate a build shows, where the rings lie on screen, a row's checks and its 3D frames, the far-half test's cost |
| `same-state.mjs` | Lane 7's check that two sides replay the model to the same states |
| `trace.mjs` | Busy time per thread of a Chrome trace (`browser.mjs`'s `trace` phase), and where the page's main thread spent a traced drag (`--trace-rings`) |
| `records.mjs`, `browser/records-page.js` | Campaign records (the face-cap states) drawn in a browser |
| `png.mjs`, `pixels.mjs` | A dependency-free PNG codec and the pixel diff |
| `compare.mjs` | Two labels side by side |
| `png.test.mjs`, `trace.test.mjs`, `cameras.test.mjs`, `rings.test.mjs`, `same-state.test.mjs` | Unit tests for the codec, the diff, the statistics and the noise rule, the trace's busy time and main thread, the cameras in both conventions, the rings' layout, row checks and far-half summary on synthetic pictures, and the same-state check |
