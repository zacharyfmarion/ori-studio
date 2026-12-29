/**
 * What there is to say of a step's fold lines beside its switch: how many it
 * has and the step they are from, or why there are none.
 *
 * Pure.
 */
import { MAX_STEP_ANNOTATIONS } from '../annotate/annotationModel';
import { isFoldLine, isTagged } from '../document/cardMarks';
import type { DiagramDocument, DiagramStep } from '../document/diagramDocument';
import { hasFoldLines } from './foldLineCounts';
import { stepAfter } from '../document/neighbourSteps';
import { foldLinesOf, isShownFlat, type NoFoldLines } from './foldLinesBetween';
import { drawsFoldLines, foldLineSwitch, takesFoldLines } from './foldLineSwitches';
import { linesOnStep, type LineOnStep } from './linesOnStep';

export type WhyNoFoldLines =
  | NoFoldLines
  /** Its author took them all away. */
  | 'removed'
  /** Lines of its author's run along every fold. */
  | 'own';

export interface FoldLineStatus {
  /** The lines the step has, those its author has changed since among them. */
  lines: number;
  /** The lines its author took away. */
  removed: number;
  /** Why it has none; null where it has some. */
  why: WhyNoFoldLines | null;
  /** The step they are taken from; null where none follows. */
  from: DiagramStep | null;
}

export function foldLineStatus(document: DiagramDocument, step: DiagramStep): FoldLineStatus {
  const from = stepAfter(document, step.id);
  const answer = foldLinesOf(document, step);
  if ('none' in answer) return { lines: 0, removed: 0, why: answer.none, from };
  const found = linesOnStep(step, answer.lines, foldLineSwitch(document, step.id)?.removed);
  const count = (is: LineOnStep['is']) => found.filter((line) => line.is === is).length;
  const marks = step.annotations;
  // One moved is gone from its fold, and still there to be seen.
  const changed = Math.min(
    count('removed'),
    marks.filter((mark) => isTagged(mark) && mark.imported === 'edited').length
  );
  const lines = marks.filter((mark) => isFoldLine(step, mark)).length + changed;
  const removed = count('removed') - changed;
  if (lines > 0) return { lines, removed, why: null, from };
  // Missing with room for them, they were taken away in a build that kept no note of it.
  const missing = count('missing');
  const why =
    missing > 0 && marks.length + missing > MAX_STEP_ANNOTATIONS
      ? 'too-many'
      : missing + removed > 0
        ? 'removed'
        : 'own';
  return { lines, removed, why, from };
}

/**
 * What Add and Remove Fold Lines have to do on a step: switch on one shown
 * flat, and take away the lines it has. Told at a glance, nothing worked out.
 */
export function foldLineVerbs(
  document: DiagramDocument,
  step: DiagramStep
): { add: boolean; remove: boolean } {
  if (!takesFoldLines(step)) return { add: false, remove: false };
  return {
    add: isShownFlat(step) && !drawsFoldLines(document, step.id),
    remove: hasFoldLines(step),
  };
}
