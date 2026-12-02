# Hold still face

## Goal

Let people choose the face a fold holds still: the face that stays where it
is drawn, at its angle, with its front toward them. Every other face folds
around it. Today every fold holds face 1, the first face the kernel numbers,
so a figure comes out on its side or from the back depending on the order the
lines were drawn. Picking a face fixes the rotation, and picking a face on the
other side of the paper decides which side faces you, so one control answers
both Discord reports (a sequence of crease patterns that comes out turned
differently each time; a tessellation whose top side is "50/50").

Design and evidence:
[Hold Still Face](https://claude.ai/artifact/Wu2ACEZshPtJ7wUricFRXu) (a
live mock built from the kernel's own folds of a synthetic pleated strip, and
the kabuto order check below).

## Decisions

**Decided** (Zach, 2026-11-30, in his words where quoted)

- **D1. Scope.** Edit's Held face row ships with the dialog's pin, in one
  change: "Together".
- **D2. Where the pin lives.** On the crease pattern pane's bar in the Layer
  order dialog, not the folded figure's: "generally you will be selecting a
  face on the crease pattern not the folded figure". The simulator's Pin icon.
- **D3. How a pick works.** Pressing the pin arms a pick; pointing at a
  crease-pattern face previews the figure held by it, and a click keeps it.
  No Esc: "i don't think esc should be involved, but undo should undo it". A
  pick is one undoable step, in the dialog's undo there and in Edit's undo on
  the canvas. The pin turns itself off after a pick, or when pressed again.
- **D4. What shows it.** One dot on the held face in the crease-pattern pane;
  nothing new in the inspector: "lets start with that".
- **D5. A pick starts the pose over.** Rotation to 0° and Side to Front: "yeah".
- **D6. The order shown never changes.** A re-hold refolds seeded with the
  order on screen: "yeah". (Measured on the kabuto, 9 orders: folding again
  from scratch from any of the 5 faces on the other side of the paper from
  face 1 showed a different order, 14 of 22 spots changed; the 2 same-side
  faces showed the same one. Oriedita's Change standard face folds again
  from scratch, so this differs from upstream on purpose.)
- **D9. Edit's Held face row.** In Pose after Side: the value, a Pick button,
  a reset on the left: "Yep".
- **Every fold of the paper respects the held face.** "diagram fold and
  export should respect the saved face if changed in edit / layer order modal
  so that they are oriented right." So the Diagram's captures, the export
  dialog, the Share card and Fold's Import CP move into this change (see D7).
- **D8. The default.** The face under the middle of the paper, as Oriedita
  does (`inside(0, 0)`; today's face 1 is our divergence). Where Oriedita has
  no face there and falls back to face 1, the face beside the middle instead:
  "The face beside it". That fallback is common: in the 484 cpoogle designs
  the middle sits on a vertex in 43% and on a crease in 34%. My call, stated
  and not objected to: each sheet's own middle, where Oriedita uses the
  canvas point (0, 0), which is the middle only for a sheet at the origin.

**Open**

- **D7. How it is saved.** Explained 2026-11-30; recommended: a point on the
  paper (never a face number) belonging to the sheet, not the figure, in the
  crease pattern's `extensions` bag (which every build since v0.2.0 carries
  untouched, as it carries layer orders), tied to its sheet the way a Diagram
  link finds its sheet. Awaiting Zach.
- Existing Diagram steps were turned by hand against face 1. Proposed: re-base
  each step's turn and side once so its picture does not move (exact, since
  holding another face moves the whole picture rigidly); to settle with the
  step-rotation design (`diagram-step-rotation-design`).
- Fold's Import CP lands each pattern after the step before it, in that
  step's view, so the held face can only decide how the first import into an
  empty sequence lands. Not traced yet.

**Out of this change (follow-ups)**

- Carrying a pick to other sheets (a sequence of steps drawn side by side).
- The dialog on a phone has no pane bars (D6 of the dialog plan), so it shows
  no pin, as it shows no Rotate; Edit's row covers phones.

## Build spec

