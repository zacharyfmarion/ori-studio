import { describe, expect, it } from 'vitest';
import { AUX_LINES_KEY } from '../src/auxOverlay.js';
import { EDGE_CODE } from '../src/edgeCodes.js';
import type { FoldedOrder } from '../src/foldedOrder.js';
import { OrigamiModel } from '../src/model.js';
import { prepareFoldModel } from '../src/prepare.js';
import {
  createGlStateMachine,
  drawReads,
  GL_ENUMS,
  type GlDraw,
  type GlFramebuffer,
} from '../src/testingGl.js';
import type { GlCore } from '../src/webgl/glCore.js';
import { cameraUniforms } from '../src/webgl/camera.js';
import {
  DEFAULT_CREASE_DEPTH_BIAS,
  EDGE_QUAD_VERTICES,
  MeshRenderer,
  meshTopologyFor,
  perspectiveCreaseDepthBias,
  type MeshDrawOptions,
  type RenderSettings,
} from '../src/webgl/meshRenderer.js';
import { WebglSolver } from '../src/webgl/webglSolver.js';

// How the solver asks for its paper to be drawn: what its shaders are told, and in what
// order. The pixels are the browser parity bench's.

const SIZE = 64;
const CAMERA = cameraUniforms({ yaw: 0.4, pitch: -0.5, zoom: 1 }, [0, 0, 0], 1.4, SIZE, SIZE);

const SETTINGS: RenderSettings = {
  frontColor: [1, 1, 1],
  backColor: [1, 1, 1],
  mountainColor: [0, 0, 0],
  valleyColor: [0, 0, 0],
  borderColor: [0, 0, 0],
  auxColor: [0.5, 0.5, 0.5],
  lightDir: [0, 0, 1],
  background: [1, 1, 1],
  showFaces: true,
  showEdges: true,
  showAux: true,
  lighting: false,
  edgeWidthPx: 2,
  mountainWidthPx: 2,
  valleyWidthPx: 2,
  faceAlpha: 1,
};

/** A square with a valley along its diagonal and one old crease across a corner. */
const SQUARE = prepareFoldModel(
  {
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'V'],
    edges_foldAngle: [null, null, null, null, 180],
    faces_vertices: [
      [0, 1, 2],
      [0, 2, 3],
    ],
    [AUX_LINES_KEY]: [
      [
        [0.6, 0.1],
        [0.9, 0.4],
      ],
    ],
  },
  { auxLines: true }
);

/** The first of the square's triangles over the second. */
const ORDER: FoldedOrder = {
  faces: Int32Array.from([0, 1]),
  frontUp: Uint8Array.from([1, 0]),
  pairs: Uint32Array.from([0, 1]),
  largest: Uint32Array.from([0, 1]),
};

