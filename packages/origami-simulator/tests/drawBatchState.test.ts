import { describe, expect, it } from 'vitest';
import { drawBatchState, restoreRestState, type DrawStateGl } from '../src/webgl/drawBatchState.js';
import {
  MeshRenderer,
  type MeshDrawOptions,
  type MeshTopology,
  type RenderSettings,
} from '../src/webgl/meshRenderer.js';
import { GlCore } from '../src/webgl/glCore.js';
import { cameraUniforms } from '../src/webgl/camera.js';
import {
  createGlStateMachine,
  describeGlEvent,
  GL_ENUMS,
  type GlState,
  type GlStateMachine,
} from '../src/testingGl.js';
import { createGlRaster, type GlRaster } from '../src/testingGlRaster.js';

// WebGL2 does not exist in Node. These run `MeshRenderer` on a WebGL2 state
// machine (`testingGl.ts`) with a rasteriser on it (`testingGlRaster.ts`), and
// hold a draw batch, which sends only the state that changes, to the frame the
// same calls draw outside one, where every render sets its full state and puts
// it back: event by event (every draw and clear reads the same state) and
// pixel by pixel. And a batch's end to the state it found.

/** Two squares a layer apart, a tilted triangle through both, and every crease kind. */
function mesh(): { positions: number[]; topology: MeshTopology } {
  const positions = [
    ...[-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
    ...[-0.6, -0.6, 0.3, 0.6, -0.6, 0.3, 0.6, 0.6, 0.3, -0.6, 0.6, 0.3],
    ...[-0.8, 0.2, -0.4, 0.9, -0.1, 0.5, 0, 0.9, 0.1],
  ];
  return {
    positions,
    topology: {
      faceIndices: Uint32Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10]),
      // The upper square's two triangles and the lower square's first, as one run.
      maskIndices: Uint32Array.from([4, 5, 6, 4, 6, 7, 0, 1, 2]),
      edgeIndices: Uint32Array.from([
        0, 1, 1, 2, 2, 3, 3, 0, 0, 2, 4, 5, 5, 6, 6, 7, 7, 4, 8, 9, 9, 10, 10, 8,
      ]),
      // Border, mountain, valley, aux, facet; then the upper square's and the triangle's.
      edgeAssignments: Uint8Array.from([0, 1, 2, 3, 4, 0, 1, 2, 0, 1, 2, 3]),
      textureDim: 4,
    },
  };
}

const SIZE = 48;
const CAMERA = cameraUniforms({ yaw: 0.4, pitch: -0.5, zoom: 1 }, [0, 0, 0], 1.4, SIZE, SIZE);

const OPAQUE: RenderSettings = {
  frontColor: [1, 1, 0.9],
  backColor: [0.9, 0.9, 1],
  mountainColor: [1, 0, 0],
  valleyColor: [0, 0, 1],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [0.2, 0.2, 0.2],
  showFaces: true,
  showEdges: false,
  lighting: true,
  edgeWidthPx: 2,
  mountainWidthPx: 2,
  valleyWidthPx: 2,
  faceAlpha: 1,
};
const TRANSLUCENT: RenderSettings = { ...OPAQUE, faceAlpha: 0.5 };
/** A sub-pixel mountain pen: faded, so the crease pass blends. */
const FADED_INK: RenderSettings = {
  ...OPAQUE,
  showFaces: false,
  showEdges: true,
  mountainWidthPx: 0.5,
};
const AUX_INK: RenderSettings = {
  ...OPAQUE,
  showFaces: false,
  showEdges: true,
  showAux: true,
  auxWidthPx: 1,
  creaseWritesDepth: false,
};

/** A frame's draws as a spatial frame makes them: renders and stencil clears, each through `g`. */
type Step = (mesh: MeshRenderer, g: DrawStateGl) => void;

