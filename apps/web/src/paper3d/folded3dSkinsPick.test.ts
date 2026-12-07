import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cameraUniforms, type CameraUniforms } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { prepareSpatialMaterial, spatialRestMesh } from './folded3dMaterial';
import { folded3dMesh, type Folded3dMesh } from './folded3dMesh';
import { pickSpatialMesh } from './folded3dSpatialScene';
import { pickSkinsMesh } from './folded3dSkinsPick';

/**
 * The skins mesh's pick against the material mesh's (`pickSpatialMesh`, the
 * maintained CPU mirror of what the GPU shows) on the kernel's own payloads:
 * where the material path finds paper, the skins pick finds paper of the
 * same plane, so a caller that faces the paper under the pointer turns to
 * the same plane on either mesh.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'material');
const NAMES = [
  'hinge_90',
  'strip_coupled',
  'pinwheel',
  'pinwheel_cyclic',
  'box_90',
  'spikes_small',
];

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')
  ) as OristudioCpFolded3dRenderModel;

const planeOf = (model: OristudioCpFolded3dRenderModel, face: number) => model.face_attr[4 * face]!;

const VIEWS: [number, number][] = [
  [Math.PI / 4, -0.955],
  [0.3, -0.4],
  [2.1, 0.7],
  [Math.PI, -2.5],
];

function camera(mesh: Folded3dMesh, yaw: number, pitch: number): CameraUniforms {
  return cameraUniforms({ yaw, pitch, zoom: 1 }, mesh.center, mesh.radius, 320, 240, [7, -5]);
}

describe('pickSkinsMesh', () => {
  for (const name of NAMES) {
    it(`finds paper of the plane the material mesh shows, on ${name}`, () => {
      const model = fixture(name);
      const material = spatialRestMesh(model, prepareSpatialMaterial(model));
      const built = folded3dMesh(model);
      expect(built.kind).toBe('mesh');
      if (built.kind !== 'mesh') return;
      const skins = built.mesh;
      let hits = 0;
      for (const [yaw, pitch] of VIEWS) {
        const at = camera(material, yaw, pitch);
        // Off the integer grid, so no sample lands exactly on a projected edge.
        for (let y = 3.37; y < 240; y += 9.71) {
          for (let x = 2.19; x < 320; x += 9.53) {
            const shown = pickSpatialMesh(material, at, [x, y]);
            const picked = pickSkinsMesh(skins, at, [x, y]);
            if (!shown) continue;
            expect(picked, `${name} (${x}, ${y})`).not.toBeNull();
            hits += 1;
            // A different plane only where two planes meet at one depth: a hinge.
            if (planeOf(model, picked!.face) !== planeOf(model, shown.face)) {
              expect(Math.abs(picked!.depth - shown.depth)).toBeLessThan(1e-6 * shown.depth);
            }
          }
        }
      }
      expect(hits).toBeGreaterThan(20);
    });
  }

  it('finds nothing off the paper, and picks posed positions when given them', () => {
    const model = fixture('hinge_90');
    const built = folded3dMesh(model);
    if (built.kind !== 'mesh') throw new Error('no mesh');
    const at = camera(built.mesh, 0.3, -0.4);
    expect(pickSkinsMesh(built.mesh, at, [-50, -50])).toBeNull();
    // Moved far away along x, no paper stays under the frame's middle.
    const middle: [number, number] = [160 + 7, 120 - 5];
    expect(pickSkinsMesh(built.mesh, at, middle)).not.toBeNull();
    const away = Float32Array.from(built.mesh.positions, (v, i) =>
      i % 3 === 0 ? v + 50 * built.mesh.radius : v
    );
    expect(pickSkinsMesh(built.mesh, at, middle, away)).toBeNull();
  });
});
