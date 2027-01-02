import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_QUAD_VERTICES,
  EDGE_STRIDE,
  FACE_FRAG,
  FACE_VERT,
  MeshRenderer,
  buildEdgeQuads,
  erodePx,
  minAuxPx,
  type MeshTopology,
  type RenderSettings,
} from '../src/webgl/meshRenderer.js';
import type { GlCore } from '../src/webgl/glCore.js';
import { viewRotation, type CameraUniforms } from '../src/webgl/camera.js';
import { EDGE_CODE } from '../src/edgeCodes.js';
import { EDGE_BOUNDARY_A, EDGE_BOUNDARY_B } from '../src/edgeBoundary.js';
import { packCreaseRuns, shortestAuxCrease } from '../src/creaseRuns.js';
import { foldEdgeCosine } from '../src/foldEdges.js';

// WebGL2 does not exist in Node, so this covers the *command stream* the renderer
// issues rather than the pixels it produces: which clears happen, and which slice
// of the element buffer each draw asks for. That is exactly what
// `MeshDrawOptions` decides, and it is the part a folded figure's two-pass frame
// depends on. The pixels themselves are covered by the browser parity bench.

interface DrawCall {
  count: number;
  /** Byte offset into the element buffer. */
  offset: number;
}

interface Recorder {
  gl: WebGL2RenderingContext;
  core: GlCore;
  clears: number[];
  clearColors: [number, number, number, number][];
  draws: DrawCall[];
  /** Every `drawArrays` — the edge pass — as `[first, count]`. */
  arrayDraws: [number, number][];
  /** The last scalar uploaded to each named uniform, across both programs. */
  floats: Map<string, number>;
  /** The last float array uploaded to each named uniform. */
  arrays: Map<string, number[]>;
  /** How many draws blended — `blendFuncSeparate` is the edge pass's faded path. */
  blends: number;
  /**
   * The scissor rect in force at each `clear`, or null if the test was
   * disabled. The clear has to be bounded to the viewport — see the render
   * path's own comment — and an unscissored one is not a wrong picture, only a
   * slow one, so nothing but this would notice it coming back.
   */
  clearScissors: ([number, number, number, number] | null)[];
}

/** A WebGL2 stub that records the calls this test asks questions about. */
function recorder(): Recorder {
  const clears: number[] = [];
  const clearColors: [number, number, number, number][] = [];
  const draws: DrawCall[] = [];
  const arrayDraws: [number, number][] = [];
  const floats = new Map<string, number>();
  const arrays = new Map<string, number[]>();
  let blends = 0;
  let textureUploads = 0;
  const clearScissors: ([number, number, number, number] | null)[] = [];
  let scissorEnabled = false;
  let scissorBox: [number, number, number, number] | null = null;
  const object = () => ({}) as never;
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    STATIC_DRAW: 5,
    ARRAY_BUFFER: 6,
    ELEMENT_ARRAY_BUFFER: 7,
    TRIANGLES: 8,
    UNSIGNED_INT: 9,
    FLOAT: 10,
    DEPTH_TEST: 11,
    LEQUAL: 12,
    BLEND: 13,
    SRC_ALPHA: 14,
    ONE_MINUS_SRC_ALPHA: 15,
    ONE: 16,
    FRAMEBUFFER: 17,
    TEXTURE_2D: 18,
    TEXTURE0: 100,
    TEXTURE1: 101,
    TEXTURE2: 102,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    SCISSOR_TEST: 19,
    STENCIL_TEST: 20,
    ALWAYS: 21,
    KEEP: 22,
    ZERO: 23,

    createShader: object,
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: object,
    attachShader: () => {},
    linkProgram: () => {},
    deleteShader: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    createBuffer: object,
    createTexture: object,
    texParameteri: () => {},
    texImage2D: () => {
      textureUploads += 1;
    },
    getParameter: () => 4096,
    bindBuffer: () => {},
    bufferData: () => {},
    createVertexArray: object,
    bindVertexArray: () => {},
    deleteBuffer: () => {},
    deleteVertexArray: () => {},
    deleteProgram: () => {},
    deleteTexture: () => {},
    getAttribLocation: () => 0,
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},

    bindFramebuffer: () => {},
    viewport: () => {},
    enable: (cap: number) => {
      if (cap === 19) scissorEnabled = true;
    },
    disable: (cap: number) => {
      if (cap === 19) scissorEnabled = false;
    },
    scissor: (x: number, y: number, width: number, height: number) => {
      scissorBox = [x, y, width, height];
    },
    depthFunc: () => {},
    colorMask: () => {},
    stencilMask: () => {},
    stencilFunc: () => {},
    stencilOp: () => {},
    clearStencil: () => {},
    depthMask: () => {},
    blendFunc: () => {},
    blendFuncSeparate: () => {
      blends += 1;
    },
    clearColor: (red: number, green: number, blue: number, alpha: number) =>
      clearColors.push([red, green, blue, alpha]),
    clearDepth: () => {},
    clear: (mask: number) => {
      clears.push(mask);
      clearScissors.push(scissorEnabled ? scissorBox : null);
    },
    useProgram: () => {},
    activeTexture: () => {},
    bindTexture: () => {},
    // A location that remembers its name, so a scalar upload can be read back
    // by the uniform it went to.
    getUniformLocation: (_program: unknown, name: string) => ({ name }),
    uniform1i: () => {},
    uniform1f: (location: { name: string } | null, value: number) => {
      if (location) floats.set(location.name, value);
    },
    uniform2f: () => {},
    uniform3f: () => {},
    uniform4f: (location: { name: string } | null, ...values: number[]) => {
      if (location) arrays.set(location.name, values);
    },
    uniform1fv: (location: { name: string } | null, values: Float32Array) => {
      if (location) arrays.set(location.name, [...values]);
    },
    uniform1iv: () => {},
    uniformMatrix3fv: () => {},
    drawElements: (_mode: number, count: number, _type: number, offset: number) =>
      draws.push({ count, offset }),
    drawArrays: (_mode: number, first: number, count: number) => arrayDraws.push([first, count]),
  } as unknown as WebGL2RenderingContext;

  const core = {
    gl,
    getTexture: () => ({}) as WebGLTexture,
  } as unknown as GlCore;

  return {
    gl,
    core,
    clears,
    clearColors,
    draws,
    arrayDraws,
    floats,
    arrays,
    get blends() {
      return blends;
    },
    get textureUploads() {
      return textureUploads;
    },
    clearScissors,
  };
}

