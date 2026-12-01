import { describe, expect, it } from 'vitest';
import { spatialPlaneSide, type Point3, type SpatialPlane } from '@oristudio/layer-spread';
import {
  cameraUniforms,
  type MeshDrawOptions,
  type MeshRenderer,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import {
  prepareSpatialMaterial,
  spatialRestMesh,
  type SpatialMeshOrder,
} from './folded3dMaterial';
import { modelRadius } from './folded3dModelReader';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialInkPlan } from './spatialInkPlan';
import { resolveSpatialFaceClips, resolveSpatialFaceTints } from './spatialFaceFills';
import { renderSpatialMesh } from './spatialMeshRenderer';
import {
  emulateSpatialFrame,
  perFacePlans,
  precreasedStacks,
  type EmulatedMesh,
} from './spatialFrameEmulator.testSupport';

// WebGL2 does not exist in Node, so this covers the draws the spatial renderer
// asks the mesh renderer for — which of them paint paper, and which carry a
// tint — rather than the pixels. The tint's own uniforms are the mesh
// renderer's (`meshRendererDraw.test.ts` in the simulator).

const plane = (faces: number[], orders: [number, number][], normal: [number, number, number]): SpatialPlane => ({
  faces,
  groups: faces,
  orders,
  normal,
  origin: [0, 0, 0],
  witnesses: [],
});

/** An ordered stack on the table and a cyclic one standing, each face with one crease. */
const ORDER: SpatialMeshOrder = {
  planes: [
    plane([0, 1, 2], [[0, 1], [1, 2]], [0, 1, 0]),
    plane([3, 4, 5], [[3, 4], [4, 5], [5, 3]], [1, 0, 0]),
  ],
  ranges: Array.from({ length: 6 }, (_, f) => ({
    faceIndexStart: f * 3,
    faceIndexCount: 3,
    edgeStart: f,
    edgeCount: 1,
  })),
  triangleFaces: [0, 1, 2, 3, 4, 5],
  edgeFaces: [0, 1, 2, 3, 4, 5],
};
const EDGES = Uint32Array.from({ length: 12 }, (_, i) => i);
const PLAN = prepareSpatialDrawPlan(ORDER);
const INK = prepareSpatialInkPlan(ORDER, PLAN, EDGES);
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

interface Draw {
  /** The faces the draw's range covers (one triangle each here). */
  faces: number[];
  paints: boolean;
  tint: MeshDrawOptions['tint'];
  tintClip: MeshDrawOptions['tintClip'];
}

/** Each face a draw covers, in order: a run of faces drawn together is the
 * same paint as a draw of each. */
const perFace = (draws: Draw[]) =>
  draws.flatMap(({ faces, paints }) => faces.map((face) => ({ face, paints })));

/** Every face draw, with whether it wrote colour, as the mesh renderer would run it. */
function record(
  tints: ReturnType<typeof resolveSpatialFaceTints>,
  settings: RenderSettings = SETTINGS,
  clips: ReturnType<typeof resolveSpatialFaceClips> = null
): Draw[] {
  const draws: Draw[] = [];
  let colour = true;
  const gl = new Proxy(
    {
      colorMask: (r: boolean) => {
        colour = r;
      },
    } as Record<string, unknown>,
    { get: (target, key) => target[key as string] ?? (() => undefined) }
  ) as unknown as WebGL2RenderingContext;
  const mesh = {
    withDrawBatch: (draw: () => void) => draw(),
    render: (_camera: unknown, used: RenderSettings, _target: unknown, options: MeshDrawOptions = {}) => {
      if (!used.showFaces) return;
      colour = true; // `MeshRenderer.render` opens every draw with colour on.
      options.configureDrawState?.(gl);
      const { start, count } = options.faceRange ?? { start: 0, count: 0 };
      draws.push({
        faces: Array.from({ length: count / 3 }, (_, i) => start / 3 + i),
        paints: colour,
        tint: options.tint,
        tintClip: options.tintClip,
      });
    },
  } as unknown as MeshRenderer;
  for (const yaw of [0.3, 2.4]) {
    const camera = cameraUniforms({ yaw, pitch: -0.6, zoom: 1 }, [0, 0, 0], 2, 64, 64);
    renderSpatialMesh(gl, mesh, ORDER, PLAN, INK, camera, settings, null, tints, clips);
  }
  return draws;
}

