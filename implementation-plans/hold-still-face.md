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

## Approach

**Being revised.** Phase 1's storage waits on D7, and the Diagram, export,
Share and Fold consumers join phase 1 once it is settled.
The dialog and Edit phases below already follow D2–D6 and D9.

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
- [ ] D7 (saving) settled
- [ ] Phase 1: `starting_face_at` + Rust tests (inside, on a crease, on a
  vertex, off the paper); both transports; `heldSpot` on figures and in
  `.osf` (round trip, old files unchanged); default middle for Edit's folds;
  refold keeps the spot
- [ ] Phase 1: re-hold seeded with the shown order; wasm test: the kabuto
  re-held from face 2 shows the same face on top at every spot as face 1's
  fold (the check behind D6)
- [ ] Phase 2: dialog request/answer, reducer pick mode, pose from a face, pin
  and tip, dot, undo; reducer and pane tests
- [ ] Phase 2: Edit hosts store and re-hold; host tests
- [ ] Phase 3: `action` field kind; Held face row; canvas pick on the selected
  figure with ring, lit face, dot and undo; menu entry; tests
- [ ] Analytics event; i18n in all 8 locales (`i18n:extract`, `i18n:stamp`,
  `i18n:check`)
- [ ] Validation: `cargo test -p oristudio-cp`, clippy, wasm build,
  `npm run check:desktop`, web lint, typecheck and the touched tests; browser
  check of the dialog pin and the Edit row on the strip and the kabuto, with
  screenshots
- [ ] Draft PR to `main`
