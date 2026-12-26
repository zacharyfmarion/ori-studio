/**
 * How far a cloud of points reaches: what a camera has to know of the paper to
 * keep all of it in the picture (`foldVideoTrack.ts`). Points are `x, y, z`
 * one after another.
 */
import { convexHull } from '../../lib/geometry';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';

export type FoldVideoPoints = Float64Array<ArrayBuffer>;

/** Lines through a point, spread evenly (a golden spiral over half a ball): no way to look is more than about 6° from one. */
const LINE_COUNT = 320;
const LINES = Array.from({ length: LINE_COUNT }, (_, k): Vec3 => {
  const z = (k + 0.5) / LINE_COUNT;
  const around = Math.PI * (3 - Math.sqrt(5)) * k;
  const flat = Math.sqrt(1 - z * z);
  return [flat * Math.cos(around), flat * Math.sin(around), z];
});

/**
 * The points that lie furthest out. Of flat paper they are its corners, the
 * same ones whatever is creased on it; of any other, the ends of it along each
 * of {@link LINES}: a few hundred, which reach as far as all of them do
 * whichever way they are looked at, give or take a hundredth or two. Fewer
 * than those lines have ends are kept as they are.
 */
export function outerPoints(points: FoldVideoPoints): FoldVideoPoints {
  if (isLevel(points)) return cornersOf(points);
  if (points.length <= 2 * LINE_COUNT * 3) return points;
  const outer = new Set<number>();
  for (const line of LINES) markEnds(points, line, outer);
  const kept = new Float64Array(outer.size * 3);
  let next = 0;
  for (const at of outer) {
    kept.set(points.subarray(at, at + 3), next);
    next += 3;
  }
  return kept;
}

function isLevel(points: FoldVideoPoints): boolean {
  for (let at = 5; at < points.length; at += 3) if (points[at] !== points[2]) return false;
  return true;
}

/** The corners of what level points lie in. */
function cornersOf(points: FoldVideoPoints): FoldVideoPoints {
  const z = points[2] ?? 0;
  const flat = Array.from({ length: points.length / 3 }, (_, k) => ({
    x: points[3 * k]!,
    y: points[3 * k + 1]!,
  }));
  return Float64Array.from(convexHull(flat).flatMap(({ x, y }) => [x, y, z]));
}

/** Where in `points` the ends are along one line. Run for every line, so written to allocate nothing. */
function markEnds(points: FoldVideoPoints, line: Vec3, ends: Set<number>): void {
  const x = line[0];
  const y = line[1];
  const z = line[2];
  let least = Infinity;
  let most = -Infinity;
  let first = 0;
  let last = 0;
  for (let at = 0; at < points.length; at += 3) {
    const along = x * points[at]! + y * points[at + 1]! + z * points[at + 2]!;
    if (along < least) {
      least = along;
      first = at;
    }
    if (along > most) {
      most = along;
      last = at;
    }
  }
  ends.add(first).add(last);
}

export function joinPoints(parts: readonly FoldVideoPoints[]): FoldVideoPoints {
  const all = new Float64Array(parts.reduce((length, part) => length + part.length, 0));
  let next = 0;
  for (const part of parts) {
    all.set(part, next);
    next += part.length;
  }
  return all;
}

/** The middle of the upright box that some points lie in. */
export function middleOfPoints(points: FoldVideoPoints): Vec3 {
  const middle = (axis: 0 | 1 | 2) => {
    let least = Infinity;
    let most = -Infinity;
    for (let at = axis; at < points.length; at += 3) {
      least = Math.min(least, points[at]!);
      most = Math.max(most, points[at]!);
    }
    return (least + most) / 2;
  };
  return [middle(0), middle(1), middle(2)];
}
