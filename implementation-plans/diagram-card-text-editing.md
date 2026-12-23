# Write a step's text on its card

## Goal

In the Diagram's Steps view, double-click the text under a step's picture and
type. Today the text on a card can only be read: writing it means selecting the
step and going to the Step pane's Instruction field.

## Approach

- **A double-click on the text edits it; anywhere else on the card still opens
  the step.** "No instruction" is edited the same way.
- **The field stands where the text was**: same place, size and line height, so
  nothing moves as it opens. It shows all of a long text, which the card cuts
  at three lines, and grows as lines are typed.
- **It commits as the Step pane's field does**, being the same `TextField`:
  while typing pauses, on leaving, before a save or an undo, one undo step a
  sitting. Enter is a new line; Escape, Cmd/Ctrl+Enter or a press elsewhere
  leaves. Leaving by a key gives focus back to the card, so the arrows walk on.
- **One place says how an instruction is written**, `useStepInstruction`: its
  label, placeholder, longest length, who may change it, and the commit. The
  Step pane, the Layers pane and the card all use it.
- **What the card must not do under the field**: drag, take a press as a
  selection, open the step on a double-click that selects a word, or show its
  own menu instead of the browser's text menu. The card turns text selection
  off, which in WebKit would also stop the field being typed in, so the field
  turns it back on.
- A turn, a newer build's step and a read-only diagram have no text to edit
  here; a double-click there does what it did.
- For a pointer only, as the card's other shortcuts are: the Step pane's field
  is the keyboard's and a screen reader's way.
- New event `diagram instruction edited`, once a sitting, with `via`
  (`card`/`step_pane`/`layers_pane`): whether writing on the cards is used.

## Affected Areas

- `apps/web/src/components/ui/steps/StepCard.*`: the text's editor
- `apps/web/src/components/ui/fieldRows/TextField.*`: a `bare` look
- `apps/web/src/components/diagram/DiagramStepCard.tsx`, `DiagramStepInstruction.tsx`
- `apps/web/src/diagram/useStepInstruction.ts`
- Analytics (`events.ts`, `trackDiagram.ts`, `docs/analytics.md`), locales

## Checklist

- [x] `useStepInstruction`, shared by the panes and the card
- [x] `TextField` `bare`, `StepCard` editor
- [x] Double-click on a step's text edits it
- [x] Analytics event and docs
- [x] Translations
- [x] Unit tests
- [x] Checked in the browser, WebKit's text selection included
