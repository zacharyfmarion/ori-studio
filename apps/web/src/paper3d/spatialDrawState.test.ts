import { describe, expect, it } from 'vitest';
import { cameraUniforms, EDGE_CODE, type RenderSettings } from '@treemaker/origami-simulator';
import type { GlState } from '@treemaker/origami-simulator/testing';
import {
  resolveSpatialFaceClips,
  resolveSpatialFaceTints,
  type SpatialFaceFills,
} from './spatialFaceFills';
import { emulateSpatialFrame, scatteredLayers } from './spatialFrameEmulator.testSupport';
import {
  materialFixture,
  spatialGlSession,
  stacksFixture,
  type SpatialFixture,
  type SpatialGlFrame,
} from './spatialGlFrame.testSupport';
import { spatialMaskCopy } from './spatialMaskCopy';

// WebGL2 does not exist in Node. These draw spatial frames with the real
// `MeshRenderer` on a WebGL2 state machine with a rasteriser
// (`spatialGlFrame.testSupport.ts`), and hold the frame's draw batch, which
// sends only the state that changes (`drawBatchState.ts` in the simulator),
// to the frame of every render drawn on its own with its full state set and
// put back: draw by draw and pixel by pixel, with opaque, faded and aux pens
// and as a wireframe. And to the frame the draws mean (`emulateSpatialFrame`,
// which blends nothing and draws every crease), and its end to the state it
// found.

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
/** What `MeshRenderer` clears the frame to under {@link SETTINGS}: the emulator's ''. */
const CLEARED = 'clear(0,0,0,1)';
/**
 * Sub-pixel pens, as a Diagram Pose frame or a small window draws them: every
 * crease faded (`rasterCreaseInk`), so every stroke blends, with mask and rank
 * draws that do not between them.
 */
const FADED = {
  ...SETTINGS,
  edgeWidthPx: 0.5,
  mountainWidthPx: 0.4,
  valleyWidthPx: 0.6,
} satisfies RenderSettings;
/** And aux ink shown, faded too, with crease depth writes off. */
const FADED_AUX = {
  ...FADED,
  showAux: true,
  auxWidthPx: 0.7,
  creaseWritesDepth: false,
} satisfies RenderSettings;
/** No paper painted by the survivors: creases over coverage. */
const WIREFRAME = { ...SETTINGS, showFaces: false } satisfies RenderSettings;

/** The pens every fixture is drawn with, and whether their strokes blend. */
const PENS = [
  { name: 'shipped', settings: SETTINGS, blends: false },
  { name: 'faded', settings: FADED, blends: true },
  { name: 'faded, with aux ink', settings: FADED_AUX, blends: true },
  { name: 'wireframe', settings: WIREFRAME, blends: false },
] as const;

