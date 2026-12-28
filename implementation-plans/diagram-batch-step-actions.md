# Diagram: batch step actions and drag to reorder

## Goal

In the Diagram's Steps view, let people select several steps (and turns) and
act on them together, and drag one step or a group of steps to a new place.

- With two or more entries selected, the **Step pane** shows what the selection
  can do together instead of one step's editor: Delete, Refresh Pictures,
  Duplicate, Position, and Reset Layout.
- The card menu, the Delete key and Option+arrows act on the whole selection.
- Dragging a selected card moves every selected entry. The drop is one undo
  step, and the moved entries stay selected.

Designs: <https://claude.ai/artifact/RDWjYeifUiaBuvoqK3KnRQ>. It has seven
boards: today, four steps selected, four Step pane cases, the right-click menu,
a drag in progress, after the drop, and a working prototype. The prototype's
**Drag preview** tweak switches between the two drag styles in D3.

Status: building. On 2026-12-14 Zach took every recommendation below, with
one addition to D3: when several entries are dragged, the picture under the
pointer is a stack of cards, as the Fold pull flow draws a merged run.

## Approach

### What exists today (verified in code)

- **Selection is one id.** `diagramSelectedStepId` (`store/workspaceStore/types.ts:2542`)
  is view state: not in history, not saved, reset in `discardDiagramState`
  (`diagramState.ts:383-410`). Every change goes through the private
  `selection()` builder (`slices/diagramSlice.ts:207-218`). That builder clears
  the annotation and part selection, closes the detail for null or a turn, and
  closes the pattern picker.
- **About fifteen places read the selected id.** The main ones are the Step
  pane, `bindStepActions`, the detail, the Pages view and Layers, the pane
  reveal, the current page, Annotate, the clipboard, and where adds land
  (`insertionIndex`, `diagramDocument.ts:2096`).
- **Batch delete already exists below the UI.** `deleteDiagramSteps` and
  `confirmDeleteDiagramSteps` take arrays, ask once ("Delete {{total}} steps?"),
  and commit once. All five callers pass `[id]`.
- **Batch refresh nearly exists.** `refreshAllDiagramSteps()`
  (`capture/captureQueue.ts:59`) gives a queue with progress
  (`diagramRefreshAll`, since `diagramStepsRun`, which Copy view from shares:
  `diagram-batch-copy-view.md`), Stop, one undo entry and a summary toast. It
  needs an explicit id set.
- **Reset Layout takes ids.** `resetStepPlaces(document, ids)`
  (`document/stepPlace.ts:123`) already takes ids and skips turns and locked
  steps.
- **Move and duplicate handle one entry.** `moveStep`, `moveDiagramStep` and
  `duplicateStep` take one id. No helper moves several entries.
- **Modifier keys never reach selection.** `StepCard` calls `onSelect(id)` and
  drops the event (`ui/steps/StepCard.tsx:105`).
- **Key gaps.** Cmd+A has no Diagram meaning: it falls through to TreeMaker's
  `selectAll` (`commands/menuActions.ts:838-854`). Shift+arrows are free in
  the `diagram` scope.
- **No drag library, and no grid drag.** Every drag in the app is hand-rolled
  with pointer events. `hooks/useLongPressReorder.ts` explains why it is not a
  library: it covers one list, with no grid and no virtualization. The Steps
  grid is virtualized: rows are keyed by their first entry, and a card can
  unmount mid-drag.
- **Every document edit runs the page rules.** `commit` runs
  `retainPageCounts → followPageArrangements → settlePlaces`, and posts one
  "moved home" notice. A batch verb that calls `commit` once inherits all of it
  in one undo step.
- **The file format needs nothing.** Order is the `steps` array order.

### Selection

- **New state.** `diagramSelectedStepId` stays as the *primary* entry: the
  caret, the one the pane reveal and the detail follow. Two scoped keys are
  added and reset in `discardDiagramState`:
  - `diagramSelectedStepIds` (the set)
  - `diagramSelectionAnchorId` (where Shift ranges start)
