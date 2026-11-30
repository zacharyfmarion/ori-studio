import { describe, expect, it } from 'vitest';
import type { SpatialPlane } from '@oristudio/layer-spread';
import {
  cameraUniforms,
  type MeshDrawOptions,
  type MeshRenderer,
  type RenderSettings,
} from '@treemaker/origami-simulator';
import type { SpatialMeshOrder } from './folded3dMaterial';
import { prepareSpatialDrawPlan } from './spatialDrawPlan';
import { prepareSpatialInkPlan } from './spatialInkPlan';
import { resolveSpatialFaceTints } from './spatialFaceFills';
import { renderSpatialMesh } from './spatialMeshRenderer';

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
  face: number | null;
  paints: boolean;
  tint: MeshDrawOptions['tint'];
}

/** Every face draw, with whether it wrote colour, as the mesh renderer would run it. */
function record(
  tints: ReturnType<typeof resolveSpatialFaceTints>,
  settings: RenderSettings = SETTINGS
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
      const start = options.faceRange?.start;
      draws.push({
        face: start !== undefined && options.faceRange!.count === 3 ? start / 3 : null,
        paints: colour,
        tint: options.tint,
      });
    },
  } as unknown as MeshRenderer;
  for (const yaw of [0.3, 2.4]) {
    const camera = cameraUniforms({ yaw, pitch: -0.6, zoom: 1 }, [0, 0, 0], 2, 64, 64);
    renderSpatialMesh(gl, mesh, ORDER, PLAN, INK, camera, settings, null, tints);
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
    expect(tinted.map(({ face, paints }) => ({ face, paints }))).toEqual(
      plain.map(({ face, paints }) => ({ face, paints }))
    );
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
    for (const draw of draws) {
      const own = draw.face === null ? undefined : tints[draw.face];
      // Mask and coverage passes write no colour, so a tint there would only cost uniforms.
      expect(draw.tint).toEqual(draw.paints ? own : undefined);
    }
    // Both planes' filled faces were painted tinted, the cycle's fallback included.
    const paintedTinted = new Set(draws.filter((d) => d.paints && d.tint).map((d) => d.face));
    expect(paintedTinted).toEqual(new Set([1, 4]));
  });

  it('leaves a wireframe untinted, since it paints no paper', () => {
    const tints = resolveSpatialFaceTints([{ faces: [0, 1, 2], color: [1, 0, 0], mix: 0.3 }], 6);
    const draws = record(tints, { ...SETTINGS, showFaces: false });
    // The table plane is acyclic: none of its draws paints with the faces off.
    expect(draws.filter((d) => d.face !== null && d.face < 3 && d.tint)).toEqual([]);
  });
});
