/**
 * How Annotate's Line tool locates its line (implementation-plans/
 * annotate-axiom-line-mode.md, annotate-axiom-3-4-line-modes.md): a free
 * line, put down by its two ends, or the line an axiom constructs — Axiom 2,
 * the line that folds one point onto another; Axiom 3, one edge or crease
 * onto another; Axiom 4, the line through a point perpendicular to an edge or
 * crease — whose ends are then put down along it. Fold's line modes, by the
 * same ids. A preference, never a saved mark's property: a line drawn any way
 * is the same line in the file.
 *
 * A leaf: the settings store reads it, so it imports nothing at run time
 * (its one import is a type).
 */
import type { DiagramLineModeName } from '../../analytics/events';

export type DiagramLineMode = 'free' | 'axiom-2' | 'axiom-3' | 'axiom-4';

/** The modes, in the order the tool window offers them: Fold's order. */
export const DIAGRAM_LINE_MODES: readonly DiagramLineMode[] = [
  'free',
  'axiom-2',
  'axiom-3',
  'axiom-4',
];

/** A stored mode as one the Line tool has: anything else is a free line. */
export function diagramLineMode(value: unknown): DiagramLineMode {
  return (DIAGRAM_LINE_MODES as readonly unknown[]).includes(value)
    ? (value as DiagramLineMode)
    : 'free';
}

/** A mode as the analytics events spell it. */
export function lineModeName(mode: DiagramLineMode): DiagramLineModeName {
  switch (mode) {
    case 'free':
      return 'free';
    case 'axiom-2':
      return 'axiom_2';
    case 'axiom-3':
      return 'axiom_3';
    case 'axiom-4':
      return 'axiom_4';
  }
}
