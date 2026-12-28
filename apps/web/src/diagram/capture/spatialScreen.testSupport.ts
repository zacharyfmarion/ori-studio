/**
 * Where a 3D step's picture draws its paper, for the 3D view carry's tests: a
 * kernel model framed as a stored scene frames it (`folded3dSceneCamera`, on
 * the model's own centre and radius), and how far one drawing is from another
 * scaled and moved but not turned.
 */
import { projectViewPoint, toViewSpace } from '@treemaker/origami-simulator';
import { expect } from 'vitest';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { toSimBasis } from '../../paper3d/folded3dMesh';
import { modelCentroid, modelRadius } from '../../paper3d/folded3dModelReader';
import { folded3dSceneCamera } from '../../paper3d/folded3dScene';
import type { Vec3 } from '../../paper3d/roomCamera';

/** Where `camera` draws `model`'s kernel points in a 400 px figure, framed as a stored scene is. */
export function drawn(
  model: OristudioCpFolded3dRenderModel,
  camera: FoldedFigureCamera,
  points: readonly Vec3[],
  perspective: boolean
): [number, number][] {
  const center = toSimBasis(modelCentroid(model)) as [number, number, number];
  const uniforms = folded3dSceneCamera(camera, { center, radius: modelRadius(model) }, 400);
  return points.map(([px, py, pz]) => {
    const [x, y, z] = toSimBasis([px, py, pz]);
    return projectViewPoint(toViewSpace(x, y, z, uniforms), uniforms, perspective);
  });
}

/**
 * How far `to` is from the nearest `k · from + t`, `k > 0`: a picture scaled
 * and moved but not turned, as each model is framed on its own centre and
 * sized by its own radius and zoom.
 */
export function offSimilar(
  from: readonly [number, number][],
  to: readonly [number, number][]
): number {
  const mean = (points: readonly [number, number][]) =>
    [0, 1].map((k) => points.reduce((sum, point) => sum + point[k], 0) / points.length);
  const [fx, fy] = mean(from);
  const [tx, ty] = mean(to);
  let [dot, norm] = [0, 0];
  from.forEach(([x, y], i) => {
    dot += (x - fx) * (to[i][0] - tx) + (y - fy) * (to[i][1] - ty);
    norm += (x - fx) ** 2 + (y - fy) ** 2;
  });
  const k = dot / norm;
  expect(k).toBeGreaterThan(0);
  return Math.max(
    ...from.map(([x, y], i) =>
      Math.hypot(tx + k * (x - fx) - to[i][0], ty + k * (y - fy) - to[i][1])
    )
  );
}
