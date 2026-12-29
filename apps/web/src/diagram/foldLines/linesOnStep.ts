/**
 * What has become, on a step, of each fold line worked out for it: drawn by
 * the app, taken away by the author, left to a line of theirs, or missing.
 *
 * Pure.
 */
import { uncoveredStretches, type Ends } from '../../fold/sequence/creaseStretches';
import type { PicturePoint } from '../annotate/annotationModel';
import { isFoldKind, isFoldLine } from '../document/cardMarks';
import type {
  DiagramSheetStretch,
  DiagramStep,
  KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { lengthOf } from './changedCreases';
import type { FoldLine } from './foldLinesBetween';

export interface LineOnStep {
  line: FoldLine;
  /**
   * - `drawn`: by the app, as `mark`.
   * - `removed`: its author changed or deleted the app's.
   * - `own`: a mountain or valley line of its author's runs along the fold.
   */
  is: 'drawn' | 'removed' | 'own' | 'missing';
  mark?: KnownDiagramAnnotation;
}

/**
 * Two ends this near, in the step's units, are one place: a line the picture
 * carried along as it was turned is the one drawn there.
 */
const SAME_PLACE = 1e-3;
/** A line of the author's this near a fold, in the step's units, is drawn for it. */
const BESIDE = 0.01;
/** The same on the sheet: a hairline, and what an older drawing was rounded by. */
const ON_SHEET = 2e-3;

const near = (a: PicturePoint, b: PicturePoint) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]) <= SAME_PLACE;

type Drawn = Pick<KnownDiagramAnnotation, 'kind' | 'from' | 'to'>;

/** Whether two lines are drawn alike, whichever end each starts from. */
export const sameLine = (a: Drawn, b: Drawn) =>
  a.kind === b.kind &&
  ((near(a.from, b.from) && near(a.to, b.to)) || (near(a.from, b.to) && near(a.to, b.from)));

const endsOf = ({ from, to }: Drawn): Ends => ({
  from: { x: from[0], y: from[1] },
  to: { x: to[0], y: to[1] },
});

/** Whether at least half of `lines`, by length, runs along one of `others`. */
function mostlyAlong(lines: readonly Ends[], others: readonly Ends[], within: number): boolean {
  if (others.length === 0) return false;
  let [all, left] = [0, 0];
  for (const line of lines) {
    const length = lengthOf(line);
    all += length;
    for (const [start, end] of uncoveredStretches(line, others, within))
      left += (end - start) * length;
  }
  return left <= all / 2;
}

/** Each of `lines`, worked out for `step`, as the step has it; `removed`, where its author took one away. */
export function linesOnStep(
  step: DiagramStep,
  lines: readonly FoldLine[],
  removed: readonly DiagramSheetStretch[] = []
): LineOnStep[] {
  const drawn = new Set<KnownDiagramAnnotation>();
  const own: Ends[] = [];
  for (const mark of step.annotations) {
    if (mark.unknown !== undefined || !isFoldKind(mark.kind)) continue;
    if (isFoldLine(step, mark)) drawn.add(mark);
    else own.push(endsOf(mark));
  }
  const taken = removed.map(([x1, y1, x2, y2]): Ends => ({
    from: { x: x1, y: y1 },
    to: { x: x2, y: y2 },
  }));
  return lines.map((line): LineOnStep => {
    for (const mark of drawn) {
      if (!sameLine(mark, line)) continue;
      drawn.delete(mark);
      return { line, is: 'drawn', mark };
    }
    if (mostlyAlong(line.paper, taken, ON_SHEET)) return { line, is: 'removed' };
    if (mostlyAlong([endsOf(line)], own, BESIDE)) return { line, is: 'own' };
    return { line, is: 'missing' };
  });
}
