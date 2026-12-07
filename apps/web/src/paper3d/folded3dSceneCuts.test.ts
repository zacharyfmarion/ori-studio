import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cameraUniforms, cursorRay, type CameraUniforms } from '@treemaker/origami-simulator';
import type {
  OristudioCpFold3dTolerances,
  OristudioCpFolded3dRenderModel,
} from '../engine/oristudioCpTypes';
import type { PaperScene, ScenePoint } from '../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  spatialRestMesh,
  type SpatialSpreadSolution,
} from './folded3dMaterial';
import { folded3dMesh, type Folded3dMesh } from './folded3dMesh';
import { folded3dPaperScene } from './folded3dScene';
import { pickSpatialMesh } from './folded3dSpatialScene';
import {
  spatialFaceClipSide,
  type SpatialFaceClip,
  type SpatialFaceCuts,
} from './spatialFaceFills';

/**
 * The vector picture cut where a clipped fill reaches (`folded3dPaperScene`'s
 * `cuts`): what the main-thread drawer paints a fold's moving side with, as
 * the GPU's face shader tints it — the plane's positive side of each face, the
 * paper tested where it lies at rest. Checked against the paper under each
 * piece, found without the cut: the material mesh's own pick (on a spread
 * mesh too, whose paper the spread moved off the plane at rest), and on the
 * skins mesh the line of sight through the piece met with its face's plane.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'material');
const model = (name: string) =>
  JSON.parse(
    readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8')
  ) as OristudioCpFolded3dRenderModel;

const TOLERANCES: OristudioCpFold3dTolerances = {
  angle_radians: 1e-7,
  distance_relative: 1e-6,
  flat_snap_degrees: 1e-6,
  overlap_area_relative: 1e-9,
};

type Point3 = [number, number, number];

/** A plane through the model's centre at a slant to its faces: one that crosses most of them. */
const SLANT = (() => {
  const n = [0.8, 0.35, -0.5];
  const length = Math.hypot(...n);
  return [n[0]! / length, n[1]! / length, n[2]! / length, 0.004] as SpatialFaceClip;
})();

function sceneOf(
  render: OristudioCpFolded3dRenderModel,
  mesh: Folded3dMesh,
  camera: CameraUniforms,
  cuts: SpatialFaceCuts | null
) {
  return folded3dPaperScene(mesh, render, camera, {
    style: DEFAULT_PAPER_STYLE,
    markHidden: true,
    tolerances: TOLERANCES,
    displayStyle: 'Paper5',
    cuts,
  });
}

function ringArea(ring: readonly ScenePoint[]): number {
  let area = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  });
  return area / 2;
}

/** A ring's area centroid, when it lies inside the ring. */
function innerPoint(ring: readonly ScenePoint[]): ScenePoint | null {
  const area = ringArea(ring);
  if (Math.abs(area) < 1e-3) return null;
  let cx = 0;
  let cy = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const cross = a[0] * b[1] - b[0] * a[1];
    cx += (a[0] + b[0]) * cross;
    cy += (a[1] + b[1]) * cross;
  });
  const at: ScenePoint = [cx / (6 * area), cy / (6 * area)];
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (
      a[1] > at[1] !== b[1] > at[1] &&
      at[0] < ((b[0] - a[0]) * (at[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  });
  return inside ? at : null;
}

/** The visible area each face covers. */
function areaByFace(scene: PaperScene): Map<number, number> {
  const areas = new Map<number, number>();
  for (const item of scene.items) {
    if (item.kind !== 'face' || item.hidden) continue;
    const area = item.rings.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0);
    areas.set(item.face, (areas.get(item.face) ?? 0) + area);
  }
  return areas;
}

/**
 * Every visible piece of a cut face, checked at a point inside it: `clipped`
 * exactly where the paper there, at rest, lies on the plane's positive side.
 * Returns how many pieces each side had.
 */
function checkPieces(
  scene: PaperScene,
  cuts: SpatialFaceCuts,
  restAt: (at: ScenePoint, face: number) => Point3 | null
): { inside: number; outside: number } {
  const counts = { inside: 0, outside: 0 };
  for (const item of scene.items) {
    if (item.kind !== 'face' || item.hidden) continue;
    const plane = cuts.planes[item.face];
    if (!plane) {
      expect(item.clipped).toBeUndefined();
      continue;
    }
    for (const ring of item.rings) {
      const at = innerPoint(ring);
      const rest = at ? restAt(at, item.face) : null;
      if (!rest) continue;
      const side = spatialFaceClipSide(plane, rest[0], rest[1], rest[2]);
      // A piece is never across the cut: a point a hair from it is either side of it.
      if (Math.abs(side) < 1e-9) continue;
      expect(item.clipped === true).toBe(side > 0);
      counts[side > 0 ? 'inside' : 'outside'] += 1;
    }
  }
  return counts;
}

