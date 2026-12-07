/**
 * Which paper of a skins mesh (`folded3dMesh`, the fallback the material path
 * hands a state it refuses) lies under a point of a frame: the CPU pick the
 * material mesh has in `pickSpatialMesh`, for the mesh that has no spatial
 * order (`implementation-plans/fold-3d-folds.md`, "The 3D paper core",
 * queries; Phase 2, "Face this paper on the skins fallback").
 *
 * Every `(cell, slot)` of the mesh is tried once, from its canonical run
 * (`Folded3dMeshSlots.indexStart`), and the nearest triangle under the point
 * wins: the depth buffer decides plane against plane in the skins draw, so
 * the nearest plane is the one on screen there. Layers of one plane tie at
 * one depth; any of them names that plane, which is all a caller that turns
 * to face the paper needs. It does not say which layer of the stack shows.
 *
 * Pure: no React, no DOM, no worker.
 */
import { projectViewPoint, toViewSpace, type CameraUniforms } from '@treemaker/origami-simulator';
import type { Folded3dMesh } from './folded3dMesh';

export interface Folded3dSkinsPick {
  /** The render model's face of the slot hit (`cell_stack`'s entry). */
  face: number;
  /** The reciprocal of its eye distance there: larger is nearer, as `pickSpatialMesh` reports it. */
  depth: number;
}

/** Barycentric weights of `p` in the screen triangle `a b c`, or null when it is degenerate. */
function weightsIn(
  a: readonly number[],
  b: readonly number[],
  c: readonly number[],
  p: readonly [number, number]
) {
  const det = (b[1]! - c[1]!) * (a[0]! - c[0]!) + (c[0]! - b[0]!) * (a[1]! - c[1]!);
  if (Math.abs(det) < 1e-12) return null;
  const u = ((b[1]! - c[1]!) * (p[0] - c[0]!) + (c[0]! - b[0]!) * (p[1] - c[1]!)) / det;
  const v = ((c[1]! - a[1]!) * (p[0] - c[0]!) + (a[0]! - c[0]!) * (p[1] - c[1]!)) / det;
  return [u, v, 1 - u - v] as const;
}

/**
 * The face of the skins mesh nearest the eye under `point` (px of the frame
 * `camera` draws), or null where no paper is. `positions` defaults to the
 * mesh's own: pass the posed ones to pick a picture drawn elsewhere.
 */
export function pickSkinsMesh(
  mesh: Pick<Folded3dMesh, 'positions' | 'topology' | 'slots'>,
  camera: CameraUniforms,
  point: readonly [number, number],
  positions: Float32Array = mesh.positions
): Folded3dSkinsPick | null {
  const { slots } = mesh;
  const indices = mesh.topology.faceIndices;
  const near = camera.camDist * 0.1;
  const screen = new Map<number, [number, number, number]>();
  const project = (vertex: number): [number, number, number] | null => {
    const known = screen.get(vertex);
    if (known) return known;
    const view = toViewSpace(
      positions[3 * vertex]!,
      positions[3 * vertex + 1]!,
      positions[3 * vertex + 2]!,
      camera
    );
    // Behind the near plane the projection folds over; such paper is not under any point of the frame.
    if (camera.camDist - view[2] < near) return null;
    const [x, y] = projectViewPoint(view, camera);
    const projected: [number, number, number] = [x, y, 1 / (camera.camDist - view[2])];
    screen.set(vertex, projected);
    return projected;
  };
  let best: Folded3dSkinsPick | null = null;
  for (let slot = 0; slot < slots.count; slot += 1) {
    const end = Math.min(slots.indexStart[slot + 1]!, indices.length);
    for (let at = slots.indexStart[slot]!; at + 3 <= end; at += 3) {
      const a = project(indices[at]!);
      const b = project(indices[at + 1]!);
      const c = project(indices[at + 2]!);
      if (!a || !b || !c) continue;
      const w = weightsIn(a, b, c, point);
      if (!w || w[0] < -1e-9 || w[1] < -1e-9 || w[2] < -1e-9) continue;
      // The reciprocal eye distance is affine on screen under perspective.
      const depth = w[0] * a[2] + w[1] * b[2] + w[2] * c[2];
      if (!best || depth > best.depth) best = { face: slots.face[slot]!, depth };
    }
  }
  return best;
}
