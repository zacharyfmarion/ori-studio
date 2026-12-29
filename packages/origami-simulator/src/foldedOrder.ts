// The layers of the finished flat fold, for drawing a simulated mesh in their order.
//
// A simulation does not keep paper from passing through itself, so in a nearly
// flat fold the depths of two layers say little about which lies over which. The
// finished fold does say.
import type { Vec3 } from './bsp.js';

/** Which face lies over which in the finished flat fold of a mesh's sheet. */
export interface FoldedOrder {
  /** Per triangle of `faceIndices`, the face of the fold it is part of; negative for none. */
  faces: Int32Array;
  /** Per face, 1 where the front of its paper looks up in the finished fold. */
  frontUp: Uint8Array;
  /** The faces the fold stacks, two by two: `[upper, lower, …]`. */
  pairs: Uint32Array;
  /** Per face, its largest triangle ({@link largestTriangles}): all of it is taken to lie as that does. */
  largest: Uint32Array;
}

/** Triangles, by three vertices each, and where each vertex is now. */
export interface PosedMesh {
  positions: ArrayLike<number>;
  faceIndices: ArrayLike<number>;
}

/** Per face of a finished fold, the largest of its triangles on a flat sheet; 0 for a face that has none. */
export function largestTriangles(
  faces: Int32Array,
  count: number,
  { positions, faceIndices }: PosedMesh
): Uint32Array {
  const largest = new Uint32Array(count);
  const most = new Float64Array(count);
  faces.forEach((face, triangle) => {
    if (face < 0) return;
    const area = length(across(triangle, positions, faceIndices));
    if (area > most[face]!) [largest[face], most[face]] = [triangle, area];
  });
  return largest;
}

/**
 * How far below the lower of two layers the upper one can be, as a share of the larger one's
 * size, and still be taken to have only slipped through it. Any further, and the fold is
 * still open there: the upper one has yet to come round. The more the two still stand open
 * to each other the less it is, down to nothing for two that look opposite ways.
 */
export const SLIPPED = 0.5;

/** How a face lies, as its largest triangle does. */
interface Lie {
  middle: Vec3;
  /** The way it looks up in the finished fold, as long as `twice`. */
  up: Vec3;
  /** Twice the triangle's area. */
  twice: number;
}

/**
 * Whether two faces the finished fold stacks, by number, already lie as it stacks them in
 * a pose of its mesh, or have only slipped through each other. The live view asks the same
 * on the GPU (`STACKED_GLSL`, `webgl/paperTable.ts`).
 */
export function alreadyStacked(
  { frontUp, largest }: Pick<FoldedOrder, 'frontUp' | 'largest'>,
  { positions, faceIndices }: PosedMesh
): (upper: number, lower: number) => boolean {
  const known: Lie[] = [];
  const lieOf = (face: number): Lie => {
    const triangle = largest[face]!;
    const [a, b, c] = corners(triangle, positions, faceIndices);
    const back = across(triangle, positions, faceIndices);
    // The camera is a mirror (`webgl/camera.ts`): the front looks where this does not point.
    const way = frontUp[face] === 1 ? -1 : 1;
    return {
      middle: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3],
      up: [back[0] * way, back[1] * way, back[2] * way],
      twice: length(back),
    };
  };
  return (upper, lower) => {
    const top = (known[upper] ??= lieOf(upper));
    const under = (known[lower] ??= lieOf(lower));
    // The larger one says more of which way is down.
    const down = less(under.middle, top.middle);
    const below = (dot(down, top.up) + dot(down, under.up)) / (top.twice + under.twice);
    const closed = 0.5 + (0.5 * dot(top.up, under.up)) / (top.twice * under.twice);
    return below < SLIPPED * closed * Math.sqrt(0.5 * Math.max(top.twice, under.twice));
  };
}

const NOTHING: readonly number[] = [];

/**
 * Per triangle, the ones drawn over it wherever both are, whatever their depths.
 * Where the eye sees two faces from the side they look up to, that is the upper
 * one; where it sees both from below, the lower. Depth decides between two seen from
 * different sides, and between two that have yet to come together ({@link SLIPPED}).
 *
 * Triangles of one face seen from one side share one list.
 */
export function coveringTriangles(
  order: FoldedOrder,
  triangles: ReadonlyArray<{ source: number; winding: number }>,
  mesh: PosedMesh
): ReadonlyArray<readonly number[]> {
  const { faces, frontUp, pairs } = order;
  // A face seen from above and the same face seen from below, as two numbers.
  const seen = triangles.map(({ source, winding }) => {
    const face = faces[source] ?? -1;
    return face < 0 ? -1 : face * 2 + (winding >= 0 === (frontUp[face] === 1) ? 1 : 0);
  });
  const members = new Map<number, number[]>();
  seen.forEach((key, triangle) => {
    if (key < 0) return;
    const list = members.get(key);
    if (list) list.push(triangle);
    else members.set(key, [triangle]);
  });
  const stacked = alreadyStacked(order, mesh);
  const over = new Map<number, number[]>();
  const cover = (above: number, below: number) => {
    const covering = members.get(above)!;
    const list = over.get(below);
    if (list) for (const triangle of covering) list.push(triangle);
    else over.set(below, [...covering]);
  };
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const [upper, lower] = [pairs[i]!, pairs[i + 1]!];
    const above = members.has(upper * 2 + 1) && members.has(lower * 2 + 1);
    const below = members.has(upper * 2) && members.has(lower * 2);
    if (!(above || below) || !stacked(upper, lower)) continue;
    if (above) cover(upper * 2 + 1, lower * 2 + 1);
    if (below) cover(lower * 2, upper * 2);
  }
  return seen.map((key) => over.get(key) ?? NOTHING);
}

function corners(
  triangle: number,
  positions: ArrayLike<number>,
  faceIndices: ArrayLike<number>
): [Vec3, Vec3, Vec3] {
  const at = (corner: number): Vec3 => {
    const vertex = 3 * faceIndices[3 * triangle + corner]!;
    return [positions[vertex]!, positions[vertex + 1]!, positions[vertex + 2]!];
  };
  return [at(0), at(1), at(2)];
}

/** Across a triangle, at right angles to it: as long as twice its area. */
function across(
  triangle: number,
  positions: ArrayLike<number>,
  faceIndices: ArrayLike<number>
): Vec3 {
  const [a, b, c] = corners(triangle, positions, faceIndices);
  const [u, v] = [less(b, a), less(c, a)];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (v: Vec3): number => Math.sqrt(dot(v, v));