/** Six triangles, so a sub-range can be asked for and be wrong if ignored. */
function topology(): MeshTopology {
  const faceIndices = new Uint32Array(18);
  for (let i = 0; i < faceIndices.length; i += 1) faceIndices[i] = i % 8;
  return {
    faceIndices,
    edgeIndices: new Uint32Array([0, 1]),
    edgeAssignments: new Uint8Array([1]),
    textureDim: 4,
  };
}

const CAMERA: CameraUniforms = {
  center: [0, 0, 0],
  rotation: viewRotation(0, 0),
  scale: 1,
  width: 256,
  height: 256,
  depthRange: 2,
  camDist: 4,
};

const SETTINGS: RenderSettings = {
  frontColor: [1, 1, 0],
  backColor: [1, 1, 1],
  mountainColor: [1, 0, 0],
  valleyColor: [0, 0, 1],
  borderColor: [0, 0, 0],
  lightDir: [0, 0, 1],
  background: [0, 0, 0],
  showFaces: true,
  showEdges: false,
  lighting: true,
  edgeWidthPx: 3,
  mountainWidthPx: 3,
  valleyWidthPx: 3,
  faceAlpha: 1,
};

describe('composing a frame from several MeshRenderer draws', () => {
  it('draws the whole element buffer and clears, when asked for nothing', () => {
    // The shipped call. Every existing caller passes no options, so this is the
    // statement that the solver path is unchanged.
    const { core, clears, draws } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null);
    expect(clears).toHaveLength(1);
    expect(draws).toEqual([{ count: 18, offset: 0 }]);
  });

  it('scissors the clear to the viewport, not the whole shared buffer', () => {
    // The buffer is shared by every inline simulation window and grow-only, so
    // it is sized to the largest window ever opened. An unscissored clear then
    // costs the whole of it on every render, whatever size the window drawing
    // is — measured flat at ~7.5ms in WebKit at 2048x2048 against ~2.8ms at
    // 512x512, and invisible in Chromium, which fast-paths a full clear.
    //
    // Only the timing changes, never the picture: the crop reads exactly this
    // rect either way. So no rendering test can catch a regression here, and
    // this is the one that has to.
    const { core, clears, clearScissors } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null);
    expect(clears).toHaveLength(1);
    expect(clearScissors).toEqual([[0, 0, CAMERA.width, CAMERA.height]]);
  });

  it('leaves the scissor test off once the clear is done', () => {
    // The context is shared across windows and passes, so a scissor left
    // enabled would silently clip whatever drew next.
    const { gl, core } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null);
    const disables: number[] = [];
    const enables: number[] = [];
    (gl as unknown as { enable: (cap: number) => void }).enable = (cap) => enables.push(cap);
    (gl as unknown as { disable: (cap: number) => void }).disable = (cap) => disables.push(cap);
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null);
    expect(enables.filter((cap) => cap === 19)).toHaveLength(1);
    expect(disables.filter((cap) => cap === 19)).toHaveLength(1);
  });

  it('skips the clear on request, so a later pass keeps the earlier one', () => {
    // Without this a second pass erases the first, which is why undetermined
    // cells could not be drawn translucently over opaque ones.
    const { core, clears } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null, { clear: false });
    expect(clears).toHaveLength(0);
  });

  it('draws exactly the requested run of the element buffer', () => {
    // Offsets are bytes and indices are UNSIGNED_INT, so a start of 9 indices is
    // 36 bytes. Getting that factor wrong draws the right count of the wrong
    // triangles, which looks like a geometry bug rather than an arithmetic one.
    const { core, draws } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null, {
      faceRange: { start: 9, count: 9 },
    });
    expect(draws).toEqual([{ count: 9, offset: 36 }]);
  });

  it('clamps a range that runs past the end rather than reading off it', () => {
    const { core, draws } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null, {
      faceRange: { start: 12, count: 999 },
    });
    expect(draws).toEqual([{ count: 6, offset: 48 }]);
  });

  it('clears an opaque frame to the background colour it was given', () => {
    const { core, clearColors } = recorder();
    new MeshRenderer(core, topology()).render(
      CAMERA,
      { ...SETTINGS, background: [0.2, 0.3, 0.4] },
      null
    );
    expect(clearColors).toEqual([[0.2, 0.3, 0.4, 1]]);
  });

  it('clears a transparent frame to transparent black, not to the colour at zero alpha', () => {
    // A straight-alpha context never reads the colour of a fully transparent
    // pixel, so `(r, g, b, 0)` and `(0, 0, 0, 0)` are the same frame — until the
    // browser composites the drawing buffer as premultiplied anyway, as WebKit
    // does, and adds `r, g, b` to the page behind the canvas. That is what put a
    // grey rectangle behind the welcome screen's figure on iOS Safari, so the
    // colour has to be gone by the time it reaches the driver, not merely
    // unreadable in principle.
    const { core, clearColors } = recorder();
    new MeshRenderer(core, topology()).render(
      CAMERA,
      { ...SETTINGS, background: [0.2, 0.3, 0.4], backgroundAlpha: 0 },
      null
    );
    expect(clearColors).toEqual([[0, 0, 0, 0]]);
  });

  it('issues no draw at all for an empty range', () => {
    // The case a fully-determined figure hits: its undetermined pass is empty,
    // and a zero-count drawElements is a GL call for nothing.
    const { core, draws } = recorder();
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null, {
      faceRange: { start: 18, count: 0 },
    });
    expect(draws).toEqual([]);
  });
});

