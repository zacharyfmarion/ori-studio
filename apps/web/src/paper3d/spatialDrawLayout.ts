import { spatialLayers } from '@oristudio/layer-spread';
import type { SpatialMeshOrder } from './folded3dMaterial';
import type { Folded3dRange } from './folded3dMesh';
import { spatialLayerOrder } from './spatialDrawPlan';

/**
 * The GPU's copy of a spatial mesh's triangles, a display layer at a time:
 * plane by plane, each plane's layers in `spatialLayerOrder` (component by
 * component, each bottom first, as the front sees them), each layer's faces
 * in face order, each face's triangles as the mesh has them. `order` is the
 * mesh's own with `ranges` (and `triangleFaces`) moved to match.
 *
 * Only the draw and ink plans' masks see the difference. A mask is the union
 * of its blockers' triangles, so it draws the same coverage in any order, and
 * a layer's blockers are whole layers of its component, which are now runs:
 * a stack's front mask is one run of the layers over it, its back mask one of
 * those under it, and the layers a rank field draws over its band are one
 * run. Painted faces are drawn by their own ranges in the plans' order, and a
 * run of faces drawn together keeps the face order it had, so every frame is
 * the one the mesh's own layout draws. The CPU queries, picks and the vector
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
    for (const layer of spatialLayerOrder(upper).layers)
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