/** The paper of the material mesh under a pixel, where it lies at rest: its own pick's weights on its triangle at rest. */
function materialRestAt(posed: Folded3dMesh, rest: Float32Array, camera: CameraUniforms) {
  return (at: ScenePoint, face: number): Point3 | null => {
    const hit = pickSpatialMesh(posed, camera, at);
    if (!hit || hit.face !== face) return null;
    const corners = [0, 1, 2].map((k) => posed.topology.faceIndices[3 * hit.triangle + k]!);
    return [0, 1, 2].map((axis) =>
      corners.reduce((sum, v, k) => sum + hit.weights[k]! * rest[3 * v + axis]!, 0)
    ) as Point3;
  };
}

const CAMERA_VIEW = { yaw: 0.6, pitch: -0.5, roll: 0.2, zoom: 1.3 };

describe('the vector picture cut where a clipped fill reaches', () => {
  for (const name of ['box_90', 'spikes_small'] as const) {
    it(`cuts the material mesh’s faces at the plane, at rest, every piece on one side, on ${name}`, () => {
      const render = model(name);
      const mesh = spatialRestMesh(render, prepareSpatialMaterial(render));
      const camera = cameraUniforms(CAMERA_VIEW, mesh.center, mesh.radius, 800, 600, [-40, 25]);
      const faceCount = mesh.spatial!.ranges.length;
      const cuts: SpatialFaceCuts = {
        rest: mesh.positions,
        planes: Array.from({ length: faceCount }, () => SLANT),
      };
      const whole = sceneOf(render, mesh, camera, null);
      const cut = sceneOf(render, mesh, camera, cuts);
      // Without cuts, nothing is clipped; with them, the faces' pieces fall either side, and nothing is lost or doubled.
      expect(whole.items.some((item) => item.kind === 'face' && item.clipped)).toBe(false);
      const counts = checkPieces(cut, cuts, materialRestAt(mesh, mesh.positions, camera));
      expect(counts.inside).toBeGreaterThan(0);
      expect(counts.outside).toBeGreaterThan(0);
      const before = areaByFace(whole);
      const after = areaByFace(cut);
      expect([...after.keys()].sort((a, b) => a - b)).toEqual(
        [...before.keys()].sort((a, b) => a - b)
      );
      for (const [face, area] of before) expect(after.get(face)!).toBeCloseTo(area, 6);
      // The creases are the same lines (to float noise: the paper they are clipped against is cut): only the paper is cut.
      const lines = (scene: PaperScene) =>
        scene.items.flatMap((item) =>
          item.kind === 'line'
            ? [
                {
                  role: item.role,
                  hidden: item.hidden,
                  face: item.face,
                  ends: [...item.a, ...item.b],
                },
              ]
            : []
        );
      const cutLines = lines(cut);
      const wholeLines = lines(whole);
      expect(cutLines).toHaveLength(wholeLines.length);
      cutLines.forEach((line, i) => {
        const want = wholeLines[i]!;
        expect([line.role, line.hidden, line.face]).toEqual([want.role, want.hidden, want.face]);
        line.ends.forEach((value, k) => expect(value).toBeCloseTo(want.ends[k]!, 6));
      });
    });
  }

  it('cuts only the faces a plane is given for', () => {
    const render = model('box_90');
    const mesh = spatialRestMesh(render, prepareSpatialMaterial(render));
    const camera = cameraUniforms(CAMERA_VIEW, mesh.center, mesh.radius, 800, 600);
    const faceCount = mesh.spatial!.ranges.length;
    const cutFaces = new Set(
      Array.from({ length: faceCount }, (_, face) => face).filter((face) => face % 2 === 0)
    );
    const cuts: SpatialFaceCuts = {
      rest: mesh.positions,
      planes: Array.from({ length: faceCount }, (_, face) =>
        cutFaces.has(face) ? SLANT : undefined
      ),
    };
    const scene = sceneOf(render, mesh, camera, cuts);
    const clippedFaces = new Set(
      scene.items.flatMap((item) => (item.kind === 'face' && item.clipped ? [item.face] : []))
    );
    expect(clippedFaces.size).toBeGreaterThan(0);
    for (const face of clippedFaces) expect(cutFaces.has(face)).toBe(true);
    checkPieces(scene, cuts, materialRestAt(mesh, mesh.positions, camera));
  });

  it('cuts a spread mesh where its paper lies at rest, so the cut moves with the paper the spread moves', () => {
    const render = model('spikes_small');
    const prepared = prepareSpatialMaterial(render);
    const solution: SpatialSpreadSolution = {
      version: 'spatial-vector-v1',
      status: 'Solved',
      constraint_residual: 0,
      mean_gap: 0.1,
      max_order_violation: 0,
      displacements: prepared.source.positions.map((_, i) => [
        0.02 * (i % 5),
        -0.03 * (i % 3),
        0.025 * (i % 2),
      ]),
    };
    // The paper at rest, and posed at a spread's amount: the GPU's `originalPosition` and what it draws.
    const base = spatialMaterialMesh(render, prepared, solution, 0);
    const posed = spatialMaterialMesh(render, prepared, solution, 0.8);
    expect(posed.positions.length).toBe(base.positions.length);
    expect(posed.positions.some((value, i) => Math.abs(value - base.positions[i]!) > 1e-3)).toBe(
      true
    );
    const camera = cameraUniforms(CAMERA_VIEW, posed.center, posed.radius, 800, 600, [30, -20]);
    const faceCount = posed.spatial!.ranges.length;
    const cuts: SpatialFaceCuts = {
      rest: base.positions,
      planes: Array.from({ length: faceCount }, () => SLANT),
    };
    const scene = sceneOf(render, posed, camera, cuts);
    const counts = checkPieces(scene, cuts, materialRestAt(posed, base.positions, camera));
    expect(counts.inside).toBeGreaterThan(0);
    expect(counts.outside).toBeGreaterThan(0);
    // Cut where the paper is drawn instead of where it lies at rest, some piece would fall on the other side.
    const drawnCuts: SpatialFaceCuts = { rest: posed.positions, planes: cuts.planes };
    const misplaced = sceneOf(render, posed, camera, drawnCuts);
    expect(() =>
      checkPieces(misplaced, cuts, materialRestAt(posed, base.positions, camera))
    ).toThrow();
  });

  it('cuts the skins mesh’s faces at the plane: one line on screen per face, each piece on one side', () => {
    const render = model('box_90');
    const built = folded3dMesh(render);
    if (built.kind !== 'mesh') throw new Error('no mesh');
    const mesh = built.mesh;
    const camera = cameraUniforms(CAMERA_VIEW, mesh.center, mesh.radius, 800, 600, [-40, 25]);
    const cuts: SpatialFaceCuts = {
      rest: mesh.positions,
      planes: Array.from({ length: render.face_count }, () => SLANT),
    };
    const whole = sceneOf(render, mesh, camera, null);
    const scene = sceneOf(render, mesh, camera, cuts);
    // The paper under a pixel of a face's piece: the line of sight met with the face's own plane (a skins mesh lies at rest).
    const restAt = (at: ScenePoint, face: number): Point3 | null => {
      const slot = Array.from({ length: mesh.slots.count }, (_, s) => s).find(
        (s) => mesh.slots.face[s] === face
      );
      if (slot === undefined) return null;
      const start = mesh.slots.indexStart[slot]!;
      const [a, b, c] = [0, 1, 2].map((k) => {
        const v = mesh.topology.faceIndices[start + k]!;
        return [mesh.positions[3 * v]!, mesh.positions[3 * v + 1]!, mesh.positions[3 * v + 2]!];
      }) as [Point3, Point3, Point3];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
      const ray = cursorRay({ x: at[0], y: at[1] }, camera);
      const facing = n[0]! * ray.direction[0] + n[1]! * ray.direction[1] + n[2]! * ray.direction[2];
      if (Math.abs(facing) < 1e-9) return null;
      const t =
        (n[0]! * (a[0] - ray.origin[0]) +
          n[1]! * (a[1] - ray.origin[1]) +
          n[2]! * (a[2] - ray.origin[2])) /
        facing;
      return [0, 1, 2].map((axis) => ray.origin[axis]! + t * ray.direction[axis]!) as Point3;
    };
    const counts = checkPieces(scene, cuts, restAt);
    expect(counts.inside).toBeGreaterThan(0);
    expect(counts.outside).toBeGreaterThan(0);
    const before = areaByFace(whole);
    const after = areaByFace(scene);
    for (const [face, area] of before) expect(after.get(face)!).toBeCloseTo(area, 6);
  });
});
