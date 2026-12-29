/**
 * WebGL2 as a state machine, for tests: the fixed-function state, bindings,
 * buffers, uniforms and textures `MeshRenderer` and its callers set, and every
 * draw and clear with the state it ran on. Enough of the rest for a `GlCore`
 * to be created over it and to make its programs and textures (a framebuffer
 * is an id and what is attached to it, always complete), so a test can hold the
 * solver's calls to a draw batch's rules.
 *
 * WebGL2 does not exist in Node, and a recorder of calls cannot say whether two
 * call streams are the same frame. This can: it keeps the context's state the
 * way GL does (uniforms on the program current when they are set, the element
 * buffer on the bound VAO, a texture on the active unit), so two streams whose
 * draws and clears each read the same state are the same frame, whatever calls
 * each made in between. `describeGlEvent` is what one draw or clear reads, as
 * one string, for comparing streams; `onDraw` and `onClear` hand each event to
 * a rasteriser (`testingGlRaster.ts`) that draws it.
 *
 * Every enum is WebGL2's own value. A call this does not model throws, as does
 * one GL would refuse (a uniform for a program that is not current, a draw with
 * no program, a deleted program made current) and a capability other than the
 * five the renderers use, so a stream that leans on state this cannot see fails
 * loudly rather than drawing something. Test support only; nothing draws with
 * it.
 */

export interface GlShader {
  readonly id: number;
  readonly type: number;
  source: string;
}

export interface GlProgram {
  readonly id: number;
  readonly shaders: GlShader[];
  /** Each uniform's last value, by name: the values a draw with this program reads. */
  readonly uniforms: Map<string, readonly unknown[]>;
  /** Attribute locations handed out, by name. */
  readonly attributes: Map<string, number>;
}

export interface GlBuffer {
  readonly id: number;
  /** A copy of the last upload, as GL keeps it. */
  data: readonly number[] | null;
  /** The array that upload came from, so a test can tell which buffer a draw read. */
  source: ArrayLike<number> | null;
}

export interface GlAttribute {
  readonly buffer: GlBuffer | null;
  readonly size: number;
  readonly stride: number;
  readonly offset: number;
}

export interface GlVertexArray {
  readonly id: number;
  /** The ELEMENT_ARRAY_BUFFER binding, which is the VAO's in WebGL2. */
  elements: GlBuffer | null;
  readonly attributes: Map<number, GlAttribute>;
  readonly enabled: Set<number>;
}

export interface GlTexture {
  readonly id: number;
}

export interface GlRenderbuffer {
  readonly id: number;
  /** The format it was given storage in, null before that. */
  format: number | null;
}

export interface GlFramebuffer {
  readonly id: number;
  /** The texture and the renderbuffer on each attachment point that has one. */
  readonly textures: Map<number, GlTexture | null>;
  readonly renderbuffers: Map<number, GlRenderbuffer | null>;
}

export interface GlLocation {
  readonly program: GlProgram;
  readonly name: string;
}

/** The fixed-function state draws and clears read. */
export interface GlFixedState {
  framebuffer: unknown;
  viewport: [number, number, number, number];
  scissor: [number, number, number, number];
  colorMask: [boolean, boolean, boolean, boolean];
  depthMask: boolean;
  depthFunc: number;
  depthTest: boolean;
  stencilTest: boolean;
  scissorTest: boolean;
  blend: boolean;
  cullFace: boolean;
  /** The side `cullFace` leaves out, FRONT or BACK. Front turns counterclockwise on screen. */
  cullFaceMode: number;
  /** The stencil write mask (`stencilMask`). */
  stencilWriteMask: number;
  /** `stencilFunc`: function, reference, mask. */
  stencilFunc: [number, number, number];
  /** `stencilOp`: stencil fail, depth fail, depth pass. */
  stencilOp: [number, number, number];
  clearStencil: number;
  clearColor: [number, number, number, number];
  clearDepth: number;
  /** `blendFuncSeparate`: source and destination colour, source and destination alpha. */
  blendFunc: [number, number, number, number];
}