describe('the mask copy, a second element buffer', () => {
  /** `topology()` with triangles 1 and 4 copied next to each other, then triangle 0. */
  const withMasks = (): MeshTopology => {
    const base = topology();
    const triangle = (t: number) => Array.from(base.faceIndices.subarray(3 * t, 3 * t + 3));
    return {
      ...base,
      maskIndices: Uint32Array.from([...triangle(1), ...triangle(4), ...triangle(0)]),
    };
  };

  /**
   * Each VAO the renderer creates, in order, and the indices its element
   * buffer holds, as GL keeps them: the element binding is the bound VAO's
   * (null: the default one), and an upload goes to the buffer bound there.
   */
  const vaoRecorder = (gl: WebGL2RenderingContext) => {
    const vaos: object[] = [];
    const elementsOf = new Map<object | null, object | null>();
    const data = new Map<object, number[]>();
    let boundVao: object | null = null;
    const create = gl.createVertexArray.bind(gl);
    vi.spyOn(gl, 'createVertexArray').mockImplementation(() => {
      const vao = create()!;
      vaos.push(vao);
      return vao;
    });
    const bindVao = vi.spyOn(gl, 'bindVertexArray').mockImplementation((vao) => {
      boundVao = vao;
    });
    vi.spyOn(gl, 'bindBuffer').mockImplementation((target, buffer) => {
      if (target === gl.ELEMENT_ARRAY_BUFFER) elementsOf.set(boundVao, buffer);
    });
    vi.spyOn(gl, 'bufferData').mockImplementation(((target: number, values: Uint32Array) => {
      const buffer = elementsOf.get(boundVao);
      if (target === gl.ELEMENT_ARRAY_BUFFER && buffer) data.set(buffer, Array.from(values));
    }) as never);
    const indicesOf = (vao: object) => {
      const buffer = elementsOf.get(vao);
      return buffer ? data.get(buffer) : undefined;
    };
    /** The VAOs bound so far, by their place in `vaos` (null: none). */
    const bound = () =>
      bindVao.mock.calls.map(([vao]) => (vao === null ? null : vaos.indexOf(vao)));
    return { vaos, indicesOf, bindVao, bound };
  };

  it('uploads the copy into a VAO of its own, which holds it as its element buffer', () => {
    const { core, gl } = recorder();
    const { vaos, indicesOf } = vaoRecorder(gl);
    const topology = withMasks();
    new MeshRenderer(core, topology);
    // The face VAO, the mask VAO, the edge VAO, each holding its own.
    expect(vaos).toHaveLength(3);
    expect(indicesOf(vaos[0]!)).toEqual(Array.from(topology.faceIndices));
    expect(indicesOf(vaos[1]!)).toEqual(Array.from(topology.maskIndices!));
    expect(indicesOf(vaos[2]!)).toBeUndefined();
  });

  it('draws exactly the requested run of the copy, through its VAO', () => {
    const { core, gl, draws } = recorder();
    const { bindVao, bound } = vaoRecorder(gl);
    const renderer = new MeshRenderer(core, withMasks());
    bindVao.mockClear();
    renderer.render(CAMERA, SETTINGS, null, { clear: false, maskRange: { start: 3, count: 6 } });
    // Byte offsets, four per index, as for a face range.
    expect(draws).toEqual([{ count: 6, offset: 12 }]);
    // The mask VAO, then, outside a batch, none, as after a face draw.
    expect(bound()).toEqual([1, null]);
  });

  it('clamps a run past the copy’s end, and draws nothing from a mesh with no copy', () => {
    const clamped = recorder();
    new MeshRenderer(clamped.core, withMasks()).render(CAMERA, SETTINGS, null, {
      clear: false,
      maskRange: { start: 6, count: 99 },
    });
    expect(clamped.draws).toEqual([{ count: 3, offset: 24 }]);
    const none = recorder();
    new MeshRenderer(none.core, topology()).render(CAMERA, SETTINGS, null, {
      clear: false,
      maskRange: { start: 0, count: 3 },
    });
    expect(none.draws).toEqual([]);
  });

  it('switches only the VAO between mask draws and face draws in a batch', () => {
    const { core, gl, draws } = recorder();
    const { bindVao, bound } = vaoRecorder(gl);
    const renderer = new MeshRenderer(core, withMasks());
    const program = vi.spyOn(gl, 'useProgram');
    const scalar = vi.spyOn(gl, 'uniform1f');
    bindVao.mockClear();
    renderer.withDrawBatch(() => {
      for (let i = 0; i < 3; i++) {
        renderer.render(CAMERA, SETTINGS, null, {
          clear: false,
          maskRange: { start: 0, count: 6 },
        });
        renderer.render(CAMERA, SETTINGS, null, {
          clear: false,
          faceRange: { start: 3, count: 3 },
        });
      }
    });
    expect(draws).toEqual(
      Array.from({ length: 3 }, () => [
        { count: 6, offset: 0 },
        { count: 3, offset: 12 },
      ]).flat()
    );
    // One program for both, bound once; the VAO at each switch, then let go.
    expect(program).toHaveBeenCalledTimes(1);
    expect(bound()).toEqual([1, 0, 1, 0, 1, 0, null]);
    // And the uniforms once, as for a batch of face draws alone.
    const once = scalar.mock.calls.length;
    scalar.mockClear();
    renderer.withDrawBatch(() =>
      renderer.render(CAMERA, SETTINGS, null, { clear: false, faceRange: { start: 0, count: 3 } })
    );
    expect(scalar.mock.calls.length).toBe(once);
  });

  it('frees the copy and its VAO with the mesh', () => {
    const { core, gl } = recorder();
    const { vaos } = vaoRecorder(gl);
    const created: object[] = [];
    const createBuffer = gl.createBuffer.bind(gl);
    vi.spyOn(gl, 'createBuffer').mockImplementation(() => {
      const buffer = createBuffer()!;
      created.push(buffer);
      return buffer;
    });
    const deletedBuffers = vi.spyOn(gl, 'deleteBuffer');
    const deletedVaos = vi.spyOn(gl, 'deleteVertexArray');
    new MeshRenderer(core, withMasks()).dispose();
    // Every buffer and VAO it made, each once: faces, the copy, the edges.
    const deleted = (spy: typeof deletedBuffers | typeof deletedVaos, made: object[]) =>
      made.map((object) => spy.mock.calls.filter(([o]) => o === object).length);
    expect(created).toHaveLength(3);
    expect(deleted(deletedBuffers, created)).toEqual([1, 1, 1]);
    expect(deleted(deletedVaos, vaos)).toEqual([1, 1, 1]);
  });
});

