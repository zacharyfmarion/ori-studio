import { describe, expect, it } from 'vitest';
import {
  cameraUniforms,
  MeshRenderer,
  type GlCore,
  type MeshTopology,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import { GL_ENUMS } from '@treemaker/origami-simulator/testing';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { prepareSpatialMaterial, spatialRestMesh, type SpatialMeshOrder } from './folded3dMaterial';
import { modelRadius } from './folded3dModelReader';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialDrawPlan, type SpatialDrawPlane } from './spatialDrawPlan';
import { recordSpatialFrame } from './spatialFrameCalls.testSupport';
import { precreasedStacks, scatteredLayers } from './spatialFrameEmulator.testSupport';
import { prepareSpatialInkPlan, type SpatialInkGroup } from './spatialInkPlan';
import { SPATIAL_MASK_COPY_INDICES, spatialMaskCopy } from './spatialMaskCopy';
import { renderSpatialMesh } from './spatialMeshRenderer';

type Range = { start: number; count: number };

/** A fixture's mesh and its plans, as `FoldedMeshSource.create` makes them. */
interface Fixture {
  name: string;
  topology: MeshTopology;
  order: SpatialMeshOrder;
  plan: SpatialDrawPlane[];
  ink: SpatialInkGroup[];
  radius: number;
}

function planned(
  name: string,
  order: SpatialMeshOrder,
  topology: MeshTopology,
  radius: number
): Fixture {
  const laid = spatialDrawLayout(order, topology.faceIndices);
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, topology.edgeIndices);
  return {
    name,
    topology: { ...topology, faceIndices: laid.faceIndices },
    order: laid.order,
    plan,
    ink,
    radius,
  };
}

function stacks(name: string, ...args: Parameters<typeof precreasedStacks>): Fixture {
  const { order, mesh } = precreasedStacks(...args);
  const creases = mesh.edgeIndices.length / 2;
  return planned(
    name,
    order,
    {
      faceIndices: mesh.faceIndices,
      edgeIndices: mesh.edgeIndices,
      edgeAssignments: new Uint8Array(creases),
      auxEnds: new Uint8Array(creases),
      textureDim: Math.ceil(Math.sqrt(mesh.positions.length / 3)),
    },
    4
  );
}

async function material(name: string): Promise<Fixture> {
  const model = (await import(`./__fixtures__/material/${name}.rendermodel.json`))
    .default as OristudioCpFolded3dRenderModel;
  const rest = spatialRestMesh(model, prepareSpatialMaterial(model));
  return planned(name, rest.spatial!, rest.topology, modelRadius(model));
}

/** Every list of mask runs a frame of the plans may write but a rank field's: the groups', the owners'. */
function maskLists(
  plan: readonly SpatialDrawPlane[],
  ink: readonly SpatialInkGroup[]
): Set<readonly Range[]> {
  return new Set([
    ...plan.flatMap((p) => [...p.front, ...p.back].map((g) => g.maskRanges)),
    ...ink.flatMap((g) => g.owners.flatMap((o) => [o.front, o.back])),
  ]);
}

/** Each value a rank field of the ink plan writes, as a frame draws it. */
const rankValues = (ink: readonly SpatialInkGroup[]) =>
  [
    ...new Set(
      ink.flatMap((g) => [g.rank?.front?.field, g.rank?.back?.field]).filter((f) => f !== undefined)
    ),
  ].flatMap((field) => field.draws);

/** A mask's triangles where the plans draw them from: its runs of the face buffer, end to end. */
const fromRuns = (faceIndices: Uint32Array, ranges: readonly Range[]) =>
  ranges.flatMap(({ start, count }) => Array.from(faceIndices.subarray(start, start + count)));