/** Clear `bits` of the stencil within the frame, as `renderSpatialMesh` does. */
const stencilClear =
  (bits: number): Step =>
  (_, g) => {
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.enable(g.SCISSOR_TEST);
    g.scissor(0, 0, SIZE, SIZE);
    g.stencilMask(bits);
    g.clearStencil(0);
    g.clear(g.STENCIL_BUFFER_BIT);
    g.disable(g.SCISSOR_TEST);
  };
const render =
  (settings: RenderSettings, options: MeshDrawOptions): Step =>
  (m) =>
    m.render(CAMERA, settings, null, options);
/** Write bit 1 where the drawn triangles are, with colour, depth writes and the depth test off. */
const mark = (g: DrawStateGl) => {
  g.colorMask(false, false, false, false);
  g.depthMask(false);
  g.disable(g.DEPTH_TEST);
  g.enable(g.STENCIL_TEST);
  g.stencilMask(1);
  g.stencilFunc(g.ALWAYS, 1, 1);
  g.stencilOp(g.KEEP, g.KEEP, g.REPLACE);
};
/** Paint where bit 1 is clear, writing bit 2 where depth passes or fails. */
const survivor = (g: DrawStateGl) => {
  g.enable(g.DEPTH_TEST);
  g.enable(g.STENCIL_TEST);
  g.stencilMask(2);
  g.stencilFunc(g.EQUAL, 0, 1);
  g.stencilOp(g.KEEP, g.REPLACE, g.REPLACE);
};
/** Strokes where bit 2 is clear, writing no stencil. */
const stroke = (g: DrawStateGl) => {
  g.enable(g.STENCIL_TEST);
  g.stencilMask(0);
  g.stencilFunc(g.EQUAL, 0, 2);
  g.stencilOp(g.KEEP, g.KEEP, g.KEEP);
};
/** A mask from the mask copy (its first six indices: the upper square), into bit 1: no blending. */
const MASK = render(OPAQUE, {
  clear: false,
  maskRange: { start: 0, count: 6 },
  configureDrawState: mark,
});
/** Faded creases where bit 2 is clear: blended. */
const FADED_STROKE = render(FADED_INK, { clear: false, configureDrawState: stroke });

/**
 * Every kind of draw a batch can hold: a clearing render, stencil clears
 * through the batch's copy, a mask from the mask copy, a stencilled and tinted
 * paint, translucent paper clipped to a plane's side, the highlight pass, a
 * draw of nothing, faded and aux creases.
 */
const STEPS: Step[] = [
  render(OPAQUE, { clear: true, faceRange: { start: 12, count: 3 } }),
  stencilClear(3),
  MASK,
  render(OPAQUE, {
    clear: false,
    faceRange: { start: 0, count: 6 },
    configureDrawState: survivor,
    tint: [1, 0, 0, 0.3],
  }),
  render(OPAQUE, { clear: false, faceRange: { start: 6, count: 6 }, highlight: true }),
  render(TRANSLUCENT, {
    clear: false,
    faceRange: { start: 12, count: 3 },
    tint: [0, 1, 0, 0.2],
    tintClip: { plane: [1, 0, 0, -0.1], tint: [0, 0, 1, 0.4] },
  }),
  render(OPAQUE, { clear: false, faceRange: { start: 0, count: 0 }, configureDrawState: mark }),
  FADED_STROKE,
  stencilClear(2),
  render(AUX_INK, { clear: false, edgeRange: { start: 9, count: 3 } }),
];

interface Run {
  raster: GlRaster;
  mesh: MeshRenderer;
  /** The state just before the batch opened, and just after it closed. */
  before?: GlState;
  after?: GlState;
}

/** A context as GlCore leaves it, and a mesh on it. */
function meshOnRaster(): Run {
  const { positions, topology } = mesh();
  const raster = createGlRaster({ positions, topology }, { width: SIZE, height: SIZE });
  const gl = raster.gl;
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  const textures = new Map(
    ['u_lastPosition', 'u_originalPosition', 'u_lastVelocity'].map((name) => [
      name,
      gl.createTexture(),
    ])
  );
  const core = { gl, getTexture: (name: string) => textures.get(name) } as unknown as GlCore;
  const renderer = new MeshRenderer(core, topology, { sheet: 2, perspectiveDepth: true });
  return { raster, mesh: renderer };
}

