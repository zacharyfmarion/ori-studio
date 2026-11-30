import { describe, expect, it } from 'vitest';
import {
  spatialPlaneSide,
  type Point3,
  type SpatialPlane,
} from '@oristudio/layer-spread';
import {
  cameraUniforms,
  type CameraUniforms,
  type MeshDrawOptions,
  type MeshRenderer,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type {
  OristudioCpFolded3dAuxLines,
  OristudioCpFolded3dRenderModel,
} from '../engine/oristudioCpTypes';
import {
  prepareSpatialMaterial,
  spatialRestMesh,
  type SpatialMeshOrder,
} from './folded3dMaterial';
import { modelRadius } from './folded3dModelReader';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import { spatialDrawWork } from './spatialDrawWork';
import { prepareSpatialInkPlan } from './spatialInkPlan';
import { renderSpatialMesh } from './spatialMeshRenderer';
import { precreasedStacks } from './spatialFrameEmulator.testSupport';

const SETTINGS = {
  frontColor: [1, 1, 1],
  backColor: [1, 1, 1],
  mountainColor: [1, 0, 0],
  valleyColor: [0, 0, 1],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [0, 0, 0],
  showFaces: true,
  showEdges: true,
  lighting: true,
  edgeWidthPx: 1,
  mountainWidthPx: 1,
  valleyWidthPx: 1,
  faceAlpha: 1,
} satisfies RenderSettings;

/** The triangles one frame of the real plans draws writing no colour: the
 * masks, and a cycle's survivor coverage. */
function maskTriangles(
  order: SpatialMeshOrder,
  faceIndices: Uint32Array,
  edgeIndices: Uint32Array,
  camera: CameraUniforms
): number {
  const laid = spatialDrawLayout(order, faceIndices);
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, edgeIndices);
  let colour = true,
    triangles = 0;
  const gl = new Proxy(
    { colorMask: (r: boolean) => void (colour = r) } as Record<string, unknown>,
    { get: (target, key) => target[key as string] ?? (() => undefined) }
  ) as unknown as WebGL2RenderingContext;
  const mesh = {
    withDrawBatch: (draw: () => void) => draw(),
    render: (_c: unknown, used: RenderSettings, _t: unknown, options: MeshDrawOptions = {}) => {
      colour = true;
      if (!used.showFaces) return;
      options.configureDrawState?.(gl);
      if (!colour) triangles += (options.faceRange?.count ?? faceIndices.length) / 3;
    },
  } as unknown as MeshRenderer;
  renderSpatialMesh(gl, mesh, laid.order, plan, ink, camera, SETTINGS, null);
  return triangles;
}

const eyeOf = (camera: CameraUniforms) =>
  camera.center.map((v, i) => v + camera.camDist * camera.rotation[6 + i]!) as Point3;

/** A stack's rings and triangles per face, as a material's. */
function rings(order: SpatialMeshOrder, edgeIndices: Uint32Array) {
  return order.ranges.map((r) =>
    Array.from({ length: r.edgeCount }, (_, k) => edgeIndices[2 * (r.edgeStart + k)]!)
  );
}

const views = [
  { yaw: 0.3, pitch: -0.6, zoom: 1 },
  { yaw: 0.3, pitch: 0.6, zoom: 1 },
];

