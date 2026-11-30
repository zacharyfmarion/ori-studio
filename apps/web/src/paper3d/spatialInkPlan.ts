import type { SpatialMeshOrder } from './folded3dMaterial';
import type { SpatialDrawPlane } from './spatialDrawPlan';
import { spatialInkOwnership } from './spatialInkOwnership';

type Range = { start: number; count: number };
export interface SpatialInkOwner {
  plane: SpatialDrawPlane;
  front: readonly Range[];
  back: readonly Range[];
}
export interface SpatialInkGroup {
  owners: SpatialInkOwner[];
  edges: Range;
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
 * masked as its own face's draw is. */
export function prepareSpatialInkPlan(
  order: SpatialMeshOrder,
  planes: readonly SpatialDrawPlane[],
  indices: Uint32Array
): SpatialInkGroup[] {
  const owners: SpatialInkOwner[] = [];
  const fronts: Range[][] = [];
  for (const plane of planes) {
    for (const group of plane.front)
      for (const face of group.faces) fronts[face] = group.maskRanges;
    const shared = new Map<readonly Range[], Map<readonly Range[], SpatialInkOwner>>();
    for (const group of plane.back)
      for (const face of group.faces) {
        const front = fronts[face]!,
          back = group.maskRanges;
        let byBack = shared.get(front);
        if (!byBack) shared.set(front, (byBack = new Map()));
        let owner = byBack.get(back);
        if (!owner) byBack.set(back, (owner = { plane, front, back }));
        owners[face] = owner;
      }
  }
  return spatialInkRuns(spatialInkOwnership(order, indices), (f) => owners[f]!);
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
