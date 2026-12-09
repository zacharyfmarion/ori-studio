import { describe, expect, it } from 'vitest';
import { spatialPlaneSide, type Point3, type SpatialPlane } from '@oristudio/layer-spread';
import {
  cameraUniforms,
  type MeshDrawOptions,
  type MeshRenderer,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { prepareSpatialMaterial, spatialRestMesh, type SpatialMeshOrder } from './folded3dMaterial';
import { modelRadius } from './folded3dModelReader';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialInkPlan } from './spatialInkPlan';
import { resolveSpatialFaceClips, resolveSpatialFaceTints } from './spatialFaceFills';
import { spatialMaskCopy } from './spatialMaskCopy';
import { renderSpatialMesh } from './spatialMeshRenderer';
import {
  emulateSpatialFrame,
  perFacePlans,
  precreasedStacks,
  scatteredLayers,
  type EmulatedFrame,
  type EmulatedMesh,
} from './spatialFrameEmulator.testSupport';

// WebGL2 does not exist in Node, so this covers the draws the spatial renderer
// asks the mesh renderer for — which of them paint paper, and which carry a
// tint — rather than the pixels. The tint's own uniforms are the mesh
// renderer's (`meshRendererDraw.test.ts` in the simulator).

const plane = (
  faces: number[],
  orders: [number, number][],
  normal: [number, number, number]
): SpatialPlane => ({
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
    plane(
      [0, 1, 2],
      [
        [0, 1],
        [1, 2],
      ],
      [0, 1, 0]
    ),
    plane(
      [3, 4, 5],
      [
        [3, 4],
        [4, 5],
        [5, 3],
      ],
      [1, 0, 0]
    ),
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
    withDrawBatch: (draw: (state: WebGL2RenderingContext) => void) => draw(gl),
    render: (
      _camera: unknown,
      used: RenderSettings,
      _target: unknown,
      options: MeshDrawOptions = {}
    ) => {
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
    renderSpatialMesh(mesh, ORDER, PLAN, INK, camera, settings, null, tints, clips);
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
    const tinted = record(
      resolveSpatialFaceTints([{ faces: [1, 4], color: [1, 0, 0], mix: 0.3 }], 6)
    );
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
      {
        faces: [1, 4],
        color: [0.33, 0.69, 0.64] as const,
        mix: 0.3,
        clip: [1, 0, 0, -0.25] as const,
      },
    ];
    const tints = resolveSpatialFaceTints(fills, 6);
    const clips = resolveSpatialFaceClips(fills, 6)!;
    const plain = record(null);
    const draws = record(tints, SETTINGS, clips);
    // The same passes, only tinted: a clip splits a run of faces drawn together, and changes nothing else.
    expect(perFace(draws)).toEqual(perFace(plain));
    for (const draw of draws)
      for (const face of draw.faces)
        expect(draw.tintClip).toEqual(draw.paints ? clips[face] : undefined);
    const clipped = new Set(draws.filter((d) => d.paints && d.tintClip).flatMap((d) => d.faces));
    expect(clipped).toEqual(new Set([1, 4]));
  });
});

/** Views from both sides of the plane z = 0, one at a slant, and one from
 * under the plane y = 0 (past a quarter turn of pitch), the side of it the
 * others never see. */
const VIEWS = [
  { yaw: 0.3, pitch: -0.6, zoom: 1 },
  { yaw: 0.3, pitch: 0.6, zoom: 1.2 },
  { yaw: -1.2, pitch: -1.3, zoom: 0.9 },
  { yaw: 0.3, pitch: 2.2, zoom: 1 },
];

/** One view's frame three ways: the batched plans with the mask copy
 * (`got`), without it (`today`), and the per-face renderer's (`want`). */
interface Frames {
  got: EmulatedFrame;
  today: EmulatedFrame;
  want: EmulatedFrame;
}

/** The same frame all three ways, pixel for pixel and depth for depth. */
function expectSameFrames({ got, today, want }: Frames) {
  expect(got.color).toEqual(want.color);
  expect(Array.from(got.depth)).toEqual(Array.from(want.depth));
  expect(got.color).toEqual(today.color);
  expect(Array.from(got.depth)).toEqual(Array.from(today.depth));
}

/** Every frame of `order` the batched plans draw, with the mask copy (of at
 * most `limit` indices) and without it, against the per-face renderer's. */
