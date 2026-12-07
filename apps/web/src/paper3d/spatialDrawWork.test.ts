import { describe, expect, it } from 'vitest';
import { spatialPlaneSide, type Point3, type SpatialPlane } from '@oristudio/layer-spread';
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
import { prepareSpatialMaterial, spatialRestMesh, type SpatialMeshOrder } from './folded3dMaterial';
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
    withDrawBatch: (draw: (state: WebGL2RenderingContext) => void) => draw(gl),
    render: (_c: unknown, used: RenderSettings, _t: unknown, options: MeshDrawOptions = {}) => {
      colour = true;
      if (!used.showFaces) return;
      options.configureDrawState?.(gl);
      if (!colour) triangles += (options.faceRange?.count ?? faceIndices.length) / 3;
    },
  } as unknown as MeshRenderer;
  renderSpatialMesh(mesh, laid.order, plan, ink, camera, SETTINGS, null);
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

/** A small deterministic generator, so a failure names its case. */
function generator(seed: number) {
  let s = seed >>> 0 || 1;
  return (n: number) => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s % n;
  };
}

/** Up to three planes of triangles and quads on a small pool of vertices,
 * so creases are shared within a plane and across planes (hinges, and their
 * second copies), with display layers of several faces, random orders
 * (repeats, in-layer, opposed), and an aux piece after some faces' rings. */
function randomMesh(seed: number) {
  const next = generator(seed);
  const faceCount = 2 + next(40);
  const planeCount = 1 + next(3);
  const planes: SpatialPlane[] = Array.from({ length: planeCount }, (_, p) => ({
    faces: [],
    groups: [],
    orders: [],
    witnesses: [],
    normal: (
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 0.6, 0.8],
      ] as Point3[]
    )[p]!,
    origin: [0.1 * p, -0.1 * p, 0.2 * p],
  }));
  const pool = 3 + next(faceCount + 2);
  const faces: number[][] = [];
  for (let f = 0; f < faceCount; f++) {
    const p = f < planeCount ? f : next(planeCount);
    planes[p]!.faces.push(f);
    planes[p]!.groups.push(next(1 + next(6)));
    const ring: number[] = [];
    while (ring.length < 3 + next(2)) {
      const v = next(pool);
      if (!ring.includes(v)) ring.push(v);
    }
    faces.push(ring);
  }
  // Most orders put the later face over the earlier, so most planes have
  // no cycle; one in eight is turned round.
  for (const p of planes) {
    const count = next(3 * p.faces.length + 1);
    for (let k = 0; k < count; k++) {
      const [a, b] = [p.faces[next(p.faces.length)]!, p.faces[next(p.faces.length)]!];
      p.orders.push(
        next(8) === 0 ? [Math.max(a, b), Math.min(a, b)] : [Math.min(a, b), Math.max(a, b)]
      );
    }
  }
  const faceIndices: number[] = [],
    edgeIndices: number[] = [],
    triangleFaces: number[] = [],
    edgeFaces: number[] = [];
  let fresh = pool;
  const ranges = faces.map((ring, f) => {
    const faceIndexStart = faceIndices.length,
      edgeStart = edgeIndices.length / 2;
    for (let i = 1; i + 1 < ring.length; i++) {
      faceIndices.push(ring[0]!, ring[i]!, ring[i + 1]!);
      triangleFaces.push(f);
    }
    ring.forEach((a, i) => {
      edgeIndices.push(a, ring[(i + 1) % ring.length]!);
      edgeFaces.push(f);
    });
    for (let k = next(3) === 0 ? 1 + next(2) : 0; k > 0; k--) {
      edgeIndices.push(fresh++, fresh++);
      edgeFaces.push(f);
    }
    return {
      faceIndexStart,
      faceIndexCount: faceIndices.length - faceIndexStart,
      edgeStart,
      edgeCount: edgeIndices.length / 2 - edgeStart,
    };
  });
  return {
    faces,
    order: { planes, ranges, triangleFaces, edgeFaces } satisfies SpatialMeshOrder,
    faceIndices: Uint32Array.from(faceIndices),
    edgeIndices: Uint32Array.from(edgeIndices),
  };
}

