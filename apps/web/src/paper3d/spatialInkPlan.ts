import type { SpatialMeshOrder } from './folded3dMaterial';
import {
  mergeMaskRanges,
  spatialDrawSchedule,
  type SpatialDrawPlane,
  type SpatialPlaneSchedule,
} from './spatialDrawPlan';
import {
  spatialInkSchedule,
  spatialRankFields,
  type SpatialInkOwnerWork,
} from './spatialInkRank';
import { spatialInkOwnership } from './spatialInkOwnership';

type Range = { start: number; count: number };
export interface SpatialInkOwner {
  plane: SpatialDrawPlane;
  front: readonly Range[];
  back: readonly Range[];
}
/** A rank field as the GPU draws it (`spatialRankFields`): index runs and
 * the unshifted value each writes. One object per field, so a renderer can
 * tell the one it holds. */
export interface SpatialInkField {
  draws: { ranges: readonly Range[]; value: number }[];
}
export interface SpatialInkRank {
  field: SpatialInkField;
  /** The highest value a pixel may hold and show the crease (unshifted). */
  ref: number;
}
export interface SpatialInkGroup {
  owners: SpatialInkOwner[];
  edges: Range;
  /** Per side of its one owner's plane: the rank test this run takes there
   * instead of drawing its owner's mask, or null. */
  rank?: { front: SpatialInkRank | null; back: SpatialInkRank | null };
}

/** A hinge has one stroke and an owner on each incident source plane. Both
 * planes' known covers apply: drawing a second copy with only the other
 * plane's masks lets buried hinges poke through their covering paper.
 * Coplanar folds keep their separate owners (either exposed side can draw
 * that outline). Auxiliary segments have their own material vertex IDs.
 *
 * Every face with the same masks on both sides (a display layer's faces)
 * shares one owner, so a run of creases of one layer's faces is one group,
 * however many faces it crosses. Creases keep their order, and each one is
 * masked as its own face's draw is: by its owner's masks, or, where
 * `spatialInkSchedule` says so, by the rank field that answers the same
 * (`spatialRankFields`), which a window of runs loads once. */
