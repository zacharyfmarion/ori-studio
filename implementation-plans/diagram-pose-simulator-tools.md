# Diagram: the simulator's tools in Pose

**Status: replanned 2026-12-11; D6 answered the same day (A, the floating
rail); built on `claude/pose-sim-pinning-grabbing-33e917`. Wave A (the shared
pieces, #623 carried, the record, the spike), wave B (the render canvas fit,
Pose's wiring and commits, Pose's UI) and wave C (one review, the browser,
older-build and performance checks, one fix) are merged there, with main. In
review as a draft PR to main (2026-12-12). Zach's first QA round the same day
moved four things (no camera readout, the rail at the top, Clear pins in the
tool window, a phone's Tools pill in the step's toolbar), then Spring Back into
the tool window too; see "QA round 1".
What wave C left is under "Wave D" in the checklist; its first item waits on
Zach.**
The shared halves landed on main in October (#437,
#438, #440), and Pose learned to save its shape when you leave it (#609). This
rewrite drops what those replaced and keeps Zach's decisions D1–D6. The October
version of this plan is in git history at 42d9a5d98.

Conventions:
- Paths are under `apps/web/src/` unless they say otherwise.
- *(check)* marks a claim read from code but not run; confirm it while building.

## Goal

Zach, 2026-12-11: bring Simulate's pinning and grabbing into Pose's Simulated
view, "Ideally through shared code + good architecture and not slop, even if
that takes longer." His Discord note of 2026-12-07 says what the tools are for:
pin faces (Shift-click for several), simulate with them frozen, drag the paper
and have it fold and unfold under the mouse. It is "useful in showing a 3d step".

Done means:
- On a Simulated step, Pose has Orbit, Pin and Pull, plus Clear Pins and Spring
  Back, and they behave as they do in Simulate.
- The step keeps what the hands did. Reopening Pose, undo and redo, saving and
  opening the file, and Duplicate all give back the same paper, pins and pose.
- Older builds open the file without harm.
- Simulate and Pose run one implementation: the same catalog, binding, rail,
  tool window, menu rows, keys and events. Pose adds only what is Pose's: where
  the hands' work is stored, and when it is committed.

## Where things stand

On main:

| Piece | Landed in | What it gives Pose |
| --- | --- | --- |
| Pin and Pull | #437, #438 | The tools; the worker's lanes (`applyPins`, `beginPull` / `movePull` / `endPull`, `releasePose`); the notices |
| The seam | #440 (293a07642) | `SimulatorToolState<Scope>`, a port for where the tool, options and pins live, and `useSimulatorToolBinding` over it; `surface: 'simulate' \| 'diagram-pose'` on the tool events; the `framing` load option (`'anchor' \| 'shape'`) |
| Read and restore a shape | #440 | `readShape`; `restoreShape({ foldPercent, shape })`, answering `{ pins, posed }` or `'mismatch'`; the load option `shape` and `model.restored`; `sessionCapture`, giving `{ scene, shape, settled }` in one call. Pins travel as points on the sheet (`SheetPoint`), not as face ids |
| Save on leaving | #609 (6084e6607, in every release since v0.11.0) | `render.shape = { sheet, state, settled }`, written when you leave Pose (Done, Escape, another step) or Refresh; undo restores it; an unsettled shape opens held, with Resume |

What is not built is everything in the Diagram:
- `storedSimulatedShape` refuses a pinned or posed read, so such a step saves
  with no shape.
- `savedShapeOf` reads only those three keys.
- `simulatorShapeOf` hands the worker `pins: []` and `posed: false`.
- Pose passes no `toolInput`, so its viewport only orbits.

Dropped from the October plan, because #440 and #609 replaced it:
- the hand identity `id`, `shapeScene` / `shapeStill`, `wantsRest`, and capture
  on every rest;
- `pins` as JSON points, and `posed: false` written on every step;
- the `diagram simulated shape dropped` event and its toasts. A shape that no
  longer fits is #623's job (see Risks).

Also new since October, and drawn here as it now is: Pose's hint pill at the
bottom right, the yaw/pitch readout at the top left (gone since QA round 1),
the view cube at the bottom left, the Resume button, and Turn Model's toggle on
the bar (#790).

## Approach

### What goes where

Anything a second surface would also need goes in `simulator/`. Anything about
a diagram step (its record, its undo steps, its bar) goes in `diagram/`.

There is no new "tool surface" hook. Pose composes the shared pieces the way
`SimulatorPanel` does: `useViewportToolHooks`, the binding,
`useSimulatorToolActions`, the rail, the window and the menu rows. A hook that
bundled those would take a dozen arguments and return twenty fields, which
AGENTS.md calls worse than the composition.

The shared changes are small, and each is something Simulate would need too if
it ever restored a shape:

| Change | Where | Why |
| --- | --- | --- |
| `sp1:` codec for pins | `simulator/simulatorShape.ts` | Pins go in the file as a compact, exact string |
| `adoptRestored({ pins, posed })`, and `pinsOnLoad: 'restored'` | `useSimulatorToolBinding` | The worker already holds restored pins; sending them again would unsettle the paper |
| `restoreShape` through the pin queue | `useSimulatorRuntime` | A pick and a restore must not cross |
| `keepPull` on the capture | `useSimulatorRuntime`, `simulatorSession.sessionCapture` | Leaving mid-pull keeps the pull before reading |
| `floating` on `SimulatorToolRail` | the rail and its module | D6 A |
| The bitmap render canvas sized to the view, not the next power of two | `simulator/simulatorSession.ts` | WebKit pays for every frame by the canvas's area (the spike, below) |
| New analytics values | `analytics/events.ts` | `'diagram-pose'` |

The tool window needed no change in the end. Until QA round 1 the window left
out the verbs a bar had (`verbsOnBar`, later `springBackOnBar`); that round put
Clear pins and Spring back back in the window, as Simulate has them, and the
option went with them.

Built in wave A (merged 2026-12-11), as built:
- `adoptRestored` takes `{ pins, posed }` (a restore's object answer as it is),
  sends nothing, reports no hand change and tracks no event. A pick made before
  an adoption is dropped if its turn or answer comes after it.
- `pinsOnLoad: 'restored'` makes the binding adopt `model.restored` on each new
  model (nothing for null or `'mismatch'`) instead of sending the port's pins.
  Simulate keeps the default, `'scope'`.
- A pin set asked for before a restore that has since landed is dropped, and a
  restore whose session was replaced answers null.
- An adopted set does not count as a pin edit for `simulator pinned fold moved`
  until the user next edits the pins.

Built in wave B (merged 2026-12-11), as built:
- The render canvas (`simulatorSession.ts`): while the largest view in use
  changes size, the buffer only grows, a power of two at a time; once that size
  has held for 750 ms it is fitted to it, each edge rounded up to 64 px
  (`steadyCanvasEdge`, `PeakHold`). Pose's 1900×1344 view draws into 1920×1344.
- Pose calls the hand hook (`useDiagramSimulatedHand`) from inside its pose
  hook, which passes it `commitAtRest` and `onPullEnd`; the hand hook watches a
  pull from press to let-go so Pose never captures under the pointer.
- Each hand change wakes the solver with the same fold target, as Resume does:
  a pin edit on settled paper sends no frames, so no rest would ever arrive.
- The tool window anchors to the frame the stage and the Pose bar share, and
  the bar is marked `data-viewport-toolbar`, so on a phone the window steps over
  the bar instead of covering its Tools pill.
- The bar's Spring Back reused Simulate's string and wore `IterationCcw`
  (Simulate says it in words alone). QA round 1 moved it into the tool window,
  in words, as Simulate has it.

### What a step stores

Today every Simulated step stores this (#609):

```json
"shape": { "sheet": "sk1:…", "state": "ss1:…", "settled": true }
```

With the tools, two keys are added, and each is written only when it applies:

```json
"shape": { "sheet": "sk1:…", "state": "ss1:…", "settled": true, "pins": "sp1:…", "posed": true }
```

- **`pins`** holds the pinned faces as the worker reads them. Each face is one
  point on the sheet: its first triangle's centroid, measured from the sheet's
  corner. A pin therefore survives anything that renumbers faces but leaves the
  sheet alone.
  - Encoding: `sp1:`, then base64 of little-endian float64 x, y, z.
  - Why a string: the file is pretty-printed, so JSON points cost a line per
    number (a 20-pin step would add 80 lines). `state` is a string for the
    same reason.
  - Why float64: a point is matched back to its face by point-in-triangle, so it
    must come back exactly as it was read.
- **`posed: true`** means the paper holds a pull's pose: it rests where the pull
  left it. Absent means not posed. A pose can outlive its pins, because Clear
  Pins keeps the pose, so `posed` without `pins` is valid.
- **Unchanged steps:** a step nobody pinned or pulled writes exactly today's
  record, byte for byte.
- **Size:** each pin costs 32 characters. `SIMULATOR_SHAPE_MAX_BYTES` (1 MB)
  covers the whole record, pins included.

**Older builds.** Every release since v0.11.0 reads a shape strictly: a record
with any key beyond those three counts as another build's.
- In Pose, such a step folds from flat.
- Its page picture is unchanged.
- An untouched Pose never replaces the record, with one exception: v0.11.0
  and later also save on leaving when the step's picture must be redrawn
  anyway (its link is stale, or the lighting changed). So an older build that
  opens such a step and leaves without touching it replaces the record too,
  dropping its pins and pose (wave C's review). Otherwise only re-posing the
  step there replaces its pins.

This is the path #609 designed for this case. Steps without pins or a pose read
as they do now. Builds before v0.11.0 see the same `shape` field they see on
every Simulated step since #609, so nothing changes for them. There is no
`formatVersion` bump, because `diagramFile.ts` already carries any `shape`
record verbatim.

**Reading.**
- `savedShapeOf` accepts `pins` (an `sp1:` string that decodes to at least one
  whole point) and `posed` (`true`).
- It still treats any other key, or a bad value, as another build's record.
- A small `shapeHandOf(shape)` answers `{ pins: count, posed }` without decoding
  the points (the count is the byte length over 24). The Step pane line and
  analytics read it.

**Not stored:** the tool in hand; Select through all layers (a device
preference shared with Simulate); a pull in progress (see Leaving mid-pull);
the notices.

### Opening Pose on a shaped step

1. `simulatorShapeOf(render.shape)` decodes the pins and pose into the
   `SimulatorShape` the worker takes at load. Today it hard-codes none.
2. The worker restores everything before the first frame: positions and crease
   angles, then the pins (`applyPins`), then it marks the paper settled. If the
   record says `settled: false`, Pose opens it held, as now. `model.restored`
   answers `{ pins, posed }`.
3. **New, shared:** the binding adopts the restored pins. Today it binds a new
   model to the port's pins and sends them if there are any. Sending them again
   would call `applyPins`, which restarts the solver's clock: a held shape would
   start moving, and a settled one would solve again. With
   `pinsOnLoad: 'restored'`, the binding records in the port, and in what it
   last heard from the worker, that the worker already holds these pins, and it
   sends nothing.
4. **A shape that no longer fits** (`'mismatch'`).
   - The mesh builder changed and the step's folds did not (#623, carried): the
     step shows its stored picture with status `outdated`. Fold Again folds from
     flat and lets go of the pins and pose.
   - The step's folds changed (its link is `stale`): Pose refolds from flat and
     the next leave saves the refold, as for any stale step. A pose made on
     other creases cannot be put back on these; undo still has it. With "aux
     lines are facets" on, an aux line edit changes the mesh too, so it counts
     as the pattern's doing, not the build's.

**Undo and redo while Pose is open.** The follow effect already restores the
step's shape when its record changes under Pose. Four changes:
- The restore's answer reaches the binding through `adoptRestored`, so the
  rail's badge, the tint and the tool window agree with the worker. A null
  answer (the session went or was replaced) changes nothing: the new session
  loads the step's shape itself.
- **New, shared:** `restoreShape` goes through the runtime's pin queue. A pick is
  resolved against the mesh it was made on. A restore landing between a pick and
  its answer would apply the pick to the restored paper; in the queue they
  cannot cross.
- A pull in hand is cancelled first (`cancelToolGesture`), so a restore never
  lands under the pointer.
- A restore cancels any commit that is waiting (see When a commit captures).
  Otherwise the waiting commit would store the restored state as a new step and
  wipe the redo stack.

### Pose's port

`diagram/capture/poseToolState.ts` implements `SimulatorToolState<Scope>`:
- **The tool in hand** is a diagram slice field, `diagramPoseSimulatorTool`, like
  `diagramAnnotateTool` and `diagramPoseTurnModel`. It carries across `[` and
  `]` (each step remounts the view) and goes back to Orbit when Pose closes, so
  Pose always opens on Orbit.
- **Options** (Select through all layers) read and write Simulate's device
  preference: one setting, two surfaces.
- **Pins** live with the open step, in a small store the hand hook owns. The
  step's `render.shape` is the durable record, and the port mirrors what the
  worker holds. Simulate keeps its own pins per revision in the workspace slice.

### Committing what the hands do

Today Pose saves once, when you leave or Refresh, so many small moves (orbit,
scrub, play) make one undo step. Hand changes are different: **each one commits
on its own, as one "Adjust pose" undo step**, the label Pose's other
adjustments use. The hand changes are:
- a pin edit, once the worker has applied it;
- a pull, once let go and kept;
- Spring Back;
- Clear Pins.

The binding already reports each of these through `onHandChange` (`pins`,
`pull-kept`, `spring-back`). `useDiagramSimulatedPose` gains `commitAtRest()`.
The hand hook calls it, and it commits through the same `save()` the leave
uses: `stillCapture`, then `storedSimulatedShape`, then the pose controller's
`simulate(save)`. The hand hook knows the tools; the pose hook knows saving.

Why commit as you go:
- Cmd+Z in Pose is the Diagram's undo. With one save per visit, Cmd+Z after
  three pulls would undo the visit before, and the follow effect would restore
  that older shape: the three pulls would vanish without a word. Committed as
  you go, Cmd+Z takes back the last pull.
- It is the call Zach made for Turn Model's rings (#790, P1 "As you go"), the
  other gesture that reshapes a picture in Pose.
- The transport and the camera keep #609's save on leaving.
- The Step pane's line stays true while you work, because it reads the record.

**When a commit captures.** A commit waits until the paper comes to rest after
the change (the frames say settled), so the step stores the rest the change led
to, not a frame on its way there.
- #609 captures nothing at rest because orbits and scrubs make many small
  rests. A hand change is one deliberate act, so waiting for its rest adds no
  noise.
- It costs little. The clock reports settled after 3 quiet ticks
  (`convergenceTicks`), and pins don't move a resting paper.
- A change made before the wait ends replaces it, so quick pulls make one undo
  step.
- Leaving saves whatever is there, as now.

What follows:
- **Untouched after a commit.** Once a commit lands and the paper has not changed
  since its capture, the view counts as untouched again. Leaving then adds no
  second, identical undo step. A counter of hand changes tells "not changed
  since"; fold and camera are compared as today (`samePose`).
- **Recognising its own commit.** The view tells its own saves from an undo by
  matching what it sent (`sentRef`), today by fold % and camera only. Two hand
  commits at the same fold and camera differ only in shape, so undo from the
  second to the first would look like an echo and not be followed. The match
  takes the shape too: `state`, `pins` and `posed`, compared as strings.
- **Held shapes.** A pin edit or a pull on a held step lets the solver go on, as
  Resume does, and the Resume button goes away. `applyPins` restarts the clock
  either way; this just says so.
- **Reset Pose** goes back to 0%, flat, with no pins and no pose. It already
  writes a record with no shape. The follow effect restores flat, and the
  binding adopts no pins.
- **Reset's enablement.** `isDefaultRender` for a Simulated step checks only fold
  0% and the default view. It must also require no pins and no pose: pinning a
  face and pulling at 0% is a real pose, and Reset has to be able to clear it.
- **Show as another way and back** starts Simulated from flat, as now: a
  remembered render keeps only its camera (`rememberedRender`). Undo brings the
  pose back.
- **Duplicate** copies the record with its shape *(check)*.

### Leaving mid-pull

If you leave with a pull in hand (`]` while dragging, for example), the leave's
capture would read `'pulling'` and save no shape. Instead, leaving keeps the
pull, as letting go would, and then captures.

**New, shared:** `stillCapture({ keepPull: true })`. In one worker message,
`sessionCapture` ends the pull with `'keep'` before it reads. Two messages from
the page could have a frame between them. Escape is not leaving: it cancels the
pull first, as in Simulate.

### The live view and the picture

- **Framing:** `framing: 'shape'` (D3). Pose passes no framing today, which
  means `'anchor'`. With no pins the two frame alike; with pins, `'anchor'`
  would hold the camera on them, and the live view would drift from the
  picture's framing. Under `'shape'` a pull holds the framing only while it is
  in the hand; letting go eases the camera back to fit the shape (200 ms time
  constant, `framingFollow.ts`). The spike measured the grabbed face ending
  60-odd px from where the pointer let go: that is the ease to the picture's
  framing, not a lost pose.
- **The ghost.** The annotation ghost shows when the view is the stored picture
  (`atStored`: settled or held, same fold and camera, not playing). It must also
  require that the paper has not changed since. Otherwise the ghost would sit
  on a pulled model that no longer matches the stored picture.
- **The tint.** Pinned faces are tinted in the live view under every tool, as in
  Simulate. The picture is a `PaperScene` the Diagram draws in its own style, so
  the tint never reaches the page.
- **No GPU:** Pose shows the stored picture (`no-gpu`) and offers no tools, as
  now.

### Where things sit

Pose's stage today, from the code:
- The picture fills the stage above a 56px band, where the Pose bar floats.
- The yaw/pitch readout was at the top left (QA round 1 removed it), and the
  view cube is at the bottom left.
- The hint pill is at the bottom right; it is hidden on a touch screen or under
  720px.
- The Resume button sits in the middle when the step is held.
- The Step pane is its own panel on the right. Only Annotate has a rail, in a
  layout column of its own.

Placement:
- **Orbit, Pin, Pull (D6 A).** A small floating rail in the stage's top-left
  corner (QA round 1; it was centred between the readout and the view cube).
  - It is `SimulatorToolRail` with a `floating` prop. The rail's module styles
    the floating look through a data attribute: a `--radius` surface and no
    `border-right`.
  - It is not a column, so nothing moves when Show changes. It appears only on a
    Simulated step, with the simulator ready.
  - On a phone there is no rail. The Tools pill (`SimulatorToolsTrigger`) sits
    in the step's toolbar, left of its Settings pill, where Simulate and Edit
    put theirs (QA round 1; D2 had it first on the Pose bar). The detail hands
    the view a slot there (`toolsSlot`), and the view portals the pill into it.
- **Clear pins and Spring back** are in the tool window, as Simulate has them
  (QA round 1; D2 put them on the bar). They report `source` `tool-window`,
  `surface` `diagram-pose`. The Pose bar has none of the hands' verbs.
- **The tool window** (D4) is `SimulatorToolWindow`, at the bottom right where
  the Diagram's other tools put theirs. While it shows, it replaces the hint
  pill: one surface in that corner.
  - It keeps the instructions, Select through all layers, Pull's "Pin faces"
    prompt, and the strained and recovered notices.
  - It has Clear pins while a face is pinned and Spring back while the paper
    holds a pose, as Simulate's has them. Under Orbit, either one opens it.
  - Under Orbit with nothing to say, there is no window and the hint pill shows.
- **The hint and the cursor** follow the tool (`simulatorCanvasLabels`):
  crosshair for Pin, grab for Pull.
- **The context menu** (D4) is new on Pose's stage. It has Simulate's rows from
  `simulatorMenuItems`, with no `settings` (so no View submenu), on
  `useContextMenuController('diagram-pose')`.
- **The Step pane** (D4) gets a read-only line in `DiagramStepPose` for a shaped
  step: "Pinned: 3 faces · Pulled by hand". It has no verbs. It tells you why
  Reset or Show as would change more than the camera.
- **Keys**, while Pose shows a Simulated step:
  - O, P and U pick the tools. The simulator's scope sits ahead of the Diagram's,
    and outside Annotate the Diagram's O, P and U (Circle, Push Arrow, Fold and
    Unfold Arrow) already decline, so nothing loses a key. Annotate unmounts
    Pose's stage, so the two never meet.
  - Escape cancels a gesture, then returns to Orbit, then falls through to the
    Diagram's Escape. `exitTool` already declines at Orbit.
  - Clear Pins, Spring Back and Select through all layers stay unbound, as in
    Simulate.

Not in Pose: render settings (X-ray, strain colour, faces, crease lines,
lighting), material and solver settings, readouts, Export view, the segments
sidebar, and the CPU fallback. The picture is drawn in the diagram's style from
`DEFAULT_SIMULATOR_SETTINGS`, and anything else would make it depend on
preferences the step does not store. F, C and L still do nothing in Pose.

### Analytics

- `surface: 'diagram-pose'` on the simulator tool events. The type already has
  it.
- No new `source`: Clear pins and Spring back report `tool-window`, as in
  Simulate. (`'pose-toolbar'` went with the bar's verbs in QA round 1; it never
  shipped.)
- `'diagram-pose'` on `ContextMenuSurface`.
- `hand: 'none' | 'pinned' | 'posed'` on `diagram picture posed` for a Simulated
  step, so we can tell whether hand-posed pictures get made.
- Restores send no tool events. The worker ends a pose with `'restore'` for that
  reason, and `adoptRestored` reports no pins change.
- Update `docs/analytics.md`, and any PostHog insight that filters the tool
  events. Old events have no `surface`; read a missing one as Simulate.

### i18n

Reused: `panels:simulator.tools.*`, `toasts:simulatorPins.*`,
`toasts:simulatorPull.failed`, and the shortcut labels.

New, in all 9 catalogs:
- "Clear Pins" and "Spring Back", in the bar's Title Case;
- "Nothing is pinned" and "The paper isn't posed";
- the Step pane line, with plural pins.

Then run `i18n:extract`, translate the 8 locales, and run `i18n:stamp` and
`i18n:check`.

### Performance

Pose draws through `bitmapPresent`: the worker renders each frame and hands the
page an image. Simulate's picks and pulls have never run that way on a shipped
surface.

What to measure, in Chromium and in WebKit (the desktop app), on a small model,
a crane and the largest cpoogle model, with the numbers in the PR:
- **Pull lag and frame rate** in Pose against Simulate, on the same model at the
  same window size. Expect at most one extra frame, from the image hand-off.
- **Pick round trip** (press to tint), at device pixel ratio 1 and 2, with the
  stage's 56px band: the right face, and how long it takes.
- **A hand commit:**
  - the rest it waits for;
  - the worker's `sessionCapture`, which holds frames while it reads but runs
    only after a let-go;
  - the page's commit and repaint of the step picture.
- **Opening a shaped step:** load to first frame, against a step with no pins or
  pose. `facesAtPinPoints` is O(pins × triangles). Optimise it only if it shows,
  for example by testing each point against its old first triangle first.
- **Undo between two pulls:** time to the restored frame.
- **File size:** pins add 32 characters each, and `state` is unchanged.

The picture must be exact before it is fast; Zach's rule is that worse
performance is better than wrong. A slow commit is made cheaper, never skipped.

**What the spike measured** (wave A, 2026-12-11; Pose wired to a stub port):
- Picks land on the face under the pointer in Chromium and WebKit, at pixel
  ratio 1 and 2, zoomed or not, wherever the canvas sits in the stage. They
  are CPU ray casts against the worker's last drawn camera, so the image
  hand-off does not touch them. Presses on the rail and the tool window pick
  nothing.
- Chromium (real GPU): Pose at parity with Simulate on crane steps and a
  2,011-triangle tortoise, at both ratios. A pull ran at 42–53 frames/s against
  Simulate's 41–48; a pick took 20–31 ms to show against 19–30 ms.
- WebKit (headed, production build): at parity at ratio 1. At ratio 2 a pull
  ran at 18–20 frames/s against Simulate's 31–37, two frames behind. The cause:
  WebKit clears the whole shared render canvas after each read, and that canvas
  rounds Pose's 1900×1344 request up to 2048×2048. Rounded to 64 px instead
  (1920×1344), Pose matched Simulate (31 against 33 frames/s), and a kept
  pull's settle fell from 36 s to 5 s. That is the shared fix in the table
  above; every surface that draws through `bitmapPresent` gains from it.
- A pin edit on a settled paper wakes no ticks: the worker's answer carries
  the frame.

**What the canvas fit measured** (wave B, 2026-12-11; Apple M1 Max, production
builds, pixel ratio 2):
- Headed WebKit, crane step 27 pulled in Pose: 20 → 30 frames/s, on-screen lag
  p50 74 → 49 ms, a kept pull's settle 35 s → 5 s; crane step 5 at 75%: 20 → 29
  frames/s. Simulate on the same model: 32–36 frames/s.
- Headed WebKit, orbiting a Pose Simulated step: 42–46 → 49 frames on screen
  per second, lag p50 40 → 22–25 ms.
- Chromium (real GPU): no change in pulls or orbits.
- Frames are identical pixel for pixel in Chromium and WebKit, in a 2048×2048
  and a 1920×1344 buffer; every bitmap surface's screenshot is unchanged.
- Reallocations: a CP canvas zoom with an inline window went from 10 to 1;
  Pose's opening costs 2 (the power of two, then the fit) instead of 1.
- What is left of Pose's gap to Simulate in WebKit (29 against 17 ms per tick
  round trip): about 8 ms is the worker posting the frame's image back, which
  grows with the buffer. Not this plan's; a follow-up.

## Risks

1. **#623 is a draft and conflicts with main.** Without it, a shape that no
   longer fits refolds from flat, and the next leave saves the refold. Today
   that loses a solved mesh nobody made by hand. With the tools it would lose
   hand poses after any change to the mesh builder. So this branch carries
   #623's commit, resolved against main, as its own commit (be2501416), and
   #623 closes when this merges (my call, 2026-12-11: the plan's Phase 0 named
   it as the alternative to waiting).
2. **Picks and pulls through the image hand-off are new.** Proven by the spike
   (see Performance): picks land right at both pixel ratios in both browsers.
3. **WebKit** (desktop): at pixel ratio 2 a pull ran at half Simulate's frame
   rate until the render canvas was sized to the view. Held to Chrome's bar:
   measured again on the real build.
4. **The undo stack grows** in a long posing session, one step per pull. That is
   the point of committing as you go; Turn Model does the same.
5. **Older builds** show a shaped step folded from flat in Pose, though its page
   is right. Re-posing it there replaces the pins. Say so in the release notes.
6. **Strained poses.** A pull the paper can't hold never settles. The commit
   waits for a rest that doesn't come, so leaving saves it with `settled: false`,
   and it reopens held with Resume, as any unsettled save does today. Check that
   the strained notice says enough.

## Decisions

Carried from October, in Zach's words (2026-10-06):
- **D1 A:** every Simulated step stores its shape ("As long as it's not really
  expensive to do, I agree with A"; "I think every one"). #609 built the half for
  steps with no pins or pose; this work adds pins and pose.
- **D2 A** ("yep A"): Simulate's rail for Orbit, Pin and Pull; Clear Pins and
  Spring Back on the Pose bar, refused with hints; the Tools pill on a phone. D6
  reopens only where the rail sits.
- **D3 A:** frame on the shape.
- **D4 A, plus the tool hint window** ("A, it should also get the like tool hint
  stuff in the bottom right, 'cause that's where like the pen tools render"):
  the context menu without the View submenu, and the Step pane line. Set upright,
  the third part of D4, has since landed on the bar.
- **D5 A:** the shared seam goes to main first. Done in #440.

Decided 2026-12-12, Zach's first QA round of the PR (his words):
- "can you get rid of the yaw / pitch thing at teh top and then top align the
  floating toolbar on the left": no camera readout over any Pose view (3D,
  Simulated, a spread's), and the rail in the top-left corner. The Step pane's
  View row still says a 3D step's angles.
- "Also id rather have clear pins be in the samw place that it is in the
  simulator workpsace": Clear pins in the tool window. Spring Back stayed on
  the bar until he answered the same day's question, "Should Spring Back move
  into the tool window too, as in Simulate?", with "Yes, move it": Spring back
  in the tool window too.
- "and on mobile tools should be in the top right like it is in edit /
  simulator workpsacxe": a phone's Tools pill in the step's toolbar, left of
  Settings.

Decided 2026-12-11:
- **D6 A** ("Floating rail sounds good"): Orbit, Pin and Pull sit on a small
  floating rail over the stage's left edge. It is not a layout column, nothing
  shifts, and it appears only on Simulated steps. The question was: D2 A put
  Simulate's rail "down the stage's left edge, where Annotate's rail sits",
  which is a layout column, and on 2026-12-03 Zach said of Pose: "the pose view
  doesn't have a left handed sidebar, i think it would probably be confusing to
  add one just for this feature". B, an Orbit | Pin | Pull group on the Pose
  bar, was the alternative.

Calls made in this plan (open to Zach's veto):
- Hand changes commit as you go, one undo step each, at the rest that follows.
- Leaving mid-pull keeps the pull; Escape and undo cancel it.
- A pin edit or a pull on a held step resumes it.
- Pose opens on Orbit, and the tool carries across `[` and `]`.
- Pinned faces are tinted under every tool, as in Simulate.
- Show as another way and back still starts Simulated from flat.
- A step whose folds changed refolds from flat, and leaving saves the refold,
  hand poses included, as #623 built it: a pose made on other creases cannot
  be put back on these, and undo still has it. Only a build's new mesh keeps
  the picture behind Fold Again.
- The remaining shared changes land as their own commits in this feature's PR,
  not as PRs to main, under the one-feature-branch rule: they are small, and
  only Pose uses them.

## Affected Areas

Shared:
- `simulator/simulatorShape.ts`: the `sp1:` codec; `lib/base64.ts` gains
  `base64ToBytes`, so both codecs run one base64.
- `simulator/useSimulatorTools.ts` (`useSimulatorToolBinding`):
  `adoptRestored`, `pinsOnLoad`; `useSimulatorPull.ts`: `adoptPosed`.
- `simulator/useSimulatorRuntime.ts`: `restoreShape` through the pin queue;
  `stillCapture({ keepPull })`.
- `simulator/simulatorSession.ts`: `keepPull` on `sessionCapture`; the bitmap
  render canvas's size.
- `simulator/SimulatorToolRail.tsx` and its module: `floating`.
- `analytics/events.ts`, `analytics/trackSimulatorTools.ts`,
  `analytics/trackDiagram.ts`, and `docs/analytics.md` at the repo root.

Diagram:
- `diagram/capture/simulatedShape.ts`: store and read pins and pose;
  `shapeHandOf`.
- `diagram/capture/poseToolState.ts` (new): Pose's port.
- `diagram/capture/useDiagramSimulatedHand.ts` (new): the binding, the actions,
  and a commit per hand change.
- `diagram/capture/useDiagramSimulatedPose.ts`:
  - `framing: 'shape'`, `commitAtRest`, and the counter of hand changes;
  - the shape-aware `sentRef`, `keepPull` on leaving, adopting pins on follow;
  - the tool keys.
- `diagram/document/diagramDocument.ts`: `DiagramSavedShape` gains `pins?` and
  `posed?`.
- `diagram/actions/diagramLinkedPoseActions.ts`: `isDefaultRender` (pins and a
  pose at 0% are a pose Reset lets go of).
- `store/workspaceStore/slices/diagramSlice.ts`: `diagramPoseSimulatorTool`.
- `components/diagram/DiagramPoseSimulatedView.tsx`, `DiagramPoseStage.tsx` and
  its module: the rail, the bottom-right corner, the context menu.
- `components/diagram/DiagramStepDetail.tsx` and its module: the slot for a
  phone's Tools pill, left of Settings.
- `components/diagram/DiagramStepPose.tsx`: the line about pins and pose.
- `public/locales/*/`: the new strings.

## Checklist

### Phase 0: before building
- [x] Shared seam and shape restore (#437, #438, #440); save on leaving (#609).
- [x] Zach answers D6: A, the floating rail (2026-12-11).
- [x] #623's commit carried into this branch, resolved against main, its tests
      green (be2501416, b0616c76e). Fold Again letting go of the pins and pose
      in the binding is Phase 3's Pose item.

### Phase 1: prove picks and pulls in Pose's viewport (throwaway spike)
- [x] Wire Pose's viewport to a binding over a stub port. Pin and pull by hand in
      Chromium and WebKit; faces land right at pixel ratio 1 and 2
      (`claude/pose-tools-spike`, never merged).
- [x] Pull lag and pick time against Simulate, same model and size. Time how
      long a pin edit and a kept pull take to settle. Record the numbers; stop
      and report if a pull lags by more than a frame or two. (WebKit at ratio 2
      lagged two frames; the cause and the fix are in Performance.)
- [x] Shared: size the bitmap render canvas to the view; measure WebKit at
      ratio 2 and a zoom's reallocations again.

### Phase 2: the record
- [x] The `sp1:` codec: an exact round trip, and bad prefixes and lengths
      refused.
- [x] `DiagramSavedShape` gains `pins?` and `posed?`.
- [x] `storedSimulatedShape` stores them; `savedShapeOf` reads them and still
      refuses unknown keys; `simulatorShapeOf` decodes them; `shapeHandOf`.
- [x] Test: a step with no pins or pose writes exactly `sheet`, `state` and
      `settled`.
- [x] Test: a shaped step survives saving and opening through `diagramFile`.
- [x] Duplicate copies the record, pins and pose included (test added).

### Phase 3: opening and following
- [x] Shared: `adoptRestored` and `pinsOnLoad`, and the restore through the pin
      queue. Tests with a fake runtime: adopting sends nothing, and a queued
      pick and a restore can't cross.
- [x] Shared: `keepPull` on the capture.
- [x] Pose: `framing: 'shape'`; `pinsOnLoad: 'restored'`; adopt the restore's
      answer on follow, Reset and Fold Again; a null answer changes nothing;
      cancel a pull in hand before following.
- [x] Pose: with "aux lines are facets" on, an aux line edit counts as stale.

### Phase 4: Pose's binding and commits
- [x] `diagramPoseSimulatorTool` in the diagram slice, back to Orbit when Pose
      closes.
- [x] `poseToolState.ts`.
- [x] `useDiagramSimulatedHand.ts`: the binding and actions; `commitAtRest` per
      hand change; held steps resume on a hand change.
- [x] `useDiagramSimulatedPose.ts`:
  - [x] `commitAtRest`, replaced by a later change and cancelled by a restore;
  - [x] the shape-aware `sentRef`, untouched after a commit;
  - [x] `atStored` requires no change since;
  - [x] `keepPull` on leaving.
- [x] `isDefaultRender` requires no pins and no pose.
- [x] Tests:
  - [x] each hand change commits once, at rest;
  - [x] leaving right after a commit adds no undo step;
  - [x] undo between two pulls at one fold and camera is followed;
  - [x] undo while a commit waits stores nothing;
  - [x] leaving mid-pull keeps the pull;
  - [x] Reset clears the pins.

### Phase 5: the UI
- [x] The rail per D6 (with `floating` for A); the Tools pill on a phone.
- [x] Clear Pins and Spring Back on the bar, refused with hints; `verbsOnBar` on
      the tool window. (QA round 1 moved both into the tool window.)
- [x] The tool window or the hint pill in the bottom-right corner, never both.
- [x] The context menu on the stage.
- [x] The Step pane's line about pins and pose.
- [x] Keys O, P and U; the Escape ladder.
- [x] Analytics and `docs/analytics.md`; i18n in all 9 catalogs, then
      `i18n:check`.
- [x] Styling in modules; any global block touched moves first (AGENTS.md).

### Phase 6: verify
- [x] `npm run lint:web`, `typecheck:web` and `test:web` (Node 22): on
      652deabd9, 1,673 test files and 21,341 tests pass.
- [x] In the browser, in Chromium and in WebKit (desktop), wave C's matrix of
      16 items at 397b73762, all passing in both; the fix re-checked in
      Chromium, and the phone in both engines at 652deabd9:
  - [x] pin, pull, Done, and reopen: the same paper, with the pins tinted;
  - [x] undo and redo across pulls, and Reset;
  - [x] `]` mid-pull;
  - [x] save, reload and reopen; Duplicate;
  - [x] a held step;
  - [x] the phone layout.
- [x] The performance numbers above, in the PR (wave C, at 5e9f626f0).
- [x] Open the saved file in `v0.13.0`: shaped steps fold from flat in Pose,
      pages are unchanged, other steps behave as before, and leaving without
      touching a step keeps its record. All as planned; orbiting and leaving
      there rewrites the record to the three keys.
- [x] `npm run diagram-corpus`: "0 of 420 steps changed; 9 problems already
      broken before".
- [x] Screenshots for the PR, on the app's own example crane.

### Wave C: what wave B's reports left (my calls, 2026-12-11)
- [x] From the review: Refresh while a hand commit waits records it once; a
      hand change answered while an undo restores the paper commits nothing;
      the hints for Clear Pins and Spring Back with no live view say so; and
      `docs/analytics.md` counts hand commits under `simulate`.
- [x] From the browser check: on a phone, the three-row bar covered the view
      cube. The cube now sits in the Fold canvas's corner box
      (`FoldViewCubeCorner`, given a `frame`), raised clear of the bar at the
      stage's foot; on a desktop it does not move.
- [x] Render canvas: keep wave A's shrink while sizes change. Wave B only grows
      the buffer until the largest view's size has held, so a long zoom-out, or
      a window that draws only when resized, keeps paying for the largest size
      of the gesture. While sizes change, shrink to the power of two of what the
      views need at most once per 750 ms, as before; fit to 64 px once the size
      holds. Key the hold on the fitted size, so a pixel of jitter does not
      restart it.
- [x] `dev/glBench.ts` pins requests of 512, 1024 and 2048, so its labels hold
      under either rule; `packages/origami-simulator`'s mesh renderer no longer
      calls the shared buffer grow-only.
- [x] `DiagramPoseStage` drops its `ref` prop: the tool window anchors to the
      detail's frame, and nothing else uses it.
- [x] Phone: Pose's tool window starts collapsed, as Fold's does on a phone; open,
      it covers the lower part of a stage the wrapped bar already shortens.
- [x] Leaving Pose while a hand commit is on its way to the controller records
      no second, identical "Adjust pose". Not reproduced: the store already
      drops a commit that changes nothing; two tests now pin that.
- Known gap, not fixed: turning "aux lines are facets" on or off makes a shaped
  step whose sheet has aux lines read as another build's (Fold Again, with the
  earlier-version line, which is wrong there). Telling the two causes apart needs
  the setting in the record, and a new key makes every older build refuse the
  record of every step saved with the setting on. Nothing is lost: the picture
  stays, and Fold Again refolds.

### QA round 1 (2026-12-12)
- [x] No yaw/pitch readout over Pose's stage; the 3D view drops the state that
      fed it, so an orbit frame renders nothing for it.
- [x] The rail in the stage's top-left corner.
- [x] Clear pins in the tool window, as in Simulate; off the Pose bar, its two
      hints and `pose-toolbar` for `simulator pins cleared` gone (that source
      never shipped). `verbsOnBar` is now `springBackOnBar`.
- [x] A phone's Tools pill in the step's toolbar, left of Settings.
- [x] Main merged again (143 commits; the only conflict the generated
      `.hashes.json`, stamped again).
- [x] Asked Zach: Spring Back to the tool window too, as in Simulate? "Yes,
      move it".
- [x] Spring back in the tool window too: off the Pose bar, its two hints and
      `pose-toolbar` for `simulator pose released` gone (never shipped).
      `springBackOnBar` gone with it, so the shared tool window code is main's.

### Wave D: what wave C left (2026-12-12)
- [ ] **Undo right after a pull** (asked Zach 2026-12-12; nothing built until he
      answers). A pull's commit waits for the paper to rest, and an undo
      cancels a waiting commit. So Cmd+Z in that wait takes back the entry
      before it (a pin, say) and drops the pull, and redo brings back only that
      entry. Seen in Chromium on the example crane: a pin, a pull, Cmd+Z 0.4 s
      after letting go. My recommendation: commit at let-go, then fold the
      rested state into the same entry (`commit(label, edit, extend)` in a
      session, which any other edit, undo or redo ends), so Cmd+Z takes back
      the pull itself and redo returns it. The Step pane's line would stop
      lagging behind the paper too.
- [ ] Large models' hand commits stutter: on an 8,989-triangle pattern, 0.2–0.35 s
      on the page and 0.5–1.5 s in the worker, with frame gaps up to 244 ms.
      The profile's hot spots: the PNG encode, the kept picture's digest,
      storing the scene, the scene's SVG, and Pose's re-render.
- [ ] WebKit hands each frame back to the page with the pick's reply, 10–16 ms
      at DPR 2, so picks land about two frames behind Simulate's, and a large
      model's pull runs at 19.5 fps against Simulate's 27–28.
- [ ] An undo or Reset to a record without positions, at the same fold % and
      with nothing held, takes no restore, so a Clear Pins or unpin answered in
      that round trip could still commit.
- [ ] Refresh mid-pull saves the step without its shape (`save(false)` keeps no
      pull). Refresh has no shortcut, so this takes a second pointer.
- [ ] A pull kept by leaving mid-pull sends no `simulator model pulled`.
- [ ] `handMoved` and `ownShape` stay set when the store drops an identical
      commit.
- [ ] Phone: the opened tool window covers the lifted cube's right edge;
      collapsed, it hides the notices. Neither checked on iOS.
- [ ] `useDiagramSimulatedPose.test.tsx` mocks the hand hook; add one test
      through the real one.
- [ ] `dev/glBench.ts` labels headless Chromium as another engine.
- Later question for Zach: should a step whose folds changed move its pins onto
  the new mesh (`facesAtPinPoints`)? Today it refolds and loses them.
- Seen, and not this branch's (it does not touch the cube's binding, the camera
  or how a sheet is cut):
  - In Chromium, Pose's view cube draws its labels mirrored at the example
    crane's step 5 (yaw −46°, pitch 48°), and reads right at yaw 45°, pitch
    −55°. Not yet compared with main at the same view. In WebKit the cube
    draws as one flat face, in Simulate too.
  - A large pattern's sheet key differs between Chromium and WebKit (19 of
    8,989 triangles split the other way, and zeros signed differently), so a
    large step shaped in one engine reads as another build's in the other
    (f2f291b15, on main). The crane's keys match.