/**
 * A square fanned from its centre (vertex 4): four border edges, one mountain
 * spoke, one aux spoke ending mid-layer at the centre, and one facet spoke.
 */
function fanTopology(): MeshTopology {
  return {
    faceIndices: new Uint32Array([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]),
    edgeIndices: new Uint32Array([0, 1, 1, 2, 2, 3, 3, 0, 0, 4, 1, 4, 2, 4]),
    edgeAssignments: new Uint8Array([
      EDGE_CODE.border,
      EDGE_CODE.border,
      EDGE_CODE.border,
      EDGE_CODE.border,
      EDGE_CODE.mountain,
      EDGE_CODE.aux,
      EDGE_CODE.facet,
    ]),
    textureDim: 4,
  };
}

/** One attribute, by its place in the layout, of every ribbon vertex of edge `edge`. */
function attributeOf(
  quads: ReturnType<typeof buildEdgeQuads>,
  edge: number,
  offset: number
): number[] {
  const out: number[] = [];
  for (let v = quads.vertexStart[edge]!; v < quads.vertexStart[edge + 1]!; v += 1) {
    out.push(quads.interleaved[v * EDGE_STRIDE + offset]!);
  }
  return out;
}

/** The `shrink` attribute of every ribbon vertex of edge `edge`. */
function shrinkOf(quads: ReturnType<typeof buildEdgeQuads>, edge: number): number[] {
  return attributeOf(quads, edge, 5);
}

describe('building the edge ribbons', () => {
  it('builds a ribbon for every border, fold and aux edge, and none for a facet', () => {
    // Phase 5: the aux crease gets its ribbon at build time and the shader
    // clips it away unless the settings show it, so the vertex offsets are
    // fixed per topology whatever the style says.
    const quads = buildEdgeQuads(fanTopology());
    expect(quads.interleaved.length / EDGE_STRIDE).toBe(6 * EDGE_QUAD_VERTICES);
    // The facet edge owns no vertices: its start equals the end of the buffer.
    expect(quads.vertexStart[6]).toBe(quads.vertexStart[7]);
    expect(quads.vertexStart[6]).toBe(6 * EDGE_QUAD_VERTICES);
    // And the aux edge's ribbon carries its code.
    const auxFirst = quads.vertexStart[5]! * EDGE_STRIDE;
    expect(quads.interleaved[auxFirst + 4]).toBe(EDGE_CODE.aux);
  });

  it('carries each edge’s erode flags on every vertex of its ribbon', () => {
    const quads = buildEdgeQuads(fanTopology());
    // The border edges never retreat.
    for (let edge = 0; edge < 4; edge += 1)
      expect(shrinkOf(quads, edge)).toEqual([0, 0, 0, 0, 0, 0]);
    // The mountain spoke is a fold, drawn to both its ends.
    expect(shrinkOf(quads, 4)).toEqual([0, 0, 0, 0, 0, 0]);
    // The aux spoke: on the border at the corner, and at the centre it meets
    // the mountain, which is where its layer ends.
    expect(shrinkOf(quads, 5)).toEqual(Array(6).fill(EDGE_BOUNDARY_A | EDGE_BOUNDARY_B));
  });

  it('carries how far an aux edge’s crease goes on past it, and none for any other edge', () => {
    const topology = fanTopology();
    const auxRuns = packCreaseRuns(
      Array.from(topology.edgeAssignments, (code) =>
        code === EDGE_CODE.aux ? { before: 0.5, after: 3, onBoundary: [false, true] } : null
      )
    )!;
    const quads = buildEdgeQuads({ ...topology, auxRuns });
    const [before, after] = [6, 7];
    expect(attributeOf(quads, 5, before)).toEqual(Array(6).fill(0.5));
    expect(attributeOf(quads, 5, after)).toEqual(Array(6).fill(3));
    // The crease's ends, which the model states, in place of the edge's own.
    expect(shrinkOf(quads, 5)).toEqual(Array(6).fill(EDGE_BOUNDARY_B));
    for (const edge of [0, 4]) {
      expect(attributeOf(quads, edge, before)).toEqual(Array(6).fill(0));
      expect(attributeOf(quads, edge, after)).toEqual(Array(6).fill(0));
    }
  });

  it('carries each fold’s row among the folds on every vertex of its ribbon, and -1 elsewhere', () => {
    const quads = buildEdgeQuads(fanTopology());
    const fold = 10;
    // The mountain spoke is the only fold, row 0 of the fold table.
    expect(attributeOf(quads, 4, fold)).toEqual(Array(6).fill(0));
    for (const edge of [0, 1, 2, 3, 5])
      expect(attributeOf(quads, edge, fold)).toEqual(Array(6).fill(-1));
  });

  it('carries where an aux edge’s crease ends, its own ends where none is stated, and -1 on any other edge', () => {
    const [endA, endB] = [8, 9];
    const plain = buildEdgeQuads(fanTopology());
    // The aux spoke runs from corner 1 to the centre, 4, and is a crease of its own.
    expect(attributeOf(plain, 5, endA)).toEqual(Array(6).fill(1));
    expect(attributeOf(plain, 5, endB)).toEqual(Array(6).fill(4));
    for (const edge of [0, 4]) {
      expect(attributeOf(plain, edge, endA)).toEqual(Array(6).fill(-1));
      expect(attributeOf(plain, edge, endB)).toEqual(Array(6).fill(-1));
    }
    const topology = fanTopology();
    const auxRunEnds = new Int32Array(topology.edgeAssignments.length * 2).fill(-1);
    auxRunEnds.set([7, 9], 5 * 2);
    const stated = buildEdgeQuads({ ...topology, auxRunEnds });
    expect(attributeOf(stated, 5, endA)).toEqual(Array(6).fill(7));
    expect(attributeOf(stated, 5, endB)).toEqual(Array(6).fill(9));
  });

  it('carries how far a fold goes on past its edge, which never retreats', () => {
    const topology = fanTopology();
    const foldRuns = packCreaseRuns(
      Array.from(topology.edgeAssignments, (code) =>
        code === EDGE_CODE.mountain ? { before: 2, after: 0.25, onBoundary: [true, true] } : null
      )
    )!;
    const quads = buildEdgeQuads({ ...topology, foldRuns });
    const [before, after] = [6, 7];
    expect(attributeOf(quads, 4, before)).toEqual(Array(6).fill(2));
    expect(attributeOf(quads, 4, after)).toEqual(Array(6).fill(0.25));
    expect(shrinkOf(quads, 4)).toEqual(Array(6).fill(0));
  });
});

