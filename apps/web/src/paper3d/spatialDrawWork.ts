import type { SpatialPlane } from '@oristudio/layer-spread';
import {
  spatialDrawSchedule,
  type SpatialPlaneSchedule,
  type SpatialSideSchedule,
} from './spatialDrawPlan';
import { spatialInkRuns } from './spatialInkPlan';
import { spatialInkOwnership } from './spatialInkOwnership';

/** What the draw budget counts, in the units the GPU plans work in. */
export interface SpatialDrawWork {
  /** Distinct pairs of display layers the planes' orders stack. */
  relations: number;
  /** The most mask triangles one frame draws: per plane, the side of it the
   * eye sees that costs more, summed (each plane's side is the eye's own). */
  draws: number;
}

/**
 * The work `prepareSpatialDrawPlan` and `prepareSpatialInkPlan` hand the GPU
 * for a material's `faces` (its rings, in material vertex ids) and `planes`,
 * counted from the same schedule before any mesh exists.
 *
 * Per frame and per plane, on the side the eye sees: each draw group masks
 * once with its blockers' triangles; each run of creases (the ring edges in
 * the order the mesh writes them, face by face) masks once per owner with
 * that owner's blockers on its own plane. Two things the material cannot see
 * are counted at their most. A face's aux pieces follow its ring edges, so
 * they open at most one more run, of that face's own owner, after a ring
 * that ends on a hinge or on a hinge's second copy; every such face is
 * charged that run. And a crease owned on a cyclic plane first masks with
 * that plane's survivor coverage (its groups' masks and faces again), which
 * the renderer keeps between runs when it can; every such owner is charged
 * it. So the count is never less than what a frame draws.
 */
export function spatialDrawWork(
  faces: readonly (readonly number[])[],
  planes: readonly SpatialPlane[],
  triangleFaces: readonly number[],
  schedule: readonly SpatialPlaneSchedule[] = spatialDrawSchedule(
    faces.length,
    planes
  )
): SpatialDrawWork {
  const triangles = faces.map(() => 0);
  for (const f of triangleFaces) triangles[f]!++;
  const sum = (list: readonly number[]) =>
    list.reduce((n, f) => n + triangles[f]!, 0);
  /** Per plane and side: each mask's triangles, each face's mask, the
   * groups' masks, and the survivor coverage of a cyclic plane. */
  const sides = schedule.map(({ front, back }) =>
    [front, back].map((side: SpatialSideSchedule) => {
      const maskTriangles = side.masks.map((m) => sum(m.faces));
      const maskOf = new Map<number, number>();
      let groups = 0,
        coverage = 0;
      for (const { faces: members, mask } of side.groups) {
        for (const f of members) maskOf.set(f, mask);
        groups += maskTriangles[mask]!;
        coverage += maskTriangles[mask]! + sum(members);
      }
      return { maskTriangles, maskOf, groups, coverage };
    })
  );
  const work = schedule.map((_, p) => [sides[p]![0]!.groups, sides[p]![1]!.groups]);

  // Each face's owner: its plane and its masks on both sides.
  const ownerOf: number[] = [];
  const owners: { plane: number; front: number; back: number }[] = [];
  const ownerKeys = new Map<string, number>();
  schedule.forEach((_, p) => {
    const [front, back] = sides[p]!;
    for (const [face, frontMask] of front!.maskOf) {
      const backMask = back!.maskOf.get(face)!;
      const key = `${p}:${frontMask}:${backMask}`;
      let owner = ownerKeys.get(key);
      if (owner === undefined) {
        owner = owners.length;
        ownerKeys.set(key, owner);
        owners.push({ plane: p, front: frontMask, back: backMask });
      }
      ownerOf[face] = owner;
    }
  });
  const charge = (owner: number) => {
    const { plane, front, back } = owners[owner]!;
    const [f, b] = sides[plane]!;
    const cyclic = schedule[plane]!.layers.cyclic;
    work[plane]![0]! += f!.maskTriangles[front]! + (cyclic ? f!.coverage : 0);
    work[plane]![1]! += b!.maskTriangles[back]! + (cyclic ? b!.coverage : 0);
  };

  // The ring edges as `materialMesh` writes them, and the runs they draw in.
  const indices: number[] = [],
    edgeFaces: number[] = [],
    lastEdge: number[] = [];
  faces.forEach((ring, f) => {
    ring.forEach((a, i) => {
      indices.push(a, ring[(i + 1) % ring.length]!);
      edgeFaces.push(f);
    });
    lastEdge[f] = edgeFaces.length - 1;
  });
  const rows = spatialInkOwnership(
    { planes: [...planes], ranges: [], triangleFaces: [], edgeFaces },
    Uint32Array.from(indices)
  );
  for (const run of spatialInkRuns(rows, (f) => ownerOf[f]!))
    for (const owner of run.owners) charge(owner);
  faces.forEach((_, f) => {
    const row = rows[lastEdge[f]!];
    if (!row || row.length !== 1) charge(ownerOf[f]!);
  });

  let relations = 0,
    draws = 0;
  schedule.forEach(({ layers }, p) => {
    for (const ups of layers.upper) relations += ups.size;
    draws += Math.max(work[p]![0]!, work[p]![1]!);
  });
  return { relations, draws };
}