describe('copying a mesh’s masks a run each', () => {
  const partial = () =>
    stacks('a partial order', 3, [{ columns: 4, layers: 8 }], { covers: scatteredLayers });
  const cycle = () =>
    stacks('a partial order closing a cycle', 3, [{ columns: 4, layers: 8 }], {
      cycle: true,
      covers: scatteredLayers,
    });

  it.each([
    ['a partial order', partial],
    ['a partial order closing a cycle', cycle],
    ['the pinwheel material', () => material('pinwheel')],
    ['the pinwheel_cyclic material', () => material('pinwheel_cyclic')],
  ] as const)(
    'holds exactly the triangles of each mask of more than one run, and no others: %s',
    async (_, make) => {
      const { topology, plan, ink } = await make();
      const copy = spatialMaskCopy(topology.faceIndices, plan, ink);
      const lists = [...maskLists(plan, ink)];
      const multi = lists.filter((ranges) => ranges.length > 1);
      expect(multi.length).toBeGreaterThan(0);
      // Every mask of more than one run is copied, and no mask of one run.
      expect(new Set(copy.runs.keys())).toEqual(new Set(multi));
      // Each copied mask's run is its own runs' indices end to end, in their
      // order: no triangle lost, none added, none moved to another mask.
      for (const ranges of multi) {
        const run = copy.runs.get(ranges)!;
        expect(Array.from(copy.indices.subarray(run.start, run.start + run.count))).toEqual(
          fromRuns(topology.faceIndices, ranges)
        );
      }
      // And the copy is those runs end to end, each once, with nothing between.
      const runs = [...copy.runs.values()].sort((a, b) => a.start - b.start);
      let at = 0;
      for (const run of runs) {
        expect(run.start).toBe(at);
        at += run.count;
      }
      expect(at).toBe(copy.indices.length);
    }
  );

  it('copies a mask the plans share between groups and ink owners once', () => {
    const { topology, plan, ink } = partial();
    const copy = spatialMaskCopy(topology.faceIndices, plan, ink);
    // An owner's side is its plane's group's own list, so it finds the copy's run.
    const owned = ink
      .flatMap((g) => g.owners.flatMap((o) => [o.front, o.back]))
      .filter((r) => r.length > 1);
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.every((ranges) => copy.runs.has(ranges))).toBe(true);
    const groups = new Set<readonly Range[]>(
      plan.flatMap((p) => [...p.front, ...p.back].map((g) => g.maskRanges))
    );
    expect(owned.every((ranges) => groups.has(ranges))).toBe(true);
  });

  it('leaves a rank field’s values as they are, each one run of the layout already', async () => {
    // A value is one display layer, or every layer over its band (31), which
    // the layout lays out whole: each draws in one call with no copy.
    const fixtures = [
      stacks('40 layers', 2, [{ columns: 2, layers: 40 }]),
      stacks('40 layers in a partial order', 2, [{ columns: 2, layers: 40 }], {
        covers: scatteredLayers,
      }),
      partial(),
      ...(await Promise.all(['box_90', 'spikes_small'].map(material))),
    ];
    const values = fixtures.flatMap(({ topology, plan, ink }) => {
      const copy = spatialMaskCopy(topology.faceIndices, plan, ink);
      return rankValues(ink).map(({ ranges, value }) => ({
        runs: ranges.length,
        value,
        copied: copy.runs.has(ranges),
      }));
    });
    expect(values.some(({ value }) => value === 31)).toBe(true);
    expect(values.filter(({ runs, copied }) => runs > 1 || copied)).toEqual([]);
  });

  it('keeps the runs of a mask past the cap, and copies a later one that still fits', () => {
    const faceIndices = Uint32Array.from({ length: 30 }, (_, i) => i);
    const group = (maskRanges: Range[]) => ({ faces: [0], blockers: [1], maskRanges });
    const first = [
      { start: 0, count: 3 },
      { start: 6, count: 6 },
    ]; // 9 indices
    const big = [
      { start: 3, count: 3 },
      { start: 12, count: 9 },
    ]; // 12
    const small = [
      { start: 21, count: 3 },
      { start: 27, count: 3 },
    ]; // 6
    const plan = [
      { cyclic: false, front: [group(first), group(big)], back: [group(small)] },
    ] as unknown as SpatialDrawPlane[];
    const copy = spatialMaskCopy(faceIndices, plan, [], 16);
    expect([...copy.runs.keys()]).toEqual([first, small]);
    expect(copy.indices.length).toBe(15);
    expect(copy.runs.has(big)).toBe(false);
    // Nothing at all fits under a cap of nothing.
    const none = spatialMaskCopy(faceIndices, plan, [], 0);
    expect(none.indices.length).toBe(0);
    expect(none.runs.size).toBe(0);
  });

  it('keeps the runs of a mask whose runs are not whole triangles of the buffer', () => {
    const faceIndices = Uint32Array.from({ length: 12 }, (_, i) => i);
    const group = (maskRanges: Range[]) => ({ faces: [0], blockers: [1], maskRanges });
    const plan = [
      {
        cyclic: false,
        front: [
          group([
            { start: 1, count: 3 },
            { start: 6, count: 3 },
          ]),
          group([
            { start: 0, count: 3 },
            { start: 9, count: 6 },
          ]),
        ],
        back: [
          group([
            { start: 0, count: 4 },
            { start: 6, count: 3 },
          ]),
          group([
            { start: 3, count: 3 },
            { start: 9, count: 3 },
          ]),
        ],
      },
    ] as unknown as SpatialDrawPlane[];
    const copy = spatialMaskCopy(faceIndices, plan, []);
    expect([...copy.runs.keys()]).toEqual([plan[0]!.back[1]!.maskRanges]);
  });

  it('caps a mesh’s copy at 8 MiB of indices', () => {
    expect(SPATIAL_MASK_COPY_INDICES * Uint32Array.BYTES_PER_ELEMENT).toBe(8 * 1024 * 1024);
  });
});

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

