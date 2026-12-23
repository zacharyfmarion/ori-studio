# Diagram: select and edit several marks

## Goal

In Annotate, let people select several marks, in the Layers list or on the
canvas, and delete, move, copy, flip or change them together.

It answers a report from December 23, 2026: deleting a line in Layers sent the
pane "back to a different menu", and seven valley lines could only be deleted
one at a time.

Designs: <https://claude.ai/artifact/Q2NYoy5B3zBMVpfxpaqk64>. Three boards: a
working prototype on step 8 of the crane, a box being dragged, and the Layers
pane in four cases.

Status: built on 2026-12-23. Zach approved D1 to D7 as drawn the same day.

## Approach

### What there was before (verified in code)

- **Selection was one id.** `diagramSelectedAnnotationId`
  (`store/workspaceStore/types.ts`) is view state: not in history, not
  saved. `diagramSlice.ts` wrote it in six places.
- **The Steps view already had the rules.** `lib/steps/stepSelection.ts` was
  free of steps: its functions took ids and an order. The store keeps a
  primary, a set and an anchor there (`diagramSelectedStepId`,
  `diagramSelectedStepIds`, `diagramSelectionAnchorId`).
- **An edit already takes the whole list.** `editDiagramAnnotations` runs
  `(list) => list`, so changing or deleting several marks is one commit and one
  undo step. Every verb in `useStepAnnotations.ts` changes one id.
- **The clipboard already holds a list.** `annotationClipboard([annotation], …)`
  is only ever given one mark, and Paste selects only the first copy.
- **The canvas had room for it.** With Select in hand, a press on empty canvas
  let the selection go and started no gesture. Shift and Cmd did nothing on a
  click. Cmd+A in Annotate was claimed and did nothing
  (`commands/menuActions.ts`).
- **Why the pane flipped.** Selecting a mark on the canvas brings Layers over
  the Step tab. When the selection became null, for any reason,
  `useDiagramPaneReveal` called `layers.restore()` and Step came back. A delete
  was one of those reasons. With Layers opened by hand there was nothing to give
  back, so it stayed, which is why the report could not always be repeated.

### D1. Selecting

| Where | Input | Result |
| --- | --- | --- |
| Layers list | Click | That mark alone; the only selected row is let go, as today |
| Layers list | Cmd-click | Adds it or takes it away |
| Layers list | Shift-click | The range from the last mark pressed; with Cmd, added |
| Canvas | Shift-click or Cmd-click | Adds it or takes it away, on release with no drag |
| Canvas | Drag from empty canvas | A box: every mark it touches, lit as it is reached; with Shift, added |
| Canvas | Click on empty canvas | Nothing selected |
| Both | Cmd+A | Every mark on the step |
| Both | Escape | Drops the box in hand and keeps the earlier set; else nothing selected |

- "Touches" is measured as a press measures a mark (`bodyDistance`,
  `annotationHit.ts`): a circle is its ring, an enlarge area its rim, a hollow
  arrow its inside too.
- Every selected mark has today's highlight. End dots and transform boxes show
  only when one mark is selected.
- The enlarged step's frame is never part of a set. Edit Path works on one
  arrow: taking it up keeps the last mark pressed.
- Another step selects nothing. Undo and redo drop marks that are gone.
- On touch, a finger drag from empty canvas draws the box.

### D2. The inspector with several selected

1. Title: "4 marks" (`panels:diagram.layers.markCount`), the same detail line,
   no bin in the header.
2. Flip Horizontal and Flip Vertical. Flip Arc when every mark has an arc.
   Reset Shape when all are fold arrows and at least one was shaped by hand.
3. **Delete 4 Marks**, a named row in the danger tone, as the several-steps
   pane has "Delete 3 Steps".
4. The property rows that every selected mark has. Text and the anchor picks
   are left out: they belong to one mark.

### D3. Values that differ

- A segmented row has nothing pressed. A press sets all.
- A number reads "Mixed". Typing sets all; minus and plus move each by one. The
  field is wide enough for the word from the start, so its buttons stay put.
- A switch stands halfway. A press turns it on for all. It has the checkbox
  role while mixed, because a switch has no mixed state.
- Color reads "Mixed".

### D4. The row bins

While several are selected, the selected rows hide their bin and keep its room,
as step cards hide their corner buttons. The bin on a row outside the set
deletes that mark alone. This narrows "always shown" (Zach, 2026-10-19): a bin
inside the set would leave open whether it deletes one mark or all.

### D5. Layers stays in front after a delete

Deleting or cutting marks, or pressing a row off in the list, no longer gives
the tab back. A click on empty canvas and Escape still do, also right after a
delete. Leaving Annotate, changing step and undo behave as today.

### D6. Moving

Dragging any selected mark moves the set, each mark whole. The mark under the
pointer snaps as it does alone, and the others take the same delta.
`moveAnnotation` clamps each mark at the edge of its reach, so a set needs one
delta clamped once for all; otherwise its marks close up on each other. A press
without a drag leaves just that mark.

### D7. Flipping

The set turns over about the middle of all its marks, as one picture. Flip
refuses, in place, when the set would draw the same: a mirrored pair only swaps
places. One mark flips as it does today.

