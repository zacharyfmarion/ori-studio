/**
 * Where places on the flat sheet are in a model. A place is on the paper, not
 * on the mesh, so two models of one sheet, creased and triangulated apart, are
 * read at the same places: what a view is carried between two simulated steps
 * by (`diagram/capture/simulatedPoseCarry.ts`).
 *
 * Pure: the worker's session calls {@link sampleSheet} on what the solver
 * holds, or on a shape a step keeps.
 */

/** A model as it is sampled: each node on the flat sheet and in the model, xyz, and three nodes a triangle. */
export interface SampledMesh {
  flat: Float32Array;
  positions: Float32Array;
  triangles: Uint32Array;
}

/** How far a flat sheet reaches along the two axes it lies in, the earlier axis first. */
export interface SheetSpan {
  width: number;
  height: number;
}

/** The two axes a flat sheet lies in, the earlier first, where it starts along each and how far it reaches. */
interface SheetPlane {
  axes: [number, number];
  start: [number, number];
  size: [number, number];
}

function planeOf(min: readonly number[], max: readonly number[]): SheetPlane {
  const reach = [0, 1, 2].map((axis) => max[axis]! - min[axis]!);
  // The one it is thinnest along is the one it lies across; the last of them, for a sheet with no size.
  const across = reach.lastIndexOf(Math.min(...reach));
  const [a, b] = [0, 1, 2].filter((axis) => axis !== across) as [number, number];
  return { axes: [a, b], start: [min[a]!, min[b]!], size: [reach[a]!, reach[b]!] };
}

/** How far a sheet reaches, from its points as a pattern has them, two or three numbers each. */
export function sheetSpanOf(points: readonly (readonly number[])[]): SheetSpan {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = point[axis] ?? 0;
      min[axis] = Math.min(min[axis]!, value);
      max[axis] = Math.max(max[axis]!, value);
    }
  }
  if (points.length === 0) return { width: 0, height: 0 };
  const [width, height] = planeOf(min, max).size;
  return { width, height };
}

/** How many buckets across the sheet, each way, the places are sorted into to be looked up. */
const BUCKETS = 32;

/** How far outside a triangle, in barycentric terms, a place may lie and still be in it. */
const INSIDE = 1e-9;

/** Below this, twice a triangle's area on a sheet 1 across each way is none. */
const NO_AREA = 1e-14;

/**
 * Where each of `places` is in the model, x, y and z. A place is how far
 * across the sheet's box it lies, 0 to 1 along each of the sheet's two axes,
 * the earlier axis first; it is where the triangle it lies in has gone, as far
 * between the triangle's corners there as on the sheet. NaN for one that lies
 * in no triangle: off the paper, or in a hole.
 */
export function sampleSheet(
  { flat, positions, triangles }: SampledMesh,
  places: Float32Array
): Float32Array {
  const samples = new Float32Array((places.length / 2) * 3).fill(NaN);
  if (flat.length === 0) return samples;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < flat.length; index += 1) {
    const axis = index % 3;
    min[axis] = Math.min(min[axis]!, flat[index]!);
    max[axis] = Math.max(max[axis]!, flat[index]!);
  }
  const { axes, start, size } = planeOf(min, max);

  const bucketOf = (at: number) => Math.min(BUCKETS - 1, Math.max(0, Math.floor(at * BUCKETS)));
  const buckets: number[][] = Array.from({ length: BUCKETS * BUCKETS }, () => []);
  for (let place = 0; place < places.length / 2; place += 1)
    buckets[bucketOf(places[place * 2 + 1]!) * BUCKETS + bucketOf(places[place * 2]!)]!.push(place);

  /** Where a node is across the sheet's box, along its first axis or its second. */
  const across = (node: number, way: 0 | 1) =>
    (flat[node * 3 + axes[way]]! - start[way]) / (size[way] || 1);
  for (let triangle = 0; triangle < triangles.length; triangle += 3) {
    const [a, b, c] = [triangles[triangle]!, triangles[triangle + 1]!, triangles[triangle + 2]!];
    const [au, bu, cu] = [across(a, 0), across(b, 0), across(c, 0)];
    const [av, bv, cv] = [across(a, 1), across(b, 1), across(c, 1)];
    const area = (bv - cv) * (au - cu) + (cu - bu) * (av - cv);
    if (!(Math.abs(area) > NO_AREA)) continue;
    const lastRow = bucketOf(Math.max(av, bv, cv));
    const lastColumn = bucketOf(Math.max(au, bu, cu));
    for (let row = bucketOf(Math.min(av, bv, cv)); row <= lastRow; row += 1) {
      for (let column = bucketOf(Math.min(au, bu, cu)); column <= lastColumn; column += 1) {
        for (const place of buckets[row * BUCKETS + column]!) {
          const u = places[place * 2]! - cu;
          const v = places[place * 2 + 1]! - cv;
          const atA = ((bv - cv) * u + (cu - bu) * v) / area;
          const atB = ((cv - av) * u + (au - cu) * v) / area;
          const atC = 1 - atA - atB;
          if (atA < -INSIDE || atB < -INSIDE || atC < -INSIDE) continue;
          for (let axis = 0; axis < 3; axis += 1)
            samples[place * 3 + axis] =
              atA * positions[a * 3 + axis]! +
              atB * positions[b * 3 + axis]! +
              atC * positions[c * 3 + axis]!;
        }
      }
    }
  }
  return samples;
}
