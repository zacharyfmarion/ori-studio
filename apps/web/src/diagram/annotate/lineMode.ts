/**
 * How Annotate's Line tool locates its line (implementation-plans/
 * annotate-axiom-line-mode.md): a free line, put down by its two ends, or the
 * line an axiom constructs — Axiom 2, the line that folds one point onto
 * another — whose ends are then put down along it. Fold's line modes, by the
 * same ids. A preference, never a saved mark's property: a line drawn either
 * way is the same line in the file.
 *
 * A leaf: the settings store reads it, so it imports nothing at run time
 * (its one import is a type).
 */
import type { DiagramLineModeName } from '../../analytics/events';

export type DiagramLineMode = 'free' | 'axiom-2';

/** The modes, in the order the tool window offers them. */
export const DIAGRAM_LINE_MODES: readonly DiagramLineMode[] = ['free', 'axiom-2'];

/** A stored mode as one the Line tool has: anything else is a free line. */
export function diagramLineMode(value: unknown): DiagramLineMode {
  return value === 'axiom-2' ? 'axiom-2' : 'free';
}

/** A mode as the analytics events spell it. */
export function lineModeName(mode: DiagramLineMode): DiagramLineModeName {
  return mode === 'axiom-2' ? 'axiom_2' : 'free';
}
