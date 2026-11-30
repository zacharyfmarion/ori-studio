import {
  spatialLayers,
  type SpatialPlane,
  type SpatialPlaneLayers,
} from '@oristudio/layer-spread';
import type { SpatialMeshOrder } from './folded3dMaterial';
import type { Folded3dRange } from './folded3dMesh';

export interface SpatialDrawGroup {
  faces: number[];
  blockers: readonly number[];
  maskRanges: { start: number; count: number }[];
}
export interface SpatialDrawPlane {
  plane: SpatialPlane;
  cyclic: boolean;
  front: SpatialDrawGroup[];
  back: SpatialDrawGroup[];
}

/** One side of a plane's schedule, before it has index ranges: each group's
 * faces and its blockers' display layers, which every face in it shares. */
export interface SpatialSideGroup {
  faces: number[];
  /** An index into the side's `masks`. */
  mask: number;
}
export interface SpatialSideSchedule {
  groups: SpatialSideGroup[];
  /** Each distinct list of blockers on this side, once: the sorted faces, and
   * the display layers they are. */
  masks: { faces: readonly number[]; layers: readonly number[] }[];
}
export interface SpatialPlaneSchedule {
  layers: SpatialPlaneLayers;
  front: SpatialSideSchedule;
  back: SpatialSideSchedule;
}

/**
 * The order both GPU plans draw a plane's faces in, a display layer at a
 * time, and the blockers each one masks with — what `spatialVisibility`
 * gives the plane's faces from an eye on that side, a list per layer.
 *
 * A face masks with its layer's blockers wherever it is drawn, so a group of
 * faces sharing a list shares one mask. Faces are drawn in the plane's face
 * order but for one exception, which is what lets a layer's faces, which are
 * not consecutive in that order, share a group: a face may be drawn ahead of
 * a face of a layer **related** to its own (an order puts one over the
 * other), never ahead of a face of its own layer or of an unrelated one. Two
 * related faces never both paint a pixel: one is the other's blocker, so its
 * triangles are in the other's mask wherever they cover it. So the faces that
 * survive at a pixel are pairwise unrelated, they are drawn in face order,
 * and an equal-depth tie between them goes the way the unbatched renderer
 * (and the CPU's triangle-order tie) sends it. Survivor coverage is a union,
 * and depth is the nearest written, neither of which depends on the order.
 */
export function spatialDrawSchedule(
  faceCount: number,
  planes: readonly SpatialPlane[]
): SpatialPlaneSchedule[] {
  return spatialLayers(faceCount, planes).planes.map((layers) => {
    const lower = layers.members.map(() => [] as number[]);
    layers.upper.forEach((ups, layer) => ups.forEach((up) => lower[up]!.push(layer)));
    return {
      layers,
      front: sideSchedule(layers, layers.upper.map((ups) => [...ups])),
      back: sideSchedule(layers, lower),
    };
  });
}

function sideSchedule(
  { members, upper }: SpatialPlaneLayers,
  blockerLayers: readonly number[][]
): SpatialSideSchedule {
  // Each layer's blockers, as one sorted list per distinct content.
  const masks: SpatialSideSchedule['masks'] = [];
  const maskOfKey = new Map<string, number>();
  const maskOf = blockerLayers.map((ups) => {
    const faces = ups.flatMap((up) => members[up]!).sort((a, b) => a - b);
    const key = faces.join(',');
    let mask = maskOfKey.get(key);
    if (mask === undefined) {
      mask = masks.length;
      maskOfKey.set(key, mask);
      masks.push({ faces, layers: [...ups].sort((a, b) => a - b) });
    }
    return mask;
  });
  const related = (a: number, b: number) =>
    upper[a]!.has(b) || upper[b]!.has(a);
  const layerOf = new Map<number, number>();
  members.forEach((faces, layer) => faces.forEach((f) => layerOf.set(f, layer)));
  const order = members.flat().sort((a, b) => a - b);

  const groups: SpatialSideGroup[] = [];
  const groupLayers: Set<number>[] = [];
  const remaining = members.map((faces) => faces.length);
  /** Per open layer (seen, with faces still to come): its latest group, and
   * whether a group after that one holds a layer it may not pass. */
  const latest = new Map<number, number>();
  const blocked = new Set<number>();
  const join = (group: number, layer: number) => {
    if (groupLayers[group]!.has(layer)) return;
    groupLayers[group]!.add(layer);
    for (const [open, at] of latest)
      if (at < group && (open === layer || !related(open, layer)))
        blocked.add(open);
  };
  for (const face of order) {
    const layer = layerOf.get(face)!;
    const mask = maskOf[layer]!;
    const last = groups.length - 1;
    const own = latest.get(layer);
    let group: number;
    if (last >= 0 && groups[last]!.mask === mask) group = last;
    else if (own !== undefined && !blocked.has(layer) && groups[own]!.mask === mask)
      group = own;
    else {
      group = groups.length;
      groups.push({ faces: [], mask });
      groupLayers.push(new Set());
    }
    groups[group]!.faces.push(face);
    join(group, layer);
    if (latest.get(layer) !== group) {
      latest.set(layer, group);
      blocked.delete(layer);
    }
    if (--remaining[layer]! === 0) {
      latest.delete(layer);
      blocked.delete(layer);
    }
  }
  return { groups, masks };
}

/** Immutable per-mesh schedules. Only the eye's side of each source plane
 * changes during orbit; rebuilding the relations per frame is waste. Each
 * group draws one mask, of its display layers' blockers, and paints its faces
 * in the order {@link spatialDrawSchedule} gives. A mask is a union, so its
 * index runs are merged wherever they touch. */
export function prepareSpatialDrawPlan(
  order: SpatialMeshOrder
): SpatialDrawPlane[] {
  const schedule = spatialDrawSchedule(order.ranges.length, order.planes);
  return order.planes.map((plane, p) => {
    const sides = (side: SpatialSideSchedule): SpatialDrawGroup[] => {
      const ranges = side.masks.map((mask) =>
        mergeMaskRanges(mask.faces, order.ranges)
      );
      return side.groups.map(({ faces, mask }) => ({
        faces,
        blockers: side.masks[mask]!.faces,
        maskRanges: ranges[mask]!,
      }));
    };
    const { layers, front, back } = schedule[p]!;
    return {
      plane,
      cyclic: layers.cyclic,
      front: sides(front),
      back: sides(back),
    };
  });
}

/** Mask draws only union coverage, so the blockers' index runs are submitted
 * in index order and merged wherever one ends where the next starts. Never
 * bridge a gap: that would add an unrelated blocker. Painted faces keep their
 * own draws, in the schedule's order. */
function mergeMaskRanges(
  blockers: readonly number[],
  ranges: readonly Folded3dRange[]
) {
  const runs = blockers
    .map((face) => ranges[face]!)
    .filter((range) => range.faceIndexCount > 0)
    .sort((a, b) => a.faceIndexStart - b.faceIndexStart);
  const merged: { start: number; count: number }[] = [];
  for (const { faceIndexStart: start, faceIndexCount: count } of runs) {
    const previous = merged.at(-1);
    if (previous && previous.start + previous.count === start)
      previous.count += count;
    else merged.push({ start, count });
  }
  return merged;
}
