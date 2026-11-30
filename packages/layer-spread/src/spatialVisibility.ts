import type { Point, Point3, Visibility } from './types.js';
import { orderSide } from './visibility.js';

/** Known relations apply to whole display layers, including new overlaps.
 * Witnesses retain the source support; no transitive relation is invented.
 * Opposed witnesses are a known cycle, never an unknown/guessed order. */
export interface SpatialPlane {
  normal: Point3;
  origin: Point3;
  faces: number[];
  groups: number[];
  orders: Point[];
  witnesses: { cell: number; stack: number[] }[];
}

/** The most entries the mask's lists may hold (see `spatialVisibility`). */
const SPATIAL_MASK_BUDGET = 250_000;

export function spatialPlaneSide(
  plane: Pick<SpatialPlane, 'normal' | 'origin'>,
  eye: Point3,
  previous?: 'front' | 'back'
): 'front' | 'back' {
  const delta = eye.map((v, i) => v - plane.origin[i]);
  const distance = Math.hypot(...delta);
  return orderSide(
    plane.normal.reduce((s, v, i) => s + v * delta[i], 0) /
      Math.max(distance, 1e-20),
    previous
  );
}

/** One plane's display layers (`members`: each one's faces, in the plane's
 * face order), the distinct pairs of them its orders stack (`upper`: lower to
 * upper as written, the front's way), and the entries those pairs put in the
 * front's lists (the upper layers' faces) and in the back's (the lower
 * layers'). Checks the plane as the mask always has, and marks its faces in
 * `planeOf`. */
function planeLayers(
  faceCount: number,
  plane: SpatialPlane,
  id: number,
  planeOf: number[]
) {
  const members: number[][] = [];
  const layerOf = new Map<number, number>();
  const layerOfGroup = new Map<number, number>();
  plane.faces.forEach((face, i) => {
    if (
      !Number.isInteger(face) ||
      face < 0 ||
      face >= faceCount ||
      planeOf[face] !== -1
    )
      throw new Error('Invalid spatial face identity');
    planeOf[face] = id;
    const group = plane.groups[i];
    if (!Number.isInteger(group))
      throw new Error('Invalid spatial display layer');
    let layer = layerOfGroup.get(group!);
    if (layer === undefined) {
      layer = members.length;
      layerOfGroup.set(group!, layer);
      members.push([]);
    }
    members[layer]!.push(face);
    layerOf.set(face, layer);
  });
  const upper = members.map(() => new Set<number>());
  let frontEntries = 0,
    backEntries = 0;
  for (const [lo, hi] of plane.orders) {
    const lower = layerOf.get(lo),
      above = layerOf.get(hi);
    if (lower === undefined || above === undefined)
      throw new Error('Order crosses source planes');
    if (lower === above || upper[lower]!.has(above)) continue;
    upper[lower]!.add(above);
    frontEntries += members[above]!.length;
    backEntries += members[lower]!.length;
  }
  return { members, upper, frontEntries, backEntries };
}

/** The executable CPU contract used by picks, vector fragments and GPU masks.
 *
 * An order between two display layers puts every face of the lower under
 * every face of the upper, so all the faces of one layer have the same direct
 * blockers: one list, shared by those faces (as `visibility`'s plane groups
 * share theirs), and never to be changed by a reader. The work is the entries
 * those lists hold — each distinct pair of layers once, as the faces of the
 * layer on top — not the pairs of faces they stand for, nor each cell that
 * repeats a pair. Each plane counts its larger side, so that a window which
 * admitted a model never meets a refusal when the eye crosses a plane. */
export function spatialVisibility(
  faceCount: number,
  planes: readonly SpatialPlane[],
  eye: Point3
): Visibility {
  const above = Array<number[]>(faceCount);
  const planeOf = Array<number>(faceCount).fill(-1);
  let work = 0;
  planes.forEach((plane, id) => {
    const layers = planeLayers(faceCount, plane, id, planeOf);
    work += Math.max(layers.frontEntries, layers.backEntries);
    if (work > SPATIAL_MASK_BUDGET)
      throw new Error('Spatial visibility exceeds mask budget');
    const { members, upper } = layers;
    const back = spatialPlaneSide(plane, eye) === 'back';
    const blockers = members.map(() => [] as number[]);
    upper.forEach((ups, lower) =>
      ups.forEach((up) => {
        const [under, over] = back ? [up, lower] : [lower, up];
        for (const face of members[over]!) blockers[under]!.push(face);
      })
    );
    blockers.forEach((list, layer) => {
      list.sort((a, b) => a - b);
      for (const face of members[layer]!) above[face] = list;
    });
  });
  if (planeOf.includes(-1)) throw new Error('Missing spatial face');
  // The mask path is intentional even for DAGs: ranks would invent relations
  // through an absent face, and cannot express independent spatial planes.
  return {
    ranks: null,
    cyclic: true,
    above,
    planeOf,
  };
}
