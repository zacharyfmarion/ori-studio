/**
 * The screen index's bucket grid (`spatialScreenIndex.ts`): projected
 * triangles on a uniform grid over their bounds, so a point visits the
 * triangles near it rather than every one.
 *
 * DOM-free, store-free, React-free, and pure.
 */

import type { Point, Point3, Triangle } from '@oristudio/layer-spread';

/** Cells along a side of the screen grid, at most. */
const GRID_SIDE_LIMIT = 1024;

export interface ScreenGrid {
  minX: number;
  minY: number;
  cell: number;
  columns: number;
  rows: number;
  /** Per cell, where its triangles start in `items`; one more than the cell count. */
  start: Int32Array;
  /** Projected triangles per cell, ascending, so candidates reach the winner in a full scan's order. */
  items: Int32Array;
}

/**
 * Projected triangles bucketed on a uniform grid over their bounds, about one
 * cell per triangle. A triangle goes in every cell it could cover within a
 * pick's tolerance (`coveringTriangles` admits weights down to −1e-9): its
 * bounds, padded, then each cell tested against its three edges, so a long
 * diagonal sliver fills the cells along it rather than its whole box.
 * Triangles `barycentric` calls degenerate cover nothing and are left out.
 */
export function screenGrid(
  positions: readonly Point3[],
  triangles: readonly Triangle[]
): ScreenGrid {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const ids of triangles)
    for (const v of ids) {
      const p = positions[v]!;
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
  const empty: ScreenGrid = {
    minX: 0,
    minY: 0,
    cell: 1,
    columns: 0,
    rows: 0,
    start: new Int32Array(1),
    items: new Int32Array(),
  };
  if (!triangles.length || !Number.isFinite(minX + minY + maxX + maxY))
    return empty;
  const extent = Math.max(maxX - minX, maxY - minY);
  // Wider than any triangle's pad below, so a point a triangle covers is in the grid.
  const margin = 4e-8 * extent;
  minX -= margin;
  minY -= margin;
  const width = maxX + margin - minX,
    height = maxY + margin - minY;
  const cell =
    extent > 0
      ? Math.max(
          Math.sqrt((width * height) / triangles.length),
          Math.max(width, height) / GRID_SIDE_LIMIT
        )
      : 1;
  const columns = Math.min(GRID_SIDE_LIMIT, Math.max(1, Math.ceil(width / cell)));
  const rows = Math.min(GRID_SIDE_LIMIT, Math.max(1, Math.ceil(height / cell)));
  const column = (x: number) =>
    Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / cell)));
  const row = (y: number) =>
    Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cell)));
  const pairs: number[] = [];
  const roundoff = 1e-14 * extent * extent;
  triangles.forEach((ids, t) => {
    const [a, b, c] = ids.map((v) => positions[v]!) as [Point3, Point3, Point3];
    // `barycentric`'s determinant, to the bit.
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(det) < 1e-16) return;
    const lo = [Math.min(a[0], b[0], c[0]), Math.min(a[1], b[1], c[1])],
      hi = [Math.max(a[0], b[0], c[0]), Math.max(a[1], b[1], c[1])];
    const pad = 1e-8 * Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!) + 1e-9 * extent;
    const x0 = column(lo[0]! - pad),
      x1 = column(hi[0]! + pad),
      y0 = row(lo[1]! - pad),
      y1 = row(hi[1]! + pad);
    const sign = det > 0 ? 1 : -1,
      slack = 1e-8 * Math.abs(det) + roundoff;
    const edges = [
      [a, b],
      [b, c],
      [c, a],
    ] as const;
    // A triangle within a few cells takes them all; the edge test pays off
    // on the long ones.
    const few = (x1 - x0 + 1) * (y1 - y0 + 1) <= 4;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (!few) {
          const cx0 = minX + x * cell,
            cy0 = minY + y * cell;
          // Each edge's inside half-plane must reach the cell's best corner.
          const reaches = edges.every(([p, q]) => {
            const gx = -sign * (q[1] - p[1]),
              gy = sign * (q[0] - p[0]);
            const rx = gx >= 0 ? cx0 + cell : cx0,
              ry = gy >= 0 ? cy0 + cell : cy0;
            return gx * (rx - p[0]) + gy * (ry - p[1]) >= -slack;
          });
          if (!reaches) continue;
        }
        pairs.push(y * columns + x, t);
      }
  });
  const cells = columns * rows;
  const keys: number[] = [];
  for (let i = 0; i < pairs.length; i += 2) keys.push(pairs[i]!);
  const start = prefixCounts(cells, keys);
  const items = new Int32Array(pairs.length / 2);
  const fill = start.slice(0, cells);
  // Triangles were visited in order, so each cell's list ascends.
  for (let i = 0; i < pairs.length; i += 2) {
    const at = pairs[i]!;
    items[fill[at]!] = pairs[i + 1]!;
    fill[at] = fill[at]! + 1;
  }
  return { minX, minY, cell, columns, rows, start, items };
}

/** Where each of `buckets` starts once `keys` are sorted into them; one entry more than the buckets. */
export function prefixCounts(buckets: number, keys: readonly number[]): Int32Array {
  const start = new Int32Array(buckets + 1);
  for (const key of keys) start[key + 1] = start[key + 1]! + 1;
  for (let i = 0; i < buckets; i++) start[i + 1] = start[i + 1]! + start[i]!;
  return start;
}

/** The triangles bucketed where `point` falls; none off the grid. */
export function gridTriangles(grid: ScreenGrid, point: Point): number[] {
  if (!grid.columns) return [];
  const x = Math.floor((point[0] - grid.minX) / grid.cell),
    y = Math.floor((point[1] - grid.minY) / grid.cell);
  if (!(x >= 0 && x <= grid.columns && y >= 0 && y <= grid.rows)) return [];
  const cell =
    Math.min(y, grid.rows - 1) * grid.columns + Math.min(x, grid.columns - 1);
  return Array.from(grid.items.subarray(grid.start[cell]!, grid.start[cell + 1]!));
}
