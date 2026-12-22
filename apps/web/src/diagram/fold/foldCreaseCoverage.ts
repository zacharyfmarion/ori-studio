import { alongLine, lineThrough, sideOf } from '../../fold/canvas/foldCanvasGeometry';
import type { FoldScene, FoldSceneCreaseMark } from '../../fold/engine/foldEngineWire';
import type { FoldStateFrame } from '../../fold/sequence/foldStateFrame';
import { uncoveredSpans } from '../../lib/uncoveredSpans';

type Pattern = Pick<FoldScene | FoldStateFrame, 'creases' | 'crease_marks'>;
/** A crease's ends, or a mark's, in sheet coordinates. */
type Ends = Pick<FoldSceneCreaseMark, 'from' | 'to'>;
type Segment = Ends & Pick<FoldSceneCreaseMark, 'made_at'>;
const TOL = 1e-6; // Fold's tolerance in sheet coordinates.

/**
 * What is left of `segment` where none of `others` lies along it, within `tolerance` of its line: its
 * stretches in order, over 0 to 1 from its first end to its second. The others count together, so a crease
 * cut into pieces covers what it did whole.
 */
export function uncoveredStretches(
  { from, to }: Ends,
  others: readonly Ends[],
  tolerance = TOL
): [number, number][] {
  const line = lineThrough(from, to);
  if (!line) return [];
  const start = alongLine(line, from);
  const length = alongLine(line, to) - start;
  const covered: [number, number][] = [];
  for (const other of others) {
    if (Math.abs(sideOf(line, other.from)) > tolerance) continue;
    if (Math.abs(sideOf(line, other.to)) > tolerance) continue;
    covered.push([
      (alongLine(line, other.from) - start) / length,
      (alongLine(line, other.to) - start) / length,
    ]);
  }
  return uncoveredSpans(covered, tolerance / length);
}

/** Splitting or refolding a crease preserves its creation step. A new edge or mark
 * can also take the place of older partial marks along the same stretch of paper. */
export function entirelyPrecreased(before: Pattern, after: Pattern): boolean {
  const marks = before.crease_marks ?? [];
  let latest = 0;
  for (const crease of before.creases.values()) latest = Math.max(latest, crease.made_at);
  for (const mark of marks) latest = Math.max(latest, mark.made_at);
  const isNew = (segment: Segment) =>
    segment.made_at > latest &&
    (marks.length === 0 || uncoveredStretches(segment, marks).length > 0);
  for (const crease of after.creases.values()) {
    if (crease.kind !== 'border' && isNew(crease)) return false;
  }
  return !after.crease_marks?.some(isNew);
}
