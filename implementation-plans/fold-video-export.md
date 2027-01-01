# Export a Fold sequence or a diagram as a video

Status: built, 2026-12-24. On 2026-12-25 came sizes, a resolution, your own speed, a
background color and the diagram of each step; then the same export from the Diagram,
a paper style, and crease patterns above the model (part 7). On 2026-12-26 each
workspace's exports moved into one window with tabs, of which Video is one (part 6);
then everything in a Shorts video with crease patterns got larger, and YouTube videos
got them too, right of the model. On 2026-12-27 the patterns got a look of their own,
red and blue, in which what a step folds is bright (part 7).

## Goal

The Video tab of the Fold workspace's export window makes an MP4 of the sequence,
with the paper moving from each step to the next. In the Diagram workspace it makes
one of the diagram, step by step as its cards show it (part 7).

- Each workspace has one "Export…" button and one window, with a tab in its title
  bar for each kind of file: Video, Step files and FOLD in Fold, which opens on
  Video; PDF, SVG, Step files and Video in the Diagram, which opens on the kind
  exported last. For now Fold offers Video alone: Step files and FOLD, and the
  menu's entries for them, are held back to be refined (`FOLD_EXPORTS_ON_OFFER`).
- Every tab looks alike: a preview on the left, which plays on Video, and the
  choices on the right. In Fold, drag the video's preview to turn the model. The
  angle you leave it at is the angle of the video.
- The choices are Steps; Size (square, YouTube video, Reels and Shorts,
  Instagram post, or your own width and height) with a Resolution up to 4K;
  Speed (Slow, Normal, Fast, or your own); Captions; Paper style; Background, any
  color; Diagram first, which opens each step with its diagram for as long as you
  set, fades the lines and arrows, and then folds the paper; and Crease pattern,
  which shows each step's above the model for Reels and Shorts and anything as tall,
  and to the right of it for a YouTube video and anything about as wide.
- The paper moves as paper does. Flat panels turn about their creases. Where a
  fold cannot be made without bending paper (an inside reverse fold), the model
  opens, the reversed tip turns rigidly, and the two walls of the body give a
  little; no crease travels across them and no panel is broken into pieces.
- Where no good motion is found, the video cuts to the result, and the window
  says which steps do. A cut stays on screen longer than a fold would.
- Every step starts with its paper in the middle of the picture, and paper that a
  fold does not move stays where it is.
- Layers are drawn at 0% spread, in the engine's own order: nothing shows
  through the paper in front of it.
- It is quick. The preview is up in about 200 ms for a sequence and half a second
  for a diagram of 50 steps, and plays at 60 frames a second or more. A minute of
  video takes 5 to 11 seconds to make at 1080 × 1080 and 22 to 42 at 3840 × 2160,
  on an M1 Max.
- It works wherever the browser can encode H.264, on the web and in the desktop
  app, and says so plainly where it cannot. Nothing is uploaded.

Not in this version: playing the motion on Fold's own canvas, an angle per
step, captions of your own, sound, GIF, and a transparent background. Browsers
can write a clean transparent video only as WebM. Chrome and Firefox show it;
Safari's engine and the Mac app's web view fill it with white, and the common
video editors do not open WebM. A plain background color can be keyed out in any
of them.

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
   with inequalities that keep each layer on its side of the next). Left to
   itself the body turns about the tip; where that swings its paper into itself
   (a fold square to the spine), it is tried again with the spine held still.
3. **The gate.** 33 places along the way: both ends match the states, no panel
   passes through another, no crease folds past flat, no layer is on the wrong
   side near either end or where layers first part, and the walls stretch no
   more than the limit. A motion that fails is a cut, with its reason.

Work is bounded: a step over the size limit, or one that takes more than a
billion multiplications to work out, is a cut (`too_large`). It is a count and
not a clock, so a sequence plays alike on every machine. That is about a second;
of the external corpus no step that moves needs a twentieth of it.

