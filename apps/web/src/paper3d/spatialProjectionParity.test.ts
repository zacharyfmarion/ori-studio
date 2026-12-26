import { describe, expect, it } from 'vitest';
import {
  cameraUniforms,
  shadeFor,
  type CameraUniforms,
  type OrbitView,
} from '@treemaker/origami-simulator';
import { shaderScreenPoint } from '@treemaker/origami-simulator/testing';
import fixture from '../../../../tests/fixtures/fold-angle-3d/spread-strip.render.json';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import { lightVector } from '../lib/paper/paperStyleResolve';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  spatialRestMesh,
  type SpatialSpreadSolution,
} from './folded3dMaterial';
import type { Folded3dMesh } from './folded3dMesh';
import { pickSpatialMesh, projectSpatialMesh, spatialPaperScene } from './folded3dSpatialScene';
import { folded3dFrameFillZoom } from './folded3dWindow';
import { DEFAULT_FOLDED_3D_CAMERA } from './folded3dCamera';

/**
 * The 3D paper core's one projection, CPU against GPU, on a real 3D state.
 *
 * Everything the core answers on the CPU — where paper is drawn, what a click
 * hits, the vector picture — goes through `projectSpatialMesh`; the worker
 * draws the same mesh with the spatial renderer (perspective depth, D15). The
 * shader's projection runs here as JS (`shaderScreenPoint`, pinned against the
 * GLSL in the simulator's `projectionParity.test.ts`), at the cameras the
 * worker builds (`cameraUniforms` at the mesh's fit), principal point and the
 * spread uniform (D17) included. Vertices are pinned, not pixels (D16).
 */

const model = fixture as OristudioCpFolded3dRenderModel;
const prepared = prepareSpatialMaterial(model);
const solution: SpatialSpreadSolution = {
  version: 'spatial-vector-v1',
  status: 'Solved',
  constraint_residual: 0,
  mean_gap: 0.1,
  max_order_violation: 0,
  displacements: prepared.source.positions.map((_, i) => [
    0.02 * (i % 3),
    -0.01 * i,
    0.015 * ((i + 1) % 4),
  ]),
};
const rest = spatialRestMesh(model, prepared);
/** The spread mesh as Edit and Pose build it: rest positions plus a unit displacement. */
const spreadBase: Folded3dMesh = {
  ...spatialMaterialMesh(model, prepared, solution, 0),
  displacement: Float32Array.from(
    spatialMaterialMesh(model, prepared, solution, 1).positions,
    (v, i) => v - spatialMaterialMesh(model, prepared, solution, 0).positions[i]!
  ),
};

const views: OrbitView[] = [
  { ...DEFAULT_FOLDED_3D_CAMERA },
  { yaw: 0, pitch: 0, zoom: 1 },
  { yaw: 1.1, pitch: -1.4, zoom: 1.7 },
  { yaw: -2.6, pitch: 0.5, zoom: 0.8, roll: 0.3 },
];
const frames: { width: number; height: number; principal?: [number, number] }[] = [
  { width: 512, height: 512 },
  { width: 900, height: 420 },
  { width: 900, height: 420, principal: [-212.5, 61] },
  { width: 333, height: 777, principal: [40, -300] },
];
/** As the worker builds it for a window: the mesh's fit, the frame-filling zoom. */
const cameraFor = (
  mesh: Folded3dMesh,
  view: OrbitView,
  frame: (typeof frames)[number]
): CameraUniforms =>
  cameraUniforms(
    { ...view, zoom: view.zoom * folded3dFrameFillZoom(frame.width, frame.height) },
    mesh.center,
    mesh.radius,
    frame.width,
    frame.height,
    frame.principal
  );
const cameras = (mesh: Folded3dMesh) =>
  views.flatMap((view) => frames.map((frame) => cameraFor(mesh, view, frame)));
const vertex = (positions: Float32Array, v: number): [number, number, number] => [
  positions[3 * v]!,
  positions[3 * v + 1]!,
  positions[3 * v + 2]!,
];
type Vector = readonly [number, number, number];
const sub = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Float32 on the GPU against float64 here, over frames under 1,000 px. */
const PIXEL = 2e-3;

