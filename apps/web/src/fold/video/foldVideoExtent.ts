/**
 * How far a cloud of points reaches: what a camera has to know of the paper to
 * keep all of it in the picture (`foldVideoCamera.ts`). Points are
 * `x, y, z` one after another.
 */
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
 * The points that lie furthest out, both ways along each of {@link LINES}: a
 * few hundred, which reach as far as all of them do whichever way they are
 * looked at, give or take a hundredth or two. Fewer than those lines have ends
 * are kept as they are.
 */
export function outerPoints(points: FoldVideoPoints): FoldVideoPoints {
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

export interface FoldVideoBall {
  centre: Vec3;
  radius: number;
}

/** Steps toward the smallest ball: enough to be within a hundredth of it. */
const ROUNDS = 100;

/** A ball around every point, hardly larger than the smallest there is. */
export function ballAround(points: FoldVideoPoints): FoldVideoBall {
  let centre: Vec3 = [points[0] ?? 0, points[1] ?? 0, points[2] ?? 0];
  // Bădoiu and Clarkson: toward the furthest point, by less each time.
  for (let round = 1; round <= ROUNDS; round += 1) {
    const at = furthestFrom(centre, points);
    const step = (axis: 0 | 1 | 2) =>
      centre[axis] + ((points[at + axis] ?? centre[axis]) - centre[axis]) / (round + 1);
    centre = [step(0), step(1), step(2)];
  }
  const at = furthestFrom(centre, points);
  return { centre, radius: Math.sqrt(squareTo(centre, points, at)) };
}

function furthestFrom(centre: Vec3, points: FoldVideoPoints): number {
  let furthest = 0;
  let most = -1;
  for (let at = 0; at < points.length; at += 3) {
    const square = squareTo(centre, points, at);
    if (square > most) {
      most = square;
      furthest = at;
    }
  }
  return furthest;
}

function squareTo(centre: Vec3, points: FoldVideoPoints, at: number): number {
  const x = points[at]! - centre[0];
  const y = points[at + 1]! - centre[1];
  const z = points[at + 2]! - centre[2];
  return x * x + y * y + z * z;
}