/**
 * A mesh with the highlight set, and the lower square's first triangle — under
 * the upper square — emphasized, after the frame's clearing render.
 */
function open(): Run {
  const run = meshOnRaster();
  run.mesh.setHighlightTriangles([2, 4]);
  run.mesh.setEmphasisTriangles([0]);
  run.mesh.render(CAMERA, { ...OPAQUE, showFaces: false }, null);
  return run;
}

/** `steps` in one batch: the state copy sends only what changes. */
function batched(steps: Step[], sneak?: (gl: WebGL2RenderingContext, step: number) => void): Run {
  const run = open();
  run.before = run.raster.state();
  run.mesh.withDrawBatch((g) =>
    steps.forEach((step, i) => {
      step(run.mesh, g);
      sneak?.(run.raster.gl, i);
    })
  );
  run.after = run.raster.state();
  return run;
}

/** `steps` with no batch: every render sets and puts back its full state, every call goes to the context. */
function unbatched(steps: Step[], sneak?: (gl: WebGL2RenderingContext, step: number) => void): Run {
  const run = open();
  run.before = run.raster.state();
  steps.forEach((step, i) => {
    step(run.mesh, run.raster.gl);
    sneak?.(run.raster.gl, i);
  });
  run.after = run.raster.state();
  return run;
}

