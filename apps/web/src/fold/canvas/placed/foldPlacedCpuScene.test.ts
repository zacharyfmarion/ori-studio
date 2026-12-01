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
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import {
  FOLD_KERNEL_TOLERANCES,
  foldPlacedCpuFaceInks,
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

describe('foldPlacedCpuFaceInks', () => {
  const render = model('spikes_small');
  const mesh = spatialRestMesh(render, prepareSpatialMaterial(render));

  it('lays the fills on the faces the main-thread picture draws, each at its fills’ composite', () => {
    // The plane with the most faces, and another.
    const byFaces = mesh.spatial!.planes.map((p) => p.faces).sort((a, b) => b.length - a.length);
    const plane = byFaces[0]!;
    const other = byFaces[1]!;
    expect(plane.length).toBeGreaterThan(1);
    const fills: SpatialFaceFills = [
      { faces: plane, color: [0.1, 0.2, 0.3], mix: 0.35 },
      { faces: [other[0]!, plane[0]!], color: [1, 0, 0], mix: 0.32 },
    ];
    const inks = foldPlacedCpuFaceInks(fills, mesh)!;
    expect([...inks.keys()].sort((a, b) => a - b)).toEqual([...plane, other[0]!].sort((a, b) => a - b));
    const tint = (face: number) => inks.get(face)!.tint!;
    [0.1, 0.2, 0.3, 0.35].forEach((value, k) => expect(tint(plane[1]!)[k]).toBeCloseTo(value, 12));
    // Two fills on one face: one mix toward their composite, the same over any paper (`resolveSpatialFaceTints`).
    const [r, , , a] = tint(plane[0]!);
    expect(a).toBeCloseTo(1 - 0.65 * 0.68, 12);
    expect(r * a).toBeCloseTo(0.1 * 0.35 * 0.68 + 0.32, 12);
    // The picture's pieces name the mesh's material faces, the faces the fills name.
    const camera = cameraUniforms({ yaw: 0.6, pitch: -0.5, roll: 0.2, zoom: 1.3 }, mesh.center, mesh.radius, 800, 600);
    const scene = foldPlacedCpuScene(mesh, render, camera, USER_VIEW, DEFAULT_PAPER_STYLE);
    const drawn = scene.items.flatMap((item) => (item.kind === 'face' ? [item.face] : []));
    expect(drawn.every((face) => face >= 0 && face < mesh.spatial!.ranges.length)).toBe(true);
    expect(new Set(drawn)).toEqual(new Set(mesh.spatial!.triangleFaces));
  });

  it('lays none with no fills', () => {
    expect(foldPlacedCpuFaceInks(null, mesh)).toBeUndefined();
    expect(foldPlacedCpuFaceInks([], mesh)).toBeUndefined();
  });

  it('lays the fills on a skins mesh’s picture by the kernel faces its pieces name, as the GPU tints its skins', () => {
    const skins = folded3dMesh(render);
    if (skins.kind !== 'mesh') throw new Error('no mesh');
    expect(foldPlacedCpuFaceInks(null, skins.mesh)).toBeUndefined();
    const camera = cameraUniforms({ yaw: 0.6, pitch: -0.5, roll: 0.2, zoom: 1.3 }, skins.mesh.center, skins.mesh.radius, 800, 600);
    const scene = foldPlacedCpuScene(skins.mesh, render, camera, USER_VIEW, DEFAULT_PAPER_STYLE);
    const drawn = [...new Set(scene.items.flatMap((item) => (item.kind === 'face' ? [item.face] : [])))];
    // The picture's pieces name render-model faces, the faces the fills name.
    expect(drawn.every((face) => face >= 0 && face < render.face_count)).toBe(true);
    const named = drawn.slice(0, 2);
    const inks = foldPlacedCpuFaceInks([{ faces: named, color: [1, 0, 0], mix: 0.5 }], skins.mesh)!;
    expect([...inks.keys()].sort((a, b) => a - b)).toEqual([...named].sort((a, b) => a - b));
    expect(inks.get(named[0]!)!.tint).toEqual([1, 0, 0, 0.5]);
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