function square() {
  const machine = createGlStateMachine({ width: SIZE, height: SIZE });
  const canvas = {
    getContext: () => machine.gl,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as OffscreenCanvas;
  const solver = new WebglSolver(canvas, new OrigamiModel(SQUARE));
  const drawsOf = (frame = () => solver.render(CAMERA, SETTINGS)): GlDraw[] => {
    const from = machine.events.length;
    frame();
    return machine.events
      .slice(from)
      .flatMap((event) => (event.kind === 'draw' ? [event.draw] : []));
  };
  const held = (what: string) =>
    (machine.calls.get(`create${what}`) ?? 0) - (machine.calls.get(`delete${what}`) ?? 0);
  return { gl: machine.gl, solver, drawsOf, held };
}

/** What a frame draws: the look at its paper, the paper itself, and the lines. */
function drawn(settings: RenderSettings = SETTINGS, order: FoldedOrder | null = null) {
  const { solver, drawsOf } = square();
  solver.setFoldedOrder(order);
  const draws = drawsOf(() => solver.render(CAMERA, settings));
  const isLine = ({ program }: GlDraw) => program.attributes.has('a_assignment');
  return {
    draws,
    look: draws.filter(({ state }) => state.framebuffer !== null),
    paper: draws.filter((draw) => draw.state.framebuffer === null && !isLine(draw)),
    lines: draws.filter(isLine),
  };
}

/** What each vertex a draw reads has for an attribute. */
function told({ program, attributes, first, count }: GlDraw, name: string): number[][] {
  const { data, size, stride, offset } = attributes.get(program.attributes.get(name)!)!;
  return Array.from({ length: count }, (_, i) => {
    const at = ((first + i) * (stride || 4 * size) + offset) / 4;
    return data!.slice(at, at + size);
  });
}

describe('drawing the solver’s paper', () => {
  it('is at true depth, lines and paper alike', () => {
    for (const draw of drawn().draws) {
      expect(draw.uniforms.get('u_perspectiveDepth')).toEqual([1]);
    }
  });

  it('is looked at first, and its lines ask what was seen', () => {
    const { draws, look, lines } = drawn();
    expect(draws.slice(0, look.length)).toEqual(look);
    expect(look).toHaveLength(1);
    // Both triangles, by where their corners are in the mesh.
    expect(look[0]).toMatchObject({ call: 'drawArrays', first: 0, count: 6 });
    const { textures } = look[0]!.state.framebuffer as GlFramebuffer;
    const seen = textures.get(GL_ENUMS.COLOR_ATTACHMENT0);
    for (const { uniforms, textures: bound } of lines) {
      expect(uniforms.get('u_looked')).toEqual([1]);
      expect(bound[uniforms.get('u_seen')![0] as number]).toBe(seen);
      // Nothing may be drawn into while it is read.
      expect(look[0]!.textures).not.toContain(seen);
    }
  });

  it.each([
    ['is see-through', { ...SETTINGS, faceAlpha: 0.5 }],
    ['is left out', { ...SETTINGS, showFaces: false }],
  ])('hides no line where it %s, and is not looked at', (_what, settings) => {
    const { look, lines } = drawn(settings);
    expect(look).toEqual([]);
    for (const { uniforms } of lines) expect(uniforms.get('u_looked')).toEqual([0]);
  });

  it('is not looked at for a frame with no lines', () => {
    expect(drawn({ ...SETTINGS, showEdges: false }).look).toEqual([]);
  });

  it('is looked at in one target, as wide and as high as any frame yet', () => {
    const { solver, drawsOf, held } = square();
    const targetAt = (width: number, height: number) => {
      const camera = cameraUniforms({ yaw: 0, pitch: 0, zoom: 1 }, [0, 0, 0], 1.4, width, height);
      const [look] = drawsOf(() => solver.render(camera, SETTINGS));
      expect(look!.state.viewport).toEqual([0, 0, width, height]);
      return look!.state.framebuffer;
    };
    const before = held('Framebuffer');
    const first = targetAt(40, 40);
    expect(targetAt(30, 40)).toBe(first);
    const wider = targetAt(50, 20);
    expect(wider).not.toBe(first);
    expect(targetAt(50, 40)).toBe(wider);
    const higher = targetAt(20, 60);
    expect(higher).not.toBe(wider);
    expect(targetAt(50, 60)).toBe(higher);
    expect(held('Framebuffer')).toBe(before + 1);
  });

  it('tells every line which of its triangles it lies on, counted from 1', () => {
    const { lines } = drawn();
    const ribbon = <T>(value: T) => Array.from({ length: EDGE_QUAD_VERTICES }, () => value);
    expect(lines.map((line) => told(line, 'a_own'))).toEqual([
      ribbon([1, 0]),
      [
        [1, 0],
        [1, 0],
        [2, 0],
        [2, 0],
        [1, 2],
      ].flatMap(ribbon),
    ]);
  });

  it('lifts a line off its paper by the same distance at true depth', () => {
    const lifted = (settings?: RenderSettings) =>
      drawn(settings).lines[0]!.uniforms.get('u_depthBias');
    expect(lifted()).toEqual([perspectiveCreaseDepthBias(DEFAULT_CREASE_DEPTH_BIAS, CAMERA)]);
    expect(lifted({ ...SETTINGS, creaseDepthBias: 1e-3 })).toEqual([
      perspectiveCreaseDepthBias(1e-3, CAMERA),
    ]);
  });

  it('draws an old crease before the folds and edges, and has it hide nothing', () => {
    const { lines } = drawn();
    const kinds = lines.map((line) => new Set(told(line, 'a_assignment').flat()));
    expect(kinds).toEqual([
      new Set([EDGE_CODE.aux]),
      new Set([EDGE_CODE.border, EDGE_CODE.valley]),
    ]);
    expect(lines.map(({ state }) => state.depthMask)).toEqual([false, true]);
  });

  it.each<[string, MeshDrawOptions]>([
    ['over what is there', { clear: false }],
    ['a run of its triangles', { faceRange: { start: 0, count: 3 } }],
    ['a run of its lines', { edgeRange: { start: 0, count: 1 } }],
    ['with state of the caller’s', { configureDrawState: () => undefined }],
  ])('is drawn a whole frame at a time, not %s', (_what, options) => {
    const { solver } = square();
    expect(() => solver.render(CAMERA, SETTINGS, null, options)).toThrow(/whole frame/);
  });

  it('is drawn outside a draw batch', () => {
    const { gl } = square();
    const core = { gl, getTexture: () => null, contextLost: false } as unknown as GlCore;
    const mesh = new MeshRenderer(core, meshTopologyFor(SQUARE), { simulated: true });
    expect(() => mesh.withDrawBatch(() => mesh.render(CAMERA, SETTINGS, null))).toThrow(
      /whole frame/
    );
  });
});

describe('drawing it in the order of its finished fold', () => {
  const masked = (draws: GlDraw[]) => draws.filter(({ state }) => state.stencilTest);

  it('holds an order given before its first frame, until it is given none', () => {
    const { solver, drawsOf } = square();
    solver.setFoldedOrder(ORDER);
    expect(masked(drawsOf())).not.toEqual([]);
    solver.setFoldedOrder(null);
    expect(masked(drawsOf())).toEqual([]);

    const unused = square();
    unused.solver.setFoldedOrder(ORDER);
    unused.solver.setFoldedOrder(null);
    expect(masked(unused.drawsOf())).toEqual([]);
  });

  it('looks at the paper in that order too, and says it to the lines', () => {
    const { look, paper, lines } = drawn(SETTINGS, ORDER);
    const steps = (draws: GlDraw[]) =>
      draws.map(({ first, count, state }) => ({
        first,
        count,
        ...drawReads(state),
        framebuffer: 0,
      }));
    expect(masked(look)).not.toEqual([]);
    expect(steps(look)).toEqual(steps(paper));
    for (const { uniforms } of lines) {
      expect(uniforms.get('u_faces')).toEqual([2]);
      // Each face's largest triangle comes after all of them.
      expect(uniforms.get('u_largest')).toEqual([SQUARE.indices.length / 3]);
    }
    for (const { uniforms } of drawn().lines) expect(uniforms.get('u_faces')).toEqual([0]);
  });

  it('lets go of what it made for an order with the order', () => {
    const { solver, drawsOf, held } = square();
    const all = () => ['Buffer', 'VertexArray', 'Texture'].map(held);
    drawsOf();
    const plain = all();
    solver.setFoldedOrder(ORDER);
    const ordered = all();
    expect(ordered.every((count, i) => count > plain[i]!)).toBe(true);
    solver.setFoldedOrder({ ...ORDER, pairs: Uint32Array.from([1, 0]) });
    expect(all()).toEqual(ordered);
    solver.setFoldedOrder(null);
    expect(all()).toEqual(plain);
  });

  it('is for simulated paper alone', () => {
    const { gl } = square();
    const core = { gl, getTexture: () => null, contextLost: false } as unknown as GlCore;
    const layered = new MeshRenderer(core, meshTopologyFor(SQUARE));
    expect(() => layered.setFoldedOrder(ORDER)).toThrow(/simulated paper/);
  });

  it('has a stencil buffer to draw an image with', () => {
    const { gl, solver, drawsOf } = square();
    gl.readPixels = () => undefined;
    solver.setFoldedOrder(ORDER);
    const draws = drawsOf(() => solver.renderToImage(CAMERA, SETTINGS, SIZE, SIZE));
    const formats = masked(draws).map(({ state }) => {
      const { renderbuffers } = state.framebuffer as GlFramebuffer;
      return renderbuffers.get(GL_ENUMS.DEPTH_STENCIL_ATTACHMENT)?.format;
    });
    expect(new Set(formats)).toEqual(new Set([GL_ENUMS.DEPTH24_STENCIL8]));
  });
});

it('lets go of everything it drew with, with the solver', () => {
  const { solver, drawsOf, held } = square();
  solver.setFoldedOrder(ORDER);
  drawsOf();
  solver.dispose();
  const kinds = ['Buffer', 'VertexArray', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program'];
  expect(Object.fromEntries(kinds.map((kind) => [kind, held(kind)]))).toEqual(
    Object.fromEntries(kinds.map((kind) => [kind, 0]))
  );
});
