/**
 * Whether a point lies in a polygon: the two tests a hit test over folded
 * paper needs, and the check that picks between them.
 *
 * - {@link insideConvex} is the fast one, for a convex polygon. It is Fold's
 *   own test, unchanged: Fold's overlay cells are convex by construction.
 * - {@link insideEvenOdd} takes any ring. Oriedita's subfaces need not be
 *   convex: a sheet with a notch or a window in it folds to cells that bend
 *   round it.
 * - {@link isConvexPolygon} says which of the two a ring may take.
 * - {@link insideConvexBounds} is the box beyond which the convex test is
 *   false, so a lookup over many polygons can test only those near a point.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import { distanceToSegment } from './lineHitIndex';

/**
 * Whether `p` is inside a convex polygon, or within `epsilon` of it. Either
 * winding: a point is inside when it is on one side of every edge.
 */
export function insideConvex(polygon: readonly Point[], p: Point, epsilon = 0): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const cross = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length;
    if (Math.abs(cross) <= epsilon) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** A box in the polygon's frame: the least and the greatest x and y. */
export interface PolygonBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Two edges nearer parallel than this (the sine of the angle between them) bound nothing worth having. */
const BOUND_TURN = 1e-3;
/** What the arithmetic may have rounded, as a share of the sizes it worked in: about 10^8 roundings. */
const BOUND_ROUNDING = 1e-8;
/** How much of the shoelace sum may cancel before the area it gives is too rounded to bound by. */
const BOUND_AREA = 1e-4;
/**
 * How large a coordinate {@link insideConvexBounds} speaks for, a corner's or
 * a point's: far inside where the test's arithmetic could overflow.
 */
export const INSIDE_CONVEX_BOUNDED = 1e100;
/** The shortest edge it speaks for: far above where the test's arithmetic loses digits. */
const BOUND_SHORTEST = 1e-100;

/**
 * A box outside which {@link insideConvex} with `epsilon` is false at every
 * point with coordinates under {@link INSIDE_CONVEX_BOUNDED} in size; null
 * when no box is known to be. Any ring, convex or not, either winding. Null
 * for a ring with no edge (the test takes every point), one thinner than
 * `epsilon` — a sliver the test takes all along its line, far past its
 * corners — or too thin for its area to say, and one with a corner that is
 * not a number or is past that size. A box with its least above its greatest
 * takes nothing.
 *
 * Why it holds. With d_k(p) the distance of `p` to the left of edge k's line
 * and L_k the edge's length, the test takes `p` unless one d_k is above
 * epsilon while another is below −epsilon. The shoelace sum Σ L_k·d_k(p) is
 * twice the ring's signed area, the same at every `p`. When that exceeds
 * epsilon times the perimeter, every point has some edge more than epsilon
 * to the area's side, so a point taken has none more than epsilon to the
 * other: each d_k, signed with the area, is at least −epsilon, and then at
 * most (twice the area + epsilon·(perimeter − L_k)) / L_k. Each edge so holds
 * the points taken to a slab, two edges at an angle to a parallelogram, and
 * the box is the one round every such parallelogram, widened by what the
 * arithmetic, this test's and its own, could have rounded.
 */
