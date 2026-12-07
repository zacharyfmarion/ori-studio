import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { OristudioCpFolded3dRenderModel } from '../../../engine/oristudioCpTypes';
import type { FoldSpatialScene } from '../../engine/foldEngineSpatialWire';
import { foldPlacedMesh } from './foldPlacedMesh';

/**
 * The skins fallback of Fold's 3D pane is built with its faces per run of
 * indices, which the picks' fills tint it by (`skinsFaceFills.ts`): a mesh
 * built without them would take no fills, and say nothing. The material path
 * is refused here as its budgets refuse a large state.
 */

vi.mock('../../../paper3d/folded3dMaterial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../paper3d/folded3dMaterial')>()),
  spatialRestMesh: () => {
    throw new Error('past the material budgets');
  },
}));

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'paper3d',
  '__fixtures__'
);

function scene(name: string): FoldSpatialScene {
  const render = JSON.parse(
    readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')
  ) as OristudioCpFolded3dRenderModel;
  return {
    render,
    aux_lines: null,
    model_to_kernel: [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
    ],
  } as unknown as FoldSpatialScene;
}

describe('the 3D pane’s skins fallback', () => {
  it('carries the faces its fills tint it by', () => {
    const placed = foldPlacedMesh(scene('box_90'));
    expect(placed?.kind).toBe('skins');
    const runs = placed!.mesh.faceRuns!;
    expect(runs.face.length).toBeGreaterThan(0);
    expect(runs.start[runs.face.length]).toBe(placed!.mesh.topology.faceIndices.length);
  });
});
