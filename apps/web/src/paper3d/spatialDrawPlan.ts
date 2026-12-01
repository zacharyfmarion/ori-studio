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
  /** The plane's display layers in {@link spatialLayerOrder}. */
  order: SpatialLayerOrder;
  front: SpatialSideSchedule;
  back: SpatialSideSchedule;
}

export interface SpatialLayerOrder {
  /** Every layer once: component by component, each bottom first. */
  layers: number[];
  /** Each layer's component, numbered in that order. */
  component: number[];
  /** Each component's layers, bottom first. */
  components: number[][];
}

/**
 * The order the GPU lays a plane's display layers out in and the ink's rank
 * field counts them in: each set of layers the orders connect (a component),
 * in the order of its first layer; within one, a topological order of
 * `upper`, bottom first (Kahn's sort, ready layers in index order), and the
 * layers of a cycle, which the sort never reaches, after the others in index
 * order. Layers of different components are unrelated, so none masks
 * another's: keeping a component's layers together keeps every mask, which
 * is layers of one component, inside its run.
 */
export function spatialLayerOrder(
  upper: readonly ReadonlySet<number>[]
): SpatialLayerOrder {
  const root = upper.map((_, layer) => layer);
  const find = (layer: number): number => {
    while (root[layer] !== layer) layer = root[layer] = root[root[layer]!]!;
    return layer;
  };
  upper.forEach((ups, layer) =>
    ups.forEach((up) => {
      const [a, b] = [find(layer), find(up)];
      if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
    })
  );
  const componentOfRoot = new Map<number, number>();
  const members: number[][] = [];
  upper.forEach((_, layer) => {
    const r = find(layer);
    let c = componentOfRoot.get(r);
    if (c === undefined) {
      c = members.length;
      componentOfRoot.set(r, c);
      members.push([]);
    }
    members[c]!.push(layer);
  });
  const indegree = upper.map(() => 0);
  for (const ups of upper) for (const up of ups) indegree[up]!++;
  const component = upper.map(() => 0);
  const components = members.map((own, c) => {
    const ready = own.filter((layer) => indegree[layer] === 0);
    for (let i = 0; i < ready.length; i++)
      for (const up of [...upper[ready[i]!]!].sort((a, b) => a - b))
        if (--indegree[up]! === 0) ready.push(up);
    if (ready.length < own.length) {
      const placed = new Set(ready);
      for (const layer of own) if (!placed.has(layer)) ready.push(layer);
    }
    for (const layer of ready) component[layer] = c;
    return ready;
  });
  return { layers: components.flat(), component, components };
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
  return spatialLayers(faceCount, planes).planes.map((layers, p) => {
    const lower = layers.members.map(() => [] as number[]);
    layers.upper.forEach((ups, layer) => ups.forEach((up) => lower[up]!.push(layer)));
    const { faces } = planes[p]!;
    return {
      layers,
      order: spatialLayerOrder(layers.upper),
      front: sideSchedule(layers, faces, layers.upper.map((ups) => [...ups])),
      back: sideSchedule(layers, faces, lower),
    };
  });
}

function sideSchedule(
  { members, upper }: SpatialPlaneLayers,
  order: readonly number[],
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
  order: SpatialMeshOrder,
  schedule: readonly SpatialPlaneSchedule[] = spatialDrawSchedule(
    order.ranges.length,
    order.planes
  )
): SpatialDrawPlane[] {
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
export function mergeMaskRanges(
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
