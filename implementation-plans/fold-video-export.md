# Fold: export a sequence as a video

Status: being built, 2026-12-24.

## Goal

"Export video…" in the Fold workspace makes an MP4 of the sequence, with the
paper moving from each step to the next.

- The window opens under "Export steps…" and looks like it: a preview on the
  left that plays, and four choices on the right (Steps, Shape, Speed,
  Captions). Drag the preview to turn the model. The angle you leave it at is
  the angle of the video.
- The paper moves as paper does. Flat panels turn about their creases. Where a
  fold cannot be made without bending paper (an inside reverse fold), the model
  opens, the reversed tip turns rigidly, and the two walls of the body give a
  little; no crease travels across them and no panel is broken into pieces.
- Where no good motion is found, the video cuts to the result, and the window
  says which steps do.
- Layers are drawn at 0% spread, in the engine's own order: nothing shows
  through the paper in front of it.
- It is quick. The preview is up in about 200 ms, plays at 60 frames a second,
  and a one-minute square video takes 15 seconds or less to make on an M1 Max.
- It works wherever the browser can encode H.264, on the web and in the desktop
  app, and says so plainly where it cannot. Nothing is uploaded.

Not in this version: playing the motion on Fold's own canvas, an angle per
step, captions of your own, sound, GIF.

## Approach

```
Fold's session ──► foldVideoSource ──► studio (one worker) ──► preview pictures
   engine: still(state), motion(state)     plan, camera, painter        └─► MP4 bytes ──► save
```

The main thread asks Fold's engine how each step moves and hands the answers to
one worker, the studio. The studio draws every picture, for the preview and for
the file alike, so the two cannot differ. `apps/web/src/fold/video/foldVideo.ts`
holds the types they share.

### 1. The motion (`crates/oristudio-fold/src/spatial/transition/`)

`Paper::read` cuts both states along each other's creases, so one set of panels
describes the start and the goal. Then, in order:

1. **Turning panels.** Panels that keep their neighbours at a fixed angle are
   one plate. The plates and the creases that turn are a linkage. A fold about
   one line turns through equal angles; plates around a vertex that is flat at
   both ends keep the ratios of the half-angle tangents; anything else is solved
   from the middle of the motion outwards, closing every loop with Newton steps.
2. **A reverse fold.** The tip is two rigid halves about the turning spine. The
   body opens just enough to let it through. The body's two walls are flat
   sheets that shear and stretch as little as they can (local/global iteration,
   with inequalities that keep each layer on its side of the next).
3. **The gate.** 33 places along the way: both ends match the states, no panel
   passes through another, no layer is on the wrong side near either end, and
   the walls stretch no more than the limit. A motion that fails is a cut, with
   its reason.

Work is bounded: a leg over the size or time limit is a cut (`too_large`).

The engine's answer is `FoldMotionLeg` (`foldEngineMotionWire.ts`): places for
33 moments, and three orders of the same panels — as they lay at the start,
while they move, and as they lie at the goal. With each moment comes how far
the panel that has turned most leans from either end, which says when an end's
own order may be used.

A Repeat gives one leg for each fold it makes; a precrease two (there and back,
a small pinch too); a pleat one, both hinges together; a turn none for the
paper. A cut says where the paper lands (`landing`): the largest panel that can
stays put, so the picture does not jump more than the fold does.

`scripts/fold-motion-corpus.mjs` asks the built engine for every step of every
`.osf` under a folder and counts what moves, what is cut and why, and the time.

### 2. The painter (`foldMovingMesh.ts`, `foldVideoPainter.ts`)

The 3D painter already draws any set of planes with exact layer order: inside a
plane by stencil masks made from the order, between planes by depth. What is new
is that the paper moves under it:

- `FoldedMeshSource.pose(positions, planes)` puts new places in the position
  texture and new normals in the plan. Nothing else is rebuilt between frames.
- A leg is drawn with one of its three orders. Close to an end (the panel that
  has turned most leans under 5°, and under half the eye's height over that
  plane) it is that end's, whose masks do not depend on depth, so near-touching
  layers cannot flicker. In between it is the moving order.