export function insideConvexBounds(polygon: readonly Point[], epsilon = 0): PolygonBox | null {
  const origin = polygon[0];
  if (!origin) return null;
  // An epsilon below 0 (or not a number) makes the test stricter than at 0: bounded as at 0.
  const reach = epsilon > 0 ? epsilon : 0;
  // Each edge the test reads (it skips one of no length), about the first corner: its unit normal to the
  // left, its line's offset along it, its length; and the shoelace sum, with how much of it could cancel.
  const edges: { nx: number; ny: number; offset: number; length: number }[] = [];
  let twiceArea = 0;
  let cancelling = 0;
  let perimeter = 0;
  let span = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    // Every corner is some edge's first.
    if (!(Math.abs(a.x) < INSIDE_CONVEX_BOUNDED && Math.abs(a.y) < INSIDE_CONVEX_BOUNDED))
      return null;
    const ax = a.x - origin.x;
    const ay = a.y - origin.y;
    const bx = b.x - origin.x;
    const by = b.y - origin.y;
    twiceArea += ax * by - bx * ay;
    cancelling += Math.abs(ax * by) + Math.abs(bx * ay);
    span = Math.max(span, Math.abs(ax), Math.abs(ay));
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    if (!(length >= BOUND_SHORTEST)) return null;
    const nx = -(b.y - a.y) / length;
    const ny = (b.x - a.x) / length;
    edges.push({ nx, ny, offset: nx * ax + ny * ay, length });
    perimeter += length;
  }
  if (edges.length === 0) return null;
  if (!(Math.abs(twiceArea) > reach * perimeter * (1 + BOUND_ROUNDING) + BOUND_AREA * cancelling))
    return null;
  // Each edge's slab, as the least and greatest of n·p, its normal turned to the area's side.
  const side = Math.sign(twiceArea);
  const slabs = edges.map(({ nx, ny, offset, length }) => ({
    nx: side * nx,
    ny: side * ny,
    least: side * offset - reach,
    most: side * offset + (side * twiceArea + reach * (perimeter - length)) / length,
  }));
  let minX = -Infinity;
  let minY = -Infinity;
  let maxX = Infinity;
  let maxY = Infinity;
  for (let k = 0; k < slabs.length; k += 1) {
    for (let l = k + 1; l < slabs.length; l += 1) {
      const s = slabs[k]!;
      const t = slabs[l]!;
      const det = s.nx * t.ny - s.ny * t.nx;
      if (!(Math.abs(det) >= BOUND_TURN)) continue;
      // The parallelogram's corners, where a side of one slab meets a side of the other.
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const u of [s.least, s.most]) {
        for (const v of [t.least, t.most]) {
          const x = (u * t.ny - v * s.ny) / det;
          const y = (s.nx * v - t.nx * u) / det;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      }
      const pad =
        BOUND_ROUNDING *
        ((Math.abs(s.least) + Math.abs(s.most) + Math.abs(t.least) + Math.abs(t.most)) /
          Math.abs(det) +
          span);
      // A parallelogram too long to hold in a double bounds nothing.
      if (!Number.isFinite(x0 + y0 + x1 + y1 + pad)) continue;
      minX = Math.max(minX, x0 - pad);
      minY = Math.max(minY, y0 - pad);
      maxX = Math.min(maxX, x1 + pad);
      maxY = Math.min(maxY, y1 + pad);
    }
  }
  // No two edges at an angle: nothing bounds the slabs.
  if (minX === -Infinity) return null;
  const pad = BOUND_ROUNDING * (Math.abs(origin.x) + Math.abs(origin.y) + span);
  return {
    minX: origin.x + minX - pad,
    minY: origin.y + minY - pad,
    maxX: origin.x + maxX + pad,
    maxY: origin.y + maxY + pad,
  };
}

/**
 * Whether `p` is inside a polygon by the even-odd rule, or within `epsilon` of
 * its outline (a point on the outline is inside, as {@link insideConvex} has
 * it). Any ring, convex or not; one that crosses itself holds what it winds
 * round an odd number of times.
 */
export function insideEvenOdd(polygon: readonly Point[], p: Point, epsilon = 0): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y))
      inside = !inside;
  }
  if (inside) return true;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    if (distanceToSegment(p.x, p.y, polygon[j]!, polygon[i]!) <= epsilon) return true;
  }
  return false;
}

/** How small a turn, or a step along an axis, counts as none: a share of the polygon's extent. */
const STRAIGHT = 1e-12;

/**
 * Whether {@link insideConvex} is right for a polygon: every corner turns the
 * same way, and the outline goes round once. Corners along a side, repeated
 * corners and a polygon with no area (no turn at all) pass; so does one of
 * fewer than three corners, which holds no area to test.
 *
 * Going round once is checked by the edges' directions: a convex outline's
 * edges change their x direction twice and their y direction twice. A star
 * whose corners all turn one way goes round twice, and fails.
 */
export function isConvexPolygon(polygon: readonly Point[]): boolean {
  const n = polygon.length;
  if (n < 3) return true;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of polygon) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  const step = STRAIGHT * span;
  const flat = STRAIGHT * span * span;
  let turn = 0;
  const flips = { x: 0, y: 0 };
  const first = { x: 0, y: 0 };
  const last = { x: 0, y: 0 };
  const along = (axis: 'x' | 'y', delta: number) => {
    if (Math.abs(delta) <= step) return;
    const sign = Math.sign(delta);
    if (first[axis] === 0) first[axis] = sign;
    else if (sign !== last[axis]) flips[axis] += 1;
    last[axis] = sign;
  };
  for (let i = 0; i < n; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    const c = polygon[(i + 2) % n]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > flat) {
      const sign = Math.sign(cross);
      if (turn === 0) turn = sign;
      else if (sign !== turn) return false;
    }
    along('x', b.x - a.x);
    along('y', b.y - a.y);
  }
  // Round the corner from the last edge back to the first.
  for (const axis of ['x', 'y'] as const) {
    if (first[axis] !== 0 && first[axis] !== last[axis]) flips[axis] += 1;
  }
  return flips.x <= 2 && flips.y <= 2;
}