/** The same frame: every draw and clear read the same state, and every pixel shows the same. */
function expectSameFrame(got: Run, want: Run) {
  expect(got.raster.events.map(describeGlEvent)).toEqual(want.raster.events.map(describeGlEvent));
  const [a, b] = [got.raster.frame(), want.raster.frame()];
  expect(a.color).toEqual(b.color);
  expect(Array.from(a.depth)).toEqual(Array.from(b.depth));
  expect(Array.from(a.stencil)).toEqual(Array.from(b.stencil));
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

describe('a draw batch’s state copy', () => {
  it('draws every draw and clear on the state it has outside a batch', () => {
    const got = batched(STEPS);
    const want = unbatched(STEPS);
    expectSameFrame(got, want);
    const color = got.raster.frame().color;
    // The frame shows what the steps drew: paper, tinted paper, the translucent
    // triangle blended and clipped, the highlight, faded and aux creases.
    expect(color.some((c) => /^t\d+$/.test(c))).toBe(true);
    expect(color.some((c) => c.includes(':1,0,0,0.3'))).toBe(true);
    expect(color.some((c) => c.startsWith('blend(') && c.includes(':0,0,1,0.4@0.5'))).toBe(true);
    expect(color.some((c) => c.startsWith('blend(') && c.includes(':0,1,0,0.2@0.5'))).toBe(true);
    expect(color.some((c) => c.startsWith('h:t'))).toBe(true);
    expect(color.some((c) => c.startsWith('h:t0'))).toBe(true);
    expect(color.some((c) => c.startsWith('blend(') && c.includes('[e1@0.5'))).toBe(true);
    expect(color.some((c) => c === 'e3' || c === 'e11')).toBe(true);
    // No copied mask triangle paints: masks write no colour.
    expect(color.some((c) => c.includes('m'))).toBe(false);
    // And the stencil the masks wrote reached the frame.
    expect(Array.from(got.raster.frame().stencil).some((s) => s !== 0)).toBe(true);
  });

  it('sends a fixed-function call only where it changes the context, past each piece’s first', () => {
    const total = (run: Run) => [...run.raster.calls.values()].reduce((a, b) => a + b, 0);
    const lean = open();
    let inside = false;
    const leanNoops = countNoops(lean.raster, () => inside);
    lean.mesh.withDrawBatch((g) => {
      inside = true;
      STEPS.forEach((step) => step(lean.mesh, g));
      inside = false;
    });
    const full = open();
    const fullNoops = countNoops(full.raster, () => true);
    STEPS.forEach((step) => step(full.mesh, full.raster.gl));
    // Fifteen pieces, each sent once before the copy knows what the context holds.
    expect(leanNoops()).toBeLessThanOrEqual(15);
    expect(fullNoops()).toBeGreaterThan(50);
    expect(total(lean)).toBeLessThan(total(full));
  });

  it('leaves the context as it found it, for every piece the copy holds', () => {
    const run = batched(STEPS);
    expect(tracked(run.after!)).toEqual(tracked(run.before!));
    expect(run.after!.vertexArray).toBe(null);
    // And leaves what has no rest value as the same calls made directly do.
    const direct = unbatched(STEPS).after!;
    for (const piece of [
      'framebuffer',
      'viewport',
      'scissor',
      'depthFunc',
      'clearColor',
      'clearDepth',
    ] as const) {
      expect(run.after![piece]).toEqual(direct[piece]);
    }
  });

  it('leaves the context as it found it after a batch that throws', () => {
    const run = open();
    const before = run.raster.state();
    expect(() =>
      run.mesh.withDrawBatch((g) => {
        STEPS.slice(0, 4).forEach((step) => step(run.mesh, g));
        throw new Error('interrupted');
      })
    ).toThrow('interrupted');
    expect(tracked(run.raster.state())).toEqual(tracked(before));
  });

  it('sends the blend function once for faded creases between unblended draws, and puts it back once', () => {
    // A mask draw asks for no blend function, so between two faded strokes it
    // sends none, and the second stroke has its function already.
    const steps = [FADED_STROKE, MASK, FADED_STROKE, MASK, FADED_STROKE];
    const got = batched(steps);
    const want = unbatched(steps);
    expectSameFrame(got, want);
    expect(got.raster.frame().color.some((c) => c.startsWith('blend('))).toBe(true);
    const blendCalls = (run: Run) =>
      (run.raster.calls.get('blendFunc') ?? 0) + (run.raster.calls.get('blendFuncSeparate') ?? 0);
    // The first stroke's function, and the end's put back.
    expect(blendCalls(got)).toBe(2);
    // On its own, each stroke sets its function and puts it back.
    expect(blendCalls(want)).toBe(6);
    expect(tracked(got.after!)).toEqual(tracked(got.before!));
  });

  it('opens on the rest state after a blended render outside a batch, and leaves it', () => {
    const run = open();
    run.mesh.render(CAMERA, TRANSLUCENT, null, { clear: false });
    run.mesh.render(CAMERA, FADED_INK, null, { clear: false });
    const rest = run.raster.state();
    expect(rest.blendFunc).toEqual([GL_ENUMS.ONE, GL_ENUMS.ZERO, GL_ENUMS.ONE, GL_ENUMS.ZERO]);
    expect(rest.blend).toBe(false);
    run.mesh.withDrawBatch((g) => STEPS.forEach((step) => step(run.mesh, g)));
    expect(tracked(run.raster.state())).toEqual(tracked(rest));
  });

  // The control: the equality above would see a copy gone stale. A call made
  // on the context behind the copy's back is one: outside a batch the next
  // render's full set covers it, inside one the copy still thinks the context
  // holds what it sent, and does not send it again.
  it('draws a different frame when a call reaches the context behind the copy', () => {
    // Two mask draws last, colour turned back on between them behind the copy.
    const steps = [...STEPS, STEPS[2]!, STEPS[2]!];
    const sneak = (gl: WebGL2RenderingContext, step: number) => {
      if (step === STEPS.length) gl.colorMask(true, true, true, true);
    };
    expectSameFrame(unbatched(steps, sneak), unbatched(steps));
    const stale = batched(steps, sneak).raster.frame().color;
    const right = batched(steps).raster.frame().color;
    expect(stale.filter((c, i) => c !== right[i]).length).toBeGreaterThan(0);
    // The second mask draw painted: its triangles reached the frame.
    expect(stale.some((c) => c.startsWith('m'))).toBe(true);
    expect(right.some((c) => c.startsWith('m'))).toBe(false);
  });

  it('refuses another mesh’s draw, batch or construction on the context while a batch is open', () => {
    const run = open();
    const { topology } = mesh();
    const core = { gl: run.raster.gl, getTexture: () => null } as unknown as GlCore;
    const other = new MeshRenderer(core, topology);
    run.mesh.withDrawBatch(() => {
      expect(() => other.render(CAMERA, OPAQUE, null)).toThrow(
        'A mesh’s draw batch is open on this context'
      );
      expect(() => other.withDrawBatch(() => undefined)).toThrow(
        'A mesh’s draw batch is open on this context'
      );
      expect(() => new MeshRenderer(core, topology)).toThrow(
        'A mesh’s draw batch is open on this context'
      );
      expect(() => run.mesh.withDrawBatch(() => undefined)).toThrow('Nested mesh draw batch');
    });
    // Closed, the context is anyone's again.
    expect(() => other.render(CAMERA, OPAQUE, null)).not.toThrow();
  });

  it('refuses the solver’s GL calls while a batch is open, before any reaches the context', () => {
    const machine = createGlStateMachine({ width: SIZE, height: SIZE });
    const canvas = {
      getContext: () => machine.gl,
      addEventListener: () => undefined,
    } as unknown as OffscreenCanvas;
    const core = GlCore.create(canvas);
    if (!core) throw new Error('GlCore refused the state machine');
    const texture = { width: 2, height: 2, data: null };
    for (const name of ['u_lastPosition', 'u_originalPosition', 'u_lastVelocity', 'u_position']) {
      core.createTexture(name, texture);
    }
    core.createProgram('pass', 'void main() {}');
    const renderer = new MeshRenderer(core, mesh().topology);
    // Every GlCore entry point that touches GL.
    const solver = [
      () => core.createProgram('another', 'void main() {}'),
      () => core.createTexture('another', texture),
      () => core.updateTexture('u_position', new Float32Array(16)),
      () => core.setUniform('pass', 'u_dt', 1, '1f'),
      () => core.step('pass', ['u_lastPosition'], 'u_position'),
      () => core.readTexture('u_position'),
    ];
    const total = () => [...machine.calls.values()].reduce((a, b) => a + b, 0);
    renderer.withDrawBatch(() => {
      const before = total();
      for (const call of solver)
        expect(call).toThrow('A mesh’s draw batch is open on this context');
      expect(total()).toBe(before);
    });
    // Closed, the solver has the context again.
    expect(() => core.setUniform('pass', 'u_dt', 1, '1f')).not.toThrow();
    expect(() => core.updateTexture('u_position', new Float32Array(16))).not.toThrow();
  });

  it('refuses an async callback at the batch’s end, and what it does late reaches nothing', async () => {
    const run = open();
    let late: Promise<void> | undefined;
    expect(() =>
      run.mesh.withDrawBatch((g) => {
        late = (async () => {
          await Promise.resolve();
          g.clear(g.STENCIL_BUFFER_BIT);
        })();
        return late;
      })
    ).toThrow('A mesh draw batch’s callback must not be async');
    const events = run.raster.events.length;
    await expect(late).rejects.toThrow('This draw batch has ended');
    expect(run.raster.events.length).toBe(events);
  });

  it('binds the face VAO again after the highlight changes inside a batch', () => {
    const run = open();
    run.mesh.withDrawBatch(() => {
      run.mesh.render(CAMERA, OPAQUE, null, { clear: false, faceRange: { start: 0, count: 3 } });
      run.mesh.setHighlightTriangles([1]);
      run.mesh.render(CAMERA, OPAQUE, null, { clear: false, faceRange: { start: 3, count: 3 } });
    });
    const draws = run.raster.events.flatMap((event) => (event.kind === 'draw' ? [event.draw] : []));
    expect(draws).toHaveLength(2);
    expect(draws[1]!.vertexArray.id).toBe(draws[0]!.vertexArray.id);
    expect(draws[1]!.elements?.buffer.source).toBe(draws[0]!.elements?.buffer.source);
  });
});

describe('emphasized triangles on the raster', () => {
  /** One frame of the mesh with `emphasis` set, the highlight asked for or not. */
  function frame(emphasis: number[] | null, options: MeshDrawOptions = { highlight: true }) {
    const run = meshOnRaster();
    run.mesh.setEmphasisTriangles(emphasis);
    run.mesh.render(CAMERA, { ...OPAQUE, showEdges: true }, null, options);
    return run.raster.frame();
  }

  it('show over the layers in front of them, and leave the depth the paper wrote', () => {
    // From this camera the lower square hides the upper one.
    const plain = frame(null);
    const emphasized = frame([2]);
    expect(plain.color.some((c) => /^t[23]$/.test(c))).toBe(false);
    const shown = emphasized.color.filter(
      (c, i) => c.startsWith('h:t2') && /^t[01]$/.test(plain.color[i]!)
    );
    expect(shown.length).toBeGreaterThan(0);
    // So the creases still test against the faces in front, as they did.
    expect(Array.from(emphasized.depth)).toEqual(Array.from(plain.depth));
  });

  it('never show in a frame that does not ask for the highlight — an export', () => {
    expect(frame([0], {}).color).toEqual(frame(null, {}).color);
  });
});

describe('the copy on its own', () => {
  function counted(machine: GlStateMachine) {
    const before = new Map(machine.calls);
    return () =>
      [...machine.calls]
        .filter(([name, n]) => n !== (before.get(name) ?? 0))
        .map(([name, n]) => `${name} ${n - (before.get(name) ?? 0)}`);
  }

  it('sends nothing until a draw or clear, then only what differs from what it sent', () => {
    const machine = createGlStateMachine();
    const gl = machine.gl;
    const state = drawBatchState(gl);
    const sent = counted(machine);
    state.colorMask(false, false, false, false);
    state.enable(gl.STENCIL_TEST);
    state.stencilFunc(gl.EQUAL, 1, 3);
    expect(sent()).toEqual([]);
    state.flush();
    expect(sent()).toEqual(['colorMask 1', 'enable 1', 'stencilFunc 1']);
    // Asked again, with a change between that is changed back: nothing more.
    state.colorMask(true, true, true, true);
    state.colorMask(false, false, false, false);
    state.enable(gl.STENCIL_TEST);
    state.flush();
    expect(sent()).toEqual(['colorMask 1', 'enable 1', 'stencilFunc 1']);
    state.disable(gl.STENCIL_TEST);
    state.flush();
    expect(sent()).toEqual(['colorMask 1', 'enable 1', 'stencilFunc 1', 'disable 1']);
    expect(machine.state().colorMask).toEqual([false, false, false, false]);
    expect(machine.state().stencilTest).toBe(false);
  });

  it('sends what a clear reads before it clears, and keeps the rest for the next draw', () => {
    const machine = createGlStateMachine();
    const gl = machine.gl;
    const state = drawBatchState(gl);
    state.depthFunc(gl.GREATER);
    state.colorMask(false, false, false, false);
    state.enable(gl.SCISSOR_TEST);
    state.scissor(1, 2, 3, 4);
    state.stencilMask(4);
    state.clearStencil(1);
    state.clear(gl.STENCIL_BUFFER_BIT);
    const [event] = machine.events;
    expect(event?.kind).toBe('clear');
    const read = event!.kind === 'clear' ? event!.clear.state : null;
    expect(read?.scissorTest).toBe(true);
    expect(read?.scissor).toEqual([1, 2, 3, 4]);
    expect(read?.stencilWriteMask).toBe(4);
    expect(read?.clearStencil).toBe(1);
    // A stencil clear reads no colour mask or depth function: still unsent.
    expect(machine.state().colorMask).toEqual([true, true, true, true]);
    expect(machine.state().depthFunc).toBe(GL_ENUMS.LESS);
    state.flush();
    expect(machine.state().colorMask).toEqual([false, false, false, false]);
    expect(machine.state().depthFunc).toBe(GL_ENUMS.GREATER);
  });

  it('sends one blend function where colour and alpha agree, and the separate one where not', () => {
    const machine = createGlStateMachine();
    const gl = machine.gl;
    const state = drawBatchState(gl);
    const sent = counted(machine);
    state.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    state.flush();
    state.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    state.flush();
    expect(sent()).toEqual(['blendFunc 1', 'blendFuncSeparate 1']);
    expect(machine.state().blendFunc).toEqual([
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    ]);
  });

  it('opens only on a context with no copy open, and reaches the context no more once ended', () => {
    const machine = createGlStateMachine();
    const gl = machine.gl;
    const state = drawBatchState(gl);
    expect(() => drawBatchState(gl)).toThrow('A mesh’s draw batch is open on this context');
    state.colorMask(false, false, false, false);
    state.end();
    const sent = counted(machine);
    expect(() => state.clear(gl.STENCIL_BUFFER_BIT)).toThrow('This draw batch has ended');
    expect(() => state.flush()).toThrow('This draw batch has ended');
    expect(() => state.end()).toThrow('This draw batch has ended');
    // An ask sends nothing on its own, and nothing can send it now.
    state.stencilMask(4);
    expect(sent()).toEqual([]);
    expect(machine.state().colorMask).toEqual([true, true, true, true]);
    // Ended, the context takes a new copy.
    expect(() => drawBatchState(gl).end()).not.toThrow();
  });

  it('refuses state it does not hold', () => {
    const gl = createGlStateMachine().gl;
    const state = drawBatchState(gl);
    expect(() => state.enable(0x0b44 /* CULL_FACE */)).toThrow(
      'A draw batch does not hold capability 2884'
    );
    expect(() => state.bindFramebuffer(0x8ca9 /* DRAW_FRAMEBUFFER */, null)).toThrow(
      'A draw batch binds only FRAMEBUFFER'
    );
  });

  it('ends with what has no rest value as asked, and the rest at rest', () => {
    const machine = createGlStateMachine();
    const gl = machine.gl;
    const state = drawBatchState(gl);
    const target = { id: 'target' };
    state.bindFramebuffer(gl.FRAMEBUFFER, target);
    state.viewport(0, 0, 10, 20);
    state.depthFunc(gl.LEQUAL);
    state.colorMask(false, false, false, false);
    state.end();
    restoreRestState(gl);
    const after = machine.state();
    expect(after.framebuffer).toBe(target);
    expect(after.viewport).toEqual([0, 0, 10, 20]);
    expect(after.depthFunc).toBe(GL_ENUMS.LEQUAL);
    expect(after.colorMask).toEqual([true, true, true, true]);
    expect(after.depthTest).toBe(true);
    expect(after.stencilWriteMask).toBe(0xff);
    expect(after.stencilFunc).toEqual([GL_ENUMS.ALWAYS, 0, 0xffffffff]);
    expect(after.blendFunc).toEqual([GL_ENUMS.ONE, GL_ENUMS.ZERO, GL_ENUMS.ONE, GL_ENUMS.ZERO]);
  });
});

const FIXED_FUNCTION = [
  'bindFramebuffer',
  'viewport',
  'scissor',
  'colorMask',
  'depthMask',
  'depthFunc',
  'enable',
  'disable',
  'stencilMask',
  'stencilFunc',
  'stencilOp',
  'clearStencil',
  'blendFunc',
  'blendFuncSeparate',
] as const;

/** How many fixed-function calls made while `counting()` left the context as it was. */
function countNoops(raster: GlRaster, counting: () => boolean): () => number {
  let count = 0;
  const gl = raster.gl as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const name of FIXED_FUNCTION) {
    const call = gl[name]!;
    gl[name] = (...args: unknown[]) => {
      const before = JSON.stringify(raster.state());
      const result = call(...args);
      if (counting() && JSON.stringify(raster.state()) === before) count += 1;
      return result;
    };
  }
  return () => count;
}
