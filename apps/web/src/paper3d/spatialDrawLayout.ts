import { spatialLayers } from '@oristudio/layer-spread';
import type { SpatialMeshOrder } from './folded3dMaterial';
import type { Folded3dRange } from './folded3dMesh';

/**
 * The GPU's copy of a spatial mesh's triangles, a display layer at a time:
 * plane by plane, each plane's layers in a topological order of its orders
 * (bottom first, as the front sees them), each layer's faces in face order,
 * each face's triangles as the mesh has them. `order` is the mesh's own with
 * `ranges` (and `triangleFaces`) moved to match.
 *
 * Only the draw and ink plans' masks see the difference. A mask is the union
 * of its blockers' triangles, so it draws the same coverage in any order, and
 * a layer's blockers are whole layers, which are now runs: a stack's front
 * mask is one run of the layers over it, its back mask one of those under it.
 * Painted faces are drawn by their own ranges in the plans' order, and a run
 * of faces drawn together keeps the face order it had, so every frame is the
 * one the mesh's own layout draws. The CPU queries, picks and the vector
 * scene keep the mesh's layout and its triangle numbering.
 */
export function spatialDrawLayout(
  order: SpatialMeshOrder,
  faceIndices: Uint32Array
): { order: SpatialMeshOrder; faceIndices: Uint32Array } {
  const { planes } = spatialLayers(order.ranges.length, order.planes);
  const laid = new Uint32Array(faceIndices.length);
  const ranges: Folded3dRange[] = order.ranges.map((r) => ({ ...r }));
  const triangleFaces: number[] = [];
  let at = 0;
  for (const { members, upper } of planes) {
    for (const layer of topological(upper))
      for (const face of members[layer]!) {
        const range = order.ranges[face]!;
        laid.set(
          faceIndices.subarray(
            range.faceIndexStart,
            range.faceIndexStart + range.faceIndexCount
          ),
          at
        );
        ranges[face]!.faceIndexStart = at;
        for (let t = 0; t < range.faceIndexCount / 3; t++) triangleFaces.push(face);
        at += range.faceIndexCount;
      }
  }
  if (at !== faceIndices.length)
    throw new Error('Spatial ranges do not cover the mesh');
  return { order: { ...order, ranges, triangleFaces }, faceIndices: laid };
}

/** Kahn's sort of the layers by `upper`, ready layers in index order; the
 * layers of a cycle, which it never reaches, follow in index order. */
function topological(upper: readonly ReadonlySet<number>[]): number[] {
  const indegree = upper.map(() => 0);
  for (const ups of upper) for (const u of ups) indegree[u]!++;
  const ready = indegree.flatMap((n, layer) => (n === 0 ? [layer] : []));
  for (let i = 0; i < ready.length; i++)
    for (const u of [...upper[ready[i]!]!].sort((a, b) => a - b))
      if (--indegree[u]! === 0) ready.push(u);
  if (ready.length < upper.length) {
    const placed = new Set(ready);
    for (let layer = 0; layer < upper.length; layer++)
      if (!placed.has(layer)) ready.push(layer);
  }
  return ready;
}