/** The creases that reached a pixel, by its label: on their own, or blended over what was there. */
const creasesIn = (label: string) =>
  Array.from(label.matchAll(/(?:^|\[)e(\d+)/g), (m) => Number(m[1]));
/** A mask-copy triangle painted the pixel, which no right frame shows. */
const MASK_PAINT = /(?:^|[[|])m\d/;

/** `fixture` with its creases dealt border, mountain, valley and aux in turn, so every pen draws. */
function everyPen(fixture: SpatialFixture): SpatialFixture {
  const codes = [EDGE_CODE.border, EDGE_CODE.mountain, EDGE_CODE.valley, EDGE_CODE.aux];
  const edgeAssignments = fixture.topology.edgeAssignments.map((_, e) => codes[e % codes.length]!);
  return {
    ...fixture,
    name: `${fixture.name}, every pen`,
    topology: { ...fixture.topology, edgeAssignments },
  };
}

/** Both sides of the plane z = 0, one view at a slant, and one from under the plane y = 0. */
const VIEWS = [
  { yaw: 0.3, pitch: -0.6, zoom: 1 },
  { yaw: 0.3, pitch: 0.6, zoom: 1.2 },
  { yaw: -1.2, pitch: -1.3, zoom: 0.9 },
  { yaw: 0.3, pitch: 2.2, zoom: 1 },
];

const MATERIALS = [
  'box_90',
  'hinge_90',
  'pinwheel',
  'pinwheel_cyclic',
  'spikes_small',
  'strip_coupled',
] as const;
const STACKS = () => [
  stacksFixture('8 layers', 6, [{ columns: 6, layers: 8 }]),
  stacksFixture('40 layers', 2, [{ columns: 2, layers: 40 }]),
  stacksFixture(
    'a stack whose orders close a cycle, off its plane',
    2,
    [{ columns: 3, layers: 3 }],
    { cycle: true, jitter: 0.02 }
  ),
  stacksFixture('partial order', 3, [{ columns: 4, layers: 8 }], { covers: scatteredLayers }),
  stacksFixture('partial cycle', 3, [{ columns: 4, layers: 8 }], {
    cycle: true,
    covers: scatteredLayers,
  }),
];

/** Two tints over every third and every fifth face, and a fill clipped to x > 0.1. */
function paints(fixture: SpatialFixture) {
  const n = fixture.order.ranges.length;
  const faces = (keep: (f: number) => boolean) =>
    Array.from({ length: n }, (_, f) => f).filter(keep);
  const tinted: SpatialFaceFills = [
    { faces: faces((f) => f % 3 === 0), color: [1, 0, 0], mix: 0.3 },
    { faces: faces((f) => f % 5 === 1), color: [0, 1, 0], mix: 0.4 },
  ];
  const clipped: SpatialFaceFills = [
    ...tinted,
    { faces: faces((f) => f % 4 === 2), color: [0, 0, 1], mix: 0.35, clip: [1, 0, 0, -0.1] },
  ];
  return [
    { name: 'untinted', tints: null, clips: null },
    { name: 'tinted', tints: resolveSpatialFaceTints(tinted, n), clips: null },
    {
      name: 'tinted and clipped',
      tints: resolveSpatialFaceTints(clipped, n),
      clips: resolveSpatialFaceClips(clipped, n),
    },
  ] as const;
}

/** The pieces of state a batch's copy holds, and the VAO its draws leave bound. */
function tracked(state: GlState) {
  const {
    framebuffer,
    viewport,
    scissor,
    colorMask,
    depthMask,
    depthFunc,
    depthTest,
    stencilTest,
    scissorTest,
    blend,
    stencilWriteMask,
    stencilFunc,
    stencilOp,
    clearStencil,
    blendFunc,
    vertexArray,
  } = state;
  return {
    framebuffer,
    viewport,
    scissor,
    colorMask,
    depthMask,
    depthFunc,
    depthTest,
    stencilTest,
    scissorTest,
    blend,
    stencilWriteMask,
    stencilFunc,
    stencilOp,
    clearStencil,
    blendFunc,
    vertexArray,
  };
}

/** The same frame: every draw and clear read the same state, and every pixel shows the same. */
function expectSameFrame(got: SpatialGlFrame, want: SpatialGlFrame) {
  expect(got.events).toEqual(want.events);
  expect(got.frame!.color).toEqual(want.frame!.color);
  expect(Array.from(got.frame!.depth)).toEqual(Array.from(want.frame!.depth));
  expect(Array.from(got.frame!.stencil)).toEqual(Array.from(want.frame!.stencil));
}

/** The WebGL calls a frame made, every kind of call counted. */
const total = (frame: SpatialGlFrame) => [...frame.calls.values()].reduce((a, b) => a + b, 0);
const count = (frame: SpatialGlFrame, ...names: string[]) =>
  names.reduce((n, name) => n + (frame.calls.get(name) ?? 0), 0);

/**
 * Every pen, view and paint of `fixture`, drawn as shipped (one batch a frame,
 * on one context frame after frame) and with every render on its own, against
 * each other and, where the emulator draws them, against its frame of the same
 * plans. The frames drawn, and whether aux ink reached any.
 */
function checkFixture(fixture: SpatialFixture, size: number) {
  const lean = spatialGlSession(fixture, { width: size, height: size });
  const full = spatialGlSession(fixture, { width: size, height: size }, { batched: false });
  const copy = spatialMaskCopy(fixture.topology.faceIndices, fixture.plan, fixture.ink);
  const aux = new Set(
    Array.from(fixture.topology.edgeAssignments).flatMap((code, e) =>
      code === EDGE_CODE.aux ? [e] : []
    )
  );
  let frames = 0;
  let auxInk = false;
  for (const pens of PENS)
    for (const view of VIEWS)
      for (const { tints, clips } of paints(fixture)) {
        const camera = cameraUniforms(view, [0, 0, 0], fixture.radius, size, size);
        const got = lean.draw(camera, pens.settings, tints, clips);
        const want = full.draw(camera, pens.settings, tints, clips);
        expectSameFrame(got, want);
        // The batch's end left every piece it holds as the batch found it.
        expect(tracked(got.after!)).toEqual(tracked(got.before!));
        // Creases reached the frame, paper too where the pens paint it, and no
        // copied mask triangle painted.
        const color = got.frame!.color;
        expect(color.some((c) => creasesIn(c).length > 0)).toBe(true);
        if (pens.settings.showFaces) expect(color.some((c) => c.startsWith('f'))).toBe(true);
        expect(color.some((c) => MASK_PAINT.test(c))).toBe(false);
        // Faded strokes blend, and between them run mask and rank draws that do
        // not: the blend function goes out once for the first stroke and once
        // as the batch's end puts it back. Without blending, only the put back.
        expect(
          got.events.some((e) => e.includes('"blend":true')),
          `${pens.name} pens`
        ).toBe(pens.blends);
        expect(count(got, 'blendFunc', 'blendFuncSeparate'), `${pens.name} pens`).toBe(
          pens.blends ? 2 : 1
        );
        auxInk ||= color.some((c) => creasesIn(c).some((e) => aux.has(e)));
        frames += 1;
        // And the frame the draws mean, where the emulator draws it: it has no
        // clip and no blending, and draws aux creases as any other.
        if (clips || pens.blends || aux.size > 0) continue;
        const meant = emulateSpatialFrame(
          {
            positions: fixture.positions,
            faceIndices: fixture.topology.faceIndices,
            edgeIndices: fixture.topology.edgeIndices,
            maskCopy: copy,
          },
          fixture.order,
          fixture.plan,
          fixture.ink,
          camera,
          pens.settings,
          tints
        );
        expect(color).toEqual(meant.color.map((c) => c || CLEARED));
        expect(Array.from(got.frame!.depth)).toEqual(Array.from(meant.depth));
      }
  return { frames, auxInk };
}

/** What {@link checkFixture} draws of a fixture: every pen, view and paint. */
const ALL_FRAMES = PENS.length * VIEWS.length * 3;
/** Up to 2 s a fixture here, alone; several times that beside the rest of the suite. */
const FIXTURE_TIMEOUT_MS = 30_000;

describe('a spatial frame’s draw batch, sending only the state that changes', () => {
  it.each(MATERIALS)(
    'draws the frame every render draws on its own, and the emulator’s: the %s material',
    async (name) => {
      expect(checkFixture(await materialFixture(name), 48)).toEqual({
        frames: ALL_FRAMES,
        auxInk: false,
      });
    },
    FIXTURE_TIMEOUT_MS
  );

  // Precreased stacks, synthetic cycles and partial orders, a test each.
  it.each(STACKS().map((fixture) => [fixture.name, fixture] as const))(
    'draws the frame every render draws on its own, and the emulator’s: %s',
    (_, fixture) => {
      expect(checkFixture(fixture, 40)).toEqual({ frames: ALL_FRAMES, auxInk: false });
    },
    FIXTURE_TIMEOUT_MS
  );

  // No fixture above has an aux crease, so their aux pens drew none.
  it.each(
    [STACKS()[0]!, STACKS()[4]!].map((fixture) => [fixture.name, everyPen(fixture)] as const)
  )(
    'draws the frame every render draws on its own with aux ink shown: %s, every pen',
    (_, fixture) => {
      expect(checkFixture(fixture, 40)).toEqual({ frames: ALL_FRAMES, auxInk: true });
    },
    FIXTURE_TIMEOUT_MS
  );

  it('exercises the synthetic cycles’ fallback pass and the partial orders’ copied masks', () => {
    const fixtures = STACKS();
    expect(fixtures.map((f) => f.plan.some((p) => p.cyclic))).toEqual([
      false,
      false,
      true,
      false,
      true,
    ]);
    const copied = fixtures.map(
      (f) => spatialMaskCopy(f.topology.faceIndices, f.plan, f.ink).runs.size > 0
    );
    expect(copied).toEqual([false, false, false, true, true]);
  });

  // The control: the equality above would see a copy gone stale. A colour mask
  // turned back on behind the copy's back after every render is one: outside a
  // batch the next render sets its full state over it, inside one the copy
  // still thinks the context holds the mask it sent, and a mask draw after
  // another paints.
  it('draws a different frame when a call reaches the context behind the copy', () => {
    const sneak = (gl: WebGL2RenderingContext) => gl.colorMask(true, true, true, true);
    let differing = 0;
    for (const fixture of [
      stacksFixture('8 layers', 6, [{ columns: 6, layers: 8 }]),
      STACKS()[4]!,
    ]) {
      const size = 40;
      const camera = cameraUniforms(VIEWS[0]!, [0, 0, 0], fixture.radius, size, size);
      const right = spatialGlSession(fixture, { width: size, height: size }).draw(camera, SETTINGS);
      const stale = spatialGlSession(
        fixture,
        { width: size, height: size },
        { afterRender: sneak }
      ).draw(camera, SETTINGS);
      const full = spatialGlSession(
        fixture,
        { width: size, height: size },
        { batched: false }
      ).draw(camera, SETTINGS);
      const fullSneaked = spatialGlSession(
        fixture,
        { width: size, height: size },
        { batched: false, afterRender: sneak }
      ).draw(camera, SETTINGS);
      expectSameFrame(fullSneaked, full);
      expectSameFrame(right, full);
      differing += stale.frame!.color.filter((c, i) => c !== right.frame!.color[i]).length;
    }
    expect(differing).toBeGreaterThan(0);
  });
});

describe('a spatial frame’s WebGL calls, before the state copy and after', () => {
  it('draws and clears as it did, in fewer calls: three fifths of them on the smallest mesh, a seventh on a deep stack', async () => {
    const fixtures = [
      ...(await Promise.all(MATERIALS.map(materialFixture))),
      stacksFixture('8 layers', 6, [{ columns: 6, layers: 8 }]),
      stacksFixture('40 layers', 2, [{ columns: 2, layers: 40 }]),
      stacksFixture('partial order', 3, [{ columns: 4, layers: 8 }], { covers: scatteredLayers }),
      stacksFixture('partial cycle', 3, [{ columns: 4, layers: 8 }], {
        cycle: true,
        covers: scatteredLayers,
      }),
    ];
    const views = [
      ['pitch -0.6', { yaw: 0.3, pitch: -0.6, zoom: 1 }],
      ['pitch 0.6', { yaw: 0.3, pitch: 0.6, zoom: 1 }],
      ['pitch 2.2', { yaw: 0.3, pitch: 2.2, zoom: 1 }],
    ] as const;
    // Before: item 7's frames as shipped, with the mask copy, from this very
    // count at f0f339041 (`spatialMaskCopy.test.ts`, its copy's column): every
    // draw set its full state and put it back. The code that made them is gone.
    // That count gave WebGL's constants made-up values, which changed none of
    // its numbers: nothing in item 7's frame tested a constant's value. After:
    // the state machine, WebGL's own values (the copy tests `clear`'s bits).
    const before: Record<string, readonly [draws: number, clears: number, calls: number][]> = {
      box_90: [
        [46, 20, 1349],
        [42, 20, 1249],
        [42, 20, 1249],
      ],
      hinge_90: [
        [6, 5, 308],
        [6, 5, 308],
        [6, 5, 308],
      ],
      pinwheel: [
        [18, 10, 636],
        [18, 10, 636],
        [18, 10, 638],
      ],
      pinwheel_cyclic: [
        [33, 18, 1033],
        [33, 18, 1033],
        [30, 18, 972],
      ],
      spikes_small: [
        [129, 59, 3609],
        [139, 58, 3867],
        [138, 60, 3861],
      ],
      strip_coupled: [
        [14, 9, 524],
        [14, 9, 524],
        [15, 9, 551],
      ],
      '8 layers': [
        [311, 45, 7610],
        [311, 45, 7606],
        [311, 45, 7606],
      ],
      '40 layers': [
        [403, 52, 9803],
        [403, 52, 9799],
        [403, 52, 9799],
      ],
      'partial order': [
        [114, 52, 3201],
        [114, 52, 3197],
        [114, 52, 3197],
      ],
      'partial cycle': [
        [214, 99, 5824],
        [216, 99, 5878],
        [216, 99, 5878],
      ],
    };
    const rows: string[] = [];
    for (const fixture of fixtures)
      views.forEach(([side, view], v) => {
        const session = spatialGlSession(fixture, { width: 512, height: 512 }, { raster: false });
        const frame = session.draw(
          cameraUniforms(view, [0, 0, 0], fixture.radius, 512, 512),
          SETTINGS
        );
        const [draws, clears, calls] = before[fixture.name]![v]!;
        expect(count(frame, 'drawElements', 'drawArrays')).toBe(draws);
        expect(count(frame, 'clear')).toBe(clears);
        expect(total(frame)).toBeLessThan(calls);
        rows.push(`${fixture.name}, ${side}: WebGL calls ${calls} → ${total(frame)}`);
      });
    expect(rows).toEqual([
      'box_90, pitch -0.6: WebGL calls 1349 → 445',
      'box_90, pitch 0.6: WebGL calls 1249 → 408',
      'box_90, pitch 2.2: WebGL calls 1249 → 408',
      'hinge_90, pitch -0.6: WebGL calls 308 → 187',
      'hinge_90, pitch 0.6: WebGL calls 308 → 187',
      'hinge_90, pitch 2.2: WebGL calls 308 → 187',
      'pinwheel, pitch -0.6: WebGL calls 636 → 306',
      'pinwheel, pitch 0.6: WebGL calls 636 → 306',
      'pinwheel, pitch 2.2: WebGL calls 638 → 308',
      'pinwheel_cyclic, pitch -0.6: WebGL calls 1033 → 404',
      'pinwheel_cyclic, pitch 0.6: WebGL calls 1033 → 404',
      'pinwheel_cyclic, pitch 2.2: WebGL calls 972 → 385',
      'spikes_small, pitch -0.6: WebGL calls 3609 → 1108',
      'spikes_small, pitch 0.6: WebGL calls 3867 → 1174',
      'spikes_small, pitch 2.2: WebGL calls 3861 → 1193',
      'strip_coupled, pitch -0.6: WebGL calls 524 → 251',
      'strip_coupled, pitch 0.6: WebGL calls 524 → 251',
      'strip_coupled, pitch 2.2: WebGL calls 551 → 267',
      '8 layers, pitch -0.6: WebGL calls 7610 → 1067',
      '8 layers, pitch 0.6: WebGL calls 7606 → 1060',
      '8 layers, pitch 2.2: WebGL calls 7606 → 1060',
      '40 layers, pitch -0.6: WebGL calls 9803 → 1612',
      '40 layers, pitch 0.6: WebGL calls 9799 → 1605',
      '40 layers, pitch 2.2: WebGL calls 9799 → 1605',
      'partial order, pitch -0.6: WebGL calls 3201 → 1035',
      'partial order, pitch 0.6: WebGL calls 3197 → 1033',
      'partial order, pitch 2.2: WebGL calls 3197 → 1033',
      'partial cycle, pitch -0.6: WebGL calls 5824 → 1686',
      'partial cycle, pitch 0.6: WebGL calls 5878 → 1712',
      'partial cycle, pitch 2.2: WebGL calls 5878 → 1712',
    ]);
  });
});
