import type { SpatialPlane } from '@oristudio/layer-spread';
import {
  spatialDrawSchedule,
  type SpatialPlaneSchedule,
  type SpatialSideSchedule,
} from './spatialDrawPlan';
import {
  spatialInkSchedule,
  spatialRankFields,
  type SpatialInkOwnerWork,
} from './spatialInkRank';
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
 * once with its blockers' triangles; the runs of creases (the ring edges in
 * the order the mesh writes them, face by face) are masked as
 * `spatialInkSchedule` has them, each by its owners' masks or by a window's
 * one load of a rank field. Two things the material cannot see are counted
 * at their most. A face's aux pieces follow its ring edges as creases of its
 * own owner, so every face is given a row of them there; the ink plan adds
 * the same row after every face's creases, so it schedules these very runs,
 * and drops a run that is left with no crease. And a crease owned on a
 * cyclic plane first masks with that plane's survivor coverage (its groups'
 * masks and faces again), which the renderer keeps between runs when it
 * can; every such owner is charged it. So the count is never less than what
 * a frame draws.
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
  const { tests, runs: maskRuns, fields } = spatialRankFields(schedule, triangles);

  // Each face's owner: its plane and its masks on both sides.
  const ownerOf: number[] = [];
  const owners: SpatialInkOwnerWork[] = [];
  const ownerKeys = new Map<string, number>();
  schedule.forEach(({ layers }, p) => {
    const [front, back] = sides[p]!;
    for (const [face, frontMask] of front!.maskOf) {
      const backMask = back!.maskOf.get(face)!;
      const key = `${p}:${frontMask}:${backMask}`;
      let owner = ownerKeys.get(key);
      if (owner === undefined) {
        owner = owners.length;
        ownerKeys.set(key, owner);
        const cover = layers.cyclic ? [front!.coverage, back!.coverage] : [0, 0];
        owners.push({
          plane: p,
          masks: [
            front!.maskTriangles[frontMask]! + cover[0]!,
            back!.maskTriangles[backMask]! + cover[1]!,
          ],
          runs: [maskRuns[p]![0]![frontMask]!, maskRuns[p]![1]![backMask]!],
          fields: [
            tests[p]![0]![frontMask]?.field ?? -1,
            tests[p]![1]![backMask]?.field ?? -1,
          ],
        });
      }
      ownerOf[face] = owner;
    }
  });

  // The ring edges as `materialMesh` writes them, each face's followed by
  // where its aux pieces would be (vertices of their own, so owned by the
  // face alone), and the runs they draw in.
  let fresh = 1 + faces.reduce((n, ring) => Math.max(n, ...ring), -1);
  const indices: number[] = [],
    edgeFaces: number[] = [];
  faces.forEach((ring, f) => {
    ring.forEach((a, i) => {
      indices.push(a, ring[(i + 1) % ring.length]!);
      edgeFaces.push(f);
    });
    indices.push(fresh++, fresh++);
    edgeFaces.push(f);
  });
  const rows = spatialInkOwnership(
    { planes: [...planes], ranges: [], triangleFaces: [], edgeFaces },
    Uint32Array.from(indices)
  );
  const runs = spatialInkRuns(rows, (f) => owners[ownerOf[f]!]!);
  const ink = spatialInkSchedule(
    runs.map((run) => run.owners),
    fields,
    schedule.length
  );

  let relations = 0,
    draws = 0;
  schedule.forEach(({ layers }, p) => {
    for (const ups of layers.upper) relations += ups.size;
    const [front, back] = sides[p]!;
    draws += Math.max(
      front!.groups + ink.work[p]![0]!,
      back!.groups + ink.work[p]![1]!
    );
  });
  return { relations, draws };
}