function framesAgainstPerFace(
  order: SpatialMeshOrder,
  mesh: EmulatedMesh,
  radius: number,
  size = 40,
  limit?: number
) {
  const laid = spatialDrawLayout(order, mesh.faceIndices);
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, mesh.edgeIndices);
  const maskCopy = spatialMaskCopy(laid.faceIndices, plan, ink, limit);
  const reference = perFacePlans(
    order,
    mesh.edgeIndices,
    plan.map((p) => p.cyclic)
  );
  const n = order.ranges.length;
  const fills = resolveSpatialFaceTints(
    [
      {
        faces: Array.from({ length: n }, (_, f) => f).filter((f) => f % 3 === 0),
        color: [1, 0, 0],
        mix: 0.3,
      },
      {
        faces: Array.from({ length: n }, (_, f) => f).filter((f) => f % 5 === 1),
        color: [0, 1, 0],
        mix: 0.4,
      },
    ],
    n
  );
  const sides = new Set<string>();
  const frames = VIEWS.flatMap((view) =>
    [null, fills].map((tints): Frames => {
      const camera = cameraUniforms(view, [0, 0, 0], radius, size, size);
      for (const p of order.planes)
        sides.add(
          spatialPlaneSide(
            p,
            camera.center.map((v, i) => v + camera.camDist * camera.rotation[6 + i]!) as Point3
          )
        );
      const laidMesh = { ...mesh, faceIndices: laid.faceIndices };
      return {
        got: emulateSpatialFrame(
          { ...laidMesh, maskCopy },
          laid.order,
          plan,
          ink,
          camera,
          SETTINGS,
          tints
        ),
        today: emulateSpatialFrame(laidMesh, laid.order, plan, ink, camera, SETTINGS, tints),
        want: emulateSpatialFrame(
          mesh,
          order,
          reference.plan,
          reference.ink,
          camera,
          SETTINGS,
          tints
        ),
      };
    })
  );
  return { frames, sides, plan, ink, maskCopy };
}

/** How many pixels of each view's frame differ from the right copy's when
 * every copied mask is a triangle short (`short`), or a triangle long, its
 * neighbour's first (`long`). */
function wrongCopyPixels(
  order: SpatialMeshOrder,
  mesh: EmulatedMesh,
  radius: number,
  size: number
) {
  const laid = spatialDrawLayout(order, mesh.faceIndices);
  const plan = prepareSpatialDrawPlan(laid.order);
  const ink = prepareSpatialInkPlan(laid.order, plan, mesh.edgeIndices);
  const maskCopy = spatialMaskCopy(laid.faceIndices, plan, ink);
  expect(maskCopy.runs.size).toBeGreaterThan(0);
  const laidMesh = { ...mesh, faceIndices: laid.faceIndices };
  const off = (by: number) => ({
    indices: maskCopy.indices,
    runs: new Map(
      [...maskCopy.runs].map(([ranges, run]) => [
        ranges,
        { start: run.start, count: run.count + by },
      ])
    ),
  });
  const differing = (wrong: typeof maskCopy) =>
    VIEWS.map((view) => {
      const camera = cameraUniforms(view, [0, 0, 0], radius, size, size);
      const right = emulateSpatialFrame(
        { ...laidMesh, maskCopy },
        laid.order,
        plan,
        ink,
        camera,
        SETTINGS
      );
      const bad = emulateSpatialFrame(
        { ...laidMesh, maskCopy: wrong },
        laid.order,
        plan,
        ink,
        camera,
        SETTINGS
      );
      return bad.color.filter((c, i) => c !== right.color[i]).length;
    });
  return { short: differing(off(-3)), long: differing(off(3)) };
}

/** Masks of `plan` and `ink` written in more than one run of the face buffer. */
function multiRunMasks(
  plan: ReturnType<typeof prepareSpatialDrawPlan>,
  ink: ReturnType<typeof prepareSpatialInkPlan>
) {
  const lists = new Set([
    ...plan.flatMap((p) => [...p.front, ...p.back].map((g) => g.maskRanges)),
    ...ink.flatMap((g) => g.owners.flatMap((o) => [o.front, o.back])),
  ]);
  return [...lists].filter((ranges) => ranges.length > 1);
}

describe('a display layer at a time', () => {
  const stacks: [string, number, { columns: number; layers: number }[], boolean][] = [
    ['a precreased stack', 3, [{ columns: 4, layers: 4 }], false],
    [
      'two unrelated stacks side by side',
      3,
      [
        { columns: 2, layers: 3 },
        { columns: 3, layers: 2 },
      ],
      false,
    ],
    ['a stack whose orders close a cycle', 2, [{ columns: 3, layers: 3 }], true],
  ];
  for (const [name, rows, specs, cycle] of stacks)
    for (const jitter of [0, 0.02])
      it(`draws the frame the per-face renderer draws: ${name}, ${jitter ? 'off' : 'on'} its plane`, () => {
        // Coplanar paper ties in depth everywhere; moved off the plane, depth decides.
        const { order, mesh } = precreasedStacks(rows, specs, { cycle, jitter });
        const { frames, sides } = framesAgainstPerFace(order, mesh, 4);
        expect(sides).toEqual(new Set(['front', 'back']));
        for (const frame of frames) {
          expectSameFrames(frame);
          // Paper and creases both reach the frame.
          expect(frame.got.color.some((c) => c.startsWith('f'))).toBe(true);
          expect(frame.got.color.some((c) => c.startsWith('e'))).toBe(true);
        }
      });

  it.each([
    // The material and how many masks of more than one run its mesh copies.
    ['box_90', 2],
    ['hinge_90', 0],
    ['pinwheel', 3],
    ['pinwheel_cyclic', 3],
    ['spikes_small', 3],
    ['strip_coupled', 0],
  ] as const)(
    'draws the frame the per-face renderer draws: the %s material',
    async (name, copied) => {
      const model = (await import(`./__fixtures__/material/${name}.rendermodel.json`))
        .default as OristudioCpFolded3dRenderModel;
      const rest = spatialRestMesh(model, prepareSpatialMaterial(model));
      const { frames, maskCopy } = framesAgainstPerFace(
        rest.spatial!,
        {
          positions: rest.positions,
          faceIndices: rest.topology.faceIndices,
          edgeIndices: rest.topology.edgeIndices,
        },
        modelRadius(model),
        48
      );
      expect(maskCopy.runs.size).toBe(copied);
      for (const frame of frames) expectSameFrames(frame);
      // A view that draws from the copy, wherever there is one.
      if (copied) expect(frames.some((f) => f.got.calls < f.today.calls)).toBe(true);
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
    for (const frame of frames) expectSameFrames(frame);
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
        for (const frame of frames) {
          expectSameFrames(frame);
          expect(frame.got.color.some((c) => c.startsWith('e'))).toBe(true);
        }
      }
  });
});

