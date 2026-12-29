/**
 * A crease by the stretch: what is left of one where others lie along it, and
 * where others cut it. One crease pattern draws as one line what another draws
 * as several, so two are compared by the stretch, never line by line.
 *
 * Pure.
 */
import type { Point } from '../../lib/geometry';
import { uncoveredSpans } from '../../lib/uncoveredSpans';
import { alongLine, lineThrough, sideOf } from '../canvas/foldCanvasGeometry';
import type { FoldSceneCreaseMark } from '../engine/foldEngineWire';

/** A segment by its ends: a crease's or a mark's, in sheet coordinates. */
export type Ends = Pick<FoldSceneCreaseMark, 'from' | 'to'>;
/** A stretch of a segment: where it starts and ends along it, over 0 to 1 from its first end to its second. */
export type Stretch = readonly [number, number];
const TOL = 1e-6; // Fold's tolerance in sheet coordinates.

/** How much of a segment some stretches of it are together, none over another. */
export const shareOf = (stretches: readonly Stretch[]): number =>
  stretches.reduce((sum, [start, end]) => sum + end - start, 0);

/**
 * Less than a line is wide, in sheet units. A fold this close to one of the state before is that fold: an
 * imported pattern can draw a crease up to 6e-4 from where the steps before it folded it, and the nearest
 * that is another one lies 4.6e-3 away. A line this short is a speck: the shortest a collapse draws is 1.8e-3.
 * Measured over 271 files (`implementation-plans/diagram-collapse-unchanged-creases.md`).
 */
export const HAIRLINE = 1e-3;

/** The point `t` of the way from `a` to `b`: each end exactly, at 0 and 1. */
export const between = (a: Point, b: Point, t: number): Point =>
  t === 1 ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };

/** A stretch of a segment, as a segment. */
export const cutOf = ({ from, to }: Ends, [start, end]: Stretch): Ends => ({
  from: between(from, to, start),
  to: between(from, to, end),
});

const squaredLength = ({ from, to }: Ends) => (to.x - from.x) ** 2 + (to.y - from.y) ** 2;

/**
 * Whether two segments run along one line, within `tolerance`. The shorter is held against the longer: a short
 * one whose ends are a hair off, as a file that rounds them leaves it, has its own line turned well away from
 * the far end of a long one it is a piece of.
 */
export function alongOneLine(a: Ends, b: Ends, tolerance: number): boolean {
  const longer = squaredLength(a) >= squaredLength(b);
  const ruler = longer ? a : b;
  const held = longer ? b : a;
  const dx = ruler.to.x - ruler.from.x;
  const dy = ruler.to.y - ruler.from.y;
  const most = tolerance * tolerance * (dx * dx + dy * dy);
  const first = dx * (held.from.y - ruler.from.y) - dy * (held.from.x - ruler.from.x);
  const last = dx * (held.to.y - ruler.from.y) - dy * (held.to.x - ruler.from.x);
  return first * first <= most && last * last <= most;
}

/**
 * What is left of `segment` where none of `others` lies along it ({@link alongOneLine}), in order along it.
 * The others count together, so a crease cut into pieces covers what it did whole. Less than the tolerance is
 * rounding, left or covered: one that only meets the segment's end covers none of it, and of a segment shorter
 * than that nothing is left.
 */
export function uncoveredStretches(
  segment: Ends,
  others: readonly Ends[],
  tolerance = TOL
): Stretch[] {
  const line = lineThrough(segment.from, segment.to);
  if (!line) return [];
  const start = alongLine(line, segment.from);
  const length = alongLine(line, segment.to) - start;
  const covered: [number, number][] = [];
  for (const other of others) {
    if (!alongOneLine(segment, other, tolerance)) continue;
    covered.push([
      (alongLine(line, other.from) - start) / length,
      (alongLine(line, other.to) - start) / length,
    ]);
  }
  const rounding = tolerance / length;
  const left = uncoveredSpans(covered, rounding);
  return left.length === 0 ? [] : uncoveredSpans(uncoveredSpans(left, rounding), 0);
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
