import { describe, expect, it } from 'vitest';
import {
  barycentric,
  type Point,
  type Point3,
  type Triangle,
} from '@oristudio/layer-spread';
import { gridTriangles, screenGrid } from './spatialScreenGrid';

/**
 * A 1000-unit frame of two triangles and enough small ones to make the cells
 * about 50 units, with one long triangle `probe` placed by `at` once the
 * grid's lines are known. Moving that triangle inside the frame changes
 * neither the bounds nor the count, so the lines stay put.
 */
function framed(at: (x: number) => [Point3, Point3, Point3] | null) {
  const positions: Point3[] = [
    [0, 0, 0],
    [1000, 0, 0],
    [0, 1000, 0],
    [1000, 1000, 0],
  ];
  const triangles: Triangle[] = [
    [0, 1, 2],
    [3, 2, 1],
  ];
  for (let i = 0; i < 400; i++) {
    const x = 10 + (i % 20) * 49,
      y = 10 + Math.floor(i / 20) * 49,
      v = positions.length;
    positions.push([x, y, 0], [x + 1, y, 0], [x, y + 1, 0]);
    triangles.push([v, v + 1, v + 2]);
  }
  const probe = triangles.length,
    first = positions.length;
  positions.push([400, 400, 0], [410, 400, 0], [400, 410, 0]);
  triangles.push([first, first + 1, first + 2]);
  const lines = screenGrid(positions, triangles);
  const placed = at(lines.minX + 8 * lines.cell);
  if (placed) positions.splice(first, 3, ...placed);
  return { grid: screenGrid(positions, triangles), lines, probe, positions, triangles };
}

describe('the screen grid', () => {
  it('keeps the frame’s lines when the probe moves', () => {
    const { grid, lines } = framed((x) => [
      [x, 100, 0],
      [x, 900, 0],
      [x + 300, 500, 0],
    ]);
    expect(grid.minX).toBe(lines.minX);
    expect(grid.cell).toBe(lines.cell);
    expect(grid.columns).toBeGreaterThan(8);
  });

  /**
   * A long triangle whose left edge lies a hair right of a grid line, so its
   * bounds start in the column right of it, and a point a hair left of that
   * line which `coveringTriangles` still admits (weight above −1e-9). The
   * point is in the column left of the line: the triangle must be listed
   * there, which takes both the bounds' pad (to visit that column) and the
   * edge test's slack (to keep it).
   */
  it('lists a triangle in every cell a pick could find it from', () => {
    const height = 300,
      hair = 1e-7;
    const { grid, probe, positions, triangles } = framed((x) => [
      [x + hair, 100, 0],
      [x + hair, 900, 0],
      [x + hair + height, 500, 0],
    ]);
    const line = grid.minX + 8 * grid.cell;
    const point: Point = [line - hair, 500];
    const corners = triangles[probe]!.map((v) => positions[v]!) as [
      Point3,
      Point3,
      Point3,
    ];
    const weights = barycentric(corners[0], corners[1], corners[2], point)!;
    // Outside the triangle, within the pick's tolerance.
    expect(Math.min(...weights)).toBeLessThan(0);
    expect(Math.min(...weights)).toBeGreaterThanOrEqual(-1e-9);
    // In the column left of the line, while the triangle's bounds start right of it.
    expect(Math.floor((point[0] - grid.minX) / grid.cell)).toBe(7);
    expect(Math.floor((corners[0][0] - grid.minX) / grid.cell)).toBe(8);
    expect(gridTriangles(grid, point)).toContain(probe);
    // A point well clear of it, in the same column, does not list it.
    expect(gridTriangles(grid, [line - grid.cell / 2, 50])).not.toContain(probe);
  });

  it('lists nothing off the grid, on an empty grid, or for a point that is not one', () => {
    const { grid } = framed(() => null);
    expect(gridTriangles(grid, [-10, 500])).toEqual([]);
    expect(gridTriangles(grid, [500, 1e6])).toEqual([]);
    expect(gridTriangles(grid, [Number.NaN, 500])).toEqual([]);
    const empty = screenGrid([], []);
    expect(empty.columns).toBe(0);
    expect(gridTriangles(empty, [0, 0])).toEqual([]);
  });

  it('leaves out a triangle with no area', () => {
    const grid = screenGrid(
      [
        [0, 0, 0],
        [10, 0, 0],
        [0, 10, 0],
        [5, 5, 0],
        [6, 6, 0],
        [7, 7, 0],
      ],
      [
        [0, 1, 2],
        [3, 4, 5],
      ]
    );
    expect(gridTriangles(grid, [2, 2])).toEqual([0]);
    expect(gridTriangles(grid, [6, 6])).not.toContain(1);
  });
});
