/**
 * A folded mesh posed at a spatial spread: where its vertices are as the GPU
 * draws them. Moved out of Fold (`foldPosedMesh`, which still names it there)
 * so Pose's 3D view and the Diagram's capture pose a mesh by the same
 * function (`implementation-plans/pose-floor-rotation.md`, section 3).
 *
 * Pure: no React, no worker.
 */
import type { Folded3dMesh } from './folded3dMesh';

/**
 * The mesh as the GPU draws it at `amount`: its positions moved by the
 * displacement field, `positions + amount · displacement`, as the core's
 * shader does with its `displacementScale` uniform and as the Diagram's
 * capture poses it (`posedSpatialMesh`). The mesh itself at 0, or when it
 * carries no field (the rest mesh, the skins mesh).
 */
export function posedMesh(mesh: Folded3dMesh, amount: number): Folded3dMesh {
  const field = mesh.displacement;
  if (!field || amount === 0) return mesh;
  return {
    ...mesh,
    positions: Float32Array.from(mesh.positions, (v, i) => v + amount * field[i]!),
  };
}