describe('tinting a spatial frame', () => {
  it('draws a cyclic plane, so the fallback pass is exercised', () => {
    expect(PLAN.map((p) => p.cyclic)).toEqual([false, true]);
  });

  it('asks for no tint at all without fills', () => {
    const draws = record(null);
    expect(draws.length).toBeGreaterThan(12);
    expect(draws.every((draw) => draw.tint === undefined)).toBe(true);
  });

  it('draws the same passes with fills as without, only tinted', () => {
    const plain = record(null);
    const tinted = record(resolveSpatialFaceTints([{ faces: [1, 4], color: [1, 0, 0], mix: 0.3 }], 6));
    expect(perFace(tinted)).toEqual(perFace(plain));
    // A tint splits a run of faces drawn together, and nothing else does.
    expect(tinted.length).toBeGreaterThan(plain.length);
  });

  it('tints every draw that paints a filled face, and nothing else', () => {
    const tints = resolveSpatialFaceTints(
      [
        { faces: [1, 4], color: [0.33, 0.69, 0.64], mix: 0.3 },
        { faces: [4], color: [0.86, 0.33, 0.36], mix: 0.32 },
      ],
      6
    )!;
    const draws = record(tints);
    for (const draw of draws)
      for (const face of draw.faces)
        // Mask and coverage passes write no colour, so a tint there would only cost uniforms.
        expect(draw.tint).toEqual(draw.paints ? tints[face] : undefined);
    // Both planes' filled faces were painted tinted, the cycle's fallback included.
    const paintedTinted = new Set(draws.filter((d) => d.paints && d.tint).flatMap((d) => d.faces));
    expect(paintedTinted).toEqual(new Set([1, 4]));
  });

  it('leaves a wireframe untinted, since it paints no paper', () => {
    const tints = resolveSpatialFaceTints([{ faces: [0, 1, 2], color: [1, 0, 0], mix: 0.3 }], 6);
    const draws = record(tints, { ...SETTINGS, showFaces: false });
    // The table plane is acyclic: none of its draws paints with the faces off.
    expect(draws.filter((d) => d.faces.some((f) => f < 3) && d.tint)).toEqual([]);
  });

  it('cuts a fold’s moving faces at its line: every draw painting one carries the clip, and only those', () => {
    const fills = [
      { faces: [0, 1, 2, 3, 4, 5], color: [0.1, 0.1, 0.1] as const, mix: 0.35 },
      { faces: [1, 4], color: [0.33, 0.69, 0.64] as const, mix: 0.3, clip: [1, 0, 0, -0.25] as const },
    ];
    const tints = resolveSpatialFaceTints(fills, 6);
    const clips = resolveSpatialFaceClips(fills, 6)!;
    const plain = record(null);
    const draws = record(tints, SETTINGS, clips);
    // The same passes, only tinted: a clip splits a run of faces drawn together, and changes nothing else.
    expect(perFace(draws)).toEqual(perFace(plain));
    for (const draw of draws)
      for (const face of draw.faces) expect(draw.tintClip).toEqual(draw.paints ? clips[face] : undefined);
    const clipped = new Set(draws.filter((d) => d.paints && d.tintClip).flatMap((d) => d.faces));
    expect(clipped).toEqual(new Set([1, 4]));
  });
});

/** Views from both sides of the plane z = 0, and one at a slant. */
const VIEWS = [
  { yaw: 0.3, pitch: -0.6, zoom: 1 },
  { yaw: 0.3, pitch: 0.6, zoom: 1.2 },
  { yaw: -1.2, pitch: -1.3, zoom: 0.9 },
];

/** Every frame of `order` the batched plans draw, against the per-face renderer's. */
function framesAgainstPerFace(
  order: SpatialMeshOrder,
  mesh: EmulatedMesh,
  radius: number,
  size = 40
) {
  const laid = spatialDrawLayout(order, mesh.faceIndices);
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, mesh.edgeIndices);
  const reference = perFacePlans(order, mesh.edgeIndices, plan.map((p) => p.cyclic));
  const n = order.ranges.length;
  const fills = resolveSpatialFaceTints(
    [
      { faces: Array.from({ length: n }, (_, f) => f).filter((f) => f % 3 === 0), color: [1, 0, 0], mix: 0.3 },
      { faces: Array.from({ length: n }, (_, f) => f).filter((f) => f % 5 === 1), color: [0, 1, 0], mix: 0.4 },
    ],
    n
  );
  const sides = new Set<string>();
  const frames = VIEWS.flatMap((view) =>
    [null, fills].map((tints) => {
      const camera = cameraUniforms(view, [0, 0, 0], radius, size, size);
      for (const p of order.planes)
        sides.add(spatialPlaneSide(p, camera.center.map((v, i) => v + camera.camDist * camera.rotation[6 + i]!) as Point3));
      return {
        got: emulateSpatialFrame({ ...mesh, faceIndices: laid.faceIndices }, laid.order, plan, ink, camera, SETTINGS, tints),
        want: emulateSpatialFrame(mesh, order, reference.plan, reference.ink, camera, SETTINGS, tints),
      };
    })
  );
  return { frames, sides, plan, ink };
}

