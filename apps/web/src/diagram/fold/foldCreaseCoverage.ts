import { alongLine, lineThrough, sideOf } from '../../fold/canvas/foldCanvasGeometry';
import type { FoldScene, FoldSceneCreaseMark } from '../../fold/engine/foldEngineWire';
import type { FoldStateFrame } from '../../fold/sequence/foldStateFrame';
import { uncoveredSpans } from '../../lib/uncoveredSpans';

type Pattern = Pick<FoldScene | FoldStateFrame, 'creases' | 'crease_marks'>;
/** A segment by its ends: a crease's or a mark's, in sheet coordinates. */
export type Ends = Pick<FoldSceneCreaseMark, 'from' | 'to'>;
/** A stretch of a segment: where it starts and ends along it, over 0 to 1 from its first end to its second. */
export type Stretch = readonly [number, number];
type Segment = Ends & Pick<FoldSceneCreaseMark, 'made_at'>;
const TOL = 1e-6; // Fold's tolerance in sheet coordinates.

/**
 * Less than a line is wide, in sheet units. A fold this close to one of the state before is that fold: an
 * imported pattern can draw a crease up to 6e-4 from where the steps before it folded it, and the nearest
 * that is another one lies 4.6e-3 away. A line this short is a speck: the shortest a collapse draws is 1.8e-3.
 * Measured over 271 files (`implementation-plans/diagram-collapse-unchanged-creases.md`).
 */
export const HAIRLINE = 1e-3;

/**
 * What is left of `segment` where none of `others` lies along it, within `tolerance` of its line, in order
 * along it. The others count together, so a crease cut into pieces covers what it did whole.
 */
export function uncoveredStretches(
  { from, to }: Ends,
  others: readonly Ends[],
  tolerance = TOL
): Stretch[] {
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

/** `segment` cut where one of `others` crosses it, or ends within `tolerance` of its line, in order along it. */
export function stretchesBetween(
  { from, to }: Ends,
  others: readonly Ends[],
  tolerance = TOL
): Stretch[] {
  const line = lineThrough(from, to);
  if (!line) return [];
  const start = alongLine(line, from);
  const length = alongLine(line, to) - start;
  const cuts = [0, 1];
  const cut = (at: number) => {
    const t = (at - start) / length;
    if (t > 0 && t < 1) cuts.push(t);
  };
  for (const other of others) {
    const [p, q] = [sideOf(line, other.from), sideOf(line, other.to)];
    if (p > tolerance && q > tolerance) continue;
    if (p < -tolerance && q < -tolerance) continue;
    const [a, b] = [alongLine(line, other.from), alongLine(line, other.to)];
    if (Math.abs(p) <= tolerance) cut(a);
    if (Math.abs(q) <= tolerance) cut(b);
    if (p * q < 0) cut(a + ((b - a) * p) / (p - q));
  }
  cuts.sort((s, t) => s - t);
  return cuts.slice(1).map((t, index) => [cuts[index]!, t]);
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