/** Every piece of state the machine holds: the fixed-function state and the bindings. */
export interface GlState extends GlFixedState {
  program: number | null;
  vertexArray: number | null;
  activeTexture: number;
  /** The texture bound on each unit, by id (null: none). */
  textures: (number | null)[];
}

export interface GlDraw {
  readonly call: 'drawElements' | 'drawArrays';
  readonly mode: number;
  /** drawElements: the first index read (the byte offset over four); drawArrays: the first vertex. */
  readonly first: number;
  readonly count: number;
  readonly program: GlProgram;
  /** The program's uniforms when it drew. */
  readonly uniforms: ReadonlyMap<string, readonly unknown[]>;
  readonly vertexArray: GlVertexArray;
  /** The VAO's element buffer when it drew, and that buffer's contents then. */
  readonly elements: { readonly buffer: GlBuffer; readonly data: readonly number[] | null } | null;
  /** The VAO's attributes when it drew, each with its buffer's contents then. */
  readonly attributes: ReadonlyMap<
    number,
    GlAttribute & { readonly data: readonly number[] | null }
  >;
  readonly state: Readonly<GlFixedState>;
  readonly textures: readonly (GlTexture | null)[];
}

export interface GlClear {
  readonly mask: number;
  readonly state: Readonly<GlFixedState>;
}

export type GlEvent =
  | { readonly kind: 'draw'; readonly draw: GlDraw }
  | { readonly kind: 'clear'; readonly clear: GlClear };

export interface GlStateMachineOptions {
  width?: number;
  height?: number;
  onDraw?: (draw: GlDraw) => void;
  onClear?: (clear: GlClear) => void;
}

export interface GlStateMachine {
  readonly gl: WebGL2RenderingContext;
  /** Calls made, by name. */
  readonly calls: Map<string, number>;
  /** Draws and clears, in order. */
  readonly events: GlEvent[];
  /** The whole state now. */
  state(): GlState;
}

