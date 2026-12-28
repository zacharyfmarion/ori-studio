# Draw pattern: add as a folded figure, or as a crease pattern

## Goal

The Diagram's **Draw pattern** window has two buttons that land the pattern:

- **Add as folded figure**, held while the pattern has foldability errors.
- **Add as crease pattern**, which errors do not hold.

Zach, 2026-12-24: "there should be two options to add - one for 'add as folded
figure' and another for 'Add as crease pattern' - the add as crease pattern
should not be greyed out if there are foldability errors".

The case that asked for it is the one D1 of `crease-pattern-editor-modal.md`
named: "Valley fold in half both ways" is two crossing valleys, whose centre has
no mountain, so the step could not be added at all.

## Approach

### What the buttons do

| Window | Today | Now |
| --- | --- | --- |
| A new step | Add step | Add as crease pattern · **Add as folded figure** |
| An empty step being filled | Apply | Apply as crease pattern · **Apply as folded figure** |
| Edit pattern… | Apply | Apply (one button) |

- The folded figure is the primary button, at the end of the foot, where Add
  step was.
- Each says how the step is shown, so a new step no longer takes the way of the
  step before it: after a step shown Simulated, Add as folded figure makes a
  folded figure. Its pose and its spread are still carried on, as before. This
  replaces D2 of the earlier plan.
- **What holds a button:**
  - the folded figure: the foldability check, as today (D1);
  - both: no sheet of paper, or more than one, and a window with nothing in it.
- A pattern that passes the check and still does not fold is refused as today,
  with the reason in the foot. The crease pattern is on its own button, so the
  note no longer offers it.

### Edit pattern…

It keeps its one Apply, which shows the step as it is shown now. For a step
shown as its crease pattern the check no longer holds it: otherwise a step added
with errors could be opened and never saved. A step shown Folded or Simulated is
held as today, and a fold that fails still offers Apply as crease pattern in its
note.

### How the window says it

The window knows nothing about steps, and has the notion of another way to land
a pattern (`instead`), so far only named by an answer that refused.

- `CpEditorRequest.instead?: { label, gate }`: the other way, with a button of
  its own from the start. `commit(draft, signal, instead)` is unchanged.
- `CpEditorGate.checks` may be left out: the findings then keep nothing back.
  A policy could not say so: an error kind it does not name still blocks.
- A press is checked by the gate of the way it asks for.
- The state of a press says which way it is, for the spinner to be on the button
  that was pressed. The other is held meanwhile, and focus stays where it was.
- On a phone, where the window is the whole screen, the foot has no Cancel when
  it has two ways: with it the longer languages need three lines, and spill over
  on the smallest phones. The bar's close button cancels, as everywhere. The
  labels go on two lines where one is not enough.

### Analytics

`diagram step shown as` gets `via: pattern_editor`: a drawn step landed in the
way its button names. `pattern editor closed` with `outcome: committed` and
`gate: blocked` is now a pattern with errors, added as a crease pattern.

## Affected Areas

- `apps/web/src/cp-editor/`: `cpEditorGateway.ts`, `cpEditorCommit.ts`
- `apps/web/src/components/cp-editor/`: `CpEditorModal.tsx`,
  `CpEditorCommitButton.tsx` and its module
- `apps/web/src/diagram/pattern/`: `patternEditorActions.ts`, `commitPattern.ts`
- `apps/web/src/analytics/events.ts`, `docs/analytics.md`
- `apps/web/public/locales/`
- `implementation-plans/crease-pattern-editor-modal.md`: D1, D2 and D8

Draft PR #853 opens the same window from Fold and changes some of the same
lines. Its one button needs nothing from this: `instead` is optional.

## Checklist

- [x] The window: the second button, its gate, its spinner
- [x] The Diagram: the two ways, and Edit pattern on a step shown as its crease pattern
- [x] Tests for both
- [x] Words in all nine languages
- [x] Analytics and its document
- [x] Checked in the browser: errors and none, a fold that fails, an empty step,
      Edit pattern, a phone, dark and light, long words
- [x] The earlier plan's decisions noted as changed