- **One setter.** Every change goes through a widened `selection()` builder
  that keeps its side effects. Invariant: the set is empty or contains the
  primary, and a single selection is `[primary]`. Readers that only care about
  one step keep reading the primary unchanged.
- **Pure rules, unit-tested in Node.** The press, range, step and all rules
  live in `lib/steps/stepSelection.ts`. They are extracted from the References
  browser's `diagram/references/referencesBrowserSelection.ts` and made id-based. The
  References browser moves onto the shared core in the same PR if the change is
  mechanical; otherwise it gets a follow-up card. (D1)
- **Reconcile.**
  - Delete: unchanged. The selection collapses to `deletedNeighbour`.
  - Undo and redo: prune ids that no longer exist. If the primary is gone, the
    last remaining id becomes primary. What is kept stays in the diagram's
    order, which an undo or a redo of a move changes.
  - Cmd on the primary takes it away and gives the caret to the entry still
    selected nearest it, the later of two as near, so the grid stays near the
    press instead of scrolling to the end of the selection.
  - Opening a step, entering Annotate or Pose, or switching to the Pages view
    collapses the set to the primary.
- **Grid.**
  - `StepsGrid` passes the press modifiers to an `onPress(id, {toggle, range})`.
  - The listbox gets `aria-multiselectable` and each card `aria-selected`.
  - While several are selected, selected cards hide their corner verbs. They
    act on one card, and a press on them would be ambiguous.
- **Keys**, all through the shortcut registry, with no panel listeners.
  - New `diagram.extendSelectionEarlier` / `Later` on Shift+←/↑ and Shift+→/↓.
    With nothing selected they go on from the focused card, as plain arrows do.
  - A Diagram branch for `edit.selectAll` (Cmd+A, and Edit › Select All).
  - Escape's ladder still ends by clearing the selection.
  - Delete/Backspace and Option+arrows act on the set (below).
- **Right-click.** Inside the set it keeps the set and opens the batch menu.
  Outside the set it selects that card alone, as today (`useDiagramStepMenu.ts:58-60`). (D8)
- **Where adds land.** Add step, Upload, and References or Fold pulls land
  after the *last* selected entry, and the new entry becomes the only
  selection. (D7)

### The Step pane with several entries

- **A new composition branch.** `DiagramStepPanel` shows one of: nothing
  selected, a turn, one step (today's pane), or `DiagramBatchStepPane` (new,
  with its own CSS module).
- **Verbs.** They come from a React-free catalog,
  `diagram/actions/diagramBatchActions.ts` (plain descriptors, same shape as
  `foldedFigureActions.ts`). Its store bindings live in
  `diagram/useDiagramBatchActions.ts`. The catalog also feeds the batch
  context menu (`diagramBatchMenuItems`), so the pane, the menu and the keys
  agree.
- **Header.** It reads like "Steps 6–8, 10" (with "· 1 turn" when turns are
  selected), or "12 steps" past three runs. The ranges come from a pure
  `formatStepRanges` with i18n plurals.
- **Selection: Duplicate N Steps, Delete N Steps.** Named rows, the pane's
  first section, Delete in the danger tone and set apart by a rule. Nothing
  above them comes or goes with a click.
  - Duplicate N Steps: hidden if any selected step or turn is locked. The
    pane's note names them.
  - Delete N Steps asks first, as the menu and the Delete key do.
  - Changed in QA (2026-12-15): they were two icons in the header, as the
    one-step pane has, and were missed; the pane read as Position alone. The
    header keeps the one-step header's height without them.
- **Order: Position [6] of 28.** The field starts at the first selected step's
  number. Typing a number moves the block so its first step becomes that
  number; a split selection gathers there. Same commit, blur and Escape rules
  as today's header field (`DiagramStepHeader.tsx:62-103`).
- **On the Page: Reset Layout.** Shown only when a selected step has a hand
  placement.
