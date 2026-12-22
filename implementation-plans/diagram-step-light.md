# Diagram: a step's own light, and the light's strength

## Goal

Reported on Discord (2026-12-17), about a step drawn Folded in 3D (the exact
folded state, not the simulation): the shadows make the white side look grey;
is there a way to change the shading? Zach, the same day: the light can be
turned off or changed in the paper settings, "but there should probably be a
per-step way to change the lighting conditions".

Today a diagram has one light, part of its paper style (D9): set in the Page
pane's Style, or in Settings ▸ Paper's Directional light before the style is
chosen. Changing it relights every 3D and Simulated step at once, and marks
each one "Lighting changed" until it is refreshed.

After this, a step shown Folded in 3D or Simulated can have a light of its
own: on or off, from any direction, at any strength. It is set in Pose, kept
in the file, and left alone by later changes to the diagram's light. A step
that sets none follows the diagram, as every step does now.

And every light gains a **Strength**: how much it darkens a face turned away
from it. Full strength is today's shading and stays the default; lower keeps
a white face turned from the light white enough to read as the front. It is
set beside the light's direction, in Settings ▸ Paper and in a step's own
light.

Two promises about files:

- A file saved before this opens, draws and saves exactly as it does now. So
  does one saved after it where nothing uses the new settings: a light at
  full strength is written as before.
- A file saved after this opens in an older build with every step drawn as it
  was lit. A step with its own light is locked there (it can be moved or
  deleted, not edited) and is written back unchanged. A diagram style with a
  strength is carried there as a newer build's style (S5).

Zach, 2026-12-21, answering whether Strength should be part of this build:
"include strength and build". The decisions below are built as recommended.

## How lighting works now

What the design rests on, read from the code:

- **The light belongs to the paper style**: `light: { enabled, azimuth,
  elevation }` (`lib/paper/paperStyle.ts`). Azimuth is clockwise from
  straight up on the screen; elevation is out of the screen toward the eye.
  The light is fixed to the view, not to the model: orbiting the camera does
  not move it.
- **The light is baked in when a step is captured.** Pens and colours are
  applied when a step is painted, but a 3D or Simulated capture stores a
  `shade` on every face, with no normals kept to light it again from (D5, D9).
  A new light needs a new capture.
- **A picture records the light it was captured in.** `picture.styleKey`
  (`folded3dSceneStyleKey` or `simulatorSceneStyleKey`) is compared with the
  diagram's in `capturedStyleChange` (`diagram/pictures/lighting.ts`). That
  comparison is what puts "Lighting changed" and Refresh on a card.
- **Only two ways of showing a step are lit**: Folded, when its creases fold
  in 3D (a linked pattern or a Fold step), and Simulated. Crease patterns,
  flat folds and Perspective draw every face with `shade: 1`.
- **Why the white side reads grey.** A face is shaded
  `0.74 + 0.30 × (how much it faces the light) + 0.04 × (how much it faces the
  eye)`, held to 0.68–1.08 (`packages/origami-simulator/src/shading.ts`). A
  face turned away from the light keeps about three quarters of its colour. In
  the built-in Diagram style the front is `#ffffff` and the back `#b3b3b3`, so
  a front face turned from the light prints about `#bdbdbd`, the grey of the
  back, and a back face turned toward it prints about `#c1c1c1`. The two sides
  stop reading as two sides.
  - With the light straight at the paper (elevation 90°), front faces within
    about 45° of facing the reader print white or nearly (0.98 and up). Only
    steep faces still go grey.
  - With the light off, every front face is white and every back face
    `#b3b3b3`.
- **Edit already lets one object keep its own light.** A 3D folded figure can
  pin `appearance.light`, a whole `PaperLight`, with a reset to the app's
  (`cp-workspace/paper/objectPaperStyle.ts`). This plan gives a diagram step
  the same thing.

## Approach

### Decisions

Decided as recommended (Zach, 2026-12-21: "include strength and build").

