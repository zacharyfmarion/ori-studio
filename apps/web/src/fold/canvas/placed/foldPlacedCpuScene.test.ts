import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cameraUniforms } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../../../engine/oristudioCpTypes';
import type { PaperItem } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import { prepareSpatialMaterial, spatialRestMesh } from '../../../paper3d/folded3dMaterial';
import { folded3dMesh } from '../../../paper3d/folded3dMesh';
import { folded3dPaperScene } from '../../../paper3d/folded3dScene';
import {
  FOLD_KERNEL_TOLERANCES,
  foldPlacedCpuScene,
  foldUserPointOf,
  sameFoldPlacedCpuPicture,
  type FoldPlacedCpuInputs,
} from './foldPlacedCpuScene';

/**
 * The main-thread picture of a 3D state: the core's vector scene at the
 * camera, carried into the pane's user space, so that the pane's 2D camera
 * draws it back on the very device px the scene was built in — for the
 * material mesh and the skins fallback, under a 2D camera that scales,
 * turns and shifts.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'paper3d', '__fixtures__', 'material');
const model = (name: string) =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')) as OristudioCpFolded3dRenderModel;

/** A 2D camera, user space to device px: 1.7 px a unit, turned 0.3 rad, shifted. */
const USER_VIEW = (() => {
  const c = Math.cos(0.3) * 1.7;
  const s = Math.sin(0.3) * 1.7;
  return { origin: [312, 205] as const, ex: [c, s] as const, ey: [-s, c] as const };
})();
const toDevice = ([x, y]: readonly number[]) => [
  USER_VIEW.origin[0] + x! * USER_VIEW.ex[0] + y! * USER_VIEW.ey[0],
  USER_VIEW.origin[1] + x! * USER_VIEW.ex[1] + y! * USER_VIEW.ey[1],
];

function pointsOf(item: PaperItem): number[][] {
  if (item.kind === 'face') return item.rings.flat();
  if (item.kind === 'line') return [item.a, item.b, ...(item.whole ? [item.whole.a, item.whole.b] : [])];
  return [];
}

describe('foldPlacedCpuScene', () => {
  for (const [name, kind] of [
    ['box_90', 'material'],
    ['pinwheel', 'material'],
    ['box_90', 'skins'],
    ['strip_coupled', 'skins'],
  ] as const) {
    it(`draws the core’s scene of the ${kind} mesh back on its own device px, on ${name}`, () => {
      const render = model(name);
      const built = folded3dMesh(render);
      if (built.kind !== 'mesh') throw new Error('no mesh');
      const mesh = kind === 'material' ? spatialRestMesh(render, prepareSpatialMaterial(render)) : built.mesh;
      const camera = cameraUniforms({ yaw: 0.6, pitch: -0.5, roll: 0.2, zoom: 1.3 }, mesh.center, mesh.radius, 800, 600, [-40, 25]);
      const expected = folded3dPaperScene(mesh, render, camera, {
        style: DEFAULT_PAPER_STYLE,
        markHidden: true,
        tolerances: FOLD_KERNEL_TOLERANCES,
        displayStyle: 'Paper5',
      });
      const scene = foldPlacedCpuScene(mesh, render, camera, USER_VIEW, DEFAULT_PAPER_STYLE);
      expect(scene.items.length).toBe(expected.items.length);
      expect(scene.items.length).toBeGreaterThan(0);
      scene.items.forEach((item, i) => {
        const want = expected.items[i]!;
        expect(item.kind).toBe(want.kind);
        expect(item.hidden).toBe(want.hidden);
        const got = pointsOf(item).map(toDevice);
        pointsOf(want).forEach((point, k) => {
          expect(got[k]![0]).toBeCloseTo(point[0]!, 9);
          expect(got[k]![1]).toBeCloseTo(point[1]!, 9);
        });
      });
      // The erode unit in user space: the scene's sheet over the 2D camera's scale.
      expect(scene.sheet).toBeCloseTo(expected.sheet / 1.7, 9);
    });
  }

  it('maps a device px of the frame into user space, the inverse of the 2D camera', () => {
    const user = foldUserPointOf(USER_VIEW, [500, 120]);
    const [x, y] = toDevice(user);
    expect(x).toBeCloseTo(500, 9);
    expect(y).toBeCloseTo(120, 9);
  });
});

describe('sameFoldPlacedCpuPicture', () => {
  const mesh = folded3dMesh(model('box_90'));
  if (mesh.kind !== 'mesh') throw new Error('no mesh');
  const inputs: FoldPlacedCpuInputs = {
    mesh: mesh.mesh,
    amount: 0.5,
    orbit: { yaw: 0.1, pitch: -0.2, roll: 0, orient: undefined },
    style: DEFAULT_PAPER_STYLE,
    pivotAt: null,
  };

  it('is the same picture for the same mesh, pose, orbit, light and pivot', () => {
    expect(sameFoldPlacedCpuPicture(inputs, { ...inputs, orbit: { ...inputs.orbit } })).toBe(true);
    expect(sameFoldPlacedCpuPicture(null, inputs)).toBe(false);
  });

  it('is another picture when any of them moved', () => {
    expect(sameFoldPlacedCpuPicture(inputs, { ...inputs, amount: 0.6 })).toBe(false);
    expect(sameFoldPlacedCpuPicture(inputs, { ...inputs, orbit: { ...inputs.orbit, pitch: -0.3 } })).toBe(false);
    expect(sameFoldPlacedCpuPicture(inputs, { ...inputs, orbit: { ...inputs.orbit, roll: 0.1 } })).toBe(false);
    expect(sameFoldPlacedCpuPicture(inputs, { ...inputs, style: { ...DEFAULT_PAPER_STYLE } })).toBe(false);
    expect(sameFoldPlacedCpuPicture(inputs, { ...inputs, pivotAt: [1, 2] })).toBe(false);
    expect(sameFoldPlacedCpuPicture({ ...inputs, pivotAt: [1, 2] }, { ...inputs, pivotAt: [1, 2] })).toBe(true);
  });
});