export function prepareSpatialInkPlan(
  order: SpatialMeshOrder,
  planes: readonly SpatialDrawPlane[],
  indices: Uint32Array,
  schedule: readonly SpatialPlaneSchedule[] = spatialDrawSchedule(
    order.ranges.length,
    order.planes
  )
): SpatialInkGroup[] {
  const triangles = order.ranges.map((r) => r.faceIndexCount / 3);
  const { tests, runs: maskRuns, fields } = spatialRankFields(schedule, triangles);
  const gpuFields: SpatialInkField[] = fields.map(({ plane, draws }) => ({
    draws: draws.map(({ layers, value }) => ({
      ranges: mergeMaskRanges(
        layers.flatMap((l) => schedule[plane]!.layers.members[l]!),
        order.ranges
      ),
      value,
    })),
  }));
  const owners: SpatialInkOwner[] = [];
  const works = new Map<SpatialInkOwner, SpatialInkOwnerWork>();
  const ranks = new Map<SpatialInkOwner, (SpatialInkRank | null)[]>();
  planes.forEach((plane, p) => {
    const { layers, front, back } = schedule[p]!;
    const sides = [front, back];
    // Each mask's index runs (the plan's own) and triangles, and what a
    // cycle's survivor coverage draws on each side.
    const ranges = sides.map((side, s) => {
      const own = plane[s === 0 ? 'front' : 'back'];
      if (own.length !== side.groups.length)
        throw new Error('Spatial ink plan needs the draw plan of its schedule');
      const byMask: (readonly Range[])[] = [];
      side.groups.forEach(({ mask }, g) => (byMask[mask] ??= own[g]!.maskRanges));
      return byMask;
    });
    const count = (list: readonly Range[]) =>
      list.reduce((n, r) => n + r.count / 3, 0);
    const coverage = sides.map((side, s) =>
      layers.cyclic
        ? side.groups.reduce(
            (n, { faces, mask }) =>
              n +
              count(ranges[s]![mask]!) +
              faces.reduce((m, f) => m + triangles[f]!, 0),
            0
          )
        : 0
    );
    const frontOf: number[] = [];
    for (const { faces, mask } of front.groups)
      for (const f of faces) frontOf[f] = mask;
    const shared = new Map<number, SpatialInkOwner>();
    for (const { faces, mask: b } of back.groups)
      for (const face of faces) {
        const f = frontOf[face]!;
        const key = f * back.masks.length + b;
        let owner = shared.get(key);
        if (!owner) {
          owner = { plane, front: ranges[0]![f]!, back: ranges[1]![b]! };
          shared.set(key, owner);
          const test = [tests[p]![0]![f], tests[p]![1]![b]];
          works.set(owner, {
            plane: p,
            masks: [
              count(owner.front) + coverage[0]!,
              count(owner.back) + coverage[1]!,
            ],
            runs: [maskRuns[p]![0]![f]!, maskRuns[p]![1]![b]!],
            fields: [test[0]?.field ?? -1, test[1]?.field ?? -1],
          });
          ranks.set(
            owner,
            test.map((t) => (t ? { field: gpuFields[t.field]!, ref: t.ref } : null))
          );
        }
        owners[face] = owner;
      }
  });
  // The budget's runs (`spatialDrawWork`), so the schedule's choices are
  // its own; a run left with no crease draws nothing.
  const { rows: withAux, edges: edgeOf } = spatialInkRowsWithAux(
    spatialInkOwnership(order, indices),
    order.edgeFaces
  );
  const runs = spatialInkRuns(withAux, (f) => owners[f]!);
  const { rank } = spatialInkSchedule(
    runs.map((run) => run.owners.map((o) => works.get(o)!)),
    fields,
    planes.length
  );
  return runs.flatMap((run, r) => {
    const edges = edgeOf
      .slice(run.edges.start, run.edges.start + run.edges.count)
      .filter((e) => e >= 0);
    if (!edges.length) return [];
    const group: SpatialInkGroup = {
      owners: run.owners,
      edges: { start: edges[0]!, count: edges.length },
    };
    const [front, back] = rank[r]!;
    if (!front && !back) return [group];
    const tested = ranks.get(run.owners[0]!)!;
    group.rank = { front: front ? tested[0]! : null, back: back ? tested[1]! : null };
    return [group];
  });
}

/**
 * `rows` (`spatialInkOwnership`'s, one per crease, `edgeFaces` each one's
 * face), each face's followed by a row of the face alone with no crease:
 * where the draw budget puts the face's aux pieces before the mesh exists.
 * Aux pieces are creases of the face alone after its ring, so on a mesh with
 * them that row joins theirs, and the ink plan and the budget run the same
 * runs, which the plan and the budget each build with this. `edges` is each
 * row's crease, or -1.
 */
export function spatialInkRowsWithAux(
  rows: readonly (readonly number[] | undefined)[],
  edgeFaces: readonly number[]
): { rows: (readonly number[] | undefined)[]; edges: number[] } {
  const out: (readonly number[] | undefined)[] = [];
  const edges: number[] = [];
  rows.forEach((row, e) => {
    out.push(row);
    edges.push(e);
    const face = edgeFaces[e]!;
    if (edgeFaces[e + 1] !== face) {
      out.push([face]);
      edges.push(-1);
    }
  });
  return { rows: out, edges };
}

/** The runs of creases one ink draw takes: consecutive drawn creases
 * (`spatialInkOwnership`'s rows; an undefined row is not drawn) whose rows of
 * owners are the same owners, `ownerOf` each row's faces. */
export function spatialInkRuns<T>(
  rows: readonly (readonly number[] | undefined)[],
  ownerOf: (face: number) => T
): { owners: T[]; edges: Range }[] {
  const groups: { owners: T[]; edges: Range }[] = [];
  rows.forEach((faces, e) => {
    if (!faces) return;
    const row = faces.map(ownerOf);
    const previous = groups.at(-1);
    if (
      previous &&
      previous.edges.start + previous.edges.count === e &&
      previous.owners.length === row.length &&
      previous.owners.every((o, i) => o === row[i])
    ) {
      previous.edges.count++;
    } else groups.push({ owners: row, edges: { start: e, count: 1 } });
  });
  return groups;
}
