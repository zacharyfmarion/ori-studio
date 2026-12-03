# Repeat on 3D folded figures

## Goal

Repeat works wherever Valley and Mountain work on a 3D model. A range may start
on a 3D step, pass through 3D steps, end on one, and be repeated onto a 3D
model. The mirrored steps are checked as strictly as on flat paper.

Owner, 2026-11-27 (D6 of `implementation-plans/fold-3d-folds.md`): "Repeat
later". Owner, 2026-12-01: "plan out making repeat work with 3d folded
figures".

**What he gets, in his own cases:**

- **The box.** His box base is one valley and three Repeats of it. Then he
  raised the walls by hand, one valley and one mountain at 90° along creases.
  That comes from the structure of his file, read in place. Raising walls
  becomes "raise one wall, then Repeat it three times". With a Repeat on
  screen, the window already offers the range it repeated, so each further
  Repeat is one axis pick (`fold/repeat/repeatRange.ts:169-182`).
- **The axis through the wall.** The axis that maps the wall onto itself is
  offered disabled, in today's words: "Every operation in the range is its
  own mirror across this axis, so repeating it changes nothing."
  (`fold/repeat/repeatWords.ts:242-246`). The engine's "This angle doesn't
  turn the paper" is never shown there.
- **Raise the other wing to 90°.** One Repeat across the center line.
- **A fold made on a standing wall,** repeated onto the opposite standing wall.
- **A range that raises paper and lays it flat again,** repeated as one step.
  This includes a range whose model lies flat somewhere else at the end (D5).
  The camera follows it as it follows a step.
- **Tilted mirrors.** One example is half the paper on the table and half
  raised 90° about the axis, so the mirror plane is at 45°. These repeat too,
  and read "on the other side".

**What a flat-only user sees: nothing new.** He gets the same axes, the same
answers and the same files. That is proven by preparing every range and axis
of the fixtures and the external corpus before and after, row for row
(Validation). There are no new rows or keys for flat use. Three refusals met
on 3D paper above all get Repeat's own sentence (§5), said by their codes
wherever they arise, flat paper included: no flat Repeat of the fixtures or
the external corpus meets them today, while 34 would meet
`crease_not_hinge` read through the poses (One reader, Later).

**Still refused, as by hand (D6):** a compound fold, Unfold or Refold, or a
chosen-layers precrease whose mirror would fold a 3D model. Each is refused
before anything is folded, in Repeat's own words. Also still refused: a
Repeat or Collapse inside a range (`fold/repeat/repeatOperation.ts:286-291`),
flat or 3D.

**Evidence.** Paths under `apps/web/src/` are written from there; all others
are repo-relative. Every claim carries one of three marks:

- **(V)** means re-read for this plan at main's tree (`b5708a1cd`, the #724
  merge), or run here.
- **(R)** means from the three investigations of 2026-12-01 (engine data,
  geometry, surfaces), which read the code and ran the built fold wasm in
  Node 22. Their scripts are prototypes and reference only.
- **(I)** means inferred.

## Approach

### 0. What Repeat is today (V)

- **Client-side only.** Repeat is TypeScript over the engine's public
  operations, run in the sequence worker
  (`workers/foldSequenceWorker.ts:258-264`, `repeatAxes` and `prepareRepeat`).
- **Axes.** Axes are the outline's mirror lines. The state at the range's
  start must be symmetric under each one (`fold/repeat/repeatGeometry.ts:263-330`):
  - one 2D model map takes every face's pose to its mirror's pose;
  - the pose is read as `invert(view) ∘ face_transforms` (`:78-80`);
  - every overlapping layer pair is kept or reversed.
- **Preparation.** Each source op is mirrored (`repeatOperation.ts:70-310`)
  and each variant is folded (`fold/repeat/repeatPreparation.ts:175-266`).
  Each result is checked:
  - pose;
  - that no other paper moved;
  - layer order, with the sign `view × side × gauge` (`fold/repeat/repeatVerification.ts:169`);
  - creases (`:315-382`).
- **Replay.** Replay folds the stored entries and compares fingerprints, and
  nothing else (`fold/repeat/repeatExecution.ts:44-105`). So no change to the
  checks can change a replay.
- **What blocks 3D.** Every check is written over the flat scene. A 3D state's
  scene has no flat faces and no Fold-frame poses: it is the 3D view's
  drawing in Edit's frame. A crease standing at 90° reads as `fold`, like
  180° (`repeatVerification.ts:308-313`). D6 put gates in front of all of it,
  listed in §5.

### 1. The data: one read-only engine query (R2)

New: `poses(state)`, a serialisation of what every state already holds.

**Where it lives:**

- Rust `crates/oristudio-fold/src/spatial/poses.rs`;
- wasm `FoldEngine::poses`, beside `scene` (`crates/oristudio-fold-wasm/src/lib.rs:333`);
- `Bridge::poses`, beside `bridge.rs:585`;
- TS `FoldStatePoses` in `fold/engine/foldEngineSpatialWire.ts`, and `poses`
  on `FoldEngineCalls`.

**What it returns:**

- **Per face:** its id; its ring of vertex ids; its pose (sheet z = 0 to the
  model frame); its plane index; its isometry into that plane's 2D frame.
- **Per plane:** its frame in the model frame. The table's frame is exactly
  `PlaneFrame::TABLE`; any other plane's is Edit's frame for it, chosen per
  state (see "Why a query" below).
- **The order as sides.** Each pair of coplanar overlapping faces, packed as
  `lo, hi, lo lies on hi's front side`.
- **Every crease:** its ends, kind, front-relative letter, `made_at` and
  signed angle in integer 1e-7° (`units`).
- **The rest:** crease marks, root, view, `view_transform`, sheet points and
  outline.
- **Faces are named by id** in `sides` and `root`, as the engine's reports
  name them; `faces` is in id order (as built, `poses.rs`).

**How each kind of state fills it (V for the accessors):**

| | Flat state | 3D state |
|---|---|---|
| pose | `Pose::embed(isometry)`, every entry copied (`crates/oristudio-fold/src/spatial/pose.rs:132-156`) | `SpatialState::poses()` (`spatial/mod.rs:636`): the root's pose is exact; every other pose is Edit's placement, anchored at the root (`spatial/edit.rs:144-146`) |
| planes, in-plane | one plane, the table; the isometry itself | `planes()[p].frame()` and `.isometry(f)` (`spatial/plane.rs:72, 91`); on the table, the isometries of the paper joined to the root through 0° or 180° creases are exact (Fold's walk from the root); a patch reached only through standing paper starts from Edit's placement (`spatial/plane.rs:6-17`, V). On every plane but the table the query has the scene's per-state up, axes and index; what it removes is reading the order through them (V, below) |
| sides | `SideOrder::from_above` (`spatial/sides.rs:101`) | the stored `order` (`spatial/mod.rs:165`) |
| units | 0 or ±1,800,000,000 | `signed_units(c, open)` (`spatial/angle.rs:169`) |

**Errors:** `unknown_state` only. It never builds cells, so none of the
scene's failures apply.

**Version:** read-only, so `FOLD_ENGINE_VERSION` stays 8.

**Why a query, and not the 3D scene (R):**

- The scene is the 3D view's render model, in a frame with y pointing down.
- Its plane "ups" are Edit's choice and flip between states. In the 45° case,
  the standing wall's up was +x and then −x two folds later, so "above"
  turned on 4 of 4 pairs and was then kept on 24 of 24.
- Its plane indices reorder between states.
- Its poses would have to be fitted from the drawing, and it can fail with
  `scene_*` errors.

The query has the same up and index behaviour on every plane but the table,
and its axes too; what it removes is reading the order through them (V):

- **A plane off the table** is Edit's frame for it, chosen per state: its up
  is the placed normal of its lowest-indexed member face in Edit's numbering,
  its origin is that face's centroid, and its axes are Edit's tangent frame
  for that up in Edit's placement of the state (`spatial/edit.rs:148-162`,
  `spatial/mod.rs:404-409`,
  `crates/oristudio-cp/src/folding3d/planes.rs:78-94, 424-426`).
- **Plane indices** follow Edit's partition, numbered in the order of Edit's
  faces (`planes.rs:355, 618-627`), in every state, the table's included.
  The table is found by its frame, exactly `PlaneFrame::TABLE`, never by its
  index.
- **So states are compared by `pose` and `sides` only** (and the creases).
  `planes` and `in_plane` are for reading one state's own planes, such as an
  analysis's line or an axiom root.
- **Seen over the wasm built from the query's branch:**
  - T7's L carried on to five states (then the wall's bottom corner folded
    onto the wall, the table's top corner and the wall's top corner): from
    the 4th state to the 5th the wall's plane index went from 0 to 1 and the
    table's from 1 to 0. A wall face that did not move (pose within 3.1e-16)
    had its `in_plane` change by 1.27, since the wall's origin moved from
    (0.5, 0.44, 0.26) to (0.5, 0.5, 0.267).
  - Walls of two layers (the square folded in half, then half the stack
    raised to 90°), then up to three small folds, each as a valley and as a
    mountain: 9,600 steps landed. A face off the table kept its pose from
    one state to the next 16,256 times. After a fold on the table, which
    moved no paper off it, 3,840 of 14,976 were re-indexed and 5,504 had
    their `in_plane` change: the wall's axes turned about the same up, its
    origin and up unchanged. After a fold on the wall, all 1,280 saw the
    origin move and 960 the up flip.

**Cost (R).** The query is O(faces + pairs + creases). At the owner's sizes a
3D scene already costs under 0.3 ms, and 8.3 ms at 256 faces, against 70 ms
for that step itself. The query is for the data, not for speed.

### 2. One geometry over flat and 3D

A sheet reflection `s` repeats on a state when one isometry `H` of space
satisfies `P(s f) ∘ S = H ∘ P(f)` on every face's paper, and every stacked
pair keeps its side. Here `P` is a face's pose and `S` is `s` with z kept.

**Facts.** The geometry investigation proved these and ran them on every case
(R):

- **`H` is improper and `H ∘ H = I`.** `H` fixes the folded axis, a curve, so
  it is always a reflection across a plane that holds the axis.
  - A point inversion is impossible. The flat code's "behind with a
    half-turn" branch (`repeatGeometry.ts:241-244`) is unreachable. A search
    of 33 small states found none.
- **Fronts map to fronts.** Every crease keeps its letter and its angle on
  the paper.
- **One face pins `H`.** That face's frame is today's `correspondingFrame`
  (`repeatGeometry.ts:109-120`), lifted to 3D.