The engine's answer is `FoldMotionLeg` (`foldEngineMotionWire.ts`): places for
33 moments, and orders of the same panels — as they lay at the start, while
they move, and as they lie at the goal. With each moment comes how far the
panel that has turned most leans from either end, which says when an end's own
order may be used.

Nearly every motion has one order while it moves. Where many folds open or
close in one step, some layers still lie flat on each other while others are
already on their way, and nothing but their order says which is on top. Such a
motion is given in stretches, each with an order of its own, that change where
those layers part or meet (`stretches` in `transition/stacking.rs`).

A Repeat gives one leg for each fold it makes; a precrease two (there and back,
a small pinch too); a pleat one, both hinges together; a turn none for the
paper. A cut says where the paper lands (`landing`): the largest panel that can
stays put, so the picture does not jump more than the fold does.

An imported pattern replaces the state before it, so it moves from that state
like any other step. The sheet is cut along both patterns' creases, and a panel
whose middle lies right on a crease of the other belongs to the paper on either
side of it.

`scripts/fold-motion-corpus.mjs` asks the built engine for every step of every
`.osf` under a folder and counts what moves, what is cut and why, and the time.

### 2. The painter (`foldMovingMesh.ts`, `foldVideoPainter.ts`)

The 3D painter already draws any set of planes with exact layer order: inside a
plane by stencil masks made from the order, between planes by depth. What is new
is that the paper moves under it:

- `FoldedMeshSource.pose(positions, planes)` puts new places in the position
  texture and new normals in the plan. Nothing else is rebuilt between frames.