describe('a frame that draws a fold as one only past an angle', () => {
  it('measures the folds on the GPU only when the frame asks for an angle', () => {
    const plain = recorder();
    new MeshRenderer(plain.core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true },
      null
    );
    // Nothing is sent: a program links with every uniform at zero, which is
    // off, and every other view draws this way.
    expect(plain.floats.has('u_foldsByAngle')).toBe(false);
    expect(plain.floats.has('u_foldCos')).toBe(false);
    expect(plain.textureUploads).toBe(0);

    const byAngle = recorder();
    const mesh = new MeshRenderer(byAngle.core, fanTopology());
    mesh.render(CAMERA, { ...SETTINGS, showEdges: true, foldEdgeAngle: 60 }, null);
    expect(byAngle.floats.get('u_foldsByAngle')).toBe(1);
    // The rule's cosine, its half degree of slack included.
    expect(byAngle.floats.get('u_foldCos')).toBeCloseTo(foldEdgeCosine(60), 6);
    // The tables are uploaded once, by the first frame that wants them, and
    // the uniforms are sent again only when they change.
    byAngle.floats.clear();
    mesh.render(CAMERA, { ...SETTINGS, showEdges: true, foldEdgeAngle: 60 }, null);
    expect(byAngle.textureUploads).toBe(1);
    expect(byAngle.floats.has('u_foldsByAngle')).toBe(false);
    expect(byAngle.floats.has('u_foldCos')).toBe(false);
    // A later frame without an angle turns the test off again.
    mesh.render(CAMERA, { ...SETTINGS, showEdges: true }, null);
    expect(byAngle.floats.get('u_foldsByAngle')).toBe(0);
    // And one at another angle turns it back on, at that angle.
    mesh.render(CAMERA, { ...SETTINGS, showEdges: true, foldEdgeAngle: 80 }, null);
    expect(byAngle.floats.get('u_foldsByAngle')).toBe(1);
    expect(byAngle.floats.get('u_foldCos')).toBeCloseTo(foldEdgeCosine(80), 6);
    expect(byAngle.textureUploads).toBe(1);
  });

  it('leaves the test off for a mesh with no fold, which no angle changes', () => {
    const noFold = fanTopology();
    noFold.edgeAssignments[4] = EDGE_CODE.aux;
    const recorded = recorder();
    new MeshRenderer(recorded.core, noFold).render(
      CAMERA,
      { ...SETTINGS, showEdges: true, foldEdgeAngle: 90 },
      null
    );
    expect(recorded.floats.has('u_foldsByAngle')).toBe(false);
    expect(recorded.textureUploads).toBe(0);
  });

  // Every mesh on a canvas draws with one pair of programs, so the rule's
  // uniforms hold whatever the mesh that drew last left in them.
  it('turns the test off for a mesh drawn after one that left it on', () => {
    const shared = recorder();
    const byAngle = new MeshRenderer(shared.core, fanTopology());
    const plain = new MeshRenderer(shared.core, fanTopology());
    const atAngle = { ...SETTINGS, showEdges: true, foldEdgeAngle: 90 };
    byAngle.render(CAMERA, atAngle, null);
    expect(shared.floats.get('u_foldsByAngle')).toBe(1);
    plain.render(CAMERA, { ...SETTINGS, showEdges: true }, null);
    expect(shared.floats.get('u_foldsByAngle')).toBe(0);
    // And back on, at its angle, when the first draws again.
    shared.floats.clear();
    byAngle.render(CAMERA, atAngle, null);
    expect(shared.floats.get('u_foldsByAngle')).toBe(1);
    expect(shared.floats.get('u_foldCos')).toBeCloseTo(foldEdgeCosine(90), 6);
  });

  it('draws each mesh by its own fold table, whichever drew before it', () => {
    const shared = recorder();
    const ints = vi.spyOn(shared.gl, 'uniform1i');
    const twoFolds = fanTopology();
    twoFolds.edgeAssignments[5] = EDGE_CODE.valley;
    const one = new MeshRenderer(shared.core, fanTopology());
    const two = new MeshRenderer(shared.core, twoFolds);
    // The table's vertex rows start past its folds: one row for each.
    const vertexRow = () =>
      ints.mock.calls
        .filter(([at]) => (at as { name: string } | null)?.name === 'u_foldVertexRow')
        .at(-1)?.[1];
    const atAngle = { ...SETTINGS, showEdges: true, foldEdgeAngle: 90 };
    one.render(CAMERA, atAngle, null);
    expect(vertexRow()).toBe(1);
    two.render(CAMERA, atAngle, null);
    expect(vertexRow()).toBe(2);
    one.render(CAMERA, atAngle, null);
    expect(vertexRow()).toBe(1);
  });
});