/** WebGL2's enums, by name: the ones the renderers and these tests use. */
export const GL_ENUMS = {
  DEPTH_BUFFER_BIT: 0x0100,
  STENCIL_BUFFER_BIT: 0x0400,
  COLOR_BUFFER_BIT: 0x4000,
  POINTS: 0x0000,
  LINES: 0x0001,
  TRIANGLES: 0x0004,
  ZERO: 0,
  ONE: 1,
  SRC_COLOR: 0x0300,
  ONE_MINUS_SRC_COLOR: 0x0301,
  SRC_ALPHA: 0x0302,
  ONE_MINUS_SRC_ALPHA: 0x0303,
  DST_ALPHA: 0x0304,
  ONE_MINUS_DST_ALPHA: 0x0305,
  NEVER: 0x0200,
  LESS: 0x0201,
  EQUAL: 0x0202,
  LEQUAL: 0x0203,
  GREATER: 0x0204,
  NOTEQUAL: 0x0205,
  GEQUAL: 0x0206,
  ALWAYS: 0x0207,
  KEEP: 0x1e00,
  REPLACE: 0x1e01,
  INCR: 0x1e02,
  DECR: 0x1e03,
  INVERT: 0x150a,
  INCR_WRAP: 0x8507,
  DECR_WRAP: 0x8508,
  DEPTH_TEST: 0x0b71,
  STENCIL_TEST: 0x0b90,
  BLEND: 0x0be2,
  SCISSOR_TEST: 0x0c11,
  CULL_FACE: 0x0b44,
  FRONT: 0x0404,
  BACK: 0x0405,
  FRAMEBUFFER: 0x8d40,
  FRAMEBUFFER_BINDING: 0x8ca6,
  FRAMEBUFFER_COMPLETE: 0x8cd5,
  COLOR_ATTACHMENT0: 0x8ce0,
  DEPTH_STENCIL_ATTACHMENT: 0x821a,
  RENDERBUFFER: 0x8d41,
  DEPTH24_STENCIL8: 0x88f0,
  ARRAY_BUFFER: 0x8892,
  ELEMENT_ARRAY_BUFFER: 0x8893,
  STATIC_DRAW: 0x88e4,
  DYNAMIC_DRAW: 0x88e8,
  BYTE: 0x1400,
  UNSIGNED_BYTE: 0x1401,
  SHORT: 0x1402,
  UNSIGNED_SHORT: 0x1403,
  INT: 0x1404,
  UNSIGNED_INT: 0x1405,
  FLOAT: 0x1406,
  VERTEX_SHADER: 0x8b31,
  FRAGMENT_SHADER: 0x8b30,
  COMPILE_STATUS: 0x8b81,
  LINK_STATUS: 0x8b82,
  TEXTURE_2D: 0x0de1,
  TEXTURE_MAG_FILTER: 0x2800,
  TEXTURE_MIN_FILTER: 0x2801,
  TEXTURE_WRAP_S: 0x2802,
  TEXTURE_WRAP_T: 0x2803,
  NEAREST: 0x2600,
  CLAMP_TO_EDGE: 0x812f,
  RED: 0x1903,
  RGBA: 0x1908,
  RGBA8: 0x8058,
  R32F: 0x822e,
  RGBA32F: 0x8814,
  UNPACK_ALIGNMENT: 0x0cf5,
  MAX_TEXTURE_SIZE: 0x0d33,
  STENCIL_BITS: 0x0d57,
  DEPTH_BITS: 0x0d56,
  TEXTURE0: 0x84c0,
  TEXTURE1: 0x84c1,
  TEXTURE2: 0x84c2,
  TEXTURE3: 0x84c3,
  TEXTURE4: 0x84c4,
  TEXTURE5: 0x84c5,
  TEXTURE6: 0x84c6,
  TEXTURE7: 0x84c7,
} as const;

/** As many as a WebGL2 context has at least: the fold tables are on the ninth. */
const TEXTURE_UNITS = 16;
/** The capabilities the renderers use, off as GL starts them. Any other throws. */
const CAPABILITIES = new Map<number, boolean>([
  [GL_ENUMS.DEPTH_TEST, false],
  [GL_ENUMS.STENCIL_TEST, false],
  [GL_ENUMS.BLEND, false],
  [GL_ENUMS.SCISSOR_TEST, false],
  [GL_ENUMS.CULL_FACE, false],
]);
const COMPARE_FUNCS = new Set<number>([
  0x0200, 0x0201, 0x0202, 0x0203, 0x0204, 0x0205, 0x0206, 0x0207,
]);
const STENCIL_OPS = new Set<number>([0, 0x1e00, 0x1e01, 0x1e02, 0x1e03, 0x150a, 0x8507, 0x8508]);
const BLEND_FACTORS = new Set<number>([0, 1, 0x0300, 0x0301, 0x0302, 0x0303, 0x0304, 0x0305]);

/** A fresh context's state, as GL defines it, for a drawing buffer `width` × `height`. */
function initialState(width: number, height: number): GlFixedState {
  return {
    framebuffer: null,
    viewport: [0, 0, width, height],
    scissor: [0, 0, width, height],
    colorMask: [true, true, true, true],
    depthMask: true,
    depthFunc: GL_ENUMS.LESS,
    depthTest: false,
    stencilTest: false,
    scissorTest: false,
    blend: false,
    cullFace: false,
    cullFaceMode: GL_ENUMS.BACK,
    stencilWriteMask: 0xffffffff,
    stencilFunc: [GL_ENUMS.ALWAYS, 0, 0xffffffff],
    stencilOp: [GL_ENUMS.KEEP, GL_ENUMS.KEEP, GL_ENUMS.KEEP],
    clearStencil: 0,
    clearColor: [0, 0, 0, 0],
    clearDepth: 1,
    blendFunc: [GL_ENUMS.ONE, GL_ENUMS.ZERO, GL_ENUMS.ONE, GL_ENUMS.ZERO],
  };
}