describe('the draw work', () => {
  it('counts each distinct pair of display layers once', () => {
    const plane = (faces: number[], groups: number[], orders: [number, number][]): SpatialPlane => ({
      faces,
      groups,
      orders,
      normal: [0, 0, 1],
      origin: [0, 0, 0],
      witnesses: [],
    });
    // Layers {0, 1} and {2} stacked by three orders, one of them in-layer, and
    // {3} under {2} twice; another plane's lone pair.
    const planes = [
      plane([0, 1, 2, 3], [0, 0, 2, 3], [[0, 2], [1, 2], [0, 1], [3, 2], [3, 2]]),
      { ...plane([4, 5], [0, 1], [[4, 5]]), normal: [1, 0, 0] as Point3 },
    ];
    const faces = Array.from({ length: 6 }, () => [0, 1, 2]);
    expect(spatialDrawWork(faces, planes, [0, 1, 2, 3, 4, 5]).relations).toBe(3);
  });

  it('is the most mask triangles a frame of the plans draws, on either side', () => {
    for (const [rows, stacks] of [
      [3, [{ columns: 4, layers: 4 }]],
      [2, [{ columns: 2, layers: 3 }, { columns: 3, layers: 2 }]],
      [6, [{ columns: 6, layers: 8 }]],
    ] as const) {
      const { order, mesh } = precreasedStacks(rows, stacks);
      const work = spatialDrawWork(rings(order, mesh.edgeIndices), order.planes, order.triangleFaces);
      const frames = views.map((view) => {
        const camera = cameraUniforms(view, [0, 0, 0], 4, 32, 32);
        return {
          side: spatialPlaneSide(order.planes[0]!, eyeOf(camera)),
          triangles: maskTriangles(order, mesh.faceIndices, mesh.edgeIndices, camera),
        };
      });
      expect(new Set(frames.map((f) => f.side))).toEqual(new Set(['front', 'back']));
      expect(work.draws).toBe(Math.max(...frames.map((f) => f.triangles)));
    }
  });

  it('never counts less than a frame draws: a cycle’s coverage, aux pieces, several planes', () => {
    const { order, mesh } = precreasedStacks(2, [{ columns: 3, layers: 3 }], { cycle: true });
    const cyclic = spatialDrawWork(rings(order, mesh.edgeIndices), order.planes, order.triangleFaces);
    for (const view of views) {
      const camera = cameraUniforms(view, [0, 0, 0], 4, 32, 32);
      const drawn = maskTriangles(order, mesh.faceIndices, mesh.edgeIndices, camera);
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThanOrEqual(cyclic.draws);
    }
  });

  it.each(['box_90', 'hinge_90', 'pinwheel', 'pinwheel_cyclic', 'spikes_small', 'strip_coupled'])(
    'never counts less than a frame of the %s material draws, with an aux piece on every face',
    async (name) => {
      const model = (await import(`./__fixtures__/material/${name}.rendermodel.json`))
        .default as OristudioCpFolded3dRenderModel;
      const prepared = prepareSpatialMaterial(model);
      const { faces, positions } = prepared.source;
      // A piece from each face's first corner toward the middle of its ring.
      const aux: OristudioCpFolded3dAuxLines = { faces: [], points: [] };
      faces.forEach((ring, f) => {
        const middle = [0, 1, 2].map(
          (k) => ring.reduce((s, v) => s + positions[v]![k]!, 0) / ring.length
        );
        aux.faces.push(f);
        aux.points.push(
          ...positions[ring[0]!]!.map((v, k) => v + 0.25 * (middle[k]! - v)),
          ...middle
        );
      });
      const work = spatialDrawWork(faces, prepared.planes, prepared.input.triangle_faces);
      for (const lines of [null, aux]) {
        const rest = spatialRestMesh(model, prepared, lines);
        for (const view of [...views, { yaw: 2.1, pitch: -1.1, zoom: 1 }, { yaw: -2.5, pitch: 1.2, zoom: 1 }]) {
          const camera = cameraUniforms(view, [0, 0, 0], modelRadius(model), 32, 32);
          expect(
            maskTriangles(rest.spatial!, rest.topology.faceIndices, rest.topology.edgeIndices, camera)
          ).toBeLessThanOrEqual(work.draws);
        }
      }
    }
  );

  it('counts a precreased stack at the face cap by its runs of creases, which follow face order', () => {
    // Eight layers of 512 faces: 3.67 million pairs of faces, which the
    // per-face plans masked one by one. The fill masks a layer once on either
    // side: on the front, layer l with the 1,024 (7 − l) triangles over it.
    const fill = 1024 * 28;
    // Numbered eight squares at a time, layer by layer, as the face-cap
    // states come (runs of about eight): a run of creases per eight faces.
    const runs = precreasedStacks(16, [{ columns: 32, layers: 8 }], { run: 8 });
    expect(runs.order.ranges).toHaveLength(4096);
    const work = spatialDrawWork(rings(runs.order, runs.mesh.edgeIndices), runs.order.planes, runs.order.triangleFaces);
    expect(work.relations).toBe(28);
    expect(work.draws).toBe(fill + 64 * 1024 * 28);
    expect(work.draws).toBeLessThanOrEqual(2_000_000);
    // Numbered square by square, every face's creases are a run of their own,
    // masked a face at a time again: the most a frame masks is then eight
    // times as much, past the budget. Creases keep their order (which colour
    // wins where two meet), so the runs are the face order's to set.
    const square = precreasedStacks(16, [{ columns: 32, layers: 8 }]);
    expect(
      spatialDrawWork(rings(square.order, square.mesh.edgeIndices), square.order.planes, square.order.triangleFaces).draws
    ).toBe(fill + 512 * 1024 * 28);
  });
});