- A leg is drawn with one of its orders. Close to an end (the panel that has
  turned most leans under 5°, and under half the eye's height over that plane)
  it is that end's, whose masks do not depend on depth, so near-touching layers
  cannot flicker. In between it is the order of that part of the way.
- A crease's line lies on the paper on either side of it (`edgeBeside`), so a
  flap that starts to rise does not cover half of the line it turns about. Where
  two panels of a plane share the line, each draws the half on its own paper: a
  line thin enough to be see-through is no darker for being drawn by both.
- One WebGL context, one set of programs, drawn to the canvas's own antialiased
  buffer.
- Paper is lit by the side of it the screen shows. The rule before read that
  from the sign of its normal's depth, which is only rounding on paper that
  stands upright to the eye, and so speckled it. Every 3D view shares the rule.
- Paper that would take more than ten million triangles to hide its own lower
  layers is refused before any of it reaches the graphics card. The deepest step
  of the external corpus takes 18 thousand.

### 3. When and from where (`foldVideoPlan.ts`, `foldVideoCamera.ts`)

A step is 336 ms for its words and the camera, its folds, and 256 ms at rest.
Lengths at Normal: a fold 0.84 s, a turn 1.12 s, a fold and unfold 2 × 0.76 s, a
petal, squash or rabbit ear 1.52 s, a reverse fold 2.08 s, a Repeat its own folds
quickened to 3.2 s at most, but none of them so much that it only flickers. A fold
that cuts to its result takes at least 1.76 s, because there is no motion to say
what changed. A fold that also turns the model is played as the fold and then the
turn. Slow is 0.6 of that speed, Fast 1.7, and your own anything from 0.25 to 4.

Since 2027-01-01 all of this is 25% faster than it was before, here and in the web
page a diagram is exported as. What is there to be looked at keeps its time: a step
whose paper does not move (2.2 s) and the last picture (1.6 s). The app's own
playback in the Fold pane has times of its own (`lib/foldMotion/foldPlayback.ts`).

With Diagram first, a step's marks come up as the camera settles on it, stand for
the time you set whatever the speed, and fade over 240 ms before the paper moves.
The step a video opens on has them up from its first picture, which many places
show for the whole video. A step with none (a turn, a Repeat, 3D paper) starts at
once.

The camera stands in front, 50° up (`FOLD_TURN_VIEW`). Every step starts with its
paper in the middle, and the camera then stands still until the step's folds are
made: what a fold does not move is not moved, though its paper may end off the
middle. The camera goes along only where a step turns the model, and to the next
step in the rest between two.

So a step can be drawn no larger than the widest of its folds leaves room for,
and a sheet whose larger side swings over takes twice its own width. Steps are
drawn at one size in runs (`foldVideoRuns.ts`): a change of size costs as much as
one step drawn at a third of the size it could have, or three at seven tenths of
it. Over the external corpus the size changes at about one step in eight, and the
paper fills 64% of the room at the median. The same sheet in two steps running is
drawn in the same place.

### 4. The diagrams (`apps/web/src/diagram/fold/foldVideoMarks.ts`)

The Diagram's own capture of a step gives its lines and arrows. They come as one
picture, laid in the plane of the paper, so they turn with it under the camera.
Fold may not import the Diagram: the reader comes in through a prop from
`workspaces/`, as the captions do.

The camera draws one step's paper up to twice as large as another's. So that the
pen does not change with it, the studio says how much of its paper each step is
seen with (`spans`), and the marks are drawn to that: as heavy as those of a card
three quarters as wide as the picture. That is worked out for a square picture; in
a tall one the pen varies by about a fifth.

As in the Diagram, a crease under one of those lines is left out while they
stand. The paper is drawn without it (`foldPaperUnderMarks.ts`) and the two
pictures are crossfaded as the marks go. On a dark background the marks are light
where they leave the paper.

The marks are read once, the first time the switch is turned on, and the export
waits for them. The page only draws them, and the worker packs them as PNG: Chrome
encodes a page's own canvas only while the page is idle, and can leave each picture
waiting for a second.

### 5. The file (`apps/web/src/lib/video/`)

WebCodecs' `VideoEncoder`, H.264, 30 frames a second, muxed by Mediabunny. The
encoder is fed limited-range BT.709 I420 rather than the canvas: Chrome writes
full range from a canvas, which other players show with gray whites. macOS's
system web view marks the stream full range whatever it is given, so that one
bit of the header is corrected. The graphics card works those numbers out, which
leaves less than half as much to fetch from it. A picture that has not changed is
encoded again without being drawn again.

A size may have at most 3840 × 2160 pixels and no side over 3840, which H.264
level 5.1 holds at 30 frames a second. A size this browser's encoder refuses
cannot be chosen.

The encoder may spend 3 bits a second for each pixel. At 1 the lines of the
largest model in the corpus smear while it moves; at 3 no pixel is off by more
than 8 of 255, and above that the file stops growing: 11 MB for the flapping
bird's 68 seconds, 17 MB for a minute of the largest.

### 6. The window (`components/paperExport/`, `components/fold/export/`, `components/fold/video/`)

**One window for each workspace, a tab for each kind of file.** `PreviewDialog` holds
the frame and the tabs, which are the Diagram's own "Steps | Pages" strip
(`WorkspaceTabStrip`) beside the title, or in a row of their own on a phone. Each tab
is a page of it: preview, options, footer. The paper surfaces' own export windows
(References, folded figures, simulations) are the same frame with one page and no
tabs, and the import of steps is too.

- `store/exportWindowStore.ts` makes each workspace's store: open or not, on which tab,
  and for which steps. The header's button opens it where it opens by itself; the menu's
  entries on their own tab. An entry chosen while the window is up, as the desktop's
  menu bar allows, turns it to that tab.
- A tab's page is made when it is first shown and stays until the window closes, so its
  choices are still there on the way back. The preview pauses while another tab is on
  show, and goes on from there.
- While a file is made or saved, the other tabs are off and a press beside the window
  does nothing. Escape, Stop and ✕ stop it.
- The Diagram's window does not hold Fold's code: its Video tab loads it when first
  shown, and says so if it cannot.
- That tab wears a "New" badge until it has been opened once on the device
  (`diagramVideoSeen`). It goes with the window it was first opened in, not at the press:
  the tabs would shift. Where the bar runs out of room for it, the window's title is cut
  short, never a tab. Whether the badge works shows in how many of the windows opened end
  on Video (`fold video exported` and `fold video export dismissed`).

New for the video: the player row (play, position, time). Playback time never goes
through React state.

Captions are the step's sentence in the Diagram's wording, without the parts
that name points or lines, since the video names none.

macOS suspends a web view whose window is covered: in a test here its workers
stopped after about 8 seconds. The desktop app's window asks it not to
(`backgroundThrottling` in `tauri.conf.json`, macOS 14 and later), so an export
goes on while you work in another window.

### 7. Diagrams, paper styles and crease patterns

**A diagram's film.** The Diagram's Video tab is the same page as Fold's. The
steps are the diagram's own: its pictures, numbers, words, order, zooms and
cameras.

- *Which folds a step plays.* A picture linked to Fold shows a state of the
  sequence. The step plays every step of the sequence from that state to the one
  the next picture shows, so the paper goes from picture to picture whole. Where
  the next picture shows no later state of the same sequence, the step plays its
  own folds, and the next one fades in. Several folds in one step are quickened to
  about eight seconds in all.
- *Steps drawn from a crease pattern* show paper that no sequence knows how to fold. The
  engine makes out what was done to it from each to the next, and plays that
  (`implementation-plans/recognise-folds-between-patterns.md`).
- *Steps that stand still*: those with no paper to fold (uploads, and crease patterns
  shown in 3D or simulated), those whose next picture shows the same state, and those
  whose picture is of paper that Fold or the crease pattern no longer has: it was changed
  there, or the step is gone from the sequence or no longer folds. The window names these
  last ones. They are told as the card tells an out-of-date picture, for a step of Fold by
  the fingerprint of the state it was drawn from (`foldStepLink.ts`).
- *Words* are the step's own text, after its number unless the diagram's pages hide the
  numbers.
- *Turns.* An entry that turns the model over or round plays as a turn of the model,
  from the camera of the step before to that of the step after. Turns of the
  sequence inside a step play nothing: the step's camera says how it is seen.
- *The camera.* Each step is seen by the camera its own picture was drawn with
  (`FoldVideoPose`): for a 3D picture the same direction, middle and perspective,
  for a flat one the same side and rotation. It holds that until the step's folds
  are made, whatever they do. How large the paper is drawn, and the moves between
  steps, follow the rules of part 3. The viewer does not turn the model.
- *Zoomed steps* are seen through their outline, centered and as large as a whole
  step, the paper clipped by it and the line round it as the page draws it. They
  fold inside it. A line drawn only where it cuts through paper runs on past the
  paper by up to a tenth of the outline's shorter side; on a dark background it is
  light beside the paper.
- *Diagram first* shows the step as its card does: its own paper, layer spread
  included, with its marks. Both fade as the paper starts to move, or stay to the
  end of a step that stands still. With the switch off a step that has no paper to
  fold shows its picture without its marks, and a turn with no paper on either side
  its symbol. The switch is on for a diagram until you choose, and off for a
  sequence. On a dark background a mark is as light beside the paper as it is dark on
  it, and keeps its hue.
- *A stored 3D picture* may lie a few px off the paper under it: it is centered on the
  mean of the corners Fold's engine cut the paper into when it was drawn, and a later
  engine may cut it otherwise. So its middle is laid on the middle of the paper, from
  the same camera.

**A picture is a stack of layers** (`FoldVideoFrame`), one but where one thing fades
into another: a step's paper under its drawing, or a step that does not go on from
the one before it. Each has its paper, its drawing, and the outline it is seen
through. A crossfade joins them. The words and the crease pattern lie over them all.

**The drawing's plane.** What the Diagram draws of a step is flat. It lies in the plane
through the pose's `origin` that faces the eye as the step starts, in the paper's
units, so it turns with the paper and covers it exactly. Units: a flat picture's
588 px a sheet unit; a 3D picture's 1.47 px a kernel unit times its zoom, at the depth
of the model's middle; any other picture's own, its longer side one unit.

**Pens** are as heavy in every step, however much of the paper it shows
(`FoldVideoStudio.spans`): the paper's as the film's own paper has them, the marks'
as those of a card three quarters as wide as the picture.

**A paper style** can be chosen for the video, from the same list the Fold pane and the
Diagram offer. It starts as the sequence's or the diagram's own, changes neither, and
is not remembered. The marks are drawn in it too, the crease patterns are not. A style
that is edited in Settings while the window is open changes in the video with it.

**Crease patterns next to the model.** Where the picture has room, a switch shows each
step's crease pattern: every crease the paper has once the step is folded, front side up
and never turned. It changes with the words. The worker draws it, so a new size costs no
wait. The step's own creases are those it makes, and those it folds along though the
paper had them already. An imported pattern takes the dates off the creases before it, so
a step that folds some, and then imports a pattern, knows its own by where they lie.

A step that is only a picture shows the pattern its link keeps, which is that of the paper
in the picture (`diagramVideoPattern.ts`). The link does not say which creases are the
step's own, so they are what the pattern has that the last one had not, or had folded the
other way, by the comparison the lines between steps use (`changedCreases.ts`). Where
nothing is folded they are the creases made, as valley folds, as those lines are. While the
steps go on showing one pattern it is drawn as it was first, so a diagram that has one for
all its steps has it bright all through. In the first pattern, and in one of another design
or sheet, every fold is new.

**A pattern is red and blue, whatever the paper style** (`foldVideoPatternOverPaper.ts`):
mountains red and valleys blue, in the app's own inks, on white. The step's own creases are
bright and 1.125 points wide, the folds before it pale and 0.5, the creases that lie flat
gray and 0.35. All are solid. In the paper style's pens dashes said which way a fold goes,
and in a dense pattern many folds have no room for one: in three such models half of the
creases a step makes are under 22 to 37 px long at 1080p, and one dash of a mountain line
was 34.

Where it goes is decided by the file's proportions (`foldVideoPatternPlace`), and all of
the layout is in `foldVideoLayout.ts`:

- *Above the model* in a video made for a phone, at least 1.7 times as tall as wide.
  Height is what is short there, so the picture is used from 7% of its height, under the
  controls a phone lays over the top, down to 87%. One or two lines of words end more
  than 300 px above the bottom of 1920; only a third line, which few steps have, comes
  nearer. The pattern, the model's room and the words are each 18% larger than when the
  words stood where they do without a pattern. A phone video without one is laid out as
  before: its model is already as wide as the picture.
- *Right of the model* in one at least 1.5 times as wide as tall. The model's room is
  still about as wide as it is tall there, so few models are drawn smaller for the
  pattern beside them. The words stay where they are.

A step with no crease pattern of its own leaves that room empty, so that the model does
not move from side to side between steps.

### Choices made, and why

- **One worker for preview and file.** The main thread stays free, and what is
  previewed is what is saved.
- **The window waits for every step's motion before it plays.** Framing and
  length are then settled once. Most sequences take well under a second.
- **One Export button, and the kinds of file as tabs of one window.** Beside an arrow
  with a list, a video was easy to miss, and each kind had a window of its own. Fold
  opens on Video, its most asked-for export. A FOLD file, which has nothing to choose,
  takes a click more than it did.
- **Stop ends the export and leaves the window open**, with the angle and the
  choices as they were. The Diagram's other tabs close it; here the choices
  include an angle you set by hand.
- **A background color, but no floor or shadow.** White unless you choose, as the
  Diagram's pages are.
- **Dark or light words, by the background.** They are chosen for you, so that they
  can always be read.

## Affected Areas

- `crates/oristudio-fold/src/spatial/transition/`, and a module of the bridge in
  `crates/oristudio-fold-wasm/src/motion.rs`
- `apps/web/src/fold/engine/foldEngineMotion*.ts`, `workers/foldSequenceWorker.ts`
- `apps/web/src/fold/video/`, `workers/foldVideoWorker.ts`
- `apps/web/src/paper3d/foldedMeshSource.ts`; in `packages/origami-simulator`,
  `MeshRenderer` (programs shared by context) and `creaseRuns.ts` (a crease that
  starts beside a shorter piece of it could not be drawn, anywhere in the app)
- `apps/web/src/lib/video/`, `mediabunny`, `NOTICE`, `LICENSING.md`
- `apps/web/src/diagram/video/`: a diagram's steps, cameras, drawings and crease
  patterns; `diagram/fold/foldVideoMarks.ts`; `stepDrawing` of
  `diagram/pictures/useStepPictureUrl.ts`, which it shares with the cards;
  `diagram/foldLines/`, whose comparison of two patterns it uses
- `apps/web/src/workspaces/FoldExportWithDiagram.tsx`, where Fold's window meets the
  Diagram; `lib/uncoveredSpans.ts`, which the Diagram's pictures now use too
- `apps/web/src/components/ui/PreviewDialog.tsx` and `WorkspaceTabStrip.tsx`;
  `components/paperExport/`; `components/fold/export/`;
  `components/diagram/DiagramExportModal.tsx` with its pages; `store/exportWindowStore.ts`
  and the two stores it makes
- `apps/web/src/lib/paper/paperSvg.ts` and `paperCanvas.ts`: one painter for a crease
  pattern as SVG and on a canvas
- `apps/web/src/components/fold/video/`, Fold's action catalog, the Diagram's Export
  button, menus, settings, analytics, locales; `components/SettingsModal.tsx`, which
  the window opens over itself for the paper styles: it takes the keyboard and gives
  it back
- `apps/tauri/src-tauri/src/lib.rs`: saving a binary file from raw bytes;
  `tauri.conf.json`: a covered window keeps running
- `scripts/fold-motion-corpus.mjs`: how many folds move over a folder of files, and
  which steps a change affects

## Measured

On an M1 Max shared with other work (a load average of 3 to 12 on ten cores), in
the window of the built site and in a debug build of the Mac app. The sequence is the
flapping bird: 26 steps, 68 s, and 98 s where each step opens with its diagram. The
two diagrams are private ones with zooms and 3D steps: A has 41 steps and lasts 3:30,
B has 50 and lasts 3:47. All these lengths are from before 2027-01-01, when everything
that moves became 25% faster.

| What | Result |
| --- | --- |
| Folds that move, over the external corpus | 8,331 of 8,911 (93.5%); 94.4% without imported patterns; no errors in 10,379 steps |
| The same, counting a step once where several files hold it | 3,656 of 4,021 (90.9%); 92.1% without imported patterns |
| The engine's time for a whole sequence | median 22 ms, 9 in 10 under 127 ms, longest 0.9 s |
| One step of the densest imported patterns, 700 to 1,550 faces | up to 2 s, up to 200 MB |
| The camera, in 10,321 steps of the external corpus at 3 sizes and 3 angles | every step starts in the middle, paper that a fold does not move stays on its pixels, and nothing leaves the picture |
| Diagrams read, all the private ones there are | 82, with 2,469 steps, no errors; the paper folds in 908 |
| Their paper against the picture stored of it, in 921 steps | ends within 5 px of it, of 540; at most 3.1% of it shows beside the picture |
| Crease patterns above the model | 15,545 steps of 519 sequences, no errors |
| The model in a Shorts video with crease patterns, against how large it was before 2026-12-26 | 17 to 18% larger in each of 114 steps (three models) |
| The model with its crease pattern beside it, 1920 × 1080, against the same without one | as large in 109 of those steps, 2 to 5% smaller in five |
| Press to first picture, Chrome | a sequence about 240 ms the first time in a session, 170 to 195 ms after; diagrams A and B 360 to 490 ms, then 300 to 405 ms |
| The same for the largest diagram, whose sequence has 346 steps | 16 to 17 s, while the window counts the steps |
| Preview, time between pictures | Chrome 8.2 ms (95th percentile 10 to 12); WebKit 16.8 ms (23.4) on 2026-12-24 |

| Making the film | Chrome | Firefox | Mac app |
| --- | --- | --- | --- |
| The sequence, 1080 × 1080 | 6.8 to 7.6 s, 10 MB | 9.3 and 12.7 s | 7.5 s |
| The sequence, 3840 × 2160 | 25 s, 16 MB | 33 s | 40 s |
| The sequence with its diagrams, 1080 × 1080 | 9.3 to 10.9 s | 10.0 to 10.5 s | 11.5 s |
| The same at 3840 × 2160 | | | 68 s |
| Diagram A, 1080 × 1080 | 24 s, 40 MB | | 32 s |
| Diagram A, 1080 × 1920 with crease patterns | 31 s, 38 MB | 35 s | 63 to 73 s, display asleep |
| Diagram B, 1080 × 1080 | 18 s, 26 MB | | |
| Diagram B, 1080 × 1920 with crease patterns | | | 30 s; 45 to 54 s, display asleep |
| The largest diagram, 15:52, 1080 × 1080 | 120 s, 156 MB | | |

That is 5 to 11 seconds for each minute of video at 1080 × 1080, and 22 to 42 at
3840 × 2160, the most that can be chosen. The Mac app is slower with the display
asleep, where macOS gives an app that nobody sees less of the computer; builds from
before and after the last changes took the same time there.

Firefox's pictures match Chrome's but for the edges of lines. Headless Firefox always
composites in software, and there the blur behind the app's dialogs holds the preview
to a few pictures a second; an ordinary Firefox window has not been measured.

Known: as a panel passes edge-on, a line behind it can show through for a picture
or two, as a faint dotted hairline running from a tip: at worst 128 pixels of a
1080 × 1080 picture from the angle the window opens on. Laying each half of a line
on its paper as a strip of it cures most of that, but it moves code every 3D view
shares, so it is left for a change of its own.

Not tried: iPhone and iPad, Safari itself (the Mac app uses its engine), encoders on
Windows and Linux, and pressing the desktop app's save dialog by hand (a script
answered it).

