# Diagram: always one empty step at the end

## Goal

The Diagram's Steps view always ends in one empty step, ready to use: its card
shows the ways to give it a picture, and selecting it opens the whole Step
pane. Before this the grid ended in a dashed **Add step** tile, which had to be
pressed before any of that showed (Zach, 2026-12-23: "there should always just
be one extra step with the empty state in the diagram workspace").

## Approach

### The extra step is on screen, not in the diagram

A blank step kept at the end of the document would print as an empty cell, be
exported, be counted, be saved, and mark the project as changed just for being
looked at. So the extra step is view state, held beside the document:

- `diagramExtraStep` is a blank `DiagramStep` in the store. It is never saved
  and never in the undo history.
- `shownExtraStep(state)` is the one rule for whether it shows. It does not:
  - on a read-only diagram;
  - when the last entry is an untouched empty step already (Add step and Insert
    still make real ones), so the grid never ends in two empty cards. That
    covers a step just linked, until its picture lands;
  - on the Pages view, or with a step's detail open — but a diagram with no
    steps shows it in either view, as there is no page to show.
- Its id is the one the step keeps when it becomes real, so the card, the Step
  pane and the text field being typed in stay mounted. The store makes a new
  extra step as soon as the document holds the id: in the same update as the
  edit, undo or redo that put it there.
- An undo that takes the selected last step back makes it the extra step again,
  under its own id, so what is open on it stays open.
- It reads exactly as the blank step Add step would put there
  (`withExtraStep`, on `insertNewStep`, which every added step goes through).
  After an enlarged step that means it says it starts enlarged, on its card and
  in the pane. Otherwise that section would appear with the first letter typed
  and push the field down while it is being typed in.

### What makes it a step

Pressing the card selects it and nothing else: a stray press leaves no blank
step behind to print. It becomes a step when it is given something:

| What is done on it | What happens |
| --- | --- |
| Typing its instruction | The step is added with the first words, in the same undo step |
| Upload Picture… | The picker takes several files, which land at the end |
| Draw Pattern… | The editor opens for "Step N+1"; its pattern lands at the end |
| Link a pattern (its card, or the standing picker) | The step is added and captured as one undo step; a capture that fails takes it away again |
| From File…, From References…, From Fold… | What they add lands at the end |
| Turn over, Rotate | A turn at the end |
| A picture dropped on it | Lands at the end |

Cancelling any of them leaves the diagram as it was. Every way of adding
already read a step id that is not in the diagram as "at the end"
(`insertionIndex`), so most of these needed nothing new.

### What it is not

- Not in a range, Select All, a drag, Delete, Duplicate or Move. Cmd and Shift
  presses on it do nothing.
- Not in the Pages view of a diagram with steps, in print or in an export.
  Switching to Pages lets go of it.
- Its context menu holds its ways in, with Duplicate and Delete greyed and
  saying why, and Enter and a double-click open nothing: there is no picture to
  pose.
- The arrow keys and End do reach it, as does the Step pane's ›.

It is drawn with the tile's dashed outline, which is what says it is not in the
sequence yet, and is announced as an empty step.

### A diagram with no steps

The same card, as step 1. It takes the place of the empty state's four buttons
(Add step, Draw a pattern…, Import, Link a pattern…), which are the ways in the
card already has. The heading, the message, and the example and walkthrough
links stay.

### What stays

The header's **Add step** still adds a blank step after the selection, as do
Insert's verbs: they are how a step goes in the middle. Added at the end, that
blank step is the last card and the extra one waits until it is used.

## Affected Areas

- `store/workspaceStore/`: `types.ts`, `diagramState.ts` (`shownExtraStep`,
  the scoped key), `slices/diagramSlice.ts` (`placeDiagramExtraStep`, the
  selection, text and turn edits, undo and redo), `diagramPatternStep.ts`.
- `components/ui/steps/`: `StepsGrid` (`extra` in place of `append`),
  `StepCard` (the dashed outline). Only the Diagram uses either.
- `components/diagram/`: `DiagramStepsGrid`, `DiagramStepCard`,
  `DiagramEmptyState`, `DiagramImportMenu`, `DiagramStepHeader`,
  `DiagramStepInstruction`.
- `components/panels/`: `DiagramPanel`, `DiagramStepPanel`.
- `diagram/zoom/`: `insertNewStep` (one copy of adding a step and starting it
  enlarged, for what were two), and `useStepZoom`, which the Step pane reads.
- `diagram/`: the step verbs (`actions/diagramActions.ts`,
  `useDiagramActions.ts`, `useDiagramStepMenu.ts`), keys
  (`actions/diagramShortcuts.ts`, `useDiagramShortcuts.ts`), linking
  (`capture/stepCaptureActions.ts`), uploads (`upload/addStepPictures.ts`),
  drawing (`pattern/patternEditorActions.ts`), and the References, Fold and
  file imports.
- Copy in nine languages, `docs/analytics.md`.
- `scripts/diagram-import-check.mjs`, which waits for every card's picture.

No change to the file format, the page layout, print or export.

## Checklist

- [x] Store: the extra step, its rule, and the edits that make it real
- [x] Grid and card: the extra card in place of the tile
- [x] Step pane: the extra step selected
- [x] Ways in: upload, draw, link, import, turns, drop
- [x] Keys and context menu
- [x] The diagram with no steps
- [x] Tests
- [x] Copy and translations, analytics docs
- [x] Checked in the browser