### Settled while building

- **Selection.** `lib/listSelection.ts` is `stepSelection.ts` under a name of
  its own, and both lists follow it. The store holds a primary, a set and an
  anchor for marks too (`diagramSelectedAnnotationId`,
  `diagramSelectedAnnotationIds`, `diagramAnnotationAnchorId`). As in Finder, a
  Cmd press that takes a mark away still moves the Shift anchor to it.
- **Modifiers on the canvas.** A selected mark's grips drag as before with Shift
  or Cmd held. A modified click takes the mark drawn there. A modified drag of a
  mark outside the set moves that mark alone.
- **The box.** The Layers pane follows it live. The store hears of it only on
  release, so a box is one change of selection.
- **Highlights.** Alone, a star, an eye, an oval or a rectangle shows its
  transform box. Among several it is lit along its outline.
- **Color.** Shades have their own colors (Auto or picked), so Ink is left out
  when shades are selected with lines or labels.
- **Depth.** Marks with two ends share Tail Depth and Tip Depth, marks with one
  share Depth, and a mix of the two shares neither. A number typed for all is
  held to how deep each mark can go. Behind shows only when every mark is a fold
  arrow that goes under something.
- **Shape.** Hook is refused only when no selected arrow can take it.
- **Equal divisions.** The crowding warning shows when any of them is crowded.
- **Enlarge areas.** Several share Shape, Size and Edge. The anchor and its
  verbs belong to one.
- **Speed.** Rows in the list draw again only when they change, and each mark's
  depth is worked out once. On a step with 500 marks, the most one can hold,
  changing the selection takes about 30 ms.
- **Leaving after a delete.** Layers stays in front, and Escape then does what it
  does with nothing selected: it leaves the step.

### Not in this change

Scaling or rotating a set, aligning, moving with the arrow keys (they walk the
steps), reordering, hiding, locking, a right-click menu, Duplicate, and an "Add
to selection" switch for touch.

### Order with open PRs

- **#837** replaces the "In the folds" rows with Tail Depth, Tip Depth, Depth
  and Behind, and adds an arrow's Shape. They follow D2 and D3 with no rule of
  their own. This is built on top of it, so it merges after it.
- **#815** makes Shift hold a dragged end to angle steps. No clash: a
  Shift-click counts only when nothing was dragged.

## Affected Areas

- **Selection rules:** `lib/steps/stepSelection.ts` moves to
  `lib/listSelection.ts`, used by both lists.
- **Store:** `types.ts`, `diagramState.ts`, `diagramCapture.ts`,
  `projectDocumentHistory.ts`, `slices/diagramSlice.ts`, `capabilities.ts`,
  `slices/clipboardSlice.ts`.
- **Verbs:** `annotationActions.ts` offers and applies to a list; one mark is a
  list of one. `useStepAnnotations.ts` changes ids, not an id.
- **Canvas:** `useAnnotateCanvas.ts` (box, set drag, press decided on release),
  `annotationsInBox.ts` (does a mark's body meet a box, for every kind),
  `boxedMarks.ts` (the box in hand, for the pane), `annotationSet.ts` (move and
  flip a set), `DiagramAnnotateCanvas.tsx` (highlights, the box).
- **Layers:** `DiagramLayers.tsx`, `DiagramLayerList.tsx`,
  `DiagramAnnotationToolbar.tsx`; the rows take the selected marks and show a
  shared value or none (`sharedValue.ts`).
- **Controls:** `ToggleRow` gains a mixed state and `NumberRow` a "Mixed"
  placeholder, in their own modules. The switch's CSS moves into its module
  first, in a commit of its own.
- **Pane reveal:** `useDiagramPaneReveal.ts`.
- **Keys:** `commands/menuActions.ts` (Delete, Select All),
  `useDiagramShortcuts.ts` (F, Escape).
- **Strings:** "Delete {{count}} Marks" and "Mixed", in English and the eight
  translations.
- **Analytics:** `diagram marks acted on` for an action on several marks (which
  action, a bucketed count, from the pane, canvas or keys), shaped like
  `diagram steps acted on`, and `diagram marks selected` for how a set was made
  (list, canvas, box, all). The events for one mark stay as they are.

## Checklist

- [x] Zach's answer on D1 to D7 (2026-12-23: build it as drawn)
- [x] Selection rules shared; store holds primary, set and anchor
- [x] Layers list: Cmd-click, Shift-click, Cmd+A, bins
- [x] Delete, Cut, Copy, Paste and F act on the set, one undo step each
- [x] Layers stays in front after a delete
- [x] Canvas: Shift-click, box, dragging the set with one shared clamp
- [x] Inspector: count, flips, named Delete, shared rows, mixed values
- [x] Locales, analytics, `docs/analytics.md`
- [x] Tests: selection rules, box against every kind, set move at the edge, set
      flip, mixed rows, pane reveal cases, undo after each action
- [x] One mark behaves as before: select, drag, end dots, Edit Path, bins
- [x] Browser pass with a mouse (Chromium and WebKit), and with a finger on an
      iPad size (Chromium's touch emulation; no real tablet yet)
