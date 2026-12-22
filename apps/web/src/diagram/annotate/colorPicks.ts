/**
 * Each opening of the engine's colour picker on a mark, numbered: every move
 * of one pick is one change of the mark — one undo step, counted once
 * (`useStepAnnotations`' `setColor`). Negative, so it never meets a text
 * field's session, which counts up from 1 (`usePendingText`); and one count
 * for every control that opens a picker on a mark — the select and the well —
 * so two picks never share a number and run into one undo step.
 */
let picks = 0;

/** The next opening's number. */
export function nextColorPick(): number {
  picks -= 1;
  return picks;
}