describe('drawing the aux pass and the erode', () => {
  it('draws the aux ribbons in every edge pass; the shader clips them when hidden', () => {
    // Whether aux creases show is a uniform, not a buffer rebuild: the same
    // vertex run is drawn either way.
    const shown = recorder();
    new MeshRenderer(shown.core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true, showAux: true },
      null
    );
    const hidden = recorder();
    new MeshRenderer(hidden.core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true },
      null
    );
    expect(shown.arrayDraws).toEqual([[0, 6 * EDGE_QUAD_VERTICES]]);
    expect(hidden.arrayDraws).toEqual(shown.arrayDraws);
    expect(shown.floats.get('u_showAux')).toBe(1);
    expect(hidden.floats.get('u_showAux')).toBe(0);
  });

  it('draws every kind at its own pen’s width, by assignment code', () => {
    // Re-pinned: the border, mountain and valley ribbons used to share one
    // width and only the aux pen had its own.
    const { core, arrays } = recorder();
    new MeshRenderer(core, fanTopology()).render(
      CAMERA,
      {
        ...SETTINGS,
        showEdges: true,
        showAux: true,
        edgeWidthPx: 3,
        mountainWidthPx: 2,
        valleyWidthPx: 4,
        auxWidthPx: 1.5,
      },
      null
    );
    // Half widths, ordered border, mountain, valley, aux — EDGE_CODE's order.
    expect(arrays.get('u_halfWidthPx')).toEqual([1.5, 1, 2, 0.75]);
    expect(arrays.get('u_creaseAlpha')).toEqual([1, 1, 1, 1]);
  });

  it('takes the aux width from the edge width when none is given', () => {
    const { core, arrays } = recorder();
    new MeshRenderer(core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true, edgeWidthPx: 3, mountainWidthPx: 2, valleyWidthPx: 2 },
      null
    );
    expect(arrays.get('u_halfWidthPx')?.[EDGE_CODE.aux]).toBe(1.5);
  });

  it('shrinks every kind alike in a frame below its reference edge', () => {
    // An inline window at half its reference: each pen at half its width, so
    // a heavy edge stays heavier than the folds on it.
    const { core, arrays } = recorder();
    new MeshRenderer(core, fanTopology()).render(
      CAMERA,
      {
        ...SETTINGS,
        showEdges: true,
        showAux: true,
        edgeWidthPx: 4,
        mountainWidthPx: 2,
        valleyWidthPx: 3,
        auxWidthPx: 2,
        creaseWidthReferenceEdge: CAMERA.width * 2,
      },
      null
    );
    expect(arrays.get('u_halfWidthPx')).toEqual([1, 0.5, 0.75, 0.5]);
    expect(arrays.get('u_creaseAlpha')).toEqual([1, 1, 1, 1]);
  });

  it('fades a sub-pixel pen alone, and blends the pass for it', () => {
    // The raster floor is per kind: a hairline mountain draws at one pixel
    // and gives up the rest in alpha while the edge beside it is solid.
    const faded = recorder();
    new MeshRenderer(faded.core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true, edgeWidthPx: 3, mountainWidthPx: 0.5, valleyWidthPx: 2 },
      null
    );
    expect(faded.arrays.get('u_halfWidthPx')).toEqual([1.5, 0.5, 1, 1.5]);
    expect(faded.arrays.get('u_creaseAlpha')).toEqual([1, 0.5, 1, 1]);
    expect(faded.blends).toBe(1);

    // A faint aux pen that is hidden draws nothing, so it blends nothing.
    const hidden = recorder();
    new MeshRenderer(hidden.core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true, auxWidthPx: 0.5 },
      null
    );
    expect(hidden.arrays.get('u_creaseAlpha')).toEqual([1, 1, 1, 0.5]);
    expect(hidden.blends).toBe(0);
  });

  it('erodes by the style’s fraction of the sheet at the camera’s scale', () => {
    // The painter erodes by `erode × scene.sheet`, and the scene's sheet is the
    // world extent times the camera's scale; the frame does the same sum per
    // draw, so a zoom moves the erosion with the paper.
    const { core, floats } = recorder();
    const renderer = new MeshRenderer(core, fanTopology(), { sheet: 400 });
    renderer.render({ ...CAMERA, scale: 0.5 }, { ...SETTINGS, showEdges: true, erode: 0.01 }, null);
    expect(floats.get('u_erodePx')).toBeCloseTo(2, 12);
    renderer.render({ ...CAMERA, scale: 2 }, { ...SETTINGS, showEdges: true, erode: 0.01 }, null);
    expect(floats.get('u_erodePx')).toBeCloseTo(8, 12);
  });

  it('erodes nothing without a sheet, without an erode, or by default', () => {
    expect(erodePx({ erode: 0.01 }, 0, { scale: 2 })).toBe(0);
    expect(erodePx({ erode: 0 }, 400, { scale: 2 })).toBe(0);
    expect(erodePx({}, 400, { scale: 2 })).toBe(0);
    const { core, floats } = recorder();
    new MeshRenderer(core, fanTopology()).render(
      CAMERA,
      { ...SETTINGS, showEdges: true, erode: 0.01 },
      null
    );
    expect(floats.get('u_erodePx')).toBe(0);
  });

  it('holds the shortest aux crease drawn to its share of the sheet at every zoom', () => {
    const { core, floats } = recorder();
    const renderer = new MeshRenderer(core, fanTopology(), { sheet: 400 });
    const settings = { ...SETTINGS, showEdges: true };
    renderer.render({ ...CAMERA, scale: 0.5 }, settings, null);
    expect(floats.get('u_minAuxPx')).toBeCloseTo(shortestAuxCrease(200), 12);
    renderer.render({ ...CAMERA, scale: 2 }, settings, null);
    expect(floats.get('u_minAuxPx')).toBeCloseTo(shortestAuxCrease(800), 12);
  });

  it('draws every aux crease in a frame that does not know its sheet', () => {
    expect(minAuxPx(0, { scale: 2 })).toBe(0);
    const { core, floats } = recorder();
    new MeshRenderer(core, fanTopology()).render(CAMERA, { ...SETTINGS, showEdges: true }, null);
    expect(floats.get('u_minAuxPx')).toBe(0);
  });
});