/** A GL that counts every call made on it, answering what `MeshRenderer`'s constructor asks. */
function countingGl() {
  const calls = new Map<string, number>();
  const constants = new Map<string, number>();
  const answers: Record<string, () => unknown> = {
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getParameter: () => 8,
    getAttribLocation: () => 0,
    getUniformLocation: () => ({}),
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getError: () => 0,
    getExtension: () => null,
  };
  const gl = new Proxy(
    {},
    {
      get(_, key) {
        if (typeof key !== 'string') return undefined;
        if (key === 'drawingBufferWidth' || key === 'drawingBufferHeight') return 512;
        if (/^[A-Z0-9_]+$/.test(key)) {
          // WebGL's own values where the state machine knows them: the draw
          // batch's state copy tests `clear`'s buffer bits, which made-up
          // values would all share.
          const known = (GL_ENUMS as Record<string, number>)[key];
          if (known !== undefined) return known;
          if (!constants.has(key)) constants.set(key, 0x10000 + constants.size);
          return constants.get(key);
        }
        return () => {
          calls.set(key, (calls.get(key) ?? 0) + 1);
          if (answers[key]) return answers[key]();
          return key.startsWith('create') ? {} : undefined;
        };
      },
    }
  ) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

/** One frame's draws, clears and WebGL calls on the real `MeshRenderer`, with the mask copy or without. */
function frameCalls(
  fixture: Fixture,
  view: { yaw: number; pitch: number; zoom: number },
  copied: boolean
) {
  const { gl, calls } = countingGl();
  const copy = copied
    ? spatialMaskCopy(fixture.topology.faceIndices, fixture.plan, fixture.ink)
    : null;
  const mesh = new MeshRenderer(
    { gl, getTexture: () => ({}) } as unknown as GlCore,
    copy ? { ...fixture.topology, maskIndices: copy.indices } : fixture.topology,
    { sheet: 1, perspectiveDepth: true }
  );
  const camera = cameraUniforms(view, [0, 0, 0], fixture.radius, 512, 512);
  calls.clear();
  renderSpatialMesh(
    mesh,
    fixture.order,
    fixture.plan,
    fixture.ink,
    camera,
    SETTINGS,
    null,
    null,
    null,
    copy?.runs ?? null
  );
  const n = (name: string) => calls.get(name) ?? 0;
  return {
    draws: n('drawElements') + n('drawArrays'),
    clears: n('clear'),
    webgl: [...calls.values()].reduce((a, b) => a + b, 0),
  };
}

describe('a frame’s calls with the mask copy, today’s beside them', () => {
  it('draws a mask in one call, with the clears it had', async () => {
    const fixtures = [
      ...(await Promise.all(
        ['box_90', 'hinge_90', 'pinwheel', 'pinwheel_cyclic', 'spikes_small', 'strip_coupled'].map(
          material
        )
      )),
      stacks('8 layers', 6, [{ columns: 6, layers: 8 }]),
      stacks('40 layers', 2, [{ columns: 2, layers: 40 }]),
      stacks('partial order', 3, [{ columns: 4, layers: 8 }], { covers: scatteredLayers }),
      stacks('partial cycle', 3, [{ columns: 4, layers: 8 }], {
        cycle: true,
        covers: scatteredLayers,
      }),
    ];
    // Both sides of a plane facing z (the stacks) and of one facing y.
    const views = [
      ['pitch -0.6', { yaw: 0.3, pitch: -0.6, zoom: 1 }],
      ['pitch 0.6', { yaw: 0.3, pitch: 0.6, zoom: 1 }],
      ['pitch 2.2', { yaw: 0.3, pitch: 2.2, zoom: 1 }],
    ] as const;
    const rows: string[] = [];
    for (const fixture of fixtures)
      for (const [side, view] of views) {
        const today = frameCalls(fixture, view, false);
        const copied = frameCalls(fixture, view, true);
        expect(copied.clears).toBe(today.clears);
        expect(copied.draws).toBeLessThanOrEqual(today.draws);
        rows.push(
          `${fixture.name}, ${side}: draws ${today.draws} → ${copied.draws}, clears ${today.clears} → ${copied.clears}, WebGL calls ${today.webgl} → ${copied.webgl}`
        );
      }
    // Today's numbers, then the copy's: the meshes with masks of more than
    // one run draw fewer, the rest exactly what they drew. The WebGL calls are
    // not held to fewer: since the batch sends only the state that changes
    // (item 8), a draw costs a handful of calls, and switching to the copy's
    // vertex array and back can cost more than the draws it saved (pinwheel_cyclic
    // from 2.2, the partial cycle from 0.6 and 2.2).
    expect(rows).toEqual([
      'box_90, pitch -0.6: draws 49 → 46, clears 20 → 20, WebGL calls 446 → 445',
      'box_90, pitch 0.6: draws 44 → 42, clears 20 → 20, WebGL calls 408 → 408',
      'box_90, pitch 2.2: draws 44 → 42, clears 20 → 20, WebGL calls 408 → 408',
      'hinge_90, pitch -0.6: draws 6 → 6, clears 5 → 5, WebGL calls 187 → 187',
      'hinge_90, pitch 0.6: draws 6 → 6, clears 5 → 5, WebGL calls 187 → 187',
      'hinge_90, pitch 2.2: draws 6 → 6, clears 5 → 5, WebGL calls 187 → 187',
      'pinwheel, pitch -0.6: draws 20 → 18, clears 10 → 10, WebGL calls 306 → 306',
      'pinwheel, pitch 0.6: draws 20 → 18, clears 10 → 10, WebGL calls 306 → 306',
      'pinwheel, pitch 2.2: draws 22 → 18, clears 10 → 10, WebGL calls 308 → 308',
      'pinwheel_cyclic, pitch -0.6: draws 33 → 33, clears 18 → 18, WebGL calls 404 → 404',
      'pinwheel_cyclic, pitch 0.6: draws 33 → 33, clears 18 → 18, WebGL calls 404 → 404',
      'pinwheel_cyclic, pitch 2.2: draws 39 → 30, clears 18 → 18, WebGL calls 382 → 385',
      'spikes_small, pitch -0.6: draws 129 → 129, clears 59 → 59, WebGL calls 1108 → 1108',
      'spikes_small, pitch 0.6: draws 151 → 139, clears 58 → 58, WebGL calls 1176 → 1174',
      'spikes_small, pitch 2.2: draws 150 → 138, clears 60 → 60, WebGL calls 1196 → 1193',
      'strip_coupled, pitch -0.6: draws 14 → 14, clears 9 → 9, WebGL calls 251 → 251',
      'strip_coupled, pitch 0.6: draws 14 → 14, clears 9 → 9, WebGL calls 251 → 251',
      'strip_coupled, pitch 2.2: draws 15 → 15, clears 9 → 9, WebGL calls 267 → 267',
      '8 layers, pitch -0.6: draws 311 → 311, clears 45 → 45, WebGL calls 1067 → 1067',
      '8 layers, pitch 0.6: draws 311 → 311, clears 45 → 45, WebGL calls 1060 → 1060',
      '8 layers, pitch 2.2: draws 311 → 311, clears 45 → 45, WebGL calls 1060 → 1060',
      '40 layers, pitch -0.6: draws 403 → 403, clears 52 → 52, WebGL calls 1612 → 1612',
      '40 layers, pitch 0.6: draws 403 → 403, clears 52 → 52, WebGL calls 1605 → 1605',
      '40 layers, pitch 2.2: draws 403 → 403, clears 52 → 52, WebGL calls 1605 → 1605',
      'partial order, pitch -0.6: draws 138 → 114, clears 52 → 52, WebGL calls 1037 → 1035',
      'partial order, pitch 0.6: draws 138 → 114, clears 52 → 52, WebGL calls 1035 → 1033',
      'partial order, pitch 2.2: draws 138 → 114, clears 52 → 52, WebGL calls 1035 → 1033',
      'partial cycle, pitch -0.6: draws 274 → 214, clears 99 → 99, WebGL calls 1686 → 1686',
      'partial cycle, pitch 0.6: draws 263 → 216, clears 99 → 99, WebGL calls 1699 → 1712',
      'partial cycle, pitch 2.2: draws 263 → 216, clears 99 → 99, WebGL calls 1699 → 1712',
    ]);
  });

  it('is what the measurements’ frame recorder counts, a copied mask’s triangles included', async () => {
    const fixtures = [
      await material('pinwheel_cyclic'),
      stacks('partial cycle', 3, [{ columns: 4, layers: 8 }], {
        cycle: true,
        covers: scatteredLayers,
      }),
    ];
    const view = { yaw: 0.3, pitch: 2.2, zoom: 1 };
    for (const fixture of fixtures) {
      const { topology, plan, ink, order, radius } = fixture;
      const copy = spatialMaskCopy(topology.faceIndices, plan, ink);
      const camera = cameraUniforms(view, [0, 0, 0], radius, 512, 512);
      const today = recordSpatialFrame(plan, ink, order, camera, null);
      const copied = recordSpatialFrame(plan, ink, order, camera, copy.runs);
      // The same triangles and creases in fewer calls: the renderer's draws
      // and clears, less the clear that opens its frame.
      expect(copied.triangles).toBe(today.triangles);
      expect(copied.segments).toBe(today.segments);
      expect(copied.calls).toBeLessThan(today.calls);
      const real = frameCalls(fixture, view, true);
      expect(copied.calls).toBe(real.draws + real.clears - 1);
    }
  });
});