function copyFixed(state: GlFixedState): GlFixedState {
  return {
    ...state,
    viewport: [...state.viewport],
    scissor: [...state.scissor],
    colorMask: [...state.colorMask],
    stencilFunc: [...state.stencilFunc],
    stencilOp: [...state.stencilOp],
    clearColor: [...state.clearColor],
    blendFunc: [...state.blendFunc],
  };
}

function fail(message: string): never {
  throw new Error(`GL state machine: ${message}`);
}

function enumIn(set: Set<number>, value: unknown, what: string): number {
  if (typeof value !== 'number' || !set.has(value))
    fail(`${what} ${String(value)} is not one GL takes`);
  return value;
}

/** A WebGL2 context as a state machine. See the module comment. */
export function createGlStateMachine(options: GlStateMachineOptions = {}): GlStateMachine {
  const width = options.width ?? 512;
  const height = options.height ?? 512;
  const calls = new Map<string, number>();
  const events: GlEvent[] = [];
  const fixed = initialState(width, height);
  const capabilities = new Map(CAPABILITIES);
  let nextId = 1;
  const defaultVertexArray: GlVertexArray = {
    id: 0,
    elements: null,
    attributes: new Map(),
    enabled: new Set(),
  };
  let vertexArray: GlVertexArray | null = null;
  let program: GlProgram | null = null;
  const deletedPrograms = new Set<GlProgram>();
  let arrayBuffer: GlBuffer | null = null;
  let renderbuffer: GlRenderbuffer | null = null;
  let activeUnit = 0;
  const textures: (GlTexture | null)[] = Array.from({ length: TEXTURE_UNITS }, () => null);
  const boundVertexArray = () => vertexArray ?? defaultVertexArray;
  /** The framebuffer a call attaches something to. */
  const attached = (call: string) =>
    (fixed.framebuffer as GlFramebuffer | null) ?? fail(`${call} with no framebuffer bound`);
  const setCapability = (cap: unknown, on: boolean) => {
    if (typeof cap !== 'number' || !capabilities.has(cap))
      fail(`capability ${String(cap)} is not modelled`);
    capabilities.set(cap, on);
    fixed.depthTest = capabilities.get(GL_ENUMS.DEPTH_TEST)!;
    fixed.stencilTest = capabilities.get(GL_ENUMS.STENCIL_TEST)!;
    fixed.scissorTest = capabilities.get(GL_ENUMS.SCISSOR_TEST)!;
    fixed.blend = capabilities.get(GL_ENUMS.BLEND)!;
    fixed.cullFace = capabilities.get(GL_ENUMS.CULL_FACE)!;
  };
  const uniform = (location: GlLocation | null, values: readonly unknown[]) => {
    if (location === null) return;
    if (!program) fail('a uniform set with no program current');
    if (location.program !== program)
      fail(`uniform ${location.name} set for a program that is not current`);
    program.uniforms.set(location.name, values);
  };
  const locations = new Map<GlProgram, Map<string, GlLocation>>();
  const draw = (call: GlDraw['call'], mode: number, first: number, count: number) => {
    if (!program) fail(`${call} with no program current`);
    const bound = boundVertexArray();
    const event: GlDraw = {
      call,
      mode,
      first,
      count,
      program,
      uniforms: new Map(program.uniforms),
      vertexArray: bound,
      elements: bound.elements ? { buffer: bound.elements, data: bound.elements.data } : null,
      attributes: new Map(
        [...bound.attributes].map(([index, attribute]) => [
          index,
          { ...attribute, data: attribute.buffer?.data ?? null },
        ])
      ),
      state: copyFixed(fixed),
      textures: [...textures],
    };
    events.push({ kind: 'draw', draw: event });
    options.onDraw?.(event);
  };

  const methods = {
    // Objects.
    createShader: (type: number) => ({ id: nextId++, type, source: '' }) satisfies GlShader,
    shaderSource: (shader: GlShader, source: string) => {
      shader.source = source;
    },
    compileShader: () => undefined,
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader: () => undefined,
    createProgram: () =>
      ({
        id: nextId++,
        shaders: [],
        uniforms: new Map(),
        attributes: new Map(),
      }) satisfies GlProgram,
    attachShader: (target: GlProgram, shader: GlShader) => {
      target.shaders.push(shader);
    },
    bindAttribLocation: (target: GlProgram, index: number, name: string) => {
      target.attributes.set(name, index);
    },
    linkProgram: () => undefined,
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    deleteProgram: (value: GlProgram | null) => {
      if (value) deletedPrograms.add(value);
    },
    useProgram: (value: GlProgram | null) => {
      if (value && deletedPrograms.has(value)) fail(`program ${value.id} was deleted`);
      program = value;
    },
    getUniformLocation: (target: GlProgram, name: string) => {
      let byName = locations.get(target);
      if (!byName) locations.set(target, (byName = new Map()));
      let location = byName.get(name);
      if (!location) byName.set(name, (location = { program: target, name }));
      return location;
    },
    getAttribLocation: (target: GlProgram, name: string) => {
      let location = target.attributes.get(name);
      if (location === undefined) target.attributes.set(name, (location = target.attributes.size));
      return location;
    },
    uniform1i: (location: GlLocation | null, x: number) => uniform(location, [x]),
    uniform1f: (location: GlLocation | null, x: number) => uniform(location, [x]),
    uniform2f: (location: GlLocation | null, x: number, y: number) => uniform(location, [x, y]),
    uniform3f: (location: GlLocation | null, x: number, y: number, z: number) =>
      uniform(location, [x, y, z]),
    uniform4f: (location: GlLocation | null, x: number, y: number, z: number, w: number) =>
      uniform(location, [x, y, z, w]),
    uniform1fv: (location: GlLocation | null, values: ArrayLike<number>) =>
      uniform(location, Array.from(values)),
    uniform1iv: (location: GlLocation | null, values: ArrayLike<number>) =>
      uniform(location, Array.from(values)),
    uniformMatrix3fv: (
      location: GlLocation | null,
      transpose: boolean,
      values: ArrayLike<number>
    ) => uniform(location, [transpose, ...Array.from(values)]),
    createBuffer: () => ({ id: nextId++, data: null, source: null }) satisfies GlBuffer,
    deleteBuffer: () => undefined,
    bindBuffer: (target: number, buffer: GlBuffer | null) => {
      if (target === GL_ENUMS.ELEMENT_ARRAY_BUFFER) boundVertexArray().elements = buffer;
      else if (target === GL_ENUMS.ARRAY_BUFFER) arrayBuffer = buffer;
      else fail(`buffer target ${target}`);
    },
    bufferData: (target: number, data: ArrayLike<number>) => {
      const buffer =
        target === GL_ENUMS.ELEMENT_ARRAY_BUFFER ? boundVertexArray().elements : arrayBuffer;
      if (!buffer) fail('bufferData with no buffer bound');
      buffer.data = Array.from(data);
      buffer.source = data;
    },
    createVertexArray: () =>
      ({
        id: nextId++,
        elements: null,
        attributes: new Map(),
        enabled: new Set(),
      }) satisfies GlVertexArray,
    deleteVertexArray: () => undefined,
    bindVertexArray: (value: GlVertexArray | null) => {
      vertexArray = value;
    },
    enableVertexAttribArray: (index: number) => {
      boundVertexArray().enabled.add(index);
    },
    vertexAttribPointer: (
      index: number,
      size: number,
      _type: number,
      _normalized: boolean,
      stride: number,
      offset: number
    ) => {
      boundVertexArray().attributes.set(index, { buffer: arrayBuffer, size, stride, offset });
    },
    createTexture: () => ({ id: nextId++ }) satisfies GlTexture,
    deleteTexture: () => undefined,
    activeTexture: (unit: number) => {
      const index = unit - GL_ENUMS.TEXTURE0;
      if (!Number.isInteger(index) || index < 0 || index >= TEXTURE_UNITS)
        fail(`texture unit ${unit}`);
      activeUnit = index;
    },
    bindTexture: (target: number, texture: GlTexture | null) => {
      if (target !== GL_ENUMS.TEXTURE_2D) fail(`texture target ${target}`);
      textures[activeUnit] = texture;
    },
    texParameteri: () => undefined,
    texImage2D: () => undefined,
    pixelStorei: () => undefined,
    createFramebuffer: () =>
      ({ id: nextId++, textures: new Map(), renderbuffers: new Map() }) satisfies GlFramebuffer,
    deleteFramebuffer: () => undefined,
    framebufferTexture2D: (
      _target: number,
      attachment: number,
      _textureTarget: number,
      value: GlTexture | null
    ) => attached('framebufferTexture2D').textures.set(attachment, value),
    createRenderbuffer: () => ({ id: nextId++, format: null }) satisfies GlRenderbuffer,
    deleteRenderbuffer: () => undefined,
    bindRenderbuffer: (_target: number, value: GlRenderbuffer | null) => {
      renderbuffer = value;
    },
    renderbufferStorage: (_target: number, format: number) => {
      if (!renderbuffer) fail('renderbufferStorage with no renderbuffer bound');
      renderbuffer.format = format;
    },
    framebufferRenderbuffer: (
      _target: number,
      attachment: number,
      _renderbufferTarget: number,
      value: GlRenderbuffer | null
    ) => {
      attached('framebufferRenderbuffer').renderbuffers.set(attachment, value);
    },
    checkFramebufferStatus: () => GL_ENUMS.FRAMEBUFFER_COMPLETE,
    getParameter: (name: number) => {
      if (name === GL_ENUMS.MAX_TEXTURE_SIZE) return 4096;
      if (name === GL_ENUMS.STENCIL_BITS) return 8;
      if (name === GL_ENUMS.DEPTH_BITS) return 24;
      if (name === GL_ENUMS.FRAMEBUFFER_BINDING) return fixed.framebuffer;
      return fail(`getParameter(${name})`);
    },
    // The float render targets GlCore requires; no other extension.
    getExtension: (name: string) => (name === 'EXT_color_buffer_float' ? {} : null),
    getError: () => 0,
    isContextLost: () => false,

    // Fixed-function state.
    bindFramebuffer: (target: number, framebuffer: unknown) => {
      if (target !== GL_ENUMS.FRAMEBUFFER) fail(`framebuffer target ${target}`);
      fixed.framebuffer = framebuffer;
    },
    viewport: (x: number, y: number, w: number, h: number) => {
      fixed.viewport = [x, y, w, h];
    },
    scissor: (x: number, y: number, w: number, h: number) => {
      fixed.scissor = [x, y, w, h];
    },
    colorMask: (r: boolean, g: boolean, b: boolean, a: boolean) => {
      fixed.colorMask = [r, g, b, a];
    },
    depthMask: (flag: boolean) => {
      fixed.depthMask = flag;
    },
    depthFunc: (func: number) => {
      fixed.depthFunc = enumIn(COMPARE_FUNCS, func, 'depth function');
    },
    enable: (cap: number) => setCapability(cap, true),
    disable: (cap: number) => setCapability(cap, false),
    cullFace: (mode: number) => {
      if (mode !== GL_ENUMS.FRONT && mode !== GL_ENUMS.BACK) fail(`cullFace(${mode})`);
      fixed.cullFaceMode = mode;
    },
    stencilMask: (mask: number) => {
      fixed.stencilWriteMask = mask >>> 0;
    },
    stencilFunc: (func: number, ref: number, mask: number) => {
      fixed.stencilFunc = [enumIn(COMPARE_FUNCS, func, 'stencil function'), ref, mask >>> 0];
    },
    stencilOp: (sfail: number, dpfail: number, dppass: number) => {
      fixed.stencilOp = [
        enumIn(STENCIL_OPS, sfail, 'stencil operation'),
        enumIn(STENCIL_OPS, dpfail, 'stencil operation'),
        enumIn(STENCIL_OPS, dppass, 'stencil operation'),
      ];
    },
    clearStencil: (s: number) => {
      fixed.clearStencil = s;
    },
    clearColor: (r: number, g: number, b: number, a: number) => {
      fixed.clearColor = [r, g, b, a];
    },
    clearDepth: (depth: number) => {
      fixed.clearDepth = depth;
    },
    blendFunc: (sfactor: number, dfactor: number) => {
      const s = enumIn(BLEND_FACTORS, sfactor, 'blend factor');
      const d = enumIn(BLEND_FACTORS, dfactor, 'blend factor');
      fixed.blendFunc = [s, d, s, d];
    },
    blendFuncSeparate: (srcRGB: number, dstRGB: number, srcAlpha: number, dstAlpha: number) => {
      fixed.blendFunc = [
        enumIn(BLEND_FACTORS, srcRGB, 'blend factor'),
        enumIn(BLEND_FACTORS, dstRGB, 'blend factor'),
        enumIn(BLEND_FACTORS, srcAlpha, 'blend factor'),
        enumIn(BLEND_FACTORS, dstAlpha, 'blend factor'),
      ];
    },

    // Draws and clears.
    clear: (mask: number) => {
      const event: GlClear = { mask, state: copyFixed(fixed) };
      events.push({ kind: 'clear', clear: event });
      options.onClear?.(event);
    },
    drawElements: (mode: number, count: number, type: number, offset: number) => {
      if (type !== GL_ENUMS.UNSIGNED_INT) fail(`index type ${type}`);
      if (offset % 4 !== 0) fail(`index offset ${offset}`);
      if (!boundVertexArray().elements?.data) fail('drawElements with no element buffer');
      draw('drawElements', mode, offset / 4, count);
    },
    drawArrays: (mode: number, first: number, count: number) =>
      draw('drawArrays', mode, first, count),
  };

  const gl: Record<string, unknown> = {
    ...GL_ENUMS,
    drawingBufferWidth: width,
    drawingBufferHeight: height,
  };
  for (const [name, method] of Object.entries(methods)) {
    gl[name] = (...args: unknown[]) => {
      calls.set(name, (calls.get(name) ?? 0) + 1);
      return (method as (...a: unknown[]) => unknown)(...args);
    };
  }

  return {
    gl: gl as unknown as WebGL2RenderingContext,
    calls,
    events,
    state: () => ({
      ...copyFixed(fixed),
      program: program?.id ?? null,
      vertexArray: vertexArray?.id ?? null,
      activeTexture: GL_ENUMS.TEXTURE0 + activeUnit,
      textures: textures.map((texture) => texture?.id ?? null),
    }),
  };
}