describe('highlighted triangles', () => {
  it('redraws them tinted when the frame asks for the highlight', () => {
    const { core, draws, floats } = recorder();
    const renderer = new MeshRenderer(core, topology());
    renderer.setHighlightTriangles([1, 3]);
    renderer.render(CAMERA, { ...SETTINGS, highlightMix: 0.3 }, null, { highlight: true });

    // The whole mesh, then two triangles from a buffer of their own.
    expect(draws).toEqual([
      { count: 18, offset: 0 },
      { count: 6, offset: 0 },
    ]);
    expect(floats.get('u_tintMix')).toBe(0.3);
  });

  it('never draws them in a frame that does not ask — an export, say', () => {
    const { core, draws, floats } = recorder();
    const renderer = new MeshRenderer(core, topology());
    renderer.setHighlightTriangles([1, 3]);
    renderer.render(CAMERA, SETTINGS, null);

    expect(draws).toEqual([{ count: 18, offset: 0 }]);
    expect(floats.get('u_tintMix')).toBe(0);
  });

  it('draws nothing extra once the highlight is cleared', () => {
    const { core, draws } = recorder();
    const renderer = new MeshRenderer(core, topology());
    renderer.setHighlightTriangles([1, 3]);
    renderer.setHighlightTriangles(null);
    renderer.render(CAMERA, SETTINGS, null, { highlight: true });

    expect(draws).toEqual([{ count: 18, offset: 0 }]);
  });

  it('ignores triangles the mesh does not have', () => {
    const { core, draws } = recorder();
    const renderer = new MeshRenderer(core, topology());
    renderer.setHighlightTriangles([2, 6, -1, 1.5]);
    renderer.render(CAMERA, SETTINGS, null, { highlight: true });

    expect(draws[1]).toEqual({ count: 3, offset: 0 });
  });

  it('skips the highlight with the faces hidden, as it skips the faces', () => {
    const { core, draws } = recorder();
    const renderer = new MeshRenderer(core, topology());
    renderer.setHighlightTriangles([1]);
    renderer.render(CAMERA, { ...SETTINGS, showFaces: false }, null, { highlight: true });

    expect(draws).toEqual([]);
  });
});

describe('the principal point', () => {
  const principalUploads = (gl: WebGL2RenderingContext) => {
    const vec2 = vi.spyOn(gl, 'uniform2f');
    return () =>
      vec2.mock.calls
        .filter(([location]) => (location as { name: string } | null)?.name === 'u_principal')
        .map(([, x, y]) => [x, y]);
  };

  it('uploads the camera’s offset to every program it draws with', () => {
    const { core, gl } = recorder();
    const uploads = principalUploads(gl);
    new MeshRenderer(core, topology()).render(
      { ...CAMERA, principal: [12, -30] },
      { ...SETTINGS, showEdges: true },
      null
    );
    // Faces and creases both, so the ink stays on its paper.
    expect(uploads()).toEqual([
      [12, -30],
      [12, -30],
    ]);
  });

  it('puts the zero back for a centred camera after a shifted one', () => {
    const { core, gl } = recorder();
    const uploads = principalUploads(gl);
    const renderer = new MeshRenderer(core, topology());
    renderer.render({ ...CAMERA, principal: [5, 6] }, SETTINGS, null);
    renderer.render(CAMERA, SETTINGS, null);
    expect(uploads()).toEqual([
      [5, 6],
      [0, 0],
    ]);
  });
});

