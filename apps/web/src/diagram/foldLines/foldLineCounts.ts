/**
 * How many fold lines the app has drawn in a diagram: for what an import says
 * it brought, and for counting how they come to be drawn.
 *
 * Pure.
 */
import { isFoldLine } from '../document/cardMarks';
import { stepsOf, type DiagramDocument, type DiagramStep } from '../document/diagramDocument';

/** Whether the app has drawn a fold line on a step that is still as it drew it. */
export function hasFoldLines(step: DiagramStep): boolean {
  return step.annotations.some((mark) => isFoldLine(step, mark));
}

/** How many steps have a fold line the app drew. */
export function stepsWithFoldLines(document: DiagramDocument | null): number {
  return document ? stepsOf(document).filter(hasFoldLines).length : 0;
}

const foldLineIds = (document: DiagramDocument | null): string[] =>
  document
    ? stepsOf(document).flatMap((step) =>
        step.annotations.filter((mark) => isFoldLine(step, mark)).map(({ id }) => id)
      )
    : [];

/** How many fold lines `after` has that `before` did not. */
export function foldLinesAdded(
  before: DiagramDocument | null,
  after: DiagramDocument | null
): number {
  const had = new Set(foldLineIds(before));
  return foldLineIds(after).filter((id) => !had.has(id)).length;
}