/**
 * The fixed-function state a draw reads, as the per-fragment operations of
 * OpenGL ES 3.0 (section 4.1) read it, and as the rasteriser in
 * `testingGlRaster.ts` does: the framebuffer, the viewport, the colour mask
 * and the five switches always; the scissor box only with the scissor test on;
 * the stencil function, operations and write mask only with the stencil test
 * on, since a disabled stencil test makes no stencil modifications; the depth
 * function and depth mask only with the depth test on, since a disabled depth
 * test leaves the depth buffer as it is; the blend function only with blending
 * on, and the side left out only with culling on. No clear value: only a clear
 * reads those.
 *
 * So two draws read the same exactly when they draw the same: a piece a switch
 * turns off may hold anything. A batch's state copy leaves such a piece as an
 * earlier draw set it, where a render on its own may have left another value.
 */
export function drawReads(state: Readonly<GlFixedState>): Partial<GlFixedState> {
  const read: Partial<GlFixedState> = {
    framebuffer: state.framebuffer,
    viewport: state.viewport,
    colorMask: state.colorMask,
    scissorTest: state.scissorTest,
    stencilTest: state.stencilTest,
    depthTest: state.depthTest,
    blend: state.blend,
    cullFace: state.cullFace,
  };
  if (state.scissorTest) read.scissor = state.scissor;
  if (state.stencilTest) {
    Object.assign(read, {
      stencilFunc: state.stencilFunc,
      stencilOp: state.stencilOp,
      stencilWriteMask: state.stencilWriteMask,
    });
  }
  if (state.depthTest)
    Object.assign(read, { depthFunc: state.depthFunc, depthMask: state.depthMask });
  if (state.blend) read.blendFunc = state.blendFunc;
  if (state.cullFace) read.cullFaceMode = state.cullFaceMode;
  return read;
}