#### D1. A step's light is a whole light, pinned

A step keeps a `PaperLight`, with the same three values as the style's: on or
off, azimuth, elevation. Once kept, it is the step's own: a later change to
the diagram's light does not reach it. Without one, the step follows the
diagram.

Pinning the whole light, rather than one field of it, is what Edit's figures
do. It also makes the Light row's three choices (D6) one value: Off is a light
with `enabled: false`, and its direction is kept for when Custom is picked
again.

Strength is a field of every light (S1), so a step's light has one too.

#### D2. It is kept on the step

`DiagramStep.light?: PaperLight`, beside `text` and `zoom`. Absent means the
diagram's light.

| | On the step (recommended) | On the render, beside the camera | A per-step style override (`appearance`) |
| --- | --- | --- | --- |
| Show as Folded, then Simulated, then back | One light for the step, kept | Each way has its own; Simulated starts from the diagram's | Kept |
| Code that builds a new render: creases that switch between folding flat and in 3D (`renderForRoute`), a Fold step's refresh (`foldStepRenderFor`), Reset | Nothing to carry | Each one must carry the light, or loses it without a word | Nothing to carry |
| Copy view from, a later batch verb | Read and set in one place | Per render, and per remembered way | One place |
| What the file can say | A light | A light | Any style field per step, including pens and colours, which no painter reads per step (D9) |
| An older build (D4) | Locks the step | Locks the step | Locks the step |

The light is fixed to the view, which is an argument for keeping it with the
camera. But a step has a camera per way of showing, while its light is how
the step looks whichever lit way it is drawn in. On the render, every place
that builds a render has to remember the light; on the step, none does.

#### D3. The file

The field is written only when the step has its own light, after
`breakBefore`, as `{ enabled, azimuth, elevation }` in that order, with
`strength` last only below full (S2):

```json
"light": { "enabled": true, "azimuth": 0, "elevation": 90, "strength": 0.5 }
```

- **A file without one is written byte for byte as before.** The frozen launch
  file (`__fixtures__/diagram-v1.json`, `diagramFileV1.test.ts`) still reads
  and writes back unchanged.
- **Reading follows the file contract's rules** (`diagram-workspace.md`,
  "Reading"):
  - `enabled` a boolean, `azimuth` a finite number in [0, 360), `elevation` a
    finite number in [−90, 90], and `strength`, when present, a finite number
    in [0, 1]: kept as it is (a strength of 1 is kept as none, S2).
  - A key this build has no name for (a later colour, say), or a number past
    those ranges: the step is a newer build's, carried verbatim and locked
    (rule 2).
  - A field missing or of the wrong type: damage. The light alone is dropped
    (rule 1). The step follows the diagram's light; if its picture was lit
    otherwise, its card says Lighting changed, and Refresh relights it.
- **`STEP_KEYS` gains `light` in the same commit that reads it**, never
  before.
- **No format version bump.** `formatVersion` stays 1. The field is optional,
  written only when set, and an older build carries a step that has it rather
  than misreading it. Every step field since launch was added this way
  (`pageSteps`, `zoom`, `place`, and inside sources `held` and `layerOrder`).
- **Values are stored as set.** Switching to Custom copies the diagram's light
  exactly, so the picture's key still matches and nothing is captured. The
  disc's values are stored unrounded, so reading and writing a file changes
  nothing.
- **Documented** in `diagram-workspace.md`'s step contract ("A step"), and as
  a class (c) row in `diagram-document-evolution.md`'s audit: an unsaid light
  means the diagram's, for good. It is not a default that could change.

#### D4. What an older build does with it

A build from before this reads a step with its own light as a newer build's
step (rule 2). It draws the step's picture, which already has the light baked
in, so the step looks as it did. The step can be moved or deleted and is saved
back exactly as it came, but it cannot be edited, its instruction included.
Every other step opens as it does today, and a diagram where no step has its
own light is unaffected in every build.