describe('a display layer at a time', () => {
  const stacks: [string, number, { columns: number; layers: number }[], boolean][] = [
    ['a precreased stack', 3, [{ columns: 4, layers: 4 }], false],
    ['two unrelated stacks side by side', 3, [{ columns: 2, layers: 3 }, { columns: 3, layers: 2 }], false],
    ['a stack whose orders close a cycle', 2, [{ columns: 3, layers: 3 }], true],
  ];
  for (const [name, rows, specs, cycle] of stacks)
    for (const jitter of [0, 0.02])
      it(`draws the frame the per-face renderer draws: ${name}, ${jitter ? 'off' : 'on'} its plane`, () => {
        // Coplanar paper ties in depth everywhere; moved off the plane, depth decides.
        const { order, mesh } = precreasedStacks(rows, specs, { cycle, jitter });
        const { frames, sides } = framesAgainstPerFace(order, mesh, 4);
        expect(sides).toEqual(new Set(['front', 'back']));
        for (const { got, want } of frames) {
          expect(got.color).toEqual(want.color);
          expect(Array.from(got.depth)).toEqual(Array.from(want.depth));
          // Paper and creases both reach the frame.
          expect(got.color.some((c) => c.startsWith('f'))).toBe(true);
          expect(got.color.some((c) => c.startsWith('e'))).toBe(true);
        }
      });

  it.each(['box_90', 'hinge_90', 'pinwheel', 'pinwheel_cyclic', 'spikes_small', 'strip_coupled'])(
    'draws the frame the per-face renderer draws: the %s material',
    async (name) => {
      const model = (await import(`./__fixtures__/material/${name}.rendermodel.json`))
        .default as OristudioCpFolded3dRenderModel;
      const rest = spatialRestMesh(model, prepareSpatialMaterial(model));
      const { frames } = framesAgainstPerFace(
        rest.spatial!,
        {
          positions: rest.positions,
          faceIndices: rest.topology.faceIndices,
          edgeIndices: rest.topology.edgeIndices,
        },
        modelRadius(model),
        48
      );
      for (const { got, want } of frames) {
        expect(got.color).toEqual(want.color);
        expect(Array.from(got.depth)).toEqual(Array.from(want.depth));
      }
    }
  );

  it('masks a precreased stack once per display layer and side, and paints a layer in one draw', () => {
    // Eight layers of 36 faces, every square stacking all eight.
    const { order, mesh } = precreasedStacks(6, [{ columns: 6, layers: 8 }]);
    const { frames, plan, ink } = framesAgainstPerFace(order, mesh, 6, 24);
    for (const side of ['front', 'back'] as const) {
      expect(plan[0]![side]).toHaveLength(8);
      expect(plan[0]![side].every((g) => g.faces.length === 36)).toBe(true);
      // A layer's blockers are whole layers next to each other on the GPU: one run.
      expect(plan[0]![side].every((g) => g.maskRanges.length <= 1)).toBe(true);
    }
    // One ink group per square's run of four creases of one layer's face,
    // each but the top's (front) or bottom's (back) testing the stack's field.
    expect(ink).toHaveLength(36 * 8);
    expect(ink.filter((g) => g.rank?.front)).toHaveLength(36 * 7);
    expect(ink.filter((g) => g.rank?.back)).toHaveLength(36 * 7);
    // Untinted, the per-face renderer's frame takes 2,700-odd draws; this
    // one: a mask and a paint per layer for the fill, the field's eight
    // layers once, and a stroke per crease run.
    const untinted = frames.filter((_, i) => i % 2 === 0);
    for (const { got, want } of untinted) {
      expect(got.calls).toBeLessThan(want.calls / 5);
      expect(got.calls).toBeLessThanOrEqual(1 + 8 * 2 + 8 + 36 * 8);
    }
  });

  it('draws the per-face frame where creases test rank fields, deeper than one field’s ranks', () => {
    // Forty layers: blockers from rank 31 up test a second field, and the
    // first writes 31 for the ten layers over its band.
    for (const run of [1, 2])
      for (const jitter of [0, 0.02]) {
        const { order, mesh } = precreasedStacks(2, [{ columns: 2, layers: 40 }], { run, jitter });
        const { frames, sides, ink } = framesAgainstPerFace(order, mesh, 3, 32);
        expect(sides).toEqual(new Set(['front', 'back']));
        const tested = ink.flatMap((g) => [g.rank?.front, g.rank?.back]).filter((r) => r != null);
        expect(new Set(tested.map((r) => r.field)).size).toBe(4);
        expect(tested.some((r) => r.field.draws.at(-1)!.value === 31)).toBe(true);
        for (const { got, want } of frames) {
          expect(got.color).toEqual(want.color);
          expect(Array.from(got.depth)).toEqual(Array.from(want.depth));
          expect(got.color.some((c) => c.startsWith('e'))).toBe(true);
        }
      }
  });
});