describe('a mask a call, from the mesh’s copy of it', () => {
  for (const cycle of [false, true])
    for (const jitter of [0, 0.02])
      it(`draws the frame it drew a run at a time, and the per-face renderer’s: a partial order${cycle ? ' closing a cycle' : ''}, ${jitter ? 'off' : 'on'} its plane`, () => {
        const { order, mesh } = precreasedStacks(3, [{ columns: 4, layers: 8 }], {
          cycle,
          jitter,
          covers: scatteredLayers,
        });
        const { frames, sides, plan, ink, maskCopy } = framesAgainstPerFace(order, mesh, 4);
        expect(sides).toEqual(new Set(['front', 'back']));
        expect(plan.map((p) => p.cyclic)).toEqual([cycle]);
        // Masks of more than one run, every one of them copied.
        const multi = multiRunMasks(plan, ink);
        expect(multi.length).toBeGreaterThan(3);
        expect(multi.every((ranges) => maskCopy.runs.has(ranges))).toBe(true);
        for (const frame of frames) {
          expectSameFrames(frame);
          expect(frame.got.color.some((c) => c.startsWith('f'))).toBe(true);
          expect(frame.got.color.some((c) => c.startsWith('e'))).toBe(true);
          // No copied triangle ever paints: masks write no colour.
          expect(frame.got.color.some((c) => c.startsWith('m'))).toBe(false);
          expect(frame.got.calls).toBeLessThan(frame.today.calls);
        }
      });

  // The control: the equality above would see a copy that lost a triangle,
  // or gained one. Not every fixture shows every such copy (a triangle may
  // mask paper that later paper or depth hides anyway), so this holds it to
  // ones that do.
  it('tells a copy a triangle short of each mask, or one long, from the right one: the pinwheel material', async () => {
    const model = (await import('./__fixtures__/material/pinwheel.rendermodel.json'))
      .default as OristudioCpFolded3dRenderModel;
    const rest = spatialRestMesh(model, prepareSpatialMaterial(model));
    const { short, long } = wrongCopyPixels(
      rest.spatial!,
      {
        positions: rest.positions,
        faceIndices: rest.topology.faceIndices,
        edgeIndices: rest.topology.edgeIndices,
      },
      modelRadius(model),
      48
    );
    expect(short.some((n) => n > 0)).toBe(true);
    expect(long.some((n) => n > 0)).toBe(true);
  });

  it('tells a copy a triangle short of each mask from the right one: a partial order closing a cycle', () => {
    const { order, mesh } = precreasedStacks(3, [{ columns: 4, layers: 8 }], {
      cycle: true,
      covers: scatteredLayers,
    });
    expect(wrongCopyPixels(order, mesh, 4, 40).short.some((n) => n > 0)).toBe(true);
  });

  it('draws the same frame with only some masks copied, past a cap', () => {
    const { order, mesh } = precreasedStacks(3, [{ columns: 4, layers: 8 }], {
      cycle: true,
      covers: scatteredLayers,
    });
    const whole = framesAgainstPerFace(order, mesh, 4);
    const size = whole.maskCopy.indices.length;
    // About half of the copy: some masks copied, a later one too big to fit.
    const { frames, plan, ink, maskCopy } = framesAgainstPerFace(
      order,
      mesh,
      4,
      40,
      Math.floor(size / 2)
    );
    const multi = multiRunMasks(plan, ink);
    expect(maskCopy.indices.length).toBeLessThanOrEqual(size / 2);
    expect(multi.some((ranges) => maskCopy.runs.has(ranges))).toBe(true);
    expect(multi.some((ranges) => !maskCopy.runs.has(ranges))).toBe(true);
    for (const [i, frame] of frames.entries()) {
      expectSameFrames(frame);
      expect(frame.got.calls).toBeLessThanOrEqual(frame.today.calls);
      expect(frame.got.calls).toBeGreaterThanOrEqual(whole.frames[i]!.got.calls);
    }
    // Some views gain from what was copied, and some keep runs it left out.
    expect(frames.some((f) => f.got.calls < f.today.calls)).toBe(true);
    expect(frames.some((f, i) => f.got.calls > whole.frames[i]!.got.calls)).toBe(true);
  });
});
