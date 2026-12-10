import { describe, expect, it } from 'vitest';
import type { Folded3dMesh } from './folded3dMesh';
import { posedMesh } from './posedMesh';

/** The mesh posed as the core's uniform poses it (`implementation-plans/fold-3d-folds.md`, D17). */
describe('posedMesh', () => {
  const mesh = {
    positions: Float32Array.from([0, 1, 2, 3, 4, 5]),
    displacement: Float32Array.from([1, 0, -1, 0.5, 0.5, 0.5]),
  } as unknown as Folded3dMesh;

  it('moves each vertex by the displacement field times the amount, as the shader’s uniform does', () => {
    expect([...posedMesh(mesh, 2).positions]).toEqual([2, 1, 0, 4, 5, 6]);
  });

  it('is the mesh itself at 0, or with no field to move by', () => {
    expect(posedMesh(mesh, 0)).toBe(mesh);
    const rest = { positions: mesh.positions } as unknown as Folded3dMesh;
    expect(posedMesh(rest, 1.5)).toBe(rest);
  });
});