/**
 * The fixed-function state a clear of `mask` reads: the framebuffer, the
 * scissor test and box, and for each buffer it clears that buffer's write mask
 * and clear value. Nothing else reaches a clear (not the viewport, the depth or
 * stencil test, nor blending).
 */
export function clearReads(mask: number, state: Readonly<GlFixedState>): Partial<GlFixedState> {
  const read: Partial<GlFixedState> = {
    framebuffer: state.framebuffer,
    scissorTest: state.scissorTest,
    scissor: state.scissor,
  };
  if (mask & GL_ENUMS.COLOR_BUFFER_BIT)
    Object.assign(read, { colorMask: state.colorMask, clearColor: state.clearColor });
  if (mask & GL_ENUMS.DEPTH_BUFFER_BIT)
    Object.assign(read, { depthMask: state.depthMask, clearDepth: state.clearDepth });
  if (mask & GL_ENUMS.STENCIL_BUFFER_BIT) {
    Object.assign(read, {
      stencilWriteMask: state.stencilWriteMask,
      clearStencil: state.clearStencil,
    });
  }
  return read;
}

/** Framebuffers as test strings: null, or the object's id when it has one. */
function framebufferName(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object' && 'id' in value)
    return `framebuffer ${String((value as { id: unknown }).id)}`;
  return String(value);
}

/**
 * Everything a draw or clear reads, as one string: two streams are the same
 * frame exactly when their events describe the same. A draw's program and
 * VAO by id, its element buffer by id, the program's uniforms and the bound
 * textures by value, and the fixed-function state it reads (`drawReads`); a
 * clear's mask and the state it reads (`clearReads`).
 */
export function describeGlEvent(event: GlEvent): string {
  if (event.kind === 'clear') {
    const read = clearReads(event.clear.mask, event.clear.state);
    return `clear ${event.clear.mask} ${JSON.stringify({ ...read, framebuffer: framebufferName(read.framebuffer) })}`;
  }
  const { draw } = event;
  const uniforms = [...draw.uniforms].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const read = drawReads(draw.state);
  return [
    `${draw.call} ${draw.mode} ${draw.first}+${draw.count}`,
    `program ${draw.program.id} vao ${draw.vertexArray.id} elements ${draw.elements?.buffer.id ?? null}`,
    `textures ${JSON.stringify(draw.textures.map((texture) => texture?.id ?? null))}`,
    `uniforms ${JSON.stringify(uniforms)}`,
    `state ${JSON.stringify({ ...read, framebuffer: framebufferName(read.framebuffer) })}`,
  ].join(' | ');
}