describe('the draw work', () => {
  it('counts each distinct pair of display layers once', () => {
    const plane = (
      faces: number[],
      groups: number[],
      orders: [number, number][]
    ): SpatialPlane => ({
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
      plane(
        [0, 1, 2, 3],
        [0, 0, 2, 3],
        [
          [0, 2],
          [1, 2],
          [0, 1],
          [3, 2],
          [3, 2],
        ]
      ),
      { ...plane([4, 5], [0, 1], [[4, 5]]), normal: [1, 0, 0] as Point3 },
    ];
    const faces = Array.from({ length: 6 }, () => [0, 1, 2]);
    expect(spatialDrawWork(faces, planes, [0, 1, 2, 3, 4, 5]).relations).toBe(3);
  });

  it('is the most mask triangles a frame of the plans draws, on either side', () => {
    for (const [rows, stacks] of [
      [3, [{ columns: 4, layers: 4 }]],
      [
        2,
        [
          { columns: 2, layers: 3 },
          { columns: 3, layers: 2 },
        ],
      ],
      [6, [{ columns: 6, layers: 8 }]],
    ] as const) {
      const { order, mesh } = precreasedStacks(rows, stacks);
      const work = spatialDrawWork(
        rings(order, mesh.edgeIndices),
        order.planes,
        order.triangleFaces
      );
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
    const cyclic = spatialDrawWork(
      rings(order, mesh.edgeIndices),
      order.planes,
      order.triangleFaces
    );
    for (const view of views) {
      const camera = cameraUniforms(view, [0, 0, 0], 4, 32, 32);
      const drawn = maskTriangles(order, mesh.faceIndices, mesh.edgeIndices, camera);
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThanOrEqual(cyclic.draws);
    }
  });

  it('never counts less than a frame draws on generated meshes, aux pieces or none', () => {
    const eyes = [
      { yaw: 0.3, pitch: -0.6, zoom: 1 },
      { yaw: 0.3, pitch: 0.6, zoom: 1 },
      { yaw: 2.1, pitch: -1.1, zoom: 1 },
      { yaw: -2.5, pitch: 1.2, zoom: 1 },
      { yaw: 1.4, pitch: 0.2, zoom: 1 },
    ];
    let tested = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const mesh = randomMesh(seed);
      const triangleFaces = mesh.order.triangleFaces;
      const work = spatialDrawWork(mesh.faces, mesh.order.planes, triangleFaces);
      const laid = spatialDrawLayout(mesh.order, mesh.faceIndices);
      const ink = prepareSpatialInkPlan(
        laid.order,
        prepareSpatialDrawPlan(laid.order),
        mesh.edgeIndices
      );
      if (ink.some((g) => g.rank)) tested++;
      for (const view of eyes) {
        const camera = cameraUniforms(view, [0, 0, 0], 2, 16, 16);
        expect(
          maskTriangles(mesh.order, mesh.faceIndices, mesh.edgeIndices, camera),
          `seed ${seed}`
        ).toBeLessThanOrEqual(work.draws);
      }
    }
    // A quarter of the cases have creases that test a rank field (a window
    // takes one only where its runs' masks draw more than the field).
    expect(tested).toBeGreaterThan(60);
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
        for (const view of [
          ...views,
          { yaw: 2.1, pitch: -1.1, zoom: 1 },
          { yaw: -2.5, pitch: 1.2, zoom: 1 },
        ]) {
          const camera = cameraUniforms(view, [0, 0, 0], modelRadius(model), 32, 32);
          expect(
            maskTriangles(
              rest.spatial!,
              rest.topology.faceIndices,
              rest.topology.edgeIndices,
              camera
            )
          ).toBeLessThanOrEqual(work.draws);
        }
      }
    }
  );

  it('counts a precreased stack at the face cap by its layers, however its faces are numbered', () => {
    // Eight layers of 512 faces: 3.67 million pairs of faces, which the
    // per-face plans masked one by one. The fill masks a layer once on either
    // side: on the front, layer l with the 1,024 (7 − l) triangles over it.
    const fill = 1024 * 28;
    // Every layer's blockers are the layers over it (under it, from the
    // back), so every run of creases tests one rank field, which a frame
    // loads once: the stack's 8,192 triangles. Numbered eight squares at a
    // time (as the face-cap states come) or square by square, where each
    // face's creases are a run of their own, the count is the same.
    for (const run of [8, 1]) {
      const { order, mesh } = precreasedStacks(16, [{ columns: 32, layers: 8 }], { run });
      expect(order.ranges).toHaveLength(4096);
      const work = spatialDrawWork(
        rings(order, mesh.edgeIndices),
        order.planes,
        order.triangleFaces
      );
      expect(work).toEqual({ relations: 28, draws: fill + 8 * 1024 });
    }
  });

  it('admits a grid folded in pleats however many, numbered row by row', () => {
    // A 64-row grid in p accordion pleats of 64 / p columns, numbered across
    // each row, so its faces change layer every 64 / p squares: p layers of
    // 128 / p · 64 triangles, every one stacked over the ones before. Each
    // run of creases masked by its own blockers drew 3.99M triangles at 16
    // pleats and 16.8M at 64; tested against rank fields, a field covers 30
    // ranks, so a row loads one per band its runs reach.
    for (const pleats of [2, 4, 8, 16, 32, 64]) {
      const columns = 64 / pleats;
      const { order, mesh } = precreasedStacks(64, [{ columns, layers: pleats }], { run: columns });
      const work = spatialDrawWork(
        rings(order, mesh.edgeIndices),
        order.planes,
        order.triangleFaces
      );
      expect(work.draws, `${pleats} pleats`).toBeLessThanOrEqual(2_000_000);
      if (pleats === 64)
        // Fill: 2,016 pairs of layers of 128 triangles. Ink, per row and on
        // either side: bands from ranks 0, 30 and 60, of 64, 34 and 4 layers.
        expect(work).toEqual({ relations: 2016, draws: 2016 * 128 + 64 * (64 + 34 + 4) * 128 });
    }
  });
});