- **Picture: Refresh N Pictures.** It counts only the selected steps that can
  refresh: cp and fold links that are behind. References steps never refresh.
  The row is hidden when the count is 0. Since `diagram-batch-copy-view.md` it
  also takes linked flat pictures that keep no faces on the paper, as one such
  step's own Refresh does; Refresh all still leaves those.
  - Steps that need Pose Again are left out, and the row's hint names them with
    the existing `onlyPoseAgain` copy.
  - While a run is going, the row reads "Stop Refreshing (1 of 2)". It is the
    same queue as the header's "Refresh out-of-date steps", one run at a time.
  - It is the pane's last section. When a run ends, the section can go with
    its Stop row, and nothing slides up under a late click on Stop. The links
    are checked in the background, as the grid's are.
- **Left out of v1, with reasons** (D2):
  - Show as and Side: the pose controller has no `joinEntry`, so each step
    would be its own undo entry.
  - Export selected: `prepareStepFiles` has no subset option, and Export
    Picture opens one dialog per step.
  - Remove Pictures, Start a New Page, Update Enlarged: easy, but rarely needed
    in bulk.
  - Instruction text: makes no sense across steps.

### Batch verbs in the document and the store

Each verb below is one `commit`, so one undo entry, with a plural label.

| Verb | Document function | Store action | Notes |
|---|---|---|---|
| Delete | `removeSteps` (exists) | `confirmDeleteDiagramSteps(ids)` (exists) | Wire the set into the pane, menu, key, and card trash on a selected card. |
| Duplicate | new `duplicateSteps(doc, ids)` | new `duplicateDiagramSteps(ids)` | Each contiguous run's copies follow that run. Turns are copied too, but never right after a turn: a run from turn to turn is copied without its first turn, and a lone turn not at all, so turns alone offer no Duplicate (one step's Duplicate copies no turn either). Locked steps refuse (D6). The copies become the selection. Copies get `breakBefore: false`, as today. |
| Move (drag, Position, menu) | new `moveSteps(doc, ids, beforeEntryId \| null)` | new `moveDiagramSteps(ids, beforeId)` | Gathers the ids in document order before `beforeId` (D4). Locked entries move. Returns the same document for a no-op, so nothing is recorded. |
| Move one place (Option+arrows, Move › Earlier/Later) | new `nudgeSteps(doc, ids, ±1)` | via `moveDiagramSteps` | Each run moves one place. Disabled when the first (or last) selected entry is already at the edge. |
| Position field | `indexForStepNumber` widened to a block | via `moveDiagramSteps` | Lands just before the step that will follow, as today. |
| Refresh | — | `refreshDiagramSteps(ids)` (generalized `refreshAllDiagramSteps`) | Keeps the one undo entry, the progress, Stop and the summary toast. |
| Reset Layout | `resetStepPlaces(doc, ids)` (exists) | new `resetDiagramStepPlaces(ids)` | Skips turns and locked steps, as today. |

Two page rules change, and both need tests:

- **Moved steps leave their page as the gesture says.** `retainPageCounts`
  infers which steps moved from the two orders, by the heaviest increasing run.
  When a block of K steps passes M steps with K > M, it reads the M steps as
  the ones that moved, which is backwards for a drag (`pageCounts.ts:159-200`).
  `moveSteps` passes the moved ids, so the dragged steps are the ones that
  leave and join pages. Single moves (K = 1) are unaffected.
  - As built: every order edit notes what it picked up
    (`document/orderGesture.ts`), one step's `moveStep` included, and the note
    is only read for the document it was made from. Where one step swaps with
    the step beside it, the orders read either way, so a rule decides: a
    counted page's first step keeps its place (rule 6, as before); else, where
    a page break is involved, the step the user moved is the one that moved
    (D5); else the swap reads as the orders always read it. A property test
    pins that one step's moves on counted pages are exactly as before.
- **Page breaks stay where they were (D5).** Today "Start a New Page Here"
  travels with a moved step and vanishes with a deleted one. Counted pages
  already keep their count in place, and `stepToTurn` hands the break on. With
  D5, a move or delete passes the break to the step that takes its place, and
  a step that lands mid-page does not start a new page.
  - As built, Move Earlier or Later on a page's first step moves it off the
    page's start, which passes to the step after it: `s0 s1 s2 | s3 s4` gives
    `s0 s1 s3 s2 | s4` (Earlier) and `s0 s1 s2 | s4 s3` (Later). Moving it
    twice gives the same pages as moving it two places at once. One
    exception: a page whose first step also has its own count keeps that
    step, count and break together, in a swap (rule 6).