Every step field added since launch has had this cost. There is no cheaper
place to put the light: a step locks on any key it does not know, on purpose,
so that an older build cannot drop the light on a Refresh and print the step
in the diagram's light.

To keep the cost where it buys something, a step keeps `light` only while its
source is a linked pattern or a Fold step, the sources that can be drawn lit.
An edit that gives the step an upload, a References card or no picture drops
the light. So an empty step never carries a light it cannot show, and it can
still become a turn (`canBecomeTurn`).

#### D5. One function for the light a step is drawn in

`stepDiagramStyle(style, step)`, in `diagram/pictures/`, returns the diagram's
style with the step's light on it. For a step without its own light it returns
the diagram's style object itself, so every cache keyed on that object keeps
working. For lit steps it returns one object per (style, light) pair, so those
caches work too.

Everything that captures a step, or asks what its picture was captured in,
reads the light through it:

- `beginCaptureRun` (`store/workspaceStore/diagramCapture.ts`), where every
  store capture takes its style: Refresh, Refresh all, Show as, Relink, Pose's
  verbs, a Fold step's capture.
- `capturedStyleChange` and `lightingChanged` (`diagram/pictures/lighting.ts`),
  and through them the card's status, Pose's `wantsSave` and the batch
  actions' `refreshKind`.
- `keptPicture`'s bitmap `styleKey`, for a 3D capture too detailed to keep as
  vector.
- The two places Pose reads the style itself: the Simulated save's options
  (`useDiagramSimulatedPose.ts`) and the 3D and Simulated live views.
- The dataset tools (`diagram/dataset/`).

The result: a change to the diagram's light marks only the steps that follow
it, and a step with its own light is never marked by one. A capture path that
missed this function would store the diagram's key on a step with its own
light, and the card would say Lighting changed straight away. A test captures
through each path and checks the key.

#### D6. Set in Pose, in the Step pane

A **Light** row in the Step pane's Pose section, for a step shown Folded in 3D
(linked or from Fold) or Simulated, with three choices: **Diagram · Custom ·
Off**.

- **Diagram**: the diagram's light. Nothing is written.
- **Custom**: the light disc from Settings ▸ Paper, with its two readouts,
  appears under the row, and a Strength slider under it (S3). It starts at
  the diagram's light. A drag relights the Pose view as it moves and captures
  once on release; an arrow key captures once per press, as it does in
  Settings.
- **Off**: unlit.

The row is in Pose only, as Held face, Layer order and Spread layers are. Pose
already holds the fold (3D) or the simulator (Simulated), so a new light is a
quick capture from what is open. Outside Pose, a Simulated step cannot be
captured at all (a fold % above 0 needs Pose, D19), and a 3D one would have to
fold again. In this plan the row is not in the Pages view's inspector, the
batch pane or the card menu.

The row comes last in the section, after Spread layers and before Turn Model's
angles (which stay "after every other row", L8). That way the disc opening
under it moves no row above it. On a Simulated step it sits above the hand
line ("Pinned: 3 faces").

The disc is reused as it is (see Styling below).

As built, the row's label sits over its three choices, as Show as's does: side
by side with a label in a pane this narrow, the choices were cut to "Diagr…".

#### D7. One undo step: the light and its picture together

A change is one undo step, "Change light". The capture runs with the new
light, and the light and the new picture are committed together when it lands
(`StepCaptured` gains `light`). The step never holds a light without the
picture drawn in it, so the card never shows Lighting changed in between. A
drag is one undo step. If a capture is still running when another change
comes in, the newest one wins, as with the Rotation slider.

Two things the build found:

- **A light already drawn is committed alone.** Custom copies the diagram's
  light, so the picture is drawn in it already; the light is set with no
  capture (`setDiagramStepLight`), still one undo step.