D7 decided (Zach, 2026-11-30: "Yes, per sheet"). Detailed maps of every area,
written for this build, sit in the session scratchpad (`holdstill/maps/`:
kernel, storage, editfolds, dialog, editui, consumers, evidence). The calls
below settle the maps' open questions; they are mine unless quoted.

**Build decisions**

1. **Kernel.** Two calls. `starting_face_at(document, line_ids, spot?)`
   resolves a spot (or, with none, the middle of the paper being folded) to
   the 1-based face for every fresh fold. `fold_source_held_at(source,
   spot?)` re-bases an existing fold source on a new face with a recomputed
   digest (the digest hashes the starting face, so editing
   `starting_face_id` in TS is refused) and says whether the new face lies on
   the other side of the paper. A digest mismatch is an `EngineError`
   (`fold_source_digest_mismatch`). `resolve_starting_face` (the Oriedita
   port) is untouched.
2. **One rule for "the middle" and its tie-break, shared with Fold.** Fold's
   first Import CP already holds the face under the sheet's middle
   (`oristudio-fold/src/import/mod.rs` `root_face`, :812-834): the one face
   containing the point, else, among the faces touching it, the one whose
   centroid has the smallest bearing from it. The CP kernel's middle and
   nudge use the same point and the same rule, and a cross-crate test
   (oristudio-fold has oristudio-cp as a dependency) pins that both pick the
   same face for the strip and the kabuto. A spot not on the paper being
   folded falls back to the middle.
3. **A pick stores the face's interior point** (`ringInterior` of its ring
   in crease-pattern coordinates), never a raw click, so a spot never sits
   on a crease.
4. **Per sheet, undoable.** Spots live in the store
   (`oristudioCpHeldSpots`), are part of the CP history entry and the
   folded-figure gesture snapshot, and are saved under
   `extensions["oristudio.heldFaces"]` (zero bytes when none). Each is keyed
   to its sheet as a Diagram link is (a `RegionReference` plus an `rc1:`
   fingerprint of its fold lines), with the point measured from the sheet
   outline's lower-left corner.
5. **Per figure, `heldAt?: Point | null`** (persisted on the figure entry):
   present means "resolved from its sheet", so Refold re-resolves; absent is
   a figure saved before this, which keeps its `startingFaceId` until its
   sheet gets a picked spot. The resolved face is always written to
   `startingFaceId`, so an older build shows the same pose.
6. **A fold of lines on no single sheet** holds the kernel's middle, and
   Pick is disabled with a reason.
7. **Changing a sheet's spot is one undo step:** the figure picked on
   re-holds and resets its pose (Rotation 0°, Front); the sheet's other
   figures re-hold too, rebased so their pictures do not move. Every re-hold
   folds seeded with the order shown (relations from the scene, every pair
   swapped when the new face lies on the other side). A recordless figure
   whose fold has more than one order gets a zero-constraint record of the
   order shown, so its order and pager survive.