Known and unchanged: step numbers typed into instructions ("Repeat steps 5-8
behind") do not follow a move. That is true of single moves today. See D10.

### Drag to reorder

- **Pointer events, not HTML5 drag-and-drop and not a library.**
  - HTML5 drag never fires for a finger on iOS, and dies when the source card
    unmounts.
  - A pointer drag fires no HTML5 drag events, so the existing file and picture
    drops (`useStepPictureDrop`) are untouched.
  - The start logic of `useLongPressReorder` (4 px on a mouse, 400 ms hold
    with 10 px slop on touch, non-passive `touchmove`, refused `contextmenu`,
    `consumeClick`) moves into a shared helper, so both drags use it.
- **Gesture.** `components/ui/steps/useStepsGridDrag.ts` captures the pointer
  on the listbox, which is always mounted, and never on a card.
  - Pressing a selected card drags the whole set.
  - Pressing an unselected card selects it alone and drags it.
  - A plain click on a selected card, with no drag, collapses the set to that
    card on release, as Finder does.
  - Presses on the card's own buttons are ignored.
  - After review: a second finger's press is ignored (it is not the primary
    pointer), so a finger's drag carries on through it. Any other press while
    a drag is in hand (the mouse again after a release that never came, a pen
    beside a finger) gives the drag up, as Escape does, then is a press of its
    own. No drag outlives its press: its line, picture, Escape and edge scroll
    all go with it.
  - After review: the unselected card a drag picks is not revealed. It is
    under the pointer, so a row the view cuts off no longer scrolls into view
    as the drag starts.
- **Drop target from geometry.** A pure `lib/steps/dropTarget.ts`, with Node
  tests:
  - pointer → content offset → row via the virtualizer
    (`getVirtualItemForOffset`) → column from the track width;
  - the left or right half of a card picks the gap (top or bottom half in one
    column);
  - the result is "before entry X", or the end;
  - a gap that changes nothing yields no target.
- **Look** (D3).
  - The dragged cards dim in place.
  - A ghost of the pressed card follows the pointer, below and right of it,
    turning back where it would leave the window. With several entries it
    is a stack: one card edge behind it for two entries, two for more, the
    same edges `DiagramPullCard` draws for a merged run in the Fold pull flow
    (`data-stack`, shared rather than copied: both modules read the theme
    tokens `--card-stack-one` and `--card-stack-two`), and a count badge. It is
    portaled, `position: fixed`, `pointer-events: none`, and built from data
    (`useStepPictureUrl`), since a source card may unmount and a cloned canvas
    comes out blank.
  - The target gap shows the existing insert-gap line, without the "+".
    StepsGrid gains gap positions for the end of a row and after the last card.
    `.insert:hover` is off while dragging.
- **Edges.**
  - A `requestAnimationFrame` edge scroll of `.panel-body`, in the shape of the
    removed `093f5e7a8`, as `lib/pointer/edgeScroll.ts`. The target is
    recomputed after each scroll: each step of the edge scroll, and (after
    review) the box's own scroll event, so a wheel or trackpad scroll mid-drag
    moves the line too.
  - Escape cancels through `registerDiagramGestureCancel`.
  - A release outside the grid cancels; a release on a no-op gap does nothing.
  - The click that ends a drag is swallowed.
  - Cards get `user-select: none` and `-webkit-touch-callout: none`.
  - The Diagram's `onContextMenu` respects `defaultPrevented`, for Android: it
    is the first line of `useDiagramStepMenu`'s handler (moved there from
    `DiagramPanel.tsx` when the waves merged), and the panel passes that
    handler straight through.
- **After the drop.**
  - One `moveDiagramSteps` commit: one undo entry, labelled "Move steps".
  - The moved entries stay selected, and focus returns to the primary card.
  - Steps whose page place changed are sent home by the existing rules, with
    the existing single notice.