- **Some lights draw the same picture.** Off and a light at no strength shade
  every face alike, so the two captures are the same scene with the same key.
  The commit compares the picture's style key as well as its key
  (`setLinkedPicture`, `setFoldStepPicture`), or the step would go on saying
  Lighting changed after it was relit.

#### D8. What keeps it

| Verb | The light |
| --- | --- |
| Show as, any way, from any surface | Kept, and used again when the step is shown lit |
| Refresh, Refresh all, Relink, a Fold step refreshed | Kept; the step is captured in it |
| Pose's Reset | Kept. Reset puts the camera and turn back; the Light row's Diagram puts the light back |
| Duplicate, Duplicate as | Copied (`copyStep` copies the whole step) |
| A source that cannot be lit (an upload, a References card), or Remove picture | Dropped (D4) |
| Undo, redo | Restored with the rest of the step |

#### D9. Copy view from gives the light too

On a 3D step, Apply gives the step the chosen step's light along with its
camera and spread, in the same undo step: Custom, Off or the diagram's. The
light is fixed to the view, so a step that copies another's camera only looks
lit the same way if it also takes that step's light. `diagram view copied`
gains `light_changed`. Simulated steps have no Copy view row today, so nothing
changes for them.

#### D10. A new step follows the diagram

New steps, imports and pulls write no light. A spread starts from the nearest
earlier step's because there is no diagram-wide spread (13g). The light does
have a diagram-wide setting, and that is where a light shared by many steps
belongs.

#### D11. Counted as a pose

`diagram picture posed` gains three actions: `light_custom` (a Custom light
set or moved, counted once per drag or key press), `light_off` and
`light_diagram`, each with `picture` `3d` or `simulated`. The angles are never
sent. `docs/analytics.md` documents them.

#### S1. Strength: how much the light darkens

`PaperLight.strength`, a number from 0 to 1: how much of the shading band a
light applies. A face's shade becomes `1 + strength × (band − 1)`, so 1 is
today's shading, 0 draws every face flat as an unlit one does, and anything
between pulls every face's shade toward its own colour. Shown as a
percentage.

It scales the whole band toward 1 rather than raising its floor: a face
square to the light loses its lift as a face turned away loses its shadow,
so the light still reads as one light at any strength.

#### S2. Absent means full, and full is never written

The field is optional: absent is 1. A light is kept with `strength` only
below 1, and every edit that sets it back to 1 removes it. So:

- Every light already saved, in settings, presets, `.osf` figures and inline
  simulations, diagram and Fold sequence styles, reads as full strength and
  writes back byte for byte.
- Equality is unchanged: a light at full strength is the same light whether
  or not it went through a strength edit.

Read leniently wherever a light is read today: a finite number is held to
0–1 and kept below 1; anything else is dropped, which is full. A step's own
light reads it strictly (D3): a number outside 0–1 makes the step a newer
build's.

#### S3. Where it is set

- **Settings ▸ Paper**, under the light's disc while the light is on: a
  Strength slider in the Erode field's form (its name and value on one line,
  the slider, a line saying what it does). It sets the style the tab edits:
  the display style, the export style or a preset. A diagram or Fold sequence
  picks a style with a strength up as it picks any style.
- **A step's own light**, under the disc in the Light row's Custom (D6).

Nowhere else: Edit's figures, inline simulations and the simulator keep
their Lighting switches. A switch pins the light it is given, strength
included, as it pins the direction now.

#### S4. Every renderer shades with it

One formula, as now: `shadeFor` in the simulator package takes the strength,
and its GLSL copy takes it as a uniform, so the screen, the SVG and PDF
export, the canvas fallback, thumbnails and every capture agree. Render
settings and scene options gain `lightStrength`, absent as 1.

The keys a picture records its light by (`folded3dSceneStyleKey`,
`simulatorSceneStyleKey`) and Fold's card key gain the strength only when it
is below 1. Every picture captured before this keeps its key, so nothing
says Lighting changed after the upgrade, and a strength change marks exactly
the pictures it changes.

