# Draw pattern in Fold, and the folded figure in the pattern modal

## Goal

Two follow-ups to the crease pattern editor modal
(`implementation-plans/crease-pattern-editor-modal.md`, #844 and #847). Today it
opens from the Diagram only, and it leaves folding out. Zach, 2026-12-23:

> 1. I want to add this functionality to the fold workspace so you don't have to
>    "Send to edit" and then "import" and instead can just edit and add a step by
>    drawing in modal
> 2. I want to be able to select + render folded figure in the modal

So:

1. In Fold, draw the next step's crease pattern on top of the step on screen, and
   add it as a step, without going through Edit.
2. In the modal, from Fold and from the Diagram, select creases and fold them
   into a folded figure, as in Edit.

**Status, 2026-12-23: Draw pattern… in Fold is built. The folded figure and Edit
pattern… are designs.** Zach said of the boards "designs look good", so the
decisions at the end stand as recommended. The boards are on the canvas "Draw
pattern in Fold, and the folded figure"
(https://claude.ai/artifact/9qrBWe4Xrn6R1aT2qgsaKd). They are screens of the
running app with the new parts drawn in; their example is a bird base drawn on a
preliminary base.

## Approach

### 1. Draw pattern… in Fold

**Where it is.** "Draw pattern…", with the Diagram's words and
`DrawPatternIcon`, sits just before "Import CP…" everywhere Import CP… is: Fold's
header and its ⋯, the Fold menu, a step card's menu, and the ⋯ menu on a phone.
Import CP… and Send to Edit stay. Its tooltip, "Draw the next step's whole crease
pattern", tells it from the Collapse tool, which draws on the folded model.

It is off where Import CP… is off, and also when a later step was made with a
newer Ori Studio, so that nobody draws a pattern that then cannot go in.

**What opens.** The modal, over Fold, on the crease pattern of the step on
screen: its folds red and blue, its unfolded creases as auxiliary lines. The
title reads "Draw pattern | Step 5 from step 4" and the button says "Add step".
On an empty sequence it opens on the sheet's outline, "from the flat sheet". Part
way through a sequence the title also says that the later steps fold again, as
Import CP… does today.

**Add step is off,** and says why, while:

- nothing has changed;
- there are foldability errors (Zach's rule for the modal). Errors the step
  already had when the modal opened do not count (D5);
- the paper's edge is not the one the modal opened with. Lines drawn off the
  paper do not count either way, and never land.

**What lands** is one **Collapse** step that holds only what you changed:

- a crease drawn as a mountain or a valley folds;
- a fold you erased, or made auxiliary, opens;
- a new auxiliary line becomes a crease mark;
- an erased precrease changes nothing, because the paper keeps it.

Its card says "Collapse" when something folds, "Unfold" when it only opens folds,
and "Precrease" when it only adds crease marks. Fold has all three words already.

Import CP… lands differently: its step replaces the whole pattern, so every
crease counts as that step's, and a later change to an earlier step stops there.
A drawn step lands that way only when a Collapse cannot hold it:

- the step on screen is 3D (a Collapse takes flat paper);
- Import CP… inside the modal replaced the drawing;
- some lines are unassigned, so the layer order has to decide their direction.

**Part way through a sequence** it goes in after the step on screen and the later
steps fold again, with the question Import CP… asks today if any of them change.

**Several layer orders.** Paper still joined by creases you left alone keeps its
layers as they are. Where that leaves one order, the step lands and nothing is
asked. The Layer order dialog opens on top of the modal only when
layers meet anew and can lie in several ways; it opens on an order that keeps the
rest. If no order keeps the rest, all of them are offered.

**Cancel, or Back, in either of those** returns to the drawing with nothing lost.

**If the engine turns the pattern down,** the modal stays open and says why next
to the button, in Import CP…'s words. Where the search for an order ran out, it
offers Search longer. Unassigned lines that leave several orders are refused with
what to do about it: make them mountain or valley.

**Afterwards** the new step is on screen and its card has the focus. One undo
takes it away.

**Edit pattern…** opens the modal again on a step that was made from a pattern (a
Collapse or an import), from the Step pane and the card's menu. Its button says
"Apply". The step changes in place, and the later steps fold again. A step linked
to a pattern in Edit does not have it: it has Open source CP and Update from CP.
This is an extra that Zach did not ask for, so it comes last.

### 2. The folded figure in the modal

**Folding** works as in Edit. Fold is the last button on the canvas bar (in the ⋯
menu on a phone), and its key is G. With creases selected it folds those. A whole
sheet selected gets a small bar with Fold and Fold with layer order… (Shift+G).

**One difference:** with nothing selected, Fold takes the whole sheet, where Edit
greys it out. A selection that closes off no paper counts as nothing. Without
that, G right after changing one crease would fold only that crease, which in
Edit is an error. If the modal holds no sheet or several, Fold is grey and gives
the reason the main button gives.

**The figure lands beside the pattern,** and below it on an upright phone. The
view slides just far enough to show both and keeps its zoom. It zooms out only
when both do not fit. The figure shows the model as the step will: the same side
up, the same way round, in the workspace's own paper colours.

**It is Edit's figure.** It lands unselected. Click it, with no drawing tool in
hand, to select it; drag it; use the same handles. Its bar has Flip, Style,
Another solution, Layer order… and Delete. Hold still, Export, Duplicate and the
Properties pane stay in Edit.

**Drawing on** leaves the figure behind, faded, as in Edit. On its bar Refold then
takes the place of Another solution and Layer order…, which mean nothing for an
old fold. Added beside them, as in Edit, it would put Delete under the pointer as
soon as the fold lands, and wrap the bar onto two rows on a phone.

**One at a time.** Folding again puts the new figure where the old one stands,
with its side and its style. The old one stays until the new one is ready, so a
fold that fails or is stopped loses nothing.

**While it folds,** Edit's "Folding…" message shows with its Cancel.

**Escape** stops a fold, then puts down the tool, then lets go of the figure, and
only then closes the modal. Delete takes a selected figure before creases, and a
click on empty canvas lets go of it.

**Foldability errors** do not stop Fold. It asks first, as Edit does ("Detected
errors in flat foldability. Continue to fold?").

**The step takes the order you saw.** When the figure is up to date, folds the
whole sheet and has a layer order, that order goes with the step, and Add step
does not ask again. In the Diagram a new layer order is a change of its own:
Apply keeps it even when no crease changed, and closing asks before losing it.

**Undo** covers every change to the figure in line with the creases: fold, refold,
flip, style, another solution, layer order, move, turn, resize, delete. Import CP…
in the modal takes the figure away with the pattern it was folded from, and one
undo brings both back.

**It is not saved.** The figure lives as long as the modal is open.

**Flat patterns first.** A pattern with folds short of 180° makes a 3D figure,
which has a bar of its own (Other side, Reset view, Set upright), an orbiting
camera and a refusal dialog. Until that is built, Fold is grey for those patterns
and says why.

### 3. How Draw pattern… is built

All paths are under `apps/web/src/` unless they start with `crates/`.

**The opener** is `fold/pattern/drawFoldPattern.ts`. It asks Fold's own verb
whether a step can go in here, waits for the step on screen, takes the pattern
Send to Edit sends, and opens the modal with `surface: 'fold'`. The pattern is
read in the modal's own kernel (`stepPattern.ts`), which also runs the
foldability check on it: its findings are the errors the step already had
(`known` on the modal's gate).

**The comparison** is `fold/pattern/drawnChanges.ts`, pure.

- It compares **stretches along each line**, never segment ends or ids: drawing
  across a line cuts it in two, and deleting can join two pieces.
- It reuses the Collapse tool's own stretch code
  (`fold/creaseCollapse/creaseCollapseStretches.ts`).
- A fold drawn along an auxiliary line leaves both lines; the fold wins. A line
  at 0° counts as opened, and one at 180° is sent without an angle.
- It says whether the edge moved, since a Collapse knows no border and would
  drop that without a word, and whether any line is unassigned.
- The button asks it on every edit, so its answer is kept until the lines change.

**Landing it** is `fold/pattern/landDrawing.ts`. The changes go to `collapseOpen`,
and the op it answers with to `addFoldStep`, which is how Turn over adds its
step: it appends or inserts, and asks the insert's question. An import goes
through Import CP…'s flow (`fold/io/foldImportFlow.ts`), as the pattern's FOLD
text with the origin `project_cp`. Nothing lands if the folding sequence has
changed under the modal. Stop, or Back, while it works withdraws the Layer order
dialog or the insert's review and writes nothing.

**The layer order that stays** is the engine's (`kept_order` in
`crates/oristudio-fold/src/import/keep.rs`), asked for with `keepOrder` on
`collapseOpen`, as the Collapse tool asks for it too. Paper joined by creases
older than the step moved as one, so its faces are stacked as they were, the
other way up where it turned over. Those pairs go to the order search as fixed.
Without this, adding one crease mark to a design with several orders asked for
its layer order again, and showed another model than the one on screen. The rule
in full is in `fold-keep-still-layers.md`.

**Dialogs on top of the modal.** `CpEditorMount` comes before `FoldImportOverlay`
in `App.tsx`. They share a z-index, so the later one is on top.

**The header.** Fold's row gives up Repeat first (it is also on the rail and in
the Fold menu), below about 1280 px, and holds the rest down to about 1160 px.

**The step's words** come from the op's lists (`collapseEffect` in
`fold/document/foldSequenceDocument.ts`), so a Collapse that only opens folds, or
only adds crease marks, says so wherever it is named. That includes those already
in a file. In the Diagram such a step has the words but no lines on its picture,
as before.

**Edit pattern…** needs the refold to replace a step, and today it can only put
one in before another (`fold/document/foldRebase.ts:344-380`). The step keeps its
id, every branch after it folds again, and the same review asks, in words that do
not say "Insertion". A Collapse is compared with the step before it again, and
passes on its own `heldAt`, or the model would jump on screen. An imported step
stays an import: it holds a turn and a side that a Collapse cannot.

### 4. How the figure is built

**A second engine session of the modal's own**, never the drawing's, because
stopping a fold closes its session. `createPatternEngine`
(`diagram/capture/ownedPatternSession.ts:24`) is that already: it opens on the
first fold and again after a stopped one, and counts its own figures. It moves
somewhere shared.

**Its own tables.** Edit's scene and auxiliary-line tables are keyed by handle
number alone (`cp-workspace/folded/foldedFlatScenes.ts:49`,
`useFoldedFlatAux.ts:156`), and every engine counts its handles from 0, so the
modal's figure could show or free one of Edit's. Those tables take an engine.

**The fold itself comes out of Edit's store.** It is one closure in
`store/workspaceStore/slices/creasePatternSlice.ts:3474-4055`. The part from a
fold to a figure entry becomes a function over an engine and a document in
`cp-workspace/folded/`, and Edit's slice calls it too. The modal's folds run
through `withFoldInFlight` with `ownEngine`
(`store/workspaceStore/foldRuns.ts:131`), so the "Folding…" message, its Cancel
and Escape know them.

**The figure in the modal's state.** Every undo entry carries it, and entries
where only the figure changed are allowed (`cp-editor/cpUndo.ts:125-146` throws
on them today). Handles are let go with the entries that drop off. The figure
keeps its source and its solution number, so a lost handle can be made again, and
an order only when it was chosen in the Layer order dialog: an order given to a
fold leaves Another solution nothing to find.

**After an undo, the engine goes back too.** Before any verb, the handle steps to
the solution the picture shows. Edit does not do this. In the running app, undo
of Another solution showed "1 of 2", and the next Flip made it "2 of 2" again.
That is a fix of its own in Edit.

**What G folds.** `resolveFoldRoute` for the selection when its lines make at
least one closed loop, otherwise the lines of the one sheet in the sheet index.

**The canvas** draws the figure from plain data already. `CpEditingSurface` takes
it in its extras, with `facePick`, `onTextCreate` and `onTextCreateBox` made
optional; `cpDocumentHandle` stays null; `useFoldedFlatAux` is told which engine
to ask. `CanvasObjectOverlay` is mounted as Edit mounts it, and the move, turn
and resize maths comes out of `cp-workspace/folded/useFoldedFigures.ts:705-731`
as a pure function.

**The bars.** `foldedFigureActions` drops Hold still, Export, Layer order… and
Refold when their callbacks are left out; Duplicate and Another solution become
optional the same way. The held-face row is passed in, not read from Edit's
store. The bar goes into the dialog's own layer (`useFloatingLayer`), or it is
drawn behind the modal. The sheet's bar is a small new component over
`selectionFoldActions` and `resolveSelectedSheet`, since Edit's
`CpSelectionToolbar` is tied to the store.

**Keys.** G and Shift+G act in the modal, and Hold still stays silent: today the
three come as one set (`cp-workspace/editing/cpEditingShortcuts.ts:29-35`).
Escape and Delete get their order in `components/cp-editor/CpEditorDesk.tsx` and
`CpEditorModal.tsx`, after Edit's own
(`components/panels/CreasePatternPanel.tsx:602-628`).

**Side, turn and held face** come with the request. The modal is not told them
today, and a new figure always lands front side up, which can be the mirror of
what the step then shows.

**Beside or below.** `placeFoldedFigureBesideCp` places it beside; below is a
second small function. The upright angle comes from the modal's own view.

**The order goes with the step** as a record made from the figure, the way
`diagram/capture/captureHold.ts:238-257` makes one. The Diagram's commit captures
with it, and no longer calls an unchanged pattern with a new order "unchanged"
(`diagram/pattern/commitPattern.ts:122`). Fold's commit restores it on the faces
of the Collapse #817 opens, and lands that. A figure with no layer order never
hands one over.

### What was tried for the design

In the running app, on 2026-12-23, with scripts outside the repo. One example
each, so these show that the route works, not how often it does.

- **The bird base as one Collapse.** Drawn on the preliminary base, compared with
  it and handed to the engine: 4 creases opened, 12 added, one layer order. It
  lands and commits as step 5, on a desktop page and on a phone page.
- **The modal over Fold.** The step's own pattern opens in it (27 ms to read the
  step), with the unfolded creases as auxiliary lines.
- **The Layer order dialog over the modal,** with a letter fold, which has two
  orders. As the app is today it opens underneath. With the modal mounted first
  it opens on top and has the keys, and Cancel gives the drawing back unchanged.
  Back closed the modal under the dialog, because nothing had told the modal that
  a step was being added.
- **The figure on the modal's canvas.** Handed Edit's figure as plain data, the
  modal's canvas draws it, faded when out of date, and Edit's selection box and
  bar appear over it. The buttons were not wired.
- **Folding part of a pattern, in Edit.** One crease of the bird base gives "The
  faces of this crease pattern could not be worked out." Three lines that close a
  triangle fold as a figure of their own.
- **Room.** At 1440 × 900 the pattern and the bird base fit side by side at the
  modal's opening zoom (93%), and on a 390 × 844 phone one above the other. The
  figure's bar is 332 px wide on the phone. With Refold added it wraps onto two
  rows; with Refold in the place of the other two it is 232 px.
- **Fold's header,** measured in 20 px steps. The row folds into ⋯ at 1100 px
  today, at 1280 with Draw pattern… added, and at 1160 with Repeat gone too.

Not tried for the figure: folding in the modal's own session, a pattern of
several hundred creases, the desktop app, and Safari.

### How long Draw pattern… takes

Real designs in the running app on an M1 Max, on 2026-12-23, one run each.

| Creases | Open the modal | Compare, on each edit | Add one crease mark | The same design through Import CP… |
| --- | --- | --- | --- | --- |
| 200 | 0.4 s | 1 ms | 0.3 s | 0.5 s |
| 400 | 0.4 s | 1 ms | 0.4 s | 0.5 s |
| 600 | 0.4 s | 2 ms | 0.9 s | 1.2 s |
| 1,200 | 0.4 s | 1 ms | 1.3 s | 1.9 s |
| 2,000 | 0.4 s | 3 ms | 4.2 s | 5.0 s |

### Order and size

Three pull requests, each ready for Zach's QA before the next starts.

1. **Draw pattern… in Fold.** Built.
2. **The folded figure in the modal**, flat patterns, in Fold and the Diagram.
   About 5 hours.
3. **Edit pattern… in Fold.** About 2 hours.

3D figures come after that, if they are wanted.

The hours are agents at work, from the start to a pull request ready for QA. They
come from the modal itself: its 39 build steps took 13.5 hours from the plan to
the last pull request, and these two have 12 and 3 pieces of about the same size.

### Decisions

Each stands as recommended (Zach, 2026-12-23: "designs look good").

- **D1. A drawn step is a Collapse that holds only the changes**, and lands as an
  import only where a Collapse cannot hold it.
- **D2. With nothing selected, Fold folds the whole sheet** in the modal. Edit
  greys it out, and the modal's keys were to be Edit's.
- **D3. One figure at a time.**
- **D4. The step takes the layer order of the figure you see**, without asking
  again.
- **D5. Errors the step already had do not block Add step.** This is an exception
  to "always block on foldability errors for now". 128 of 8,335 flat states in
  local Fold files have such errors, all in three imported designs and all from
  rounding (`implementation-plans/fold-collapse-foldability-markers.md`). Without
  the exception, nothing can be drawn on those steps.
- **D6. Repeat leaves Fold's header first** when the row is too narrow.
- **D7. Flat patterns first**, 3D figures later.
- **D8. Edit pattern… for Fold's steps**, as the third pull request.

## Affected Areas

- `crates/oristudio-fold/src/` (`import/keep.rs`, `collapse.rs`, `unordered.rs`)
  and `crates/oristudio-fold-wasm/src/io/`: the layer order that stays.
- `apps/web/src/fold/pattern/` (new), `fold/foldActions.ts`, `fold/stepWords.ts`,
  `fold/stepSentence.ts`, `fold/sequence/`, and `fold/document/foldRebase.ts` and
  `foldSequenceEdits.ts` (Edit pattern… only).
- `apps/web/src/components/fold/`: `FoldHeader`, `FoldActionIcon`, `FoldStepPane`.
- `apps/web/src/cp-editor/`: `cpEditorGateway.ts`, `cpEditorCommit.ts`,
  `cpUndo.ts`, `privateCpEditor.ts`, and a new module for the figure.
- `apps/web/src/components/cp-editor/`: `CpEditorDesk`, `CpEditorView`,
  `CpEditorModal`, `CpEditorCommitButton`, and the sheet's bar (new).
- `apps/web/src/cp-workspace/`: `folded/`, `editing/`, `canvasObjects/`,
  `toolCatalog/patternEditorTools.ts`.
- `apps/web/src/store/workspaceStore/slices/creasePatternSlice.ts`, which gives
  up the fold.
- `apps/web/src/diagram/pattern/`, `diagram/capture/` and
  `diagram/fold/foldDiagramSentence.ts`.
- `apps/web/src/App.tsx`, `menus/`, `commands/menuActions.ts`,
  `lib/workspaceCapabilities.ts`, `lib/layerOrder/layerOrderRequest.ts`.
- `apps/web/src/analytics/`, `docs/analytics.md`, the locale files.

## Checklist

- [x] Boards for both on the canvas, desktop and phone
- [x] Both designs read against the code by three agents, and corrected
- [x] Decisions D1 to D8 (Zach)
- [x] #817 merged

**1. Draw pattern… in Fold**

- [x] The modal takes `surface: 'fold'`, known errors, and a button that sees the
      pattern and its edge
- [x] The comparison, tested on the real engine: folds, opened folds, marks,
      angles, cut and joined lines, a rectangle and a polygon
- [x] The opener, and landing a Collapse at the end, part way through, and on an
      empty sequence
- [x] The three cases that land as an import, one test each
- [x] The modal under Fold's dialogs, with Cancel, Back and Escape in each
- [x] Several layer orders, through #817's dialog
- [x] The layer order that stays where paper does not move
- [x] The words when the engine turns a pattern down, and on the step's card
- [x] The verb in the header, the menus, a card's menu and on a phone; Repeat's
      new place
- [x] Analytics, strings in every language
- [x] Timed on real designs of 200 to 2,000 creases
- [x] Checked in Chromium and WebKit, and on a phone-sized page
- [ ] Checked in the Mac app and on a real phone

**2. The folded figure in the modal**

- [ ] The fold out of Edit's store, with Edit's figures unchanged
- [ ] The modal's session that folds, with tables of its own
- [ ] The figure in the modal's state and undo, with handles let go
- [ ] Drawn, selected, moved, turned, resized and deleted
- [ ] Its bar and menu, the sheet's bar, the Fold button and the keys
- [ ] Placed beside or below, on the step's side, with the view that shows both
- [ ] The Layer order dialog on the figure
- [ ] The order that goes with the step, in the Diagram and in Fold
- [ ] A stopped fold, a failed fold, no layer order, and a very large pattern
- [ ] Analytics, strings in every language, help
- [ ] Checked in Chromium, Safari, the Mac app and on a phone

**3. Edit pattern… in Fold**

- [ ] The refold replaces a step, with the same review
- [ ] Edit pattern… on Collapse and imported steps, in the Step pane and the
      card's menu, and not on linked ones
- [ ] Checked with later steps that change, break and stay the same
