/**
 * Which piece of the paper in a picture a mark's point is on: what the mark
 * goes with when the layers of the picture are spread otherwise, by the app
 * (`annotationCarry.ts`) or by whoever reads an exported page
 * (`diagram/webPage/markFootings.ts`).
 *
 * Pure.
 */
import type { Point } from '../../lib/geometry';

type Ring = readonly (readonly [x: number, y: number])[];

/**
 * The piece that the point `at` is on, of `pieces` from the one in front to the
 * one at the back; null where it is on none.
 *
 * A mark on a face's corner was put on it, as a snap puts it, and is that
 * face's though one drawn over it since — a turn under a depth spread slides
 * the layers apart on the screen — covers it there, or has an edge through it.
 * Any other is the face's it lies on, its edge counted as on it: never a deeper
 * face's, whose edge runs under the face it shows on.
 */
export const pieceUnder = <Piece extends { ring: Ring }>(
  pieces: readonly Piece[],
  at: Point,
  epsilon: number
): Piece | null =>
  pieces.find(({ ring }) => hasCornerAt(ring, at, epsilon)) ??
  pieces.find(({ ring }) => insideRing(ring, at) || onRing(ring, at, epsilon)) ??
  null;

export const hasCornerAt = (ring: Ring, at: Point, epsilon: number): boolean =>
  ring.some(([x, y]) => Math.hypot(x - at.x, y - at.y) <= epsilon);

/**
 * Whether `point` lies on the closed `ring`'s outline, within `epsilon`: the
 * even-odd test counts a point on a face's far edges as outside it.
 */
function onRing(ring: Ring, point: Point, epsilon: number): boolean {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, ay] = ring[j]!;
    const [bx, by] = ring[i]!;
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const t =
      length > 0
        ? Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.y - ay) * dy) / length))
        : 0;
    if (Math.hypot(point.x - (ax + t * dx), point.y - (ay + t * dy)) <= epsilon) return true;
  }
  return false;
}

/** Even-odd: whether `point` is inside the closed `ring`. */
export function insideRing(ring: Ring, point: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > point.y !== yj > point.y && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}