- **Touch (D9).**
  - On tablets, a long press on an already-selected card starts a drag; on
    another card it still opens the menu. The Pages view is unchanged: it
    has no drag in v1.
  - Phones get no drag: they use Position and Move › Earlier/Later.
  - Selecting several on touch (a Select mode) is later.
  - After review: a pen follows a finger's rules (`armsByHolding` in
    `hooks/usePressDrag.ts`). On a touchscreen it pans as a finger does, so it
    holds to drag, and only a selected card; its stroke from any other card
    scrolls. A graphics tablet's pen holds too. The phone tool sheet's
    favorites reorder (`useLongPressReorder`) starts from the same helper, so
    a pen holds to reorder there as well.
  - A long press on a selected card that lets go where it held, never moving
    past a finger's slop, opens that card's menu (its set's, for several):
    the long press keeps the menu it opens on any other card, and moving
    drags (`onMenu` in `useStepsGridDrag`, `openStepMenuAt` in
    `useDiagramStepMenu`). Settled when the waves merged: as built, a finger
    on Android could no longer reach a selected card's menu by a long press.
- **Pages view.** No multi-select or drag in v1. Its Cmd-press already means
  "go straight to the part", and Shift locks the drag axis
  (`usePagePlacement.ts:413-416, 652`).

### Analytics

Two new events in `analytics/events.ts` and `trackDiagram.ts`, with enums and
bucketed counts only:

- `diagram steps acted on` — `action`: delete | duplicate | refresh |
  reset_layout; `count_bucket`; `via`: pane | menu | keys.
- `diagram steps reordered` — `method`: drag | keys | position | menu;
  `count_bucket`; `gathered` (bool).

Single-entry moves report the second event too, since nothing counts them
today. The Delete key goes through `handleMenuAction`, which already counts it,
so the key path adds no second delete event.

### Decisions (answered 2026-12-14: every recommendation)

| # | Question | Recommendation | Other option |
|---|---|---|---|
| D1 | How do people select several? | Finder rules: click selects one; ⌘/Ctrl-click toggles; Shift-click selects a range from the anchor; ⌘⇧-click adds a range; Shift+arrows extend; ⌘A selects all; Escape clears. Steps view only. | — |
| D2 | What does the batch pane offer in v1? | Delete, Duplicate, Position, Refresh N Pictures, Reset Layout. Each is hidden when it can't act. | Add Show as/Side now, with one undo entry per step until the pose controller can join entries. |
| D3 | What do you see while dragging? | **A line in the target gap.** Cards stay put and the selection dims. Cheaper, and it can't shuffle the grid under the pointer. Several entries drag as a stack of cards (Zach, 2026-12-14). | Cards slide apart to show the result live. More work with the virtualized rows. Both are in the prototype. |
| D4 | Where does a split selection (6–8, 10) go on a drop? | It gathers into one block, in document order, at the drop point. | — |
| D5 | Where does a moved or deleted step's "Start a New Page Here" go? | It stays at its place in the sequence and passes to the next step, as counted pages and Make Turn already do. This also changes single moves and deletes. | It travels with the step, as today, so a dropped step can start a page mid-sequence. |
| D6 | Duplicating a selection with turns, or with a locked step? | Turns are copied too. Duplicate is hidden when any selected step is locked. | Copy steps only. |
| D7 | Where do new steps land when several are selected? | After the last selected entry, and the new step becomes the selection. | After the primary. |
| D8 | Right-click on a selected card? | Keeps the selection and opens the batch menu. | Today's: selects that card alone. |
| D9 | Drag on touch? | Long press on a selected card on tablets; no drag on phones. | Long press drags any card. That steals today's long-press menu. |
| D10 | Step numbers inside instruction text after a move? | Leave them, as single moves do today. Maybe flag numbered references later. | Rewrite numbers in text automatically. Risky: they may refer to Fold numbering or be intentional. |

### Delivery

This is one feature branch, `claude/batch-actions-step-reorder-95a461`,
delivered in waves. Each wave is built on an agent branch and merged into the
feature branch once it is green locally; no PR per wave. One draft PR into
`main` opens when all three have landed, with Auto-fix on, and Zach QAs it
once CI is green.

- **Wave 1 — selection and document functions.** The pure functions with Node
  tests, the store keys and setter, and grid presses with modifiers.
- **Wave 2 — the batch pane, menu and keys.** It needs Wave 1.
- **Wave 3 — drag to reorder.** It needs `moveDiagramSteps` from Wave 1, and
  can run beside Wave 2 because it touches different files.

## Affected Areas

All paths are under `apps/web/src/` unless stated.

- **Store:**
  - `store/workspaceStore/types.ts`
  - `store/workspaceStore/diagramState.ts` (scoped keys, `discardDiagramState`)
  - `store/workspaceStore/slices/diagramSlice.ts` (the `selection()` builder,
    reconcile, and the new batch actions)
- **Document:**
  - `diagram/document/diagramDocument.ts`: `moveSteps`, `nudgeSteps`,
    `duplicateSteps`, block `indexForStepNumber`, break hand-over
  - `diagram/pages/pageCounts.ts`: moved ids from the gesture
  - the tests listed under Checklist
- **Refresh:** `diagram/capture/captureQueue.ts` (an id set)
- **Actions:**
  - `diagram/actions/diagramBatchActions.ts` (new)
  - `diagram/actions/diagramContextMenu.ts`
  - `diagram/actions/diagramShortcuts.ts`
  - `diagram/useDiagramBatchActions.ts` (new)
  - `diagram/useDiagramStepMenu.ts`
  - `diagram/useDiagramShortcuts.ts`
- **Keys and commands:**
  - `keyboard/shortcuts.ts` (Shift+arrows)
  - `commands/menuActions.ts` (Select All, Delete on the set)
  - `store/workspaceStore/capabilities.ts` (`hasDeletableDiagramSelection`)
- **Pure helpers (new):**
  - `lib/steps/stepSelection.ts`
  - `lib/steps/stepRanges.ts`
  - `lib/steps/dropTarget.ts`
  - `lib/pointer/edgeScroll.ts`
  - a shared drag-start helper taken from `hooks/useLongPressReorder.ts`
- **Grid:**
  - `components/ui/steps/StepsGrid.tsx` and `StepCard.tsx`, with their modules
  - `components/ui/steps/useStepsGridDrag.ts` (new)
  - a ghost component (new)
- **Pane:**
  - `components/diagram/DiagramBatchStepPane.tsx` and its module (new)
  - `components/diagram/DiagramStepsGrid.tsx`
  - `components/panels/DiagramStepPanel.tsx`
  - `components/panels/DiagramPanel.tsx` (wiring only)
- **Analytics:** `analytics/events.ts`, `analytics/trackDiagram.ts`
- **Copy:** `public/locales/*/panels.json`, `dialogs.json` and `menu.json`, in
  all 8 locales
- **Docs (repo root):** `implementation-plans/diagram-workspace.md`. Its "Later"
  entry for multi-select and 2-D drag points here.

## Checklist

- [x] Map selection, per-step verbs, order and page rules, and drag
      infrastructure in code
- [x] Designs and prototype published (link under Goal)
- [x] Zach answers D1–D10 (2026-12-14: every recommendation, plus a stacked
      drag picture)

### Wave 1 — selection and document functions

- [x] `lib/steps/stepSelection.ts` (press, range, step, all), id-based, with
      Node tests; the References browser moves onto it or gets a follow-up
      (follow-up: its rules differ — a plain press adds, Shift repeats the
      last press — so it keeps `referencesBrowserSelection.ts`)
- [x] `lib/steps/stepRanges.ts` ("Steps 6–8, 10", "12 steps", turns) with tests
- [x] `moveSteps`, `nudgeSteps`, `duplicateSteps` and block
      `indexForStepNumber`, with tests beside `diagramDocument.test.ts:222-252`
      and `:1742-1761` (in `diagram/document/stepOrder.ts`)
- [x] Break hand-over on move and delete (D5); `retainPageCounts` takes the
      moved ids. Tests in `pageCounts.test.ts`, `stepPlaces.test.ts`,
      `heldPages.test.ts` and `pageArrangements.test.ts`, including K > M
      (in `pageCounts` and `pageArrangements`; none in `stepPlaces` or
      `heldPages`, where no test told D5 from before it: a settle gave the
      same frames either way, and `heldPages.test.ts` commits without
      `retainPageCounts`). After review: a swap with a page's first step
      follows D5 too, through one step's moves as well (see "Two page rules
      change")
- [x] Store: `diagramSelectedStepIds`, `diagramSelectionAnchorId`, the widened
      `selection()`, and reconcile on delete, undo, redo and install. Store
      tests beside `store.test.ts:10724-10862`
- [x] Store: `moveDiagramSteps`, `duplicateDiagramSteps`,
      `resetDiagramStepPlaces` and `refreshDiagramSteps(ids)`, each one undo
      entry (`diagramPageCounts.test.ts:158-167` style; `refreshDiagramSteps`
      is the capture queue's, beside `refreshAllDiagramSteps`)
- [x] Grid: presses carry modifiers; `aria-multiselectable` and
      `aria-selected`; corner verbs hidden on selected cards while several are
      selected

### Wave 2 — pane, menu and keys

- [x] `diagramBatchActions.ts` catalog and `useDiagramBatchActions` bindings,
      with catalog tests: hidden and blocked states, locked steps, read-only
- [x] `DiagramBatchStepPane` with its CSS module: header, Order, On the Page,
      Picture (with the Stop state)
- [x] Batch context menu: right-click keeps the set (D8)
- [x] Keys: Shift+arrows, Cmd+A Diagram branch, Delete on the set,
      Option+arrows nudge the set; chord-uniqueness test
- [x] Adds land after the last selected entry (D7)
- [x] Analytics events, with tests
- [x] i18n extract, translations for 8 locales, stamp, check
- [x] Browser check on the Crane example: select, delete, undo, duplicate,
      refresh with Stop, Position, Reset Layout; screenshots
- [x] Review fixes: Picture last, Shift+arrows from the focused card, a note
      for a newer build's turns, links checked in the background

### Wave 3 — drag to reorder

- [x] Shared drag-start helper from `useLongPressReorder` (its tests keep
      passing)
- [x] `lib/steps/dropTarget.ts` with Node tests: columns, one column, row ends,
      end of list, no-op gaps
- [x] `useStepsGridDrag`: capture on the listbox, swallowed click, Escape
      through `registerDiagramGestureCancel`, ignores card buttons. After
      review: a second finger's press is ignored, any other press gives a drag
      in hand up, and the card a drag picks does not scroll the grid (see
      "Gesture")
- [x] Line in the gap (D3), with row-end and after-last positions;
      `.insert:hover` off while dragging; dimmed sources
- [x] Ghost built from data: a stack of card edges and a count for several
- [x] Edge autoscroll with a fake-timer test. After review: the line also
      follows a wheel or trackpad scroll, and a grid test pins the line moving
      under a pointer held still in the edge's band
- [x] Touch: long press on a selected card on tablets; none on phones (D9);
      `onContextMenu` respects `defaultPrevented`. After review: a pen holds as
      a finger does. At the merge: a long press let go where it held opens
      the card's menu (see "Touch (D9)")
- [x] Focus to the primary moved card after the drop; file and picture drops
      still work
- [x] jsdom tests that drive pointer events with stubbed rectangles
      (`DesignTabStrip.test.tsx:266-337` style)
- [x] Browser check, Chromium and WebKit: 4-column drag, a split selection,
      autoscroll past the fold, Escape, undo. Proof screenshots in the PR

### Wrap-up

- [x] Merge the three waves into the feature branch; move the Android
      `defaultPrevented` guard into `useDiagramStepMenu`; a held long press on
      a selected card opens its menu (D9)
- [x] `npm run lint:web`, `typecheck:web`, `test:web`, `build:web`; format,
      i18n and `npm run diagram-corpus` (0 of 420 steps changed)
- [x] Browser check of the merged branch on the Crane example: selection,
      the batch pane's verbs and undo, the batch menu, Refresh, a stacked
      drag, a held touch press opening the set's menu
- [x] QA round 1: Duplicate and Delete as named rows, the pane's first
      section (Selection), instead of header icons
- [ ] Draft PR into `main` with Auto-fix on; CI green; Zach's QA
