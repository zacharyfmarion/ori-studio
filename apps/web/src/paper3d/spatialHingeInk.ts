import type { Point3 } from '@oristudio/layer-spread';
import type { SpatialInkGroup, SpatialInkOwner } from './spatialInkPlan';

/** Where a mesh's lines run now, and the paper beside them. */
export interface SpatialLines {
  /** Every vertex: `x, y, z, 0`. */
  positions: Float32Array;
  /** Each line's two ends. */
  ends: Uint32Array;
  /** A corner of the paper on either side of each line, its own panel's first. */
  beside: Int32Array;
}

/**
 * The panel whose edge a fold between two planes is, seen from `eye`, or null
 * where it is no more one's than the other's. With both panels on one side of
 * the fold it is the nearer one's: paper that lies between them covers only the
 * further.
 */
export function nearerInkOwner(
  { owners, edges }: SpatialInkGroup,
  { positions, ends, beside }: SpatialLines,
  eye: Readonly<Point3>
): SpatialInkOwner | null {
  if (owners.length !== 2) return null;
  const line = 2 * edges.start;
  const start = 4 * ends[line]!;
  const end = 4 * ends[line + 1]!;
  const one = 4 * beside[line]!;
  const other = 4 * beside[line + 1]!;
  const from = (vertex: number, axis: number) =>
    positions[vertex + axis]! - positions[start + axis]!;
  /** Which side a corner is on of the plane through the fold and what is `x, y, z` from its start. */
  const side = (x: number, y: number, z: number, corner: number) =>
    from(end, 0) * (y * from(corner, 2) - z * from(corner, 1)) +
    from(end, 1) * (z * from(corner, 0) - x * from(corner, 2)) +
    from(end, 2) * (x * from(corner, 1) - y * from(corner, 0));
  const x = eye[0] - positions[start]!;
  const y = eye[1] - positions[start + 1]!;
  const z = eye[2] - positions[start + 2]!;
  const seenOn = side(x, y, z, one);
  if (seenOn * side(x, y, z, other) <= 0) return null;
  const behind = side(from(one, 0), from(one, 1), from(one, 2), other);
  return owners[behind * seenOn > 0 ? 0 : 1]!;
}

/**
 * 1 for each line that is drawn twice, once for either of its panels: the lines
 * within a plane that `ink` keeps a copy of on both.
 */
export function linesDrawnTwice(ink: readonly SpatialInkGroup[], ends: Uint32Array): Uint8Array {
  const twice = new Uint8Array(ends.length / 2);
  const drawn = new Map<string, number>();
  for (const { edges } of ink) {
    for (let line = edges.start; line < edges.start + edges.count; line += 1) {
      const [a, b] = [ends[2 * line]!, ends[2 * line + 1]!];
      const between = a < b ? `${a}:${b}` : `${b}:${a}`;
      const copy = drawn.get(between);
      if (copy === undefined) drawn.set(between, line);
      else twice[line] = twice[copy] = 1;
    }
  }
  return twice;
}