describe('the spatial projection agrees with the GPU', () => {
  it('places every corner of the rest mesh where the face shader does', () => {
    for (const camera of cameras(rest)) {
      const { projected, corners } = projectSpatialMesh(rest, camera);
      const triangles = rest.topology.faceIndices.length / 3;
      // Nothing is near-clipped at a window's camera, so corners are vertices, in order.
      expect(corners).toHaveLength(3 * triangles);
      for (let c = 0; c < corners.length; c++) {
        const v = rest.topology.faceIndices[c]!;
        expect(corners[c]!.weights[c % 3]).toBe(1);
        const gpu = shaderScreenPoint(vertex(rest.positions, v), camera, {
          perspectiveDepth: true,
        });
        expect(Math.abs(projected.positions[c]![0] - gpu.x)).toBeLessThan(PIXEL);
        expect(Math.abs(projected.positions[c]![1] - gpu.y)).toBeLessThan(PIXEL);
      }
    }
  });

  it('orders paper as the depth test does', () => {
    // The CPU's visibility orders by reciprocal eye distance; the GPU's depth
    // is a decreasing affine function of it, so the two never disagree on
    // which of two points is nearer.
    for (const camera of cameras(rest)) {
      const { projected } = projectSpatialMesh(rest, camera);
      const depths = projected.positions.map((p, c) => ({
        reciprocal: p[2],
        gpu: shaderScreenPoint(vertex(rest.positions, rest.topology.faceIndices[c]!), camera, {
          perspectiveDepth: true,
        }).depth,
      }));
      let compared = 0;
      for (const a of depths)
        for (const b of depths)
          // Apart by more than float32 can resolve, so the depth test has an answer.
          if (a.reciprocal - b.reciprocal > 1e-5 * a.reciprocal) {
            expect(a.gpu).toBeLessThan(b.gpu);
            compared++;
          }
      expect(compared).toBeGreaterThan(0);
    }
  });

  it('places every crease end of the vector picture where the edge shader does', () => {
    for (const camera of cameras(rest)) {
      const lines = spatialPaperScene(rest, camera, DEFAULT_PAPER_STYLE).items.filter(
        (item) => item.kind === 'line' && item.hidden
      );
      // One whole line per crease, in crease order.
      expect(lines).toHaveLength(rest.topology.edgeAssignments.length);
      lines.forEach((line, e) => {
        if (line.kind !== 'line') return;
        for (const [end, at] of [
          [rest.topology.edgeIndices[2 * e]!, line.a],
          [rest.topology.edgeIndices[2 * e + 1]!, line.b],
        ] as const) {
          const gpu = shaderScreenPoint(vertex(rest.positions, end), camera, {
            pass: 'edge',
            perspectiveDepth: true,
          });
          expect(Math.abs(at[0] - gpu.x)).toBeLessThan(PIXEL);
          expect(Math.abs(at[1] - gpu.y)).toBeLessThan(PIXEL);
        }
      });
    }
  });

  it('lights every triangle on the side the eye sees, as the face shader does', () => {
    const { azimuth, elevation } = DEFAULT_PAPER_STYLE.light;
    const light = lightVector(azimuth, elevation);
    // Straight down on one plane, or nearly: the other stands upright, or a little past
    // it, and the eye, which is a point, still sees the side turned to it.
    const above = [0, -0.05].map((yaw) =>
      cameraFor(rest, { yaw, pitch: Math.PI / 2, zoom: 1 }, frames[0]!)
    );
    let past = 0;
    for (const camera of [...cameras(rest), ...above]) {
      const { corners, projected } = projectSpatialMesh(rest, camera);
      const faces = spatialPaperScene(rest, camera, DEFAULT_PAPER_STYLE).items.filter(
        (item) => item.kind === 'face' && item.hidden
      );
      expect(faces).toHaveLength(projected.triangles.length);
      faces.forEach((face, t) => {
        if (face.kind !== 'face') return;
        const [a, b, c] = projected.triangles[t]!.map((v) => corners[v]!.view);
        const normal = cross(sub(b!, a!), sub(c!, a!));
        const seen =
          dot(normal, sub([0, 0, camera.camDist], a!)) > 0 ? normal : sub([0, 0, 0], normal);
        if (seen[2] <= 0) past++;
        expect(face.shade).toBeCloseTo(shadeFor(seen, light), 9);
      });
    }
    expect(past).toBeGreaterThan(0);
  });

  it('places a spread state where the spread uniform does (D17)', () => {
    for (const amount of [0.25, 1, 2.5]) {
      // The CPU poses the positions, as a capture of a spread state does.
      const posed: Folded3dMesh = {
        ...spreadBase,
        positions: Float32Array.from(
          spreadBase.positions,
          (v, i) => v + amount * spreadBase.displacement![i]!
        ),
      };
      for (const camera of cameras(spreadBase)) {
        const { projected } = projectSpatialMesh(posed, camera);
        projected.positions.forEach((p, c) => {
          const v = spreadBase.topology.faceIndices[c]!;
          const gpu = shaderScreenPoint(vertex(spreadBase.positions, v), camera, {
            perspectiveDepth: true,
            displacement: vertex(spreadBase.displacement!, v),
            displacementScale: amount,
          });
          expect(Math.abs(p[0] - gpu.x)).toBeLessThan(PIXEL);
          expect(Math.abs(p[1] - gpu.y)).toBeLessThan(PIXEL);
        });
      }
    }
  });
});

describe('a pane that pans', () => {
  const offset: [number, number] = [-140.25, 87.5];
  const pairs = views.map((view) => ({
    centred: cameraFor(rest, view, { width: 640, height: 480 }),
    shifted: cameraFor(rest, view, { width: 640, height: 480, principal: offset }),
  }));

  it('slides the paper by the principal point and leaves its depth and order alone', () => {
    for (const { centred, shifted } of pairs) {
      const a = projectSpatialMesh(rest, centred);
      const b = projectSpatialMesh(rest, shifted);
      a.projected.positions.forEach((p, c) => {
        const q = b.projected.positions[c]!;
        expect(q[0] - p[0]).toBeCloseTo(offset[0], 9);
        expect(q[1] - p[1]).toBeCloseTo(offset[1], 9);
        expect(q[2]).toBe(p[2]);
      });
      // The eye did not move, so nothing is reordered.
      expect(b.projected.visibility).toEqual(a.projected.visibility);
      expect(b.projected.triangles).toEqual(a.projected.triangles);
    }
  });

  it('picks the same paper at the same sheet point under a shifted click', () => {
    for (const { centred, shifted } of pairs) {
      const { projected } = projectSpatialMesh(rest, centred);
      for (const ids of projected.triangles) {
        const point = ([0, 1] as const).map((axis) =>
          ids.reduce((n, v) => n + projected.positions[v]![axis] / 3, 0)
        ) as [number, number];
        const a = pickSpatialMesh(rest, centred, point);
        const b = pickSpatialMesh(rest, shifted, [point[0] + offset[0], point[1] + offset[1]]);
        expect(b?.face).toBe(a?.face);
        expect(b?.triangle).toBe(a?.triangle);
        if (a && b) b.weights.forEach((w, k) => expect(w).toBeCloseTo(a.weights[k]!, 9));
      }
    }
  });
});