8. **Dialog Apply after a moved pin** answers `applied` with the held answer
   (spot, 1-based face, side changed, the order on screen as relations, the
   turn in the re-held fold's terms), even with no constraint changed. The
   rest turn is the one that gives the figure placement rotation 0 (the
   canvas camera's rotation) for both Edit hosts. While armed, the crease
   pattern pane shows only the hold pick; a folded-pane click also holds
   (ring only, no preview).
9. **3D.** New 3D folds and 3D Refolds resolve the sheet's spot; rehydrate
   keeps the stored face; a 3D figure has no Held face row.
10. **Export, sheet export, Share card** all fold through
    `projectSlice.ts` `foldExportSegment`, which holds the sheet's spot.
    `openFold` and the 3D capture binding take the face as a required
    parameter so TypeScript lists every caller. Share links do not carry the
    spot yet (follow-up).
11. **Diagram.** A step records how it was held (`DiagramCpSource.held`:
    `'middle'` or `{ at }`); a step without it (captured before this) keeps
    face 1 until its sheet gets a picked spot. A pick marks that sheet's
    steps outdated; Refresh folds from the new face, keeps the step's turn
    and side numbers, and keeps its order (seeded; a zero-constraint record
    for an unrecorded step with more than one order). When that record cannot
    be made, the Refresh is refused and the step stays out of date, so no
    picture lands whose order Pose would not fold again. New steps record
    their hold. 3D captures follow the same rule.
12. **Fold Import CP.** The default already matches (decision 2). A picked
    spot travels on the first import into an empty sequence:
    `FoldCpJumpOp.heldAt` (sheet frame) and `ImportTarget::Empty { start,
    held }`, used on replay. Later imports follow the step before.
13. **Analytics:** one event, `held face changed`, with `via`
    (`dialog_edit_figure`, `dialog_edit_pattern`, `edit_pick`, `edit_reset`)
    and `side_changed`.
14. **Copy (English, then all 8 locales):** pin "Hold still"; armed tip
    "Pick the face that stays put"; Pose row "Held face" with "Middle of the
    paper" / "Picked", button "Pick", reset "Hold the middle of the paper
    again"; menu "Hold still"; disabled reason "Fold one sheet to pick the
    face that holds still"; undo "Hold face still" / "Hold the middle of the
    paper".

**Lanes** (one PR, `claude/hold-still-face`; each lane commits on a branch
of its own off the feature branch, and I merge):

- **Wave A, in parallel.** A1 kernel and every transport (Rust, wasm,
  Tauri, worker, native client, types, runtime helpers, fixtures, tests).
  A2 dialog core (pose from a face, reducer hold state and undo entry, pin
  on the crease pattern bar, tip, dot, request/answer types, settle
  plumbing up to the hosts, analytics fact). A3 the property sheet's
  `action` field kind.
- **Wave B.** Storage, every Edit fold site, the re-hold and record, and the
  two dialog hosts (needs A1 and A2).
- **Wave C, in parallel.** C1 Edit UI (Held face row, canvas pick, dot,
  menu, command). C2 export, Share and Diagram. C3 Fold Import CP's picked
  spot.
- **Wave D.** Translations, the full checks, a browser pass, one review and
  one fix, the PR.

## Pins in the Diagram and Fold dialogs

Zach, 2026-12-01: he expected the pin in a Diagram step's Layer order dialog
and in Fold's Import CP dialog; a Diagram pick holds a face for "Only that
step". Maps of the code, written for this: the session scratchpad's
`holdstill/maps2/` (diagram-captures, step-pane-ui, fold-engine,
fold-ts-and-dialog). Calls below are mine unless quoted.

**The dialog (shared)**

- P1. `LayerOrderHeld.restSide` (Front when left out): the side a fold held
  anew is shown from. Edit and the Diagram show its front (D5); Fold shows
  the side its sequence starts from, which an import cannot turn over, so a
  sequence started from the back previews and lands the held face from its
  back. `restTurnDeg` and Apply's turn are in that side's terms
  (`heldViewOf`, `heldTurnDeg`; the Side control then reads Back).
- P2. `LayerOrderHeld.armed`: open with the pin pressed, once the session can
  offer it, with no undo entry: the Diagram row's Pick.

**Diagram: a face held for one step**

- P3. A step's own hold is `held: { at, own: true }` (the spot measured from
  the sheet's least corner, as every `at`). The reader keeps `own` only when
  it is `true`; `HELD_SPOT_KEYS` gains it. `held` is new in this PR, so no
  released build reads it (they lock any step that has it).
- P4. Rules (`stepHold.ts`): a pick (`follow: 'pick'`, a spot in the crease
  pattern's coordinates) records an own hold; every capture that follows the
  sheet keeps an own hold (Refresh, Refresh all, Show as, Duplicate as,
  relink to its own sheet); a new link (link, relink to another sheet,
  import) drops it, since its spot belongs to the old sheet; an own hold is
  never out of date for a hold, whatever the sheet picks.
- P5. Apply after a moved pin, from either way into the dialog (the Step
  pane's Review… with no Pose; Pose's Edit order… and the Step pane's Layer
  order row, which go through Pose): one Diagram capture, one undo step
  ("Change layer order"). Inside the fold run the dialog's source is held by
  the spot (`runtime.holdSourceAt`; refused when the runtime has none or it
  answers none), the relations are swapped by the kernel's `other_side`, the
  fold is `fold_with_order` at Front, the dialog's record is saved, and the
  render is Front at the dialog's turn (rest 0). From Pose: the preview ends
  and the capture runs outside Pose, as Refresh does (Pose refolds on the new
  hold). The sheet and Edit are untouched.
- P6. The Held face row, in the Pose section after Side, for a linked flat
  fold (not the Pages view's `main` rows): the Diagram's Picked/Auto row
  (`DiagramAnchorRow`, shared rather than copied). Auto ("Holds the same face
  as Edit") or Picked ("Holds a face picked for this step"); Pick opens the
  step's Layer order dialog with the pin pressed (P2), held as the Layer
  order row's Edit… is held; Reset, while picked, puts the step back on its
  sheet's face: one capture, one undo step ("Hold the same face as Edit"),
  its order kept (an own hold always has a record), its pose started over
  (Rotation 0°, Front), as Edit's reset does. One line in both states.
- P7. Analytics: `dialog_diagram_step` at a landed Apply (with the dialog's
  `sideChanged`), `diagram_step_reset` at a landed reset (no `side_changed`:
  the record path folds nothing to compare). Sent by the Diagram's actions.

**Fold: a pick re-holds the open import**

- P8. Only where the import lands on the flat sheet (an empty sequence, a
  branch from the sheet, an update of a step that folds from it): the
  engine's `LayerOpening.held` (present only for a file import at step 1)
  carries the spot the import holds now in the dialog source's coordinates
  (null for the middle), and the rest turn and side (the look any face held
  there gets, which is the same for every face). After a step, or for a
  Collapse or Adjust order, no pin.
- P9. When it is offered, the dialog's source starts from the import's root
  (re-based with the kernel's re-hold), so the dialog's held face is the
  face the import holds; if that fails, the dialog opens as today, with no
  pin.
- P10. One engine call lands a moved pin: `pick_layer_order` takes an
  optional `held { spot, turn_deg, starting_face_id }`. It rebuilds the
  pattern held by the spot after the flat sheet, refuses unless its root is
  the face the dialog held, turns it to the dialog's turn in the new face's
  terms, seeds the dialog's relations as given (in the opening face's
  terms), and lands; the step keeps `heldAt`. A refusal leaves the import as
  it was. Edit's sheet is not changed (stated, not objected to).
- P11. Analytics: `dialog_fold_import`, with the dialog's `sideChanged`, once
  the step is committed.

**Lanes** (one PR; each lane on a branch of its own off the feature branch):
X the dialog (P1, P2); D the Diagram (P3–P7); F Fold, Rust and TS (P8–P11).
Then translations, the wasm builds, the checks, the diagram corpus, a
browser pass, one review and one fix.

## Approach

The first sketch, kept for its context. Where it and the Build spec differ,
the Build spec wins.

**One idea.** A held spot is a point on the paper. Every fold of an Edit
figure resolves it to the face under it and folds from that face. The kernel's
fold already takes any starting face, and the held face always comes out as
drawn (checked on all 10 faces of the strip and 7 of the kabuto).

**1. Engine and model**

- `oristudio-cp`: `starting_face_at(segments, point)` beside
  `FoldGraph::inside_face` in `fold_graph.rs`: the 1-based face whose interior
  holds the point; on a border, the point nudged a fixed hair in one fixed
  direction (off the 0°/22.5°/45° families), then a few more directions;
  `None` off the paper. An addition: `resolve_starting_face` (the Oriedita
  port) is untouched.
- Through `CpSession`, the wasm bridge, the worker API and the desktop's
  native Tauri commands (`cp_engine.rs`, registered in `lib.rs`); the
  compile-time `OristudioCpWorkerApi` keeps the two clients in step.
- Figure model: `heldSpot?: Point | null` on `OristudioCpFoldedFigureEntry`;
  read and written in `.osf` (`nativeProjectFile.ts`), absent meaning "fold
  from `startingFaceId`". Check whether an optional field needs a reader
  version bump under the project file's rules.
- Default spot: the centre of the folded lines' bounds, i.e. the sheet being
  folded, replacing `FOLD_STARTING_FACE_ID = 1` in `foldedFigureVerbs.ts` and
  the `startingFaceId: 1` in `foldSelectionWithLayerOrder.ts`.
- Refold (`foldedFigureStaleness.ts` "refold in place, keeping constraints and
  starting face") keeps the spot and resolves the face again.
- **Re-hold keeping the order:** read the shown scene, turn it into relations
  (`layerOrderSceneRelations.ts`, written from the starting face's front),
  swap every pair when the new face lies on the other side from the old one,
  and fold the new source with them (`foldWithOrder`). A saved record is
  already paper-relative (FOLD `faceOrders` signs, `layerOrderRecord.ts`), so
  it needs no change. The pager may number solutions afresh after a re-hold,
  since numbering follows the starting face; the order on screen is kept.

**2. Dialog**

- Request: `held?: { spot: Point; face: number }`; absent means no pin.
  Answer: `applied` and `unchanged` carry the new spot when it moved, as they
  carry `turnDeg` (`layerOrderDialogStore.ts`, `useLayerOrderSettle.ts`).
- Reducer (`layerOrderReducer.ts`, `layerOrderState.ts`): an armed flag;
  `face_hovered` while armed previews, `face_picked` while armed holds and
  turns the pin off; `ground_clicked` does nothing. A pick is an entry in the
  dialog's history (`layerOrderHistory.ts`), so undo puts the held face, turn
  and side back. Esc keeps its current meaning.
- Pose from a face: fit the face's sheet→scene map from the scene's
  `sheet_points` and outline (as `capturePaperFaces.ts` reads them); its
  determinant gives the side and its angle the turn, composed with the host's
  look (`paneTurnDeg`). A pick from the folded pane holds the face's interior
  point (`ringInterior`), since its click point is not on the paper.
- Pane toolbar: the pin on the crease pattern pane's bar, after Fit, in
  `LayerOrderPaneToolbar.tsx` (`aria-pressed`, pressed state in its module);
  a one-line tip above the bar while armed. Dot: a new mark in
  `LayerOrderPaneMarks` and its module.
- Hosts: `openFoldedFigureLayerOrder.ts` (Apply stores the spot and re-holds;
  an unchanged close with a moved spot re-holds alone, as a turn does today)
  and `foldSelectionWithLayerOrder.ts` (the new figure folds from the spot).

**3. Edit**

- Property sheet: a small `action` field kind in `propertyDescriptors.ts` and
  `PropertySheetView.tsx` (label, readout, one button, optional reset on the
  left), styled in its module.
- Held face row in `foldedFigureProperties.ts`, flat figures only (a 3D
  figure's pose is its camera).
- Canvas pick: port Oriedita's Change standard face (`ChangeStandardFace` is
  listed as not implemented in `oristudioCpCommands.ts`) as a pick on the
  selected figure: the face under the pointer ringed on the crease pattern and
  lit on the figure, a click holds it as one step in Edit's undo, and the
  pick turns itself off (no Esc, D3). The dot shows on the crease
  pattern while the figure is selected, as Oriedita's Standard face marks do.
  The figure's menu gets the same entry (`foldedFigureActions.ts`).
- Analytics: one event, `layer order face held`, with `surface`
  (`dialog_edit_figure`, `dialog_edit_pattern`, `edit_pose_row`) and whether
  the side changed. Menu-dispatched entries are already counted at the
  chokepoint; this is the pick itself.
- i18n: Hold still, the armed tip, Held face, its readouts, Pick, the reset's
  name, the menu entry; all 8 locales.

## Affected Areas

- `crates/oristudio-cp` (`fold_graph.rs`, `session.rs`),
  `crates/oristudio-cp-wasm`, `apps/tauri/src-tauri/src/cp_engine.rs` and
  `lib.rs`
- `apps/web/src/workers/oristudioCpWorkerApi.ts`,
  `engine/oristudioCpNativeClient.ts`, `engine/oristudioCpTypes.ts`,
  `store/workspaceStore/oristudioCpRuntime.ts`, `creasePatternSlice.ts`
- `apps/web/src/lib/nativeProjectFile.ts`
- `apps/web/src/cp-workspace/folded/` (`foldedFigureVerbs.ts`,
  `foldSelectionWithLayerOrder.ts`, `openFoldedFigureLayerOrder.ts`,
  `foldedFigureStaleness.ts`, `foldedFigureProperties.ts`,
  `foldedFigureActions.ts`)
- `apps/web/src/lib/layerOrder/layerOrderRequest.ts`,
  `apps/web/src/layer-order/` (dialog store, reducer, panes) and
  `apps/web/src/components/layer-order/` (pane toolbar, marks)
- `apps/web/src/lib/propertyDescriptors.ts`,
  `apps/web/src/components/properties/PropertySheetView.tsx`
- `apps/web/src/keyboard/` (the canvas pick's Esc), `lib/oristudioCpCommands.ts`
- `apps/web/src/analytics/`, `apps/web/public/locales/*`
- `tests/fixtures/`: the synthetic five-panel pleated strip (made for this, no
  owner model)

## Checklist

- [x] Research: current behaviour, Oriedita's default and Change standard
  face, the kernel's face resolution, the hosts and how each takes a turn
- [x] Design artifact with a live mock from real folds
- [x] D1 scope decided
- [x] D2–D6 and D9 decided (D2 moved to the crease pattern pane, D3 undo
  instead of Esc); every fold of the paper respects the held face
- [x] D8 the default, with the face beside the middle as its fallback
- [x] D7 decided: a point per sheet in the crease pattern's extensions
- [x] Wave A1: `starting_face_at` and `fold_source_held_at` with Rust tests
  (inside, on a crease, on a vertex, off the paper; the strip and the kabuto;
  the cross-crate check against Fold's `root_face`); wasm, Tauri, worker,
  native client and runtime helpers
- [x] Wave A2: the dialog's pose from a face, the pick, the pin on the crease
  pattern bar, the tip, the dot, the undo entry, the held answer; wasm test:
  the posed picture equals the kernel's fold from every face of both fixtures
- [x] Wave A3: the property sheet's `action` row
- [x] Wave B: per-sheet spots (store, undo, `.osf` extensions, zero bytes when
  none), `heldAt` on figures, every Edit fold site, the order-keeping re-hold;
  wasm test: the kabuto re-held across the paper keeps its order
- [x] Wave C0: the two Edit hosts offer the pin and land a moved pin in the
  same undo step
- [x] Wave C1: the Held face row, the canvas pick, the dot, the menu entry,
  Change standard face routed to the pick
- [x] Wave C2: export, sheet export, the Share card and Diagram captures hold
  the sheet's spot; steps captured before keep face 1 until a pick
- [x] Wave C3: Fold's Import CP holds a picked spot when it lands on the flat
  sheet (sent as fractions of the border box, because the kernel's FOLD reader
  moves and scales an Edit sheet)
- [x] Analytics: `held face changed`, sent once by the store per landed change
- [x] i18n in all 8 locales (`i18n:extract`, `i18n:stamp`, `i18n:check`)
- [x] Rust: fmt, clippy -D warnings and tests on every touched crate (1,934
  passed), `check:desktop` (lane A1)
- [x] Web: lint, typecheck, the full unit suite (1,484 files), `build:web`
  and the prerender, i18n:check; the diagram corpus: 0 of 420 steps changed
- [x] Browser: the default (the strip folds upright), the dialog pin
  (preview, pick, undo, redo, Apply) and Edit's row (pick, reset, ⌘Z) on the
  strip. The Diagram and export paths are covered by real-kernel wasm tests
  and the corpus, not by a browser pass.
- [x] One review (three readers by area) and one fix: a no-op pick records
  nothing; an undo mid-pick stops the sheet's other figures; the canvas pick
  stays armed until a face is held and says why not; the check scripts; the
  corpus harness runs on an older checkout; a Diagram Refresh refuses a move
  whose kept order has no record.
- [x] An Edit re-hold of a recordless figure whose fold may have another
  order, when the layer order engine cannot record the order shown (it shows
  another, the record is past what a figure saves, it is not there, or a
  Stop): Zach, 2026-12-01, "Refuse the pick". The figure keeps its face; the
  figure picked on refuses the pick (`order-not-kept`, or `layer-order-lost`
  with whether it failed to load) and the pick or the reset says why; a
  sheet's other figure keeps its face and counts as left, as the Diagram
  leaves a step out of date.
- [x] Draft PR to `main`
  ([#723](https://github.com/zacharyfmarion/ori-studio/pull/723))
- [x] Decided: the pin in the Diagram step's and Fold import's Layer order
  dialogs (Zach expected it there, 2026-12-01). A Diagram pick holds a face for
  that step only: Zach, 2026-12-01, "Only that step" (the alternative was
  changing the sheet's held face, Edit's figures and the sheet's other
  steps following). Fold: a pick re-holds the open import where it lands
  on the flat sheet, and the step keeps it; Edit's sheet is not changed
  (stated, not objected to). Build spec: "Pins in the Diagram and Fold
  dialogs" above.
- [x] Lane X: the dialog's rest side and opening pressed (P1, P2); a
  real-kernel test: every face of the strip and the kabuto posed from a back
  rest equals the kernel's fold from that face seen from its back
- [x] Lane D: the Diagram step's own hold, its Apply from both ways in, the
  Held face row (P3–P7); a real-kernel test: the kabuto held for one step by
  a face across the paper keeps its order, and a fresh capture from that
  face draws the same picture
- [x] Lane F: Fold's re-based opening, `LayerOpening.held`, the held pick
  (P8–P11); over the 484 cpoogle designs, every one of the 369 that open
  re-based whole, landed exactly and offered the pin
- [x] Translations for the 8 new strings in all 8 locales
- [x] Fold wasm rebuilt; web lint, tsc, i18n:check and the whole unit suite
  (1,490 files, 19,073 tests); Rust fmt, clippy and tests on the two Fold
  crates (lane F); diagram corpus: 0 of 420 steps changed. `build:web` not
  re-run this round (CI builds it).
- [x] Browser, on the kabuto: the Diagram row's Pick opens the dialog with
  the pin pressed, a face across the paper previews and holds, Apply
  re-holds that step alone (Edit's sheet untouched), ⌘Z/⇧⌘Z, Reset from 90°
  back to Edit's face at 0° and Front with its order kept; Fold's import
  into an empty sequence offers the pin and lands held by the face picked,
  `heldAt` stored. Not tried in the browser: a sequence started from the
  back, and the step's Review… way in (both covered by tests).
- [x] Merged main with #724 (Fold 3D folds, 2026-12-01): both kept. Where
  they meet, the merge holds the held face in #724's new paths too: a first
  Import CP that lands in 3D keeps the spot picked in Edit (`heldAt` on the
  spatial cp-jump, replayed); a 3D Send to Edit and a Diagram 3D capture in
  the order Fold sent fold from the held face (the sheet's spot, or the
  middle of the paper) rather than face 1, the given order naming faces by
  points on the paper (the same order from every face on the five 3D
  fixtures, 258 folds); Fold's op-key check accepts `heldAt`. A 3D import
  has one order and offers no pin. Checks after the merge: web suite (1,563
  files, 19,874 tests), tsc, lint, i18n, Rust (2,360 tests on the CP and
  Fold crates), `check:desktop`; in the browser both pins and a 90° valley
  fold.
- [x] The dot marks the middle of the face the fold holds, never the saved
  spot (Zach, 2026-12-02, after a crease drawn through a picked spot left
  the dot on it: the middle of a half-square triangle lies on the square's
  other diagonal). Edit asks the kernel which face the sheet's spot holds for
  the creases as they are and dots its middle; the Layer order dialog dots
  the held face's middle. The saved spot is not moved: rewriting it on each
  crease edit would need the kernel inside every edit and its undo, and
  would drift. Moving it into the held face at the next Fold or Refold stays
  open if a later edit is seen to flip the hold to the face across the
  crease.
- [x] One review (three readers by area; Fold had no findings) and one fix:
  the pin is let go wherever no pane bar draws it (full screen); an open or
  restore answered after a pick puts the hold back with the rest of the
  dialog; an enlarged step's first link holds its run's own face; the Held
  face row hides in Perspective; Edit's two paths and the Diagram refuse a
  re-hold that lands another face than the dialog held.

Follow-ups, not in this change: share links carrying the spot; Fold's
"Update available" notice does not yet react to a new pick (Update from CP
re-lands with it); the dialog and Edit could share one dot component.