#### S5. What an older build does with a strength

- **Settings and presets:** drawn at full strength; the strength is dropped
  the next time that build saves them.
- **`.osf` figures and inline simulations:** a pinned light is drawn at full
  strength and saved without it.
- **A diagram or Fold sequence style:** a style with a field it does not
  read is a newer build's style (`isNewerDocumentPaperStyle`), drawn as far
  as it can and written back as it came. Its lit steps say Lighting changed
  there, because their keys carry the strength, and a Refresh there draws
  them at full strength.
- **A step's own light:** the step is locked, as for any step light (D4).

#### S6. Counted

`paper style changed` already names the field a Settings edit changes; a
strength edit is the `light` field, with no angles or numbers sent. A step's
strength is counted with its light (D11).

### Styling

No global CSS moves and no rule is added to it:

- The disc (`components/settings/PaperLightDisc.tsx`) is reused as it is,
  global classes and all. Reusing a component touches none of its rules.
- Settings' Strength field is Folded card markup in the card's own field
  idiom, the classes its Erode field wears. No rule is added to that block,
  which is shared (the disc's hint wears its `__desc`), so it stays where it
  is.
- The Light row and the space it gives the disc are a new component,
  `DiagramStepLight`, styled by its own module; Strength there is a
  `SliderRow`.

### Phases

1. **Strength** (S1–S5): the field, its reading and the canonical form; the
   shading formula, its GLSL and every renderer; the picture keys; Settings'
   slider. Tests for the formula, the reading, the unchanged keys at full
   strength, and the slider.
2. **Model and file.** `DiagramStep.light`, `setStepLight`, the drop rule
   (D4), reading and writing (D3); tests for each reading rule, the frozen
   launch file, and `copyStep`.
3. **One function for the step's light** (D5), with the capture-path test and
   the staleness tests.
4. **Pose.** Preview and commit verbs on the pose controller for linked 3D,
   Fold 3D and Simulated steps; the live views lit by the step's light; the
   light and picture committed together (D7).
5. **The Light row** (D6): the row, the disc and Strength under it, i18n in
   all eight locales, the read-only and locked states, analytics (D11).
6. **Copy view from** gives the light (D9).
7. **Verification** (below).

### Risks to check early

- **The 3D view while dragging.** `DiagramPose3dView` builds its paper style
  from the `style` prop. If a new style object rebuilds the mesh rather than
  just setting the light, the preview should pass only the light.
- **The Simulated view while dragging.** The simulator worker owns its render
  state, so each move of a drag sends it new settings. Moves may need to be
  sent once per animation frame.

### Verification

- **Unit:** file round trips (absent, present, a newer key, out of range,
  damaged); the frozen launch file; every capture path stores the step's key;
  a diagram light change marks only following steps; `copyStep` copies the
  light and the drop rule drops it; Copy view gives it. Strength: the
  formula at 0, ½ and 1; a light read with and without it; keys unchanged at
  full strength; the Settings slider.
- **In the browser,** on this worktree's dev server: a 3D step set to Custom
  and dragged (the view relights live, the picture is recaptured on release,
  one undo step); Off; back to Diagram. A change to the diagram's light marks
  only the steps that follow it. The same on a Simulated step and on a Fold
  step in 3D. Save, reopen, and export a PDF: each step prints in its own
  light. Strength in Settings relights the simulator, an Edit figure and a
  diagram picked in that style; at 0 the white side prints white.
- **In an older build:** open the saved file on a `main` build from before
  this. The step with its own light opens locked, its picture lit as it was
  saved, and every other step is editable. Save from there and diff the file:
  the step's JSON is unchanged.

## Affected Areas

- `packages/origami-simulator/src/shading.ts`, `webgl/meshRenderer.ts`,
  `paperScene.ts`: the strength in the formula, the shader and the scene.
- `apps/web/src/lib/paper/`: `paperStyle.ts` (the field, its reading),
  `paperStyleResolve.ts`, `paperThumbnail.ts`; `paper3d/folded3dScene.ts`,
  `folded3dSpatialScene.ts`; `simulator/simulatorSession.ts`,
  `simulatorExportTarget.ts`, `canvas2dFrame.ts`; `fold/canvas/foldStatePicture.ts`.
- `apps/web/src/components/settings/PaperFoldedCard.tsx`: the Strength slider.
- `apps/web/src/diagram/document/diagramDocument.ts`: `DiagramStep.light`,
  `setStepLight`, the drop rule in the edits that replace a step's source.
- `apps/web/src/diagram/document/diagramFile.ts`: `STEP_KEYS`, `writeStep`,
  `readStep`; the step light's own reader and writer, with its key set, in
  `stepLightFile.ts`. Tests in `diagramFile.test.ts`; `diagramFileV1.test.ts`
  passes unchanged.
- `apps/web/src/diagram/pictures/`: `stepDiagramStyle` (new), `lighting.ts`.
- `apps/web/src/store/workspaceStore/diagramCapture.ts` and
  `diagramFoldCapture.ts`: the step's style, `StepCaptured.light`, the
  commit.
- `apps/web/src/diagram/capture/`: `poseController.ts`, `linkedPose.ts`,
  `useDiagramLinkedPose.ts`, `useDiagramSimulatedPose.ts`, a new
  `useDiagramStepLight.ts` binding the row; and for D9 `applyView.ts`,
  `stepViewCarry.ts`, `copyViewSources.ts`.
- `apps/web/src/diagram/fold/`: `useDiagramFoldStepPose.ts`,
  `foldStepActions.ts`.
- `apps/web/src/components/diagram/`: `DiagramStepPose.tsx`, a new
  `DiagramStepLight.tsx` with its module, `DiagramPose3dView.tsx`,
  `DiagramPoseSimulatedView.tsx`, `DiagramStepDetail.tsx`.
- `apps/web/src/diagram/actions/diagramCopyViewActions.ts`,
  `apps/web/src/diagram/dataset/`.
- `apps/web/src/analytics/`, `docs/analytics.md`.
- `apps/web/public/locales/*/panels.json`.
- `implementation-plans/diagram-workspace.md` (the step contract),
  `implementation-plans/diagram-document-evolution.md` (the audit row).

## Follow-ups (not in this plan)

- A Strength control beside Edit's figure, inline simulation and simulator
  Lighting switches, which now pin the app's strength.
- A light for several selected steps at once, in the batch pane.
- The Page pane's Style saying how many steps keep their own light.
- Per-step light for a Fold sequence's own steps (Fold's cards and step
  exports).

## Checklist

- [x] Decisions answered by Zach ("include strength and build", 2026-12-21)
- [x] Strength: the field, its reading, the formula and its GLSL, every
      renderer, the keys, Settings' slider (S1–S5)
- [x] `DiagramStep.light`, `setStepLight`, the drop rule (D4)
- [x] File: written only when set; read by the three rules; `STEP_KEYS`;
      frozen launch file unchanged (D3)
- [x] `stepDiagramStyle` wired through every capture and staleness check
      (D5)
- [x] Pose: preview and commit for linked 3D, Fold 3D and Simulated; one undo
      step with its picture (D6, D7)
- [x] The Light row, i18n in eight locales, read-only and locked states (D6)
- [x] Copy view from gives the light (D9)
- [x] Analytics and `docs/analytics.md` (D11)
- [x] Step contract and audit row in the two plans (D3)
- [x] Verified in the browser on linked 3D and Simulated steps: Custom, a
      drag, Strength, Off, Diagram, undo, a diagram light change, Copy view
      from, save and reopen. Fold 3D is covered by its test over the real
      bridge. A file written here, read and written by `main`'s code: the lit
      step locked and written back byte for byte, the other editable
- [ ] Not yet: a PDF export with a lit step