**Words: same, behind or tilted (R5).** Flat paper is the special case:
`same` is a vertical mirror plane, and `behind` is the table plane.

- "Behind" means the mirror turns the table over, in the model frame of the
  range's start.
- Any other tilt counts as tilted, as in the 45° L (`H` the reflection across
  x + z = ½, R). A tilted mirror is stored as `same` is, with no key: the
  reader takes only `behind` (`fold/document/foldSequenceFile.ts:457-458`). It
  is worded "on the other side".
- No new words.

**The layer order: sides, not "above" (R4).**

- "f lies on g's front side" is kept by any such `H`, with no sign at all.
  That is how the engine stores order: a side "belongs to the paper"
  (`spatial/sides.rs:1-17`).
- Today's `view × side × gauge` sign is the same rule read through "above".
  It holds while the frames have one parity everywhere, which 3D breaks.
- Ranges that touch 3D compare sides.
- All-flat ranges keep today's formula, bit for bit. The harness counts, in
  shadow, where the two rules would disagree on flat ranges.

**Creases.**

- An open crease's value carries its angle (`kind:letter@units`). Values at
  0° and ±180° keep today's strings.
- The on-axis rule (`repeatVerification.ts:348-378`, "turned as far, and the
  same way") is unchanged in form. With real angles it now admits partial
  turns: a half raised 60° about the axis repeats as the other half turned
  60°, taking the crease from 60° to 120° (R).

**Re-bases (D5) are undone before comparing (R11).** A step that lays the
model flat off the table moves every pose by its re-base `R`
(`spatial/flat.rs:137-145, 211-213`). Each step is compared with
`P' = R⁻¹ ∘ P`, and `R` comes from the engine's own reports:

- **A source step:** from its session node. Replayed steps keep it: the
  session's engine wrapper keeps every answer's details, re-base included
  (`fold/session/foldSessionEngine.ts:104-108`, `foldSessionState.ts:71-81, 282`),
  and `RepeatSourceStep` (`repeatPreparation.ts:31-37`) gains `rebase`.
  - This settles a disagreement between the investigations. "Replayed steps
    lose it" was true of the bare replayer one Node harness used, not of the
    app (V).
- **A mirrored step:** from its own answer, `FoldStepLanded.rebase`
  (`fold/engine/foldEngineWire.ts:522-527`).
- **A return:** a return reports none. It is composed along the step tree by
  `foldFrameMotionBetween` (`fold/canvas/placed/foldPlacedViews.ts:407`), as
  the pane already does (`foldShownFrames.ts:32-58`).
- **The cross-check.** The motion of the root between the two states equals
  `R`. Tests assert that; the code does not use it.
- **Why both steps are needed (R).** The held gauge alone found no gauge for
  one of the two `up` cases. Undoing the re-base and then applying the gauge
  passes both.

**The held gauge** (`repeatVerification.ts:196-268`) keeps its logic. Its
"turns over" test becomes the tilt `n·(R n)` of the paper's normal, which is
exactly ±1 on flat paper. So flat stays today's test (R).

**`flapMaterial` on a 3D parent** (`repeatGeometry.ts:164-179`):

- The analysis of a 3D parent answers in the plane of the op's face (R), so
  the line is taken back through each flap face's in-plane isometry.
- Carried faces need no witness: the engine carries them, and the per-step
  test checks their poses.

**Two readers, one implementation (R2, R3).** All the checks are written once,
over a `RepeatState`: per face its ring, pose, plane and in-plane isometry;
plus sides, crease values and root. Which reader fills it is decided per
range, from the summaries:

- **All flat** (the start, every state in the range, and the parent): today's
  flat scene, through `modelMap`.
  - Numbers that Repeat writes into a file come out of that map, such as a
    mirrored axiom root (`repeatOperation.ts:302`).
  - The engine's exact isometries differ from it in the last bit under a
    rotated view. On his box after its Rotate step, 4 of 8 faces were
    bit-equal and the worst entry was off by 4.4e-16 (R).
  - So moving flat ranges to the query would change new files' bytes, and
    lose the row-for-row proof.
- **Touching 3D:** every state, its flat ones included, through `poses`.
  - Sides come from the engine, with no TS re-derivation from subfaces.
- The 2D helpers that Diagram and Pleat import stay as they are:
  - `diagram/fold/foldStepMerge.ts:25-26`;
  - `foldRepeatCallout.ts:9`, `foldRunCapture.ts:28`, `foldStepMarkPlan.ts:50`;
  - `fold/tools/pleat/pleatEngine.ts:39-44`.
- One reader for everything is Later. It waits on a shadow run showing that no
  status, code or `matched` changes.

**Pose helpers in today's operation order** (`fold/repeat/repeatPose.ts`).
The z term goes last, and a z term that is zero is not added at all (`plus`,
`repeatPose.ts:58`). The inverse is the transpose, with today's grouping.
Distances use a nested `Math.hypot`.

- **Why the zero term is skipped.** "Last" is not enough under `Object.is`.
  `−0 + 0` is `+0`, so adding a zero z term would turn a flat pose's `−0`,
  which quarter turns make, into `+0`. The investigation's "300,000
  isometries, 4.2M numbers, 0 different" was counted with `===`, which does
  not see a zero's sign. The guard is load-bearing, not redundant.
- **Written so, they reproduce the 2D helpers bit for bit, zero signs
  included** (V, `fold/repeat/repeatPose.test.ts:101`). The test compares
  14.2M numbers with `Object.is` over 600,000 seeded random isometries, among
  them exact quarter turns and ±0 translations, and finds 0 different. It
  fails when the zero guard is removed, and when a distance is one
  three-argument `Math.hypot`.
- The trap: `Math.hypot(a, b, 0)` differs from `Math.hypot(a, b)` in the last
  bit about 3.6% of the time (R).

### 3. Mirrored ops (R6–R10, R12, R13)

| Field | Today | On every range from now (flat rows unchanged, R) |
|---|---|---|
| `on` | copied verbatim (`repeatOperation.ts:135-139`); the letter is then flipped by `flipsView` (`:51-53, 295`), right only by coincidence | `s(on)` when one target face holds it; else the middle of the largest part of the mirrored reference face over one target face (the `mirroredWitness` rule, `repeatGeometry.ts:192-210`) |
| letter of an op with `on` | flipped as seen | kept: it is on the paper (D4). Only the predicted way is folded, never `otherDirection` (R6) |
| op without `on`, onto a 3D parent | — | gains `on` (its first flap's mirrored witness) and the letter on that face's front, or the engine refuses it as `placed_parent` (R7, R) |
| op without `on`, onto a flat parent | `flipsView` | unchanged on all-flat ranges; on ranges touching 3D, "turned" is cf's handedness against the views |
| `angle` | spread | kept (the turn, D3). For a fold along a crease that lies on the axis, the end angle is the crease's angle in the parent plus the source's turn. Kept as stored, it would be a zero turn (R9, R) |
| `up` | spread | kept. When the source had none and the mirror answers `needs_up`, retry once with the side of the face at `on` that the parent's default view sees once the fold lands (R8) |
| `moving`, seed, line points, `landing`, `extent`, completion | mapped | mapped, as today. A seed on a fold along a crease (D19) names the layers that turn |
| `choices.root` | `transformLine(cf, root)` | through the source plane's frame and the target plane's frame. When both are the table, today's path (bit for bit) |
| `turn`, `rotate` | view-relative cf | read through the whole model's frame, never one face's: the range's mirror carried by the re-bases where paper confirms it, else the one frame every face reads. Only when that keeps the view axis; otherwise `repeat_view_axis`, in today's words (`repeatWords.ts:213-217`) (R13) |
| compound op, Unfold/Refold, chosen-layers precrease onto a 3D parent | — | refused before folding: the engine's `placed_parent`, with Repeat's new reason (R12) |

**A step that is its own mirror (R10).** Examples: the box's wall across the
diagonal through it (T3), and T1's raise across y = ½, an axis that crosses
its line at a right angle (T3b).

- **What happened before.** The mirrored op equals its source op. Along a
  crease the engine refuses it as `invalid_turn`, a zero turn (R: run on his
  box), and Wave 2 left out a fold along a crease answered so. Along a free
  line the angle is a turn, so the engine folds it again: T1's raise across
  y = ½ was offered, and its preview folded the wing on to 180°.
- **The rule (fixes after Wave 2, corrected after their review).** A step
  whose mirrored op is the op itself is left out, read from the geometry
  before folding, whatever the engine would answer for folding it again
  (`repeatPreparation.ts`, `ownMirror`). Both ops are read in the state the
  source step was folded from, never in the state the Repeat folds: a later
  step can turn the paper at the mirrored `on` over, and the two `on` faces
  then read alike there while the step and its mirror turn the paper
  opposite ways (T3c).
  - the same line: the source's line on the sheet is its own mirror — a free
    line's two points, the crease it names, or the line an axiom gave on the
    face it is read on;
  - the same moving paper, turned the same way: each piece the source's
    analysis moves has its mirror covered, to the area, by pieces of its
    plane whose fronts look the way its own does, to Repeat's tolerance on
    the sheet, as the line is read (a sliver along a piece's rim no wider
    than 1e-6 is no paper missing). Across a mirror that turns the paper
    over — a book's two layers across its spine, behind — a piece's mirror
    faces the other way, so a step that moves both layers is never its own
    mirror (T3c);
  - the same letter, read as the way it turns the paper: on the faces both
    ops name (`on`), in one plane, or as the viewer saw it where the source
    names none, so a mirror that gained a face (R7) is compared, not
    refused; and the same angle, `up`, landing and choices, to within
    Repeat's tolerance.
  - **Only while the paper holds it** (`stillHeld`): along each crease the
    step changed, the state the mirror would fold holds the angles the
    range's last state holds. A Repeat is added after the step on screen,
    which can be later than the range: a raise laid flat again in between
    is folded again (T3d). Left out, the model landed flat where the
    mirrored steps folded by hand stand the wing up.
  - It is left out of the entries, and `returnTo` indices count the entries
    kept. A range with nothing else in it is `repeat_nothing`.
- **Known gap (Later).** A step undone by a later step of its own range is
  still read as held, and left out, so the mirrored steps after it meet
  paper the source's did not. The harness meets it once, on a flat range of
  the external corpus read through the poses (the shadow), as a refusal.
- **On ranges touching 3D.** All-flat ranges keep the zero-turn rule, so
  flat rows stay identical; the harness's shadow count shows where the
  geometric rule would answer a flat range otherwise (One reader, Later).
- **Precreases stay as they are.** A precrease along the axis already lands
  as a no-op entry today, and that is unchanged.

### 4. Preparation, replay, files

**Axes.** For a 3D start state, `repeatAxes` (`workers/foldSequenceWorker.ts:258-264`)
reads the state through `poses` and tests it in 3D. Flat start states are read
as today.

- In the everyday case the start state is flat, because the raise is the
  range's first step (I).

**Preparation.**

- `flatScene` (`repeatPreparation.ts:86-90`) becomes the range's reader,
  cached per state for one preparation.
- Today `before`, `after` and the target are asked again on every step
  (`:128-130`).

**Budget.** The 5 s budget stays (`repeatPreparation.ts:71`).

- A 3D variant costs about 1.3 ms at his box's size and 27–70 ms at 128–256
  faces (R).
- Folding only the predicted way for ops with `on` halves that cost.
- Past the budget, today's "too long" refusal answers.

**Execution.**

- The two `repeat_placed` refusals go (`repeatExecution.ts:60-62, 84-87`).
- The answer reports the entries' re-bases composed. Today it reports none
  (`:93-99`). Composition uses `foldFrameMotionBetween` over the entries as a
  small step tree.
- A Repeat reaches the session through `step` (`fold/engine/foldEngineCalls.ts:181-185, 204-207`),
  and the session keeps the answer's re-base. So the camera follows a Repeat
  as it follows a step (I, by that path).

**Replays and files.**

- Replays of stored steps cannot change.
- There is no format change. Entries are whole ops, and the reader already
  takes `angle`, `on` and `up` (`foldSequenceFile.ts:454-475`).

**Older builds (R15).**

- **Desktop v0.11.0** (`bb6cf851f`, 2026-11-29) does not contain #724 (V,
  `git merge-base`). It locks such a step, because of the unknown entry keys.
- **The web build deployed from main since #724** (I) reads the step and
  refuses it at replay in D6's words (`fold/tools/refusalNotice.ts:161-170`).
  That refusal is true.
- **No file marker (my call).** A key like cp-jump's `spatial` would be
  permanent. Its truth would depend on other steps, so it goes stale after an
  upstream edit. And it would serve one transient build.

### 5. Gates, range, window, words (R1)

**Gates.**

- **Rail, keys and put-down:** add `'repeat'` to `FOLD_PLACED_TOOLS`
  (`fold/tools/foldToolCatalog.ts:319-326`).
- **Fold menu:** `fold/foldActions.ts:285` becomes `addBlock`. Delete
  `FoldActionContext.placed` and its producer (`fold/sequence/foldCommands.ts:100, 107`),
  then `foldPathPlaced` (`fold/canvas/placed/foldNodePlaced.ts:61`) once
  nothing reads it.

**Range.** Delete the 3D branches: `repeatRange.ts:86-96, 126-142, 149-161, 169-182`.

- Every landed step can start a range.
- A range's ends run up to the step on screen.
- A 3D step on screen has its range, defaulting to the one a Repeat on screen
  repeated.
- Refusals stay per axis: an axis whose repeat is refused is offered disabled,
  with the reason.

**Window.** The `'placed'` phase, notes and disabled options go:

- `fold/repeat/repeatToolWindow.ts:209-213, 325-357`;
- `fold/repeat/useFoldRepeatTool.ts:560`.

**Words (8 locales).**

- **Removed** (English in `apps/web/public/locales/en/panels.json:2045-2048`):
  - `panels:fold.repeat.placed`;
  - `placedNone`;
  - `placedStep`;
  - `placedParent`.
- **Added**, one key: Repeat's reason for `placed_parent`, said by its code
  whether or not the stop carries the engine's refusal (`repeatFailure`).
  "The mirrored operation needs flat paper, and the paper it would fold
  stands up out of flat."
- Without it, Repeat shows the tool's headline "Needs flat paper.", with
  advice that does not fit.
- **Added after Wave 2** (My call), three keys: Repeat's own sentence for
  three refusals, met on 3D paper above all, whose tool headline speaks of a
  pick or of what the tool marks on screen, which Repeat's window neither
  asks for nor marks (`mirrorReason`). Each is said by its code wherever it
  arises, flat paper included. Of the fixtures' and the external corpus's
  114,979 flat Repeats none meets them; read through the poses (the
  shadow), 34 meet `crease_not_hinge`:
  - `not_in_plane` ("Pick again"): "A point the mirrored fold is located
    from is not on the paper being folded." The diagonals across T1's raised
    wing, and precreases across standing walls, meet it;
  - `fold_paper_held` ("This part is still joined", along "the marked
    crease"): "Paper the mirrored fold would move is still joined to paper
    that stays, along a crease off the mirrored line.";
  - `crease_not_hinge` ("Not this flap’s crease"): "The crease the mirrored
    fold turns about does not join the paper it would move to paper that
    stays."
- **Checked and kept** (the other codes a mirror can meet on 3D):
  - Repeat's sentences already: `nothing_stays`, `free_line_too_short`,
    `segment_not_on_a_face`, `point_off_paper`, `segment_too_short` and
    `crease_not_found`, `no_root`, `no_side`, `mover_stays`, the picks'
    (`witness_not_in_face`, `seed_not_on_moving_side`, `no_moving_side`,
    `empty_seed`), `closure_adds_flaps`, `budget_exceeded`; `placed_parent`
    by its code;
  - the tool's headline, a reason as it stands: `invalid_turn` ("Nothing to
    fold", the mirrored wall already standing), `folds_past_flat`,
    `fold_sweeps_through_paper`, `standing_paper_pierces` and
    `edge_on_contact` ("Paper is in the way"), the tuck's two ("A tuck folds
    flat"), paper through paper, creases that cannot meet, too close to
    flat, `needs_up` after R8's retry, `up_not_in_face`, the engine's
    defects, and a partial precrease's extent refusals.

### 6. The 3D pane (R14)

**What lifting the gates alone would leave (V):**

- No axes on either pane. `repeatOverlay` needs a flat index
  (`fold/repeat/repeatCanvas.ts:199`), and a 3D state's `view.index` is null.
- No hover (`useFoldRepeatTool.ts:650-651`).
- Picks on a 3D preview would read the planes of the step on screen, not of
  the preview shown (`fold/canvas/placed/useFoldPlacedPicking.ts:83` against `:89-90`).

**The design:**

- **Axes on the paper.** Axes are drawn face by face through the existing
  `FoldPlacedMap` (`fold/canvas/placed/foldPlacedMap.ts:90-112`: `paperAt`,
  `facesAt`, `faceRing`, `sheetOn`, `visibleOn`):
  - only the stretches the eye sees, because in 3D a hidden stretch would land
    on unrelated paper in front of it;
  - flat's pens and strengths (`repeatCanvas.ts:77-84`);
  - hidden while the model turns.
- **Hover** is measured in pane units, because perspective scales sheet
  distances.
- **Locate line on the 3D pane** works through sheet points, as for every
  other tool (D19):
  - axioms are asked with the first pick's `on`;
  - the landmarks come from the preview shown.
- **The crease-pattern pane** draws the added creases as the instruction when
  a Repeat lands 3D. That is Repeat only.
- **A flat landing from a 3D parent** is lettered by the parent's sides.

**Where the code goes:**

- a pure `fold/repeat/repeatCanvasPlaced.ts`, unit-tested over a stub map;
- a visible-stretch helper extracted from `seenStretches`
  (`fold/canvas/placed/foldPlacedPicking.ts:106`), not copied;
- `components/fold/canvas/FoldCanvas.tsx` only passes the map along.

No new rows, CSS, keys, state or listeners.

### 7. Diagram (R16)

D10 makes the final merge the release, because main deploys the web app. So
these ship before it:

- **A Repeat folded from a 3D state** pulls as a `folded-3d` picture with its
  words (works by reading, R). A test pins it.
- **A Repeat from a flat state that lands 3D** gets its callout on the flat
  "before" picture.
  - Today the callout needs both sides flat (`diagram/fold/foldStepCapture.ts:210`).
  - The targets come from the changed creases
    (`repeatVerification.ts:479-486`), which a 3D scene carries, not from
    `made_at`. Raising along a precrease makes no new crease.
- **Precreases on a 3D model plus their Repeat** are sent as separate steps,
  each pictured in 3D, never left out.
  - Today the run is told from the document alone
    (`diagram/fold/foldPrecreaseMerge.ts:52-67`), then refused at capture and
    dropped from the pull.
  - `foldPathGroups` (`diagram/fold/foldStepMergeSession.ts:94-105`) keeps a
    run only when every state of it is flat.
- **A callout on the 3D picture itself:** open, R17.

### 8. Analytics (R19)

- **One enum, `repeat_paper: 'flat' | '3d'`**, on `fold step added` for a
  repeat (`analytics/trackFold.ts:56-66, 97-106`, fired at
  `useFoldRepeatTool.ts:523-533`), and on Repeat's `fold refused`.
- **When it reads `3d`:** when the repeat folds from, passes through or lands
  any 3D state.
- **`side`** is unchanged. A tilted mirror reports `same`, as worded.
- The `docs/analytics.md` row is updated.

## Decisions

Status is the owner's words, "my call" (pending his answer), or "open" (asked).

| # | Question | Status | Recommendation |
|---|---|---|---|
| R0 | Repeat on 3D states | **Owner's words:** D6, "Repeat later" (2026-11-27); "plan out making repeat work with 3d folded figures" (2026-12-01) | This plan |
| R1 | Which ranges are offered | My call | Any landed range. 3D steps may start, end and lie inside it. Refusals stay per axis, as on flat (§5) |
| R2 | How Repeat reads a state | My call | A new read-only `poses(state)` query. All-flat ranges keep today's flat scene, bit for bit. Ranges touching 3D read every state through `poses` (§1, §2). This settles the investigations' disagreement: one asked for one data path, the other for flat bytes unchanged |
| R3 | One implementation, or a 3D copy | My call | One, over 3D poses. Wave 1 is a pure refactor, proven row for row. A copy would put ~700 lines of subtle geometry in two places |
| R4 | The layer-order test | My call | Sides on ranges touching 3D; today's formula on flat ranges; a shadow count in the harness |
| R5 | "Behind" in 3D, and tilted mirrors | My call | "Behind" means the mirror turns the start's table over. A tilted mirror is stored and worded as "on the other side". No new words |
| R6 | Mirroring `on` and the letter | My call | `on` is face-aware, the paper's letter is kept, and only the predicted way is folded. This applies on every range |
| R7 | A flat op mirrored onto a 3D parent | My call | It gains `on` and the letter on that face's front |
| R8 | `up` when the source has none | My call | Keep the source's. On `needs_up`, retry once with the side the parent's default view sees (D5's rule, with the card's camera) |
| R9 | A fold along a crease on the axis | My call | The end angle moves on by the source's turn |
| R10 | A step that is its own mirror (the same line, moving paper, letter and angle) | My call | Left out, read from the geometry before folding, whatever the engine would answer: the step and its mirror both read in the state the step was folded from, its paper piece by piece, and only while the paper the Repeat folds still holds what the step did; all-flat ranges keep the zero-turn rule. Why: T1's raise along a free line is its own mirror across y = ½, and folded again it turns the wing on to 180°, where a fold along a crease is refused as a zero turn. A range with nothing else in it is `repeat_nothing`, in today's words |
| R11 | Re-bases (D5) | My call | Undone per step from the engine's reports. A Repeat's answer reports them composed, for the camera |
| R12 | Ops still refused onto a 3D parent | My call | Compound folds, Unfold/Refold and chosen-layers precreases are refused before folding, in Repeat's words. They come later, with those tools on 3D |
| R13 | Turn over and Rotate in a range touching 3D | My call | Only when the mirror keeps the view axis; otherwise `repeat_view_axis` |
| R14 | The 3D pane | My call | Axes face by face where seen, hover in pane units, Locate line on the 3D pane, and the crease-pattern pane's instruction (§6) |
| R15 | A 3D Repeat in older builds | My call | No file marker (§4). The investigations disagreed; the marker would be permanent, and its truth would depend on other steps |
| R16 | Diagram before the release | My call | §7's three items |
| R17 | A Repeat callout on 3D Diagram pictures before the release (D10)? | **Open: asked** | Not before the release. 3D pictures carry no marks for any fold yet (`fold-3d-folds.md:1490-1491`), the words say "Repeat … on the other side", and the callout should come with 3D fold lines and arrows (that plan's Later) |
| R18 | Repeating a range that holds a Repeat ("both walls across a diagonal") | **Open: asked** | Later. His box base already works as one fold and three Repeats of it. The limit is flat too, and "Show as individual steps" works around it |
| R19 | Analytics | My call | `repeat_paper` (§8) |

## Cases

All are synthetic, on the unit square (y up). Expected results are what the
implementation must produce. **(R)** marks cases whose folds, and whose
prototype check, were run by the geometry investigation.

Notation:

- `raise(c, p, θ)` is a valley along the free line x = c, with
  `moving = on = p`, seed all, angle θ.
- `wall(at, p)` is a valley along the crease at `at`, with `moving = on = p`,
  seed flaps `[p]`, angle 90 (D19).

| # | Case | Steps, axis | Expected |
|---|---|---|---|
| T1 | Raise the other wing (R) | `raise(¾, (0.9,½), 90)`; x = ½ | Ready, one entry: line x = ¼, `moving (0.1,½)`, `on` mirrored, letter kept, `matched [0]`. Its fs1 equals the same op folded by hand, and the end is symmetric, `same`. The wing at 80°, as a mountain, or at 180° → `repeat_material` |
| T2 | Box walls: one wall, three Repeats (R) | Blintz (one valley, three Repeats), then `wall((¾,¾),(0.9,0.9))`. Repeat the wall across x + y = 1, then with the default range across x = ½ and across y = ½ | Each is ready. Four walls standing, symmetric across both center lines and both diagonals |
| T3 | Its own mirror | T2's first wall; y = x | Offered disabled as `repeat_nothing`, before folding; no `invalid_turn` |
| T3b | Its own mirror along a free line | T1's raise; y = ½. Then T1's raise and a corner after it, line (0,0.2)–(0.2,0), `on = moving = (0.05,0.05)`; y = ½ | The raise alone: offered disabled as `repeat_nothing`, before folding. With the corner: ready with one entry, the corner's mirror (`on` at (0.05,0.95)), the raise left out, `matched [0, 0]`; it lands, and the end is symmetric, `same` |
| T3c | Never its own mirror behind | Book along x = ½ (offered `behind`); the strip above y = ¾, both layers, raised to 90° (`R`: line (0.1,¾)–(0.4,¾), seed all, `on = moving = (0.05,0.95)`); the top layer's corner turned over (`G`: mountain, line (0.85,1)–(1,0.85), flaps at (0.95,0.95), 180°, `on = moving` there); x = ½ | `[R, G]`: `repeat_material` at its first operation, as Wave 2 answered, though `G` turns the paper at `R`'s mirrored `on` over so the two `on` faces read alike where the Repeat folds. `[G, R]`: `repeat_material` at its second: in `R`'s own `before` the `on` faces read alike, but the strip's two layers face opposite ways |
| T3d | Its own mirror, no longer held | T1's raise, then T3b's corner, then the crease at (¾,½) to 0, laying the wing flat; the raise and the corner across y = ½, the Repeat added after the third step | Ready with two entries, the raise folded again and the corner's mirror; it lands what the two mirrored steps folded by hand land, the wing standing |
| T4 | A fold on a standing wall, onto the opposite wall (3D start, R) | T2's two walls on x + y = 1; the first wall's tip folded flat on it, line (0.85,1)–(1,0.85), `on = moving = (0.97,0.97)`; x + y = 1 | Ready; the opposite tip folds on its wall; symmetric. The tip folded the other way → `repeat_order` |
| T5 | Through 3D and back flat (R) | `raise(¾,(0.9,½),90)`, then the crease at (¾,½) to 180; x = ½ | Ready, two entries; the end fs1 equals two direct valleys at x = ¾ and x = ¼ |
| T6 | Back flat through a re-base (R) | `raise(¾,(0.9,½),90)`, then the rest folded up flat against it (crease (¾,½), 180, `on = moving = (0.3,½)`, `up: front`); x = ½ | Ready; `up` kept. Step 2 passes only with re-bases undone plus the held gauge. With `front`, the end fs1 equals the cupboard folded directly; `back` passes in the other frame. The Repeat's answer carries the composed re-base |
| T7 | The 45° L, a tilted mirror (R) | `raise(½,(¾,½),90)`; then a corner, line (0,0.2)–(0.2,0), `on = moving = (0.05,0.05)`; x = ½ | Axis offered, stored with no `side`, worded "on the other side". The other corner folds on the standing half; symmetric. The other letter → `repeat_order`; a Turn over in the range → `repeat_view_axis` |
| T8 | Behind in 3D (R) | Book along x = ½; the top layer's corner raised as a mountain to 90°, line (0.8,0)–(1,0.2), `on (0.95,0.05)`; x = ½ | `side: 'behind'`. The bottom layer's corner folds down, its letter kept on its paper; symmetric behind |
| T9 | Carried paper (R) | Corner (0.9,1)–(1,0.9) raised to 90°, `on (0.97,0.97)`, then `raise(¾,(0.8,½),90)` carrying it; x = ½ | Ready, two entries. Step 2's changed faces include the carried corner; symmetric |
| T10 | Folds along the axis (R) | `raise(½,(¾,½),60)`; x = ½ | The other half turns 60°: the crease goes 60° → 120°, symmetric. At 90°: `needs_up`, retried, lands flat and re-based. As a fold along a crease, the end angle is 120° (60° → `invalid_turn`) |
| T11 | Stopped at contact (D2, R) | Symmetric walls and edges; the right wall folded on until it stops (161.565051°); x = ½ | The left wall stops at the same angle and passes; symmetric. No stop fix is offered |
| T12 | A flat op onto a 3D parent (I) | A corner valley at the top right (no `on`), then `raise(½,(0.25,½),90)` (the left half); Repeat the corner across y = ½ | The mirrored op gains `on` and its paper letter, and lands on the 3D parent |
| T13 | Replay and staleness (I) | Save T2; change the first wall's angle upstream | Before the edit, replays land every `expect`. After it, `repeat_parent_changed` or `repeat_step_changed`; Update from source steps rebuilds from the 3D parent |
| T14 | T1 on a sheet held by another face (I) | The cupboard (valleys at x = ¼ and ¾ folded flat), imported into an empty sequence with a spot on the left half held: the left flap holds still and the paper shows its other side. Then `wall((¾,½),(0.9,½))`; x = ½. (On uncreased paper a held spot holds the one face there is, so the sheet needs creases for the held face to differ.) | Ready with the same entry as the same range on the cupboard held at its middle, `matched [0]`; its fs1 equals the op folded by hand, and the end is symmetric, `same` |
| X1 | A compound fold onto a 3D parent (R) | An inside reverse, then `raise(¾,…,90)`; x = ½ | Blocked at step 0 with `placed_parent` (inside-reverse) and Repeat's new reason, before folding |
| X2 | The mirror sweeps through paper (R) | `raise(0.6,(0.9,½),135)`; x = ½ | `fold_sweeps_through_paper`; no stop fix |
| X3 | Letters that would flip (R) | Right flap raised up, left flap folded down | The axis is not offered |
| X4 | Past flat on the axis (R) | `raise(½,(¾,½),135)`; x = ½ | `fold_sweeps_through_paper` at a 45° turn |
| X5 | Unfold onto a 3D parent | An Unfold in the range, repeated onto a 3D parent | `placed_parent`, before folding |
| X6 | A Repeat inside the range | — | `repeat_unsupported`, unchanged |
| G1 | Diagram: a 3D-parent Repeat (T2's second Repeat) | Pulled | `folded-3d`, its words, no marks |
| G2 | Diagram: a flat-parent Repeat landing 3D. Not T1, whose Repeat folds from the raised wing, a 3D parent, as G1's does: precreases at x = ¾ and x = ¼, `wall((¾,½),(0.9,½))`, that wing laid flat; the wall Repeated across x = ½ | Pulled | Its callout on the flat "before" picture |
| G3 | Diagram: precreases on a 3D model plus their Repeat | Sent | Separate steps, none left out |
| P1–P3 | Pane, over a stub map | — | P1: an axis across two faces, one hidden, draws one stroke. P2: hover distance in pane units under perspective. P3: a drawn line that is no axis is shown refused, face by face |

Flat suites stay as they are: `repeat.wasm.test.ts`,
`repeatBehind.wasm.test.ts`, `repeatHeldGauge.wasm.test.ts`,
`repeatAfterRepeat.wasm.test.ts`, `repeatMirror.wasm.test.ts` and
`useFoldRepeatTool.wasm.test.tsx`.

## Validation

1. **Flat before and after.** The harness runs by hand, never in CI, and keeps
   no goldens.
   - **The script.** The geometry investigation's prototype is rewritten as
     `scripts/repeat-before-after.mjs` plus a compare script.
     - Each run bundles one checkout's TS with esbuild and loads that
       checkout's fold wasm, built and copied aside.
     - It prepares every range and axis of every Fold sequence, with no
       budget, over `tests/fixtures/**` and the external corpus. It walks
       every root-to-leaf path of a sequence's steps and prepares each range
       once, so branches are covered: `fold-examples/raise-flap-3d.osf`, the
       one 3D fixture, has its steps 3 and 4 on branches. Rows name steps by
       their ids.
     - It writes one JSON line per preparation: status, code, step, refusal,
       every entry's op, choices and `expect`, and `matched`.
     - It also writes `stepRelation` for each step and the step it folds
       from, which is the Diagram's merge question.
   - **Prototype timings (R).** The fixtures gave 1,896 rows in 5.6 s, the same
     across runs. The external corpus takes about 5–7 minutes per checkout.
   - **Wave 1:** every row identical, 3D rows included, since 3D is still
     refused.
   - **Wave 2:** every flat row identical. 3D rows are listed by status, and
     every ready 3D recipe, replayed as one step, lands its last `expect`.
     The shadow count of sides against the flat formula is reported.
2. **Replay before and after.** Over the external corpus,
   `tests/fixtures/fold-regressions`, and the owner's two 3D files read in
   place (never copied), every step's fs1 is unchanged.
3. **Tests.**
   - Rust tests for `poses`: flat poses bit-equal to `embed`; sides equal
     `from_above`; the 3D root and table plane exact; units.
   - The pose helpers against the 2D ones, `Object.is` on every number.
   - wasm tests for T1–T14, X1–X6 and G1–G3.
   - Unit tests for P1–P3 and for the range, window, rail, menu, words and
     analytics.
4. **Checks.**
   - `cargo fmt`, `clippy` and `test` for the changed crates.
   - Lint, typecheck and vitest, in Node 22 from the web workspace.
   - `i18n:check`.
   - `build:wasm` before any browser check.
5. **Browser.** Use `scripts/dev-server.sh` on its own port, not :5236, with
   one screenshot each:
   - T1: axes on both panes over the 3D preview, hover, pick, commit;
   - T2's three Repeats, with the diagonal through the first wall disabled
     and its reason;
   - a line drawn on the 3D pane;
   - T6 with no camera jump;
   - a Diagram pull of T1 and T2.
6. **Timing.**
   - The opt-in probe (`fold/engine/foldSearchTiming.wasm.test.ts:157-185`,
     `describe.skipIf(!ON)`), before and after.
   - The deep-stack synthetic at 128 and 256 faces, for 3D ranges: each
     prepares in 5 s or answers `repeat_limit`.

## Affected Areas

**Engine.**

- `crates/oristudio-fold/src/spatial/poses.rs` (new), `spatial/mod.rs`, and
  `pose.rs` (`Serialize`).
- `crates/oristudio-fold-wasm/src/lib.rs` and `bridge.rs`: `poses`.

**Wire.**

- `apps/web/src/fold/engine/foldEngineSpatialWire.ts` (`FoldStatePoses`).
- `foldEngineCalls.ts` (`poses`).

**Repeat** (`apps/web/src/fold/repeat/`).

- Changed:
  - `repeatGeometry.ts`, `repeatVerification.ts`, `repeatOperation.ts`;
  - `repeatPreparation.ts`, `repeatExecution.ts`;
  - `repeatRange.ts`, `repeatToolWindow.ts`, `repeatWords.ts`;
  - `useFoldRepeatTool.ts`, `repeatCanvas.ts`, `useFoldRepeatCreases.ts`.
- New:
  - `repeatState.ts`, for `RepeatState` and its two readers;
  - `repeatPose.ts`, for the pose helpers;
  - `repeatCanvasPlaced.ts`;
  - `repeat3d.wasm.test.ts`.

**Worker and gates.**

- `apps/web/src/workers/foldSequenceWorker.ts`.
- `fold/tools/foldToolCatalog.ts`, `fold/foldActions.ts`,
  `fold/sequence/foldCommands.ts`, `fold/canvas/placed/foldNodePlaced.ts`.
- `fold/canvas/foldToolGate.ts` (docs only) and `fold/tools/refusalNotice.ts`.

**Pane.**

- `fold/canvas/placed/foldPlacedPicking.ts`, `useFoldPlacedPicking.ts`,
  `useFoldPlacedTools.ts`.
- `fold/canvas/useFoldToolPreview.ts`, `useFoldCanvasVerbs.ts`.
- `components/fold/canvas/FoldCanvas.tsx`.

**Diagram.**

- `diagram/fold/foldStepCapture.ts`, `foldRepeatCallout.ts`,
  `foldStepMergeSession.ts`.

**Analytics.**

- `analytics/trackFold.ts`, `events.ts` and their test.
- `docs/analytics.md`.

**Elsewhere.**

- `apps/web/public/locales/*/panels.json`: four keys out, one in.
- `scripts/repeat-before-after.mjs` and its compare script, both new.
- `implementation-plans/fold-3d-folds.md`: its Later item points here.

## Waves

- **The branch.** One feature branch, `claude/fold-3d-repeat`, cut from
  `main`, with this plan as its first commit.
- **The process** follows the owner's standing words in
  `fold-3d-folds.md:1625-1653`:
  - agents push branches and open no PRs;
  - each branch gets one review and one fix;
  - each wave becomes one integration PR into the feature branch, merged on
    local green;
  - one final PR into `main`, which he QAs.

**Wave 1: one geometry, nothing new on screen.**

- `claude/fold-3d-repeat-poses`: the query in Rust, wasm, bridge and TS, with
  its Rust tests.
- `claude/fold-3d-repeat-state`:
  - the pose helpers and their differential test;
  - `RepeatState` and the flat reader;
  - Repeat's functions over them, with 3D still refused;
  - the harness script.
- The integration PR proves:
  - the harness, main against branch, identical on every row;
  - the existing Repeat suites untouched;
  - cargo and web checks green.

**Wave 2: Repeat on 3D.**

- `claude/fold-3d-repeat-mirror`:
  - the reader choice and the 3D reader;
  - the symmetry test, sides, units, re-bases and the held gauge;
  - `flapMaterial` and the mirrored ops (R6–R10, R12, R13);
  - the worker, preparation and execution gates, and the composed re-base;
  - T1–T14 and X1–X6.
- `claude/fold-3d-repeat-gates`: the rail, menu, range, window and words,
  with their tests. The codes it words are fixed in this plan, so it runs in
  parallel.
- The integration PR proves:
  - the harness: flat rows identical, ready 3D recipes replay;
  - replays unchanged;
  - T1 and T2 in the browser, through the window's axis list.

**Wave 3: the 3D pane and the Diagram.**

- `claude/fold-3d-repeat-pane`: R14 and P1–P3.
- `claude/fold-3d-repeat-diagram`: R16, G1–G3, and the analytics with its
  docs.
- The integration PR proves:
  - the tests;
  - the browser screenshots;
  - `i18n:check`.

**Then:**

- merge `main` in;
- run the harness and the replay check on the final tree;
- open the final PR for his QA.

**Size, rough.**

- The query: 1–2 agent-days.
- The wave 1 refactor and the harness: about 3.
- 3D behaviour and its tests: about 5.
- Gates and words: about 2.
- The pane: 3–4.
- Diagram and analytics: about 1.5.
- About 16–18 agent-days in all; roughly two weeks through the three waves.

**Risks.**

- **A flat regression in the refactor.** Guarded by the row-for-row harness
  and the operation-order rules.
- **Re-base bookkeeping.** A slip shows as a camera jump or a false refusal.
  Guarded by T6, T10 and the root cross-check.
- **Edit's rounding in 3D poses.** It is at most 1e-15, against Repeat's 1e-6
  tolerance (R).
- **Deep stacks can reach the 5 s budget.** The existing "too long" refusal
  answers.
- **The web build live since #724** shows a 3D Repeat as refused, not locked
  (R15).

## Checklist

- [ ] R17 and R18 answered by the owner
- [x] Feature branch `claude/fold-3d-repeat` cut from `main`, this plan its first commit

### Wave 1
- [x] `poses(state)`: Rust module, `Serialize` for `Pose`, wasm and bridge, `FoldStatePoses`, `FoldEngineCalls.poses`
- [x] Rust tests: flat poses bit-equal to `embed`; sides equal `from_above`; 3D root and table plane exact; units
- [x] Pose helpers in today's operation order; differential test, `Object.is` on every number
- [x] `RepeatState`, the flat reader, and Repeat's functions over it; the 2D helpers that Diagram and Pleat import kept
- [x] `scripts/repeat-before-after.mjs` with the `stepRelation` column, and the compare script
- [x] Harness, main against branch: every row identical (fixtures and the external corpus)
  - Integration (`claude/fold-3d-repeat-w1`, both branches merged) against `b5708a1cd`, main at the cut, each side with its own TypeScript and Fold wasm: 118,197 rows (114,995 Repeats, 3,202 relations), every one identical; the 16 that touch 3D are `repeat_placed` on both sides. The existing Repeat suites are unchanged, and the cargo and web checks pass on the merged tree.

### Wave 2
- [x] main merged in before Wave 2 (#671, #723 Hold still); harness against main d4c8970df: every row identical (118,197 rows: 114,995 Repeats, 3,202 relations)
- [x] Reader chosen per range from the summaries; states cached per handle within a preparation
- [x] 3D symmetry test and its classification (R5's same, behind and tilted, in place of `mirrorSide`'s `repeat_placed` fence on a frame off the table); the worker offers axes on 3D states
- [x] Sides on ranges touching 3D (in place of `seenOrder`'s fence); the shadow count on flat ranges
  - A side reads reversed where the paper under the mirror lies the other way up from where the frame that placed the moved paper takes it, each part of a moved face read in its own frame (`orderKept`, `verifyMirrored`): a kite flap repeated over the other one, folded first.
  - The shadow count, every flat range of the fixtures and the external corpus prepared again through the poses (the harness's `extra.shadow`): of 114,979, 105,389 answer the same, 5,089 give the same answer with another recipe (another witness point inside the same flap), 4,501 another answer. Of those, 86 are ready on both with another `matched` (the poses' letter rule predicts the other way first; the three looked at hold the same recipe), 3 refused by today's formula are ready through the poses (one file: the paper the mirror folds faces the other way from the source's while the range reads as the same side, and both readers need the turned letter at its first step), and the rest are refusals at another check or step, `repeat_creases` against `repeat_order` most often. One reader for everything stays Later.
  - Since view operations on poses read the whole model's frame (below): 102,222 the same, 5,516 the same answer with another recipe, 7,241 another answer. The scene reader still reads a turn over or a rotation at the face it lists first, which is today's flat answer, so the two part wherever that face's paper moved; see the harness item.
- [x] Crease values with units; the on-axis rule with real angles
- [x] Re-bases undone: the source's from `RepeatSourceStep.rebase`, the mirror's from its answer, returns composed; root cross-check in tests (T6, T10)
- [x] 3D held gauge (tilt parity `n·(R n)`, in place of `heldGauge`'s fence on any face off the table)
  - The held face is the engine's root, wherever #723's Hold still put it (T14).
- [x] `flapMaterial` through in-plane isometries; carried faces
- [x] Mirrored ops: `on` face-aware; letter kept; only the predicted way for ops with `on`; gained `on` and letter; the on-axis end angle; the `up` retry; roots through plane frames; the view-axis rule; refusals before folding
  - The `up` retry is D5's rule read where the fold lands: folded with its front up, the side of the face at `on` that the parent's card camera sees there (`RepeatRequest.eye`, carried by the Repeat's re-bases) is sent, and the fold made again where that is the back. The engine reads `up` on that face after landing, so no hinge rule (`foldUpSide`) is needed. The tool sends the eye from the scene the canvas holds (`foldDefaultEye`); with none (a flat parent, or a checkout before it), the eye looks straight down the parent's view. T10's 90° Repeat sends `back`, which keeps the card camera above the table after the re-base; read before folding, from straight above, it sent `front` and the camera ended below it.
  - Turn over and Rotate on poses read no face alone: the range's mirror carried to the two states by the re-bases, where some face's paper confirms it; else the one frame every face reads (after a fold that lays the model flat off the table, the re-bases carry no paper's frame); else `repeat_view_axis`. Read at the face a reader lists first, the answer changed with the face order.
  - One reading of a side, `seenSide` (edge on reads the front), for a letter read as the viewer saw it and for `up`; one segment test, `segmentHolds`, for crease values and the crease a fold runs along.
  - Roots through plane frames have no 3D case of their own: no case folds an axiom on a 3D range.
  - The on-axis end angle names a reference face where its source named none: the face beside the crease that turns. Without it the engine took the op as bad input and the preparation threw; the harness's shadow run met it on 97 flat ranges of the external corpus.
- [x] Own-mirror steps left out; `repeat_nothing`
  - Compared to within the tolerance, a seed by its count of flaps: the mirror picks its own point inside each.
- [x] Execution: `repeat_placed` gone; the composed re-base reported
- [x] Rail, Fold menu, range and window gates lifted; `context.placed` and `foldPathPlaced` deleted once unused
- [x] Words: four keys removed, the `placed_parent` reason added, 8 locales, `i18n:check`
- [x] T1–T14 and X1–X6 (`fold/repeat/repeat3d.wasm.test.ts`)
  - The deep-stack synthetic (opt-in, `REPEAT_3D_TIMING=1`): a grid folded in half, its end raised, 128 faces ready in 77 ms and 256 faces in 126 ms.
- [x] Harness: flat rows identical, ready 3D recipes replay; replay check unchanged
  - The harness now also compares every step's replay (status, fingerprint, a broken step's code), so one run answers Validation 2 too, and checks the after run's own answers (`extra`, left out of the comparison).
  - Against main d4c8970df, the fixtures and the external corpus: 121,683 rows on main, 121,689 on the branch (base 11 min; after 19 min, with the shadow). Every flat Repeat (114,979), relation (3,202) and replay (3,486) row identical. The 22 Repeats touching 3D, all in `fold-examples/raise-flap-3d.osf` (16 were `repeat_placed`; the other 6 start on a 3D state, where main's worker offered no axis): 4 ready, 4 `nothing_stays`, 4 `not_in_plane`, 4 `free_line_too_short`, 2 `fold_sweeps_through_paper`, 2 `folds_past_flat`, 2 `invalid_turn`. The 4 ready ones, folded as one step, land their last `expect`. The external corpus holds no 3D state.
  - The owner's 3D files, read in place: four of five give 956 rows on main and 957 on the branch, every flat row and replay identical. 73 Repeats touch 3D (72 were `repeat_placed`; main offered no axis for the other): 1 ready, which lands as one step; 30 `not_in_plane` (precreases across standing walls), 21 `repeat_unsupported`, 7 `fold_paper_held`, 3 `repeat_view_axis`, 3 `repeat_material`, 3 `invalid_turn`, 2 `segment_not_on_a_face`, 2 `repeat_creases`, 1 `no_root`. On the fifth, over 512 faces, the axis query refuses as too long (`repeat_limit`) on both checkouts, so the file is one identical error row.
  - After the review fixes (the whole model's frame for view operations, `up` read where the fold lands), the branch's side again over the same inputs, against the same main rows. Every flat Repeat, relation and replay row still identical, in both runs. Of the 22 Repeats touching 3D in the fixtures, one changed: the on-axis Repeat of `raise-flap-3d.osf`'s 90° raise now sends `up: back`, so it ends on another state than it did with `front` (the model laid down the other way up), and folded as one step it lands its last `expect`; the other 21 are unchanged. Of the owner's 73, the 3 `repeat_view_axis` (a Rotate at the range's start, read at a raised face) now mirror the Rotate and stop at the next step's precrease (`not_in_plane`); the rest, and the large file's error row, are unchanged.
  - The shadow count moved (above): 3,620 flat ranges of the external corpus, none of the fixtures, answer otherwise through the poses. 34 are ready through both readers, with another recipe. 1,693 are refused (`repeat_view_axis`) at a view operation the first face read as keeping its axis, and 847 mirror one the first face refused. Probed: a turn over across a 60° axis of a hexagon, whose frame 30 of its 36 faces confirm, turns the line of sight 30° off (refused, where the first face read another frame); a turn over before the range ends rotated by 45° (refused); a range whose folds moved every face's mirror, which no face confirms and whose faces read two frames (refused). The other way: a squash and a Turn over about the vertical, across a vertical axis, mirrors as a Turn over about the vertical through the poses and about the horizontal through the scene, whose first face is paper the squash turned. The scene reader's view operations are left as they are: flat rows stay identical.
  - Integration (`claude/fold-3d-repeat-w2`, both branches merged) against main `d4c8970df`, each side with its own TypeScript and Fold wasm. The fixtures and the external corpus: 121,683 rows on main, 121,689 on the branch; every flat Repeat (114,979), relation (3,202) and replay (3,486, 94 of them over `tests/fixtures/fold-regressions`) row identical. The 22 Repeats touching 3D are the ones above: 4 ready, each landing its last `expect` folded as one step, 4 `nothing_stays`, 4 `not_in_plane`, 4 `free_line_too_short`, 2 `fold_sweeps_through_paper`, 2 `folds_past_flat`, 2 `invalid_turn`. Shadow: 102,222 the same, 5,516 the same answer with another recipe, 7,241 another answer. The owner's five 3D files, read in place: 969 rows on main, 970 on the branch; every flat Repeat (818), relation (32), replay (42) and error (1) row identical. 77 Repeats touch 3D: the 73 above, and the large file's 4 asked before its axis query refuses as too long, which the harness now keeps (`repeat_placed` on main, `repeat_unsupported` on the branch); 1 ready, landing as one step.
  - Timing on the merged tree, the opt-in probe on both sides: the same answers for all 254 Repeat and 228 Pleat ranges; the synthetic grids prepare as fast or faster, each `repeat_limit` at the same step. The 64- and 128-turn ranges take 4.6–12.4 s on both sides from run to run (the probe sets no budget; not changed here). The deep-stack synthetic: 128 faces ready in 74 ms, 256 in 121 ms.
  - Checks on the merged tree: `cargo fmt`, workspace `clippy -D warnings`, `cargo test` for `oristudio-fold` and `oristudio-fold-wasm` (1,163 passed); the Fold bridge rebuilt; lint, typecheck, the full web suite (19,915 tests passed) and `i18n:check`.
- [x] Browser: T1 and T2 through the window's axis list
  - The integration branch on its own dev server, in headless Chromium, the models built in a script from the Cases (T2's blintz folded as four valleys, as `repeat3d.wasm.test.ts` folds it).
  - T1: the list offers both center lines, and both diagonals disabled with "Stops at operation 1: Pick again." (`not_in_plane` in the fold tools' headline: `mirrorReason` has no words for it). x = ½, highlighted on hover, picked and committed, adds one Repeat whose entry is the valley to 90° along x = ¼, `moving` and `on` at (0.1, ½), and it lands. y = ½, across which the raise is its own mirror, is offered, and picked its preview is ready to commit and folds the wing on to 180°: R10 leaves out only a fold along a crease.
  - T2: Repeats across x + y = 1, x = ½ and y = ½, each committed and landing, their entries the walls at (¼, ¼), (¼, ¾) and (¾, ¼). At each, the diagonal through the first wall is offered disabled with "Every operation in the range is its own mirror across this axis, so repeating it changes nothing. Choose another axis or range.", and each axis whose wall already stands with "Stops at operation 1: Nothing to fold.". With the four walls standing, every axis is refused and the list holds only the one taken.

### Fixes after Wave 2
- [x] Repeat's own words for `not_in_plane`, `fold_paper_held` and `crease_not_hinge` (§5, My call), in 8 locales; every other code a mirror can meet on 3D checked and kept (§5)
- [x] Own mirrors read from the geometry, before folding, on ranges read through the poses (R10, My call, §3); all-flat ranges keep the zero-turn rule. T3b added; T3 unchanged
- [x] Checks: the Repeat suites and the suites around them (30 files, `src/fold/repeat` among them): 301 passed, 2 skipped; typecheck; eslint on the changed files; `i18n:check`
- [x] Harness, Wave 2's integration `f5e4de54f` against this branch, each side with its own TypeScript and Fold wasm
  - The fixtures and the external corpus: 121,689 rows on each side; every flat Repeat (114,979), relation (3,202) and replay (3,486) row identical. Of the 22 Repeats touching 3D, 6 changed, all in `fold-examples/raise-flap-3d.osf` across y = ½, where the raise along x = ½ is its own mirror. The raise alone: ready, its entry the raise itself, folding the half on to 180° → `repeat_nothing`. The raise and either fold along its crease to 180°, both their own mirrors: `nothing_stays` → `repeat_nothing`. The raise and the corner after it: `fold_sweeps_through_paper` → ready with one entry, the corner's mirror (T3b's shape). Each fold along the crease alone, from the raised half: `invalid_turn` → `repeat_nothing`; Wave 2 compared the mirror as text, and the mirror writes a seed of all paper as the flaps it moves. The 4 ready ones land their last `expect` folded as one step.
  - The owner's five 3D files, read in place: 970 rows on each side; every flat Repeat (818), relation (32), replay (42) and error (1) row identical. Of the 77 Repeats touching 3D, 3 changed, all in the box file across y = x: its last two steps, walls folded along creases across the diagonal, each alone and both together. They were a zero turn (`invalid_turn`) twice, which Wave 2's text comparison missed because the mirror's `on` is another point, and `not_in_plane` once, at the moving point, on the wall already standing; now `repeat_nothing`, as T3 says. The 1 ready lands.
  - The shadow (flat ranges prepared again through the poses) now reads own mirrors by the geometry: 99,603 the same, 5,487 the same answer with another recipe, 9,889 another answer, where Wave 2 had 102,222, 5,516 and 7,241; the owner's files' shadow is unchanged. Of the 3,180 that moved, 214 refused today are ready through the poses: their own mirror left out and the rest repeated, as a pinch at one edge and then a fold across the axis repeats as the pinch alone. One ready today is refused through the poses: a range whose last step unfolds the fold its first step made, that fold its own mirror. Left out, the precrease after it is refused (`free_line_too_short`). This round's rule read the step alone, never the paper its mirror would fold: a step laid flat again after the range, before the step the Repeat is added after, was left out too, and the Repeat landed another model than the mirrored steps folded by hand. The review found it (T3d), with a step read in the state its mirror lands on (T3c); both are fixed below. A step undone by a later step of its own range is still left out (Later).
- [x] Browser: T1's axis list, on this branch's dev server in headless Chromium, the model built in a script from the Cases. x = ½ offered; y = ½ disabled with "Every operation in the range is its own mirror across this axis, so repeating it changes nothing. Choose another axis or range."; both diagonals disabled with "Stops at operation 1: A point the mirrored fold is located from is not on the paper being folded."

### Fixes after their review
- [x] Own mirrors read where the step was folded, and left out only while the paper holds them (R10, §3). The review found two ready Repeats that folded the wrong thing where Wave 2 refused (T3c) or folded right (T3d); the round had said a wrong reading could only refuse, which was wrong.
  - The letters of the step and of its mirror read in the source step's `before`, the mirror's `on` included wherever it lies; the moving paper piece by piece, each piece's mirror covered by pieces of its plane facing its way. T3c, behind: `[R, G]` refused at its first operation (`repeat_material`), as Wave 2 refused it, where the round left the strip out; `[G, R]` at its second.
  - Left out only where the paper the Repeat folds holds, along each crease the step changed, the angles the range's end holds (`stillHeld`). T3d: the raise, laid flat again before the step on screen, is folded again, and the Repeat lands what the mirrored steps folded by hand land, the wing standing, where the round held the corner alone and landed flat. A step undone inside its own range is still left out (Later).
- [x] One tolerance for the line and the paper: Repeat's, along a piece's rim. T3b's line tilted by 1e-7 is `repeat_nothing`, where the round answered `repeat_extra_material`
- [x] A mirror that gained a face (R7) compared, not refused: a flat fold along x = ¾, then the strip below y = 0.2 raised to 90°, across y = ½, is ready, the fold left out and the raise repeated
- [x] `faceHoldingOrNull` beside `faceHolding`, at the two sites that read a face that may not be there
- [x] The three sentences of §5 said wherever their codes arise, flat paper included (§5, the summary, `repeatWords.ts`)
- [x] Tests in `repeat3d.wasm.test.ts`: T3 folds nothing (a counter on the engine); T3b tilted; T3c in both orders and the strip alone; T3d against the mirrored steps folded by hand; the gained face; an axiom line its own mirror across y = ½ (no fold) and not across x = ½ (ready, lands, the end symmetric). Against the round's own sources 4 fail, as the review found: T3b tilted, T3c, T3d and the gained face
- [x] Checks: the Repeat suites and the suites around them (31 files: `src/fold/repeat`, the Diagram's fold merges, marks and Repeat callout, the pleat, the fold regressions, fold search and the sequence worker): 298 passed, 6 skipped (the opt-in timing tests); typecheck; eslint on the changed files; `i18n:check`; `git diff --check`
- [x] Harness, Wave 2's integration `f5e4de54f` against this branch, each side with its own TypeScript and Fold wasm
  - The fixtures and the external corpus: 121,689 rows on each side; every flat Repeat (114,979), relation (3,202) and replay (3,486) row identical. The 22 Repeats touching 3D answer as in the round: 4 ready, each landing its last `expect` folded as one step, 5 `repeat_nothing`, 4 `not_in_plane`, 4 `free_line_too_short`, 2 `nothing_stays`, 2 `folds_past_flat`, 1 `fold_sweeps_through_paper`. The harness prepares each range onto its own last state, so it never meets T3d's case: the test and the browser do. The shadow: 99,658 the same, 5,491 the same answer with another recipe, 9,830 another answer, where the round had 99,603, 5,487 and 9,889. The 76 that moved were all refused through the poses one operation after today's flat answer, a step left out as its own mirror there that the flat path folds and refuses; the stricter reading folds it too, and 59 now answer as today's (55 the same, 4 the same answer with another recipe), 17 with another refusal at the same operation. Still 228 refused today and ready through the poses, and 1 ready today and refused through the poses: the known gap. No flat Repeat meets the three worded codes; 34 shadows meet `crease_not_hinge`.
  - The owner's five 3D files, read in place: 970 rows on each side; every flat Repeat (818), relation (32), replay (42) and error (1) row identical. Of the 77 Repeats touching 3D, 75 answer as in the round and 2 otherwise, both in the box file across x + y = 1, from its corner fold (flat, along a crease, no `on`; its own mirror there) through the steps after it: `fold_paper_held` and `not_in_plane` at the first operation, now `repeat_unsupported` at the second. The corner's mirror gained a face, is now compared and left out, and the range stops at the Repeat inside it (R18). The 1 ready lands. Shadow unchanged: 799 the same, 13 the same answer with another recipe, 6 another answer. No flat row or flat shadow there meets the three worded codes.
- [x] Browser: this branch's dev server in headless Chromium, the models built in a script from the Cases. T1's axis list as the round read it: x = ½ offered; y = ½ disabled with `repeat_nothing`'s sentence; both diagonals disabled with "Stops at operation 1: A point the mirrored fold is located from is not on the paper being folded." T3c, the range set to the strip and the corner: x = ½ (behind) disabled with "Stops at operation 1: Repeating would change additional paper or creases. …"; y = ½ offered. T3d, the range set to the raise and the corner, the wing laid flat on screen: y = ½ offered, picked, "Repeat 2 operations on the other side, as one numbered step."; committed, the Repeat holds the raise along x = ¾ to 90° again and the corner's mirror (`on` at (0.05, 0.95)), and lands, the wing standing

### Wave 3
- [x] Axes face by face, where seen; hover in pane units; Locate line on the 3D pane; landmarks of the shown preview
  - Each axis is drawn face by face through the settled frame's map, only where the eye sees it (`repeatAxisLinesPlaced`), and hidden while the model turns. Visibility is sampled by `foldSeenRuns`, moved out of the picks' `seenStretches` and shared with them, with every other face's drawn outline as a break, so paper in front narrower than a sample gap still hides an axis. The axis under the pointer is found in pane units (`repeatAxisAtPlaced`).
  - While the folded pane's new picture is not read yet, the axis hovered is held for the hover alone: a click takes nothing (`FoldHit.held`). Only while a 3D state is on screen: a model flat throughout answers as before.
  - A line drawn on a 3D picture asks the axiom's roots of the first pick's plane (`on`) in the state the picture shows, and the planes' landmarks come from that shown preview.
  - Tests: P1–P3 and a narrow flap in front, flat and in perspective, in `fold/repeat/repeatCanvasPlaced.test.ts`; `foldSeenRuns.test.ts`; the held hit, with a model flat throughout and a 3D step whose preview lands flat apart, in `useFoldCanvasVerbs.test.tsx`, `repeatDrawn.test.ts` and `repeatCanvas.test.ts`; the shown preview's landmarks in `useFoldPlacedTools.wasm.test.tsx`; the drawn line's roots in `useFoldRepeatTool.wasm.test.tsx`.
- [x] Crease-pattern pane instruction for a Repeat landing 3D; parent-side letters on a flat landing from 3D
  - The creases a Repeat adds are drawn on the crease pattern while its preview lands 3D, for Repeat only: another tool's 3D landing gives none (`useFoldToolPreview.test.tsx`). A flat landing from a 3D parent is lettered by the side the parent's picture sees (`repeatCanvas.test.ts`).
- [x] P1–P3
  - In `fold/repeat/repeatCanvasPlaced.test.ts`, over a stub map.
- [x] Diagram callout for a flat-parent Repeat landing 3D; precrease runs through 3D sent as steps; G1–G3
  - The callout's targets on a landing that is 3D come from the creases whose value changed, read through `poses` (`foldRepeatCalloutOnCreases`); a Repeat from a 3D parent still gets none (R17).
  - G1–G3 in `diagram/fold/foldRepeat3d.wasm.test.ts`. G1 pins what already worked; G2 and G3 were each seen to fail without their change.
  - The diagram corpus against the feature branch (f5e4de54f): 0 of 420 steps changed.
  - Review fixes. A crease the Repeat changes on its own axis is its own mirror image and says no side: it pulls the callout from the paper the Repeat's steps move (each step's `moving`, else its seed's points), so it reads "Repeat on the left" at the middle of the half that moves, as a flat Repeat of the same fold does, where it read "Repeat here" on the centre line ("G2 on the axis"). A step whose poses go unanswered is pictured without its callout instead of being left out of the pull (`foldStepCapture.test.ts`).
- [x] `repeat_paper` on `fold step added` and `fold refused`; `docs/analytics.md`
  - Read from the states the preparation reads: the parent and the range's steps with the state before them (`fold/repeat/repeatPaper.ts`). A refused range whose only 3D state is the one before its first step reports `3d`.
  - Tested on a 3D step it does not read and a state still landing among those it does; the Repeat tool's test checks the `repeat_paper` it sends for a flat range, T1 and a refused drawn axis.
- [x] Browser screenshots: the pane, a drawn line, T6 with no camera jump, a Diagram pull
  - The Diagram pull, on `claude/fold-3d-repeat-diagram`'s own dev server in headless Chromium, each Repeat made through the window and sent from Fold's menu: T2's second Repeat and T1's Repeat pictured in 3D with their words and no marks; G2 on flat paper with its callout, "Repeat on the left", at the left precrease; G3 sent as four steps, none merged or left out.
  - After the review fixes, the same way: the right half raised about x = ½ to 60°, opened flat, and Step 1 Repeated across x = ½ read "Repeat here" on the centre line without the fix and "Repeat on the left" at (¼, ½) with it; G2's picture came out byte-identical to the one before.
  - The integration, `claude/fold-3d-repeat-w3`, on its own dev server in headless Chromium, the models built in a script from the Cases; the only requests off the machine, to api.github.com, blocked; no uncaught error, and the console's only errors six `net::ERR_FAILED` loads, the code a blocked request fails with:
    - T1, x = ½ taken: its axes on the 3D pane once the frame settles (622 axis pixels there; the picture steady 0.6 s after the preview was ready).
    - A line drawn on the 3D pane with Locate line: Axiom 1 through (½, 0) and (¾, 1), picked on the paper on the table, is no axis and is shown refused on that paper, "Not a symmetry axis". Axiom 2, (½, 0) onto (½, 1), draws y = ½, a verified axis refused since the fixes as its own mirror (R10): `repeat_nothing`'s sentence, and the axis taken stays x = ½.
    - T6 across x = ½, the raise and the rest folded up flat against it: the paper on the folded pane at 426–516 by 486–666 px at the preview and after the commit, as on the same cupboard folded directly; at 291–426 before the Repeat, as the direct fold's step 2; 30% zoom throughout.
    - Diagram pulls: T2's second Repeat, a 3D picture with "Repeat on the other side." and no marks (G1); G2, a flat picture with its callout "Repeat on the left" at (0.25, 0.5).
    - T1's axis list: x = ½ offered; y = ½ disabled with `repeat_nothing`'s sentence; both diagonals disabled with "Stops at operation 1: A point the mirrored fold is located from is not on the paper being folded."
- [x] Integration: `claude/fold-3d-repeat-pane`, `claude/fold-3d-repeat-diagram` and `claude/fold-3d-repeat-fixes` merged into `claude/fold-3d-repeat-w3`
  - One conflict, the imports of `useFoldRepeatTool.ts`, where the pane's `isPlacedFoldState` and the Diagram's `repeatPaper` met: both kept. No crate changed, so no cargo check; the Fold bridge rebuilt, bit-identical to the feature branch's.
  - Checks on the merged tree: lint; typecheck; the full web suite (Node 22, `--ignore-scripts`), 1,572 files passed and 8 skipped, 19,960 tests passed, 30 skipped, 1 expected to fail; `i18n:check`; `git diff --check`.
  - The diagram corpus against the feature branch (`f5e4de54f`): 0 of 420 steps changed; 9 problems already broken before. Its harness skips Fold-linked steps (`datasetCapture.ts`), so it cannot see the Repeat callout; G1–G3 and the browser do.
  - Harness, the feature branch `f5e4de54f` against the merged tree, each side with its own TypeScript and Fold wasm. The fixtures and the external corpus: 121,689 rows on each side; every flat Repeat (114,979), relation (3,202) and replay (3,486) row identical. Of the 22 Repeats touching 3D, 6 changed, the fixes' own-mirror rows of `fold-examples/raise-flap-3d.osf` across y = ½, and nothing else: the raise alone, ready → `repeat_nothing`; the raise and either fold along its crease to 180°, `nothing_stays` → `repeat_nothing`; the raise and the corner, `fold_sweeps_through_paper` → ready with the corner's mirror alone, landing; each fold along the crease alone, `invalid_turn` → `repeat_nothing`. The 4 ready land their last `expect` folded as one step. The shadow, as the fixes left it: 99,658 the same, 5,491 the same answer with another recipe, 9,830 another answer.
  - The owner's five 3D files, read in place: 970 rows on each side; every flat Repeat (818), relation (32), replay (42) and error (1) row identical. Of the 77 Repeats touching 3D, 5 changed, all the fixes' own-mirror rows in the box file: across y = x its last two steps, each alone and both together (`invalid_turn` twice and `not_in_plane` → `repeat_nothing`), and across x + y = 1 the two ranges from its corner fold (`fold_paper_held` and `not_in_plane` at the first operation → `repeat_unsupported` at the second). The 1 ready lands; the shadow is unchanged (799, 13, 6).

### Final
- [x] `main` merged in; harness and replay check on the final tree
  - `main` at `686ecf140` (#734's fix for Collapse's render loop, and the v0.12.1 release, #735) merged into `claude/fold-3d-repeat-w3` with no conflict. It changes no file under `crates/`, `fold/canvas/`, `fold/repeat/` or `diagram/`; in `Cargo.toml` and `Cargo.lock` it only bumps versions. #737 (3D view performance) is not on `main` yet.
  - Checks on the merged tree: `cargo fmt --check`; workspace `clippy -D warnings`; `cargo test` for `oristudio-fold` and `oristudio-fold-wasm` (1,163 passed); the Fold bridge rebuilt; lint; typecheck; the full web suite (Node 22, `--ignore-scripts`), 1,573 files passed and 8 skipped, 19,962 tests passed, 30 skipped, 1 expected to fail; `i18n:check`; the production build (`build --ignore-scripts`) compiles.
  - Harness, `main` `686ecf140` against the merged tree, each side with its own TypeScript and Fold wasm. The fixtures and the external corpus: 121,683 rows on `main`, 121,689 on the branch; every flat Repeat (114,979), relation (3,202) and replay (3,486, 94 of them over `tests/fixtures/fold-regressions`) row identical. The 22 Repeats touching 3D: 16 `repeat_placed` on `main`, which offers no axis for the other 6; on the branch 4 ready, each landing its last `expect` folded as one step, 5 `repeat_nothing`, 4 `not_in_plane`, 4 `free_line_too_short`, 2 `nothing_stays`, 2 `folds_past_flat`, 1 `fold_sweeps_through_paper`. The shadow: 99,658 the same, 5,491 the same answer with another recipe, 9,830 another answer.
  - The owner's five 3D files, read in place: 969 rows on `main`, 970 on the branch; every flat Repeat (818), relation (32), replay (42) and error (1) row identical. 77 Repeats touch 3D: 76 `repeat_placed` on `main`; on the branch 1 ready, which lands as one step, 31 `not_in_plane`, 27 `repeat_unsupported`, 6 `fold_paper_held`, 3 `repeat_material`, 3 `repeat_nothing`, 2 `segment_not_on_a_face`, 2 `repeat_creases`, 1 `no_root`, 1 `invalid_turn`. The shadow: 799 the same, 13 the same answer with another recipe, 6 another answer.
  - The branch's rows on both inputs against Wave 3's own (`9ca14ff08`): every row identical, the 3D Repeats and the shadows included, so merging `main` changed no answer.
  - Timing, the opt-in probe on both sides, one run each: the same answers for all 254 Repeat ranges, 224 pleats, 14 synthetic grids (each `repeat_limit` at the same step) and 6 turn grids. In all, the Repeat ranges take 167 ms on `main` and 165 ms on the branch, the pleats 778 and 766 ms. Every synthetic grid, and every turn grid up to 16 turns, prepares faster on the branch; the 64- and 128-turn grids take 5.3 and 10.6 s on `main`, 5.4 and 12.0 s on the branch (the probe sets no budget; Wave 2 saw 4.6–12.4 s on both sides from run to run). The deep-stack synthetic: 128 faces ready in 75 ms, 256 in 120 ms.
  - The diagram corpus against `main`: 0 of 420 steps changed; 9 problems already broken before.
- [x] `fold-3d-folds.md`'s Later item for Repeat points here
- [ ] Final PR into `main`; owner QA

## Later

- **A Repeat inside a range (R18).** This means mirroring a Repeat's own
  entries, on flat and 3D alike.
- **Unfold and Refold mirrored onto a 3D parent.** Each would be translated
  into a fold that stands at 0° or 180°.
- **Compound folds and chosen-layers precreases mirrored onto 3D parents.**
  These come with the compound tools on 3D (`fold-3d-folds.md`, Later).
- **A Repeat callout, with fold lines and arrows, on the Diagram's 3D
  pictures (R17).**
- **Diagram merges of hand-folded mirrored 3D steps.** `stepRelation` would
  read `poses`.
- **One reader.** All-flat ranges would move to `poses` and sides once a
  shadow run shows no change in status, code or `matched`.
- **A step its own mirror, undone inside its range (R10).** It is still read
  as held and left out; reading what each later step of the range does to
  its creases would fold it instead.
- **Emphasis on the 3D picture.** The added creases emphasised there, and the
  crease-pattern pane's instruction for other tools' 3D previews.
- **Keeping the last 3D map while hovering axes.** Only if axes are seen to
  blink between previews. **That has now been seen. Open: the owner's call.**
  - Each new 3D picture is drawn without axes until its map is built. Measured
    on T12 in headless Chromium, by counting the axes' teal pixels on the 3D
    pane after each pointer move:
    - Wave 3 review: after the taken axis's preview, none at 173 and 390 ms,
      then all of them from 784 ms. On hover, none from 312 to 764 ms, then
      all from 1,083 ms. On leaving, none from 309 to 394 ms, then all from
      779 ms.
    - The fix round: on hover, the axes are still there at about 0.3 s, none
      from 305 to 688 ms, then all from 859 ms. On leaving, none from 303 to
      694 ms, then all from 857 ms.
  - So the axes go blank for about 0.4–0.55 s every time a new 3D picture is
    put on the pane.
  - During that gap the hovered axis stays lit, but only for the hover. A click
    takes nothing.
  - The question for the owner: should the last settled map stay in use, both
    drawn and hit-tested, until the new picture is painted? Not built.
  - A model that is flat throughout behaves as before. Without an index it
    draws no axes and holds no hover (`repeatCanvas.ts:231-233`). Whether
    flat models should also keep their axes is a separate question for the
    owner (Wave 3 review).
- **The "Preparing pose…" veil under a resting pointer.** **Open: the owner's
  call.**
  - When a hover's preview has to be prepared, the pane's shared veil goes up
    under the pointer (`FoldCanvas.tsx:459`, `FoldPane.tsx:209`), and the
    hover is dropped. For the rest of a 6 s rest, the taken axis's picture
    stays and the axis under the pointer is not lit.
  - T1, hovering y = ½ on the 3D pane, whose preview lands flat: the veil was
    under the pointer from about 0.41 to 0.80 s in the Wave 3 review. In the
    fix round it was 0.43–0.76 s on one run and 0.29–0.62 s on another.
  - This is not new. On main `686ecf140`, a model that is flat throughout
    does the same on the folded pane. The veil is up for 0.24–0.39 s, and the
    final frame matches the branch's pixel for pixel.
  - The shared veil is unchanged.