- A crease's line lies on the paper on either side of it (`edgeBeside`), so a
  flap that starts to rise does not cover half of the line it turns about.
- One WebGL context, one set of programs, drawn to the canvas's own antialiased
  buffer.

### 3. When and from where (`foldVideoPlan.ts`, `foldVideoCamera.ts`)

The plan is made from the script alone, so the length is known at once. A step
is 420 ms for its words and the camera, its folds, and 320 ms at rest. Lengths
at Normal: a fold 1.05 s, a turn 1.4 s, a fold and unfold 2 × 0.95 s, a petal,
squash or rabbit ear 1.9 s, a reverse fold 2.6 s, a Repeat its own folds
quickened to 4 s at most. Slow is 0.6 of that speed, Fast 1.7.

The camera stands in front, 50° up (`FOLD_TURN_VIEW`). It holds still while
paper moves, except for a step that turns the model. Between steps it moves only
when the model has become clearly smaller than the frame it is in, or would
leave it. Steps seen from one place are framed together, on everything their
paper reaches while it moves.

### 4. The file (`apps/web/src/lib/video/`)

WebCodecs' `VideoEncoder`, H.264, 30 frames a second, muxed by Mediabunny. The
encoder is fed limited-range BT.709 I420 rather than the canvas: Chrome writes
full range from a canvas, which other players show with gray whites. macOS's
system web view marks the stream full range whatever it is given, so that one
bit of the header is corrected. A picture that has not changed is encoded again
without being drawn again.

The encoder may spend 3 bits a second for each pixel. At 1 the lines of the
largest model in the corpus smear while it moves; at 3 no pixel is off by more
than 8 of 255, and above that the file stops growing: 12 MB for a minute of the
flapping bird, 17 MB for the largest.

### 5. The window (`apps/web/src/components/fold/video/`)

The Diagram's export window is the pattern: the frame, the busy states, focus,
Stop, and what is remembered. New: the player row (play, position, time).
Playback time never goes through React state.

Captions are the step's sentence in the Diagram's wording, without the parts
that name points or lines, since the video marks none. They come in through a
prop from `workspaces/`, because Fold may not import the Diagram.

### Choices made, and why

- **One worker for preview and file.** The main thread stays free, and what is
  previewed is what is saved.
- **The window waits for every step's motion before it plays.** Framing and
  length are then settled once. Most sequences take well under a second.
- **Stop ends the export and leaves the window open**, with the angle and the
  choices as they were. The Diagram's Stop closes its window; here the choices
  include an angle you set by hand.
- **A cut lasts as long as a fold.** The reader needs the time to see what
  changed.
- **White background, no floor or shadow.** As the Diagram's pages.

## Affected Areas

- `crates/oristudio-fold/src/spatial/transition/`, and a module of the bridge in
  `crates/oristudio-fold-wasm/src/motion.rs`
- `apps/web/src/fold/engine/foldEngineMotion*.ts`, `workers/foldSequenceWorker.ts`
- `apps/web/src/fold/video/`, `workers/foldVideoWorker.ts`
- `apps/web/src/paper3d/foldedMeshSource.ts`, `packages/origami-simulator`'s
  `MeshRenderer` (programs shared by context)
- `apps/web/src/lib/video/`, `mediabunny`, `NOTICE`, `LICENSING.md`
- `apps/web/src/components/fold/video/`, Fold's action catalog and menus,
  settings, analytics, locales
- `apps/tauri/src-tauri/src/lib.rs`: saving a binary file from raw bytes

## Checklist

- [ ] The motion engine: turning panels, reverse folds, the gate, the time limit
- [ ] The bridge: `still` and `motion`, tested over the committed fixtures
- [ ] The painter: a moving mesh, posed per frame, tested against a rebuilt one
- [ ] The plan and the camera
- [ ] Reading a sequence: script, motion, words
- [ ] The MP4 writer, checked in Chrome, Firefox, WebKit and the desktop web view
- [ ] The studio worker: preview pictures and recording
- [ ] The window, its command, menus, settings, analytics and 8 translations
- [ ] Desktop saves raw bytes
- [ ] Measured: first picture, preview frame time, export time, engine time
- [ ] Looked at: the flapping bird and the regression fixtures, start to end