## Checklist

- [x] The motion engine: turning panels, reverse folds, the gate, the work limit
- [x] The bridge: `still` and `motion`, tested over the committed fixtures
- [x] The painter: a moving mesh, posed per frame, tested against a rebuilt one
- [x] The plan and the camera
- [x] Reading a sequence: script, motion, words
- [x] The MP4 writer, checked in Chrome, Firefox, WebKit and the desktop web view
- [x] The studio worker: preview pictures and recording
- [x] The window, its command, menus, settings, analytics and 8 translations
- [x] Desktop saves raw bytes, and exports with its window covered
- [x] An imported pattern moves from the step before it; every step starts centered
- [x] Sizes, resolution, your own speed, background color
- [x] The diagram of each step before it folds
- [x] Measured: first picture, preview frame time, export time, engine time
- [x] Looked at: the flapping bird and the regression fixtures, start to end
- [x] What a fold does not move stands still; the paper is centered as each step starts
- [x] The film: steps with their own opening, pose, drawing and outline; fades
- [x] A crease pattern above the model
- [x] The same beside it in a wide picture, and more of a phone's picture used
- [x] In red and blue, what a step folds bright, picture steps too
- [x] The outline of a zoomed step, and drawings that bring their own paper
- [x] A diagram read into a film: folds, turns, stills, words
- [x] Each picture's camera and drawing, checked against the stored picture
- [x] The way in from the Diagram; the paper style and crease pattern rows; analytics
- [x] Out-of-date pictures stand still, and the window names them
- [x] Every private diagram read, and two of them exported in Chrome, Firefox and the Mac app
- [x] One export window for each workspace, with tabs: a file made from every tab, keys and
      focus in Chrome's and Safari's engines, the title bar in nine languages down to 360 px,
      and the other export windows unchanged
- [x] A "New" badge on the Diagram's Video tab until it has been opened