describe('tinted draws', () => {
  const tintCalls = (gl: WebGL2RenderingContext) => {
    const scalar = vi.spyOn(gl, 'uniform1f');
    const vec3 = vi.spyOn(gl, 'uniform3f');
    const named = (name: string) => (call: unknown[]) =>
      (call[0] as { name: string } | null)?.name === name;
    return {
      mixes: () => scalar.mock.calls.filter(named('u_tintMix')).map((call) => call[1]),
      colors: () => vec3.mock.calls.filter(named('u_tintColor')).map((call) => call.slice(1)),
      clear: () => {
        scalar.mockClear();
        vec3.mockClear();
      },
    };
  };
  const RED = [0.9, 0.2, 0.1, 0.32] as const;
  const BLUE = [0.1, 0.3, 0.9, 0.3] as const;

  it('mixes a draw’s faces toward its tint', () => {
    const { core, gl, floats } = recorder();
    const calls = tintCalls(gl);
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null, { tint: RED });
    expect(floats.get('u_tintMix')).toBe(0.32);
    expect(calls.colors()).toEqual([[0.9, 0.2, 0.1]]);
  });

  it('uploads nothing for a run of untinted draws beyond what it always did', () => {
    // No cost when unused: the same scalar uploads as before tints existed,
    // and no colour at all.
    const { core, gl } = recorder();
    const renderer = new MeshRenderer(core, topology());
    const calls = tintCalls(gl);
    renderer.withDrawBatch(() => {
      for (let i = 0; i < 5; i++)
        renderer.render(CAMERA, SETTINGS, null, {
          clear: false,
          faceRange: { start: 0, count: 3 },
        });
    });
    // The pipeline's one reset when its uniforms are first bound, and no other.
    expect(calls.mixes()).toEqual([0]);
    expect(calls.colors()).toEqual([]);
  });

  it('uploads a tint only when it changes, and clears it for the next untinted draw', () => {
    const { core, gl } = recorder();
    const renderer = new MeshRenderer(core, topology());
    const calls = tintCalls(gl);
    renderer.withDrawBatch(() => {
      for (const tint of [RED, [...RED] as const, undefined, undefined, BLUE, BLUE, RED]) {
        renderer.render(CAMERA, SETTINGS, null, {
          clear: false,
          faceRange: { start: 0, count: 3 },
          tint,
        });
      }
    });
    // The bind's reset, then red once (an equal copy is not new), the clear
    // once, blue once, red again.
    expect(calls.mixes()).toEqual([0, 0.32, 0, 0.3, 0.32]);
    expect(calls.colors()).toEqual([
      [0.9, 0.2, 0.1],
      [0.1, 0.3, 0.9],
      [0.9, 0.2, 0.1],
    ]);
  });

  it('treats a zero mix as no tint', () => {
    const { core, gl } = recorder();
    const calls = tintCalls(gl);
    new MeshRenderer(core, topology()).render(CAMERA, SETTINGS, null, { tint: [1, 0, 0, 0] });
    expect(calls.mixes()).toEqual([0]);
    expect(calls.colors()).toEqual([]);
  });

  it('uploads a tint again after a highlight pass took the uniforms', () => {
    const { core, gl } = recorder();
    const renderer = new MeshRenderer(core, topology());
    renderer.setHighlightTriangles([1]);
    const calls = tintCalls(gl);
    const settings = { ...SETTINGS, highlightMix: 0.45 };
    renderer.withDrawBatch(() => {
      renderer.render(CAMERA, settings, null, { tint: RED, highlight: true });
      calls.clear();
      renderer.render(CAMERA, settings, null, { clear: false, tint: RED });
    });
    // The highlight dropped the cached bind, so the reset comes back with it.
    expect(calls.mixes()).toEqual([0, 0.32]);
  });

  it('tints a clipped draw on its plane’s positive side, tested where the paper lies at rest', () => {
    // WebGL2 does not run here, so the rule is pinned as the shaders state it: the vertex
    // stage hands on the point at rest (before the spread's displacement), and the fragment
    // stage takes the clip's tint where dot(n, rest) + w > 0. The app's main-thread picture
    // cuts its faces by the same test (`spatialFaceClipSide`, paper3d/spatialFaceFills.ts).
    expect(FACE_VERT).toContain('v_rest = texelFetch(u_originalPosition, texel, 0).xyz;');
    expect(FACE_FRAG).toContain(
      'if (u_clipOn > 0.5 && dot(u_clipPlane.xyz, v_rest) + u_clipPlane.w > 0.0) tint = u_clipTint;'
    );
    expect(FACE_FRAG).toContain('fragColor = vec4(mix(color, tint.rgb, tint.a), u_alpha);');
    // The draw's plane and tint reach those uniforms, and the next draw with no clip turns it off.
    const { core, floats, arrays } = recorder();
    const renderer = new MeshRenderer(core, topology());
    const tintClip = { plane: [0, 0, 1, -0.25], tint: [0.1, 0.3, 0.9, 0.3] } as const;
    renderer.withDrawBatch(() => {
      renderer.render(CAMERA, SETTINGS, null, {
        clear: false,
        faceRange: { start: 0, count: 3 },
        tintClip,
      });
      expect(floats.get('u_clipOn')).toBe(1);
      expect(arrays.get('u_clipPlane')).toEqual([0, 0, 1, -0.25]);
      expect(arrays.get('u_clipTint')).toEqual([0.1, 0.3, 0.9, 0.3]);
      renderer.render(CAMERA, SETTINGS, null, { clear: false, faceRange: { start: 3, count: 3 } });
      expect(floats.get('u_clipOn')).toBe(0);
    });
  });
});

describe('scoped range draw batches', () => {
  it('uploads shared uniforms once per pipeline while preserving every range draw', () => {
    const { core, gl, draws, arrayDraws } = recorder();
    const renderer = new MeshRenderer(core, topology());
    const scalar = vi.spyOn(gl, 'uniform1f');
    const program = vi.spyOn(gl, 'useProgram');
    const settings = { ...SETTINGS, showEdges: true };
    renderer.render(CAMERA, settings, null);
    const singleUniforms = scalar.mock.calls.length;
    scalar.mockClear();
    program.mockClear();
    draws.length = 0;
    arrayDraws.length = 0;
    renderer.withDrawBatch(() => {
      for (let i = 0; i < 10; i++)
        renderer.render(CAMERA, settings, null, {
          clear: false,
          faceRange: { start: 0, count: 3 },
        });
    });
    expect(scalar).toHaveBeenCalledTimes(singleUniforms);
    expect(draws).toEqual(Array.from({ length: 10 }, () => ({ count: 3, offset: 0 })));
    expect(arrayDraws).toHaveLength(10);
    // Switching back to a program does not invalidate its uniforms.
    expect(program).toHaveBeenCalledTimes(20);
    scalar.mockClear();
    renderer.render(CAMERA, settings, null);
    expect(scalar).toHaveBeenCalledTimes(singleUniforms);
  });

  it('refreshes camera/style changes and restores an uncached pipeline after a failed batch', () => {
    const { core, gl, floats } = recorder();
    const renderer = new MeshRenderer(core, topology());
    const scalar = vi.spyOn(gl, 'uniform1f');
    const bind = vi.spyOn(gl, 'bindVertexArray');
    const colorMask = vi.spyOn(gl, 'colorMask');
    renderer.withDrawBatch(() => {
      renderer.render(CAMERA, SETTINGS, null);
      scalar.mockClear();
      renderer.render(CAMERA, SETTINGS, null, { clear: false });
      expect(scalar).not.toHaveBeenCalled();
      renderer.render({ ...CAMERA, scale: 4 }, SETTINGS, null, { clear: false });
      expect(scalar.mock.calls.length).toBeGreaterThan(0);
      renderer.render(CAMERA, { ...SETTINGS, displacementScale: 2 }, null, { clear: false });
      expect(floats.get('u_displacementScale')).toBe(2);
    });
    expect(() =>
      renderer.withDrawBatch(() => {
        renderer.render(CAMERA, SETTINGS, null);
        gl.colorMask(false, false, false, false);
        throw new Error('interrupted');
      })
    ).toThrow('interrupted');
    expect(bind).toHaveBeenLastCalledWith(null);
    expect(colorMask).toHaveBeenLastCalledWith(true, true, true, true);
    scalar.mockClear();
    renderer.render(CAMERA, SETTINGS, null);
    expect(scalar.mock.calls.length).toBeGreaterThan(0);
  });
});
