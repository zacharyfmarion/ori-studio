/**
 * A frame from a WebGL2 call stream, for tests: the GL state machine
 * (`testingGl.ts`) with a rasteriser on its draws and clears, so a frame is
 * what the state each draw and clear ran on makes of the mesh, not what the
 * caller meant to draw. Two streams that leave any draw on different state
 * draw different frames wherever that state shows.
 *
 * Every fixed-function piece a draw or clear reads takes part, as GL applies
 * it: the framebuffer (a frame per framebuffer), the viewport, face culling (of
 * triangles; a crease draw with it on throws), the scissor test and box, the
 * stencil test, function, operations and write mask, the depth test, function
 * and mask, the colour mask, blending and its function. Of `MeshRenderer`'s
 * programs: which element buffer a face draw reads and its range, which crease
 * ribbons a crease draw reads, the camera uniforms, the tint, clip and alpha
 * uniforms, and the aux switch. The shader asks for itself what hides a crease
 * of simulated paper (`seenPaper.ts`), and that is not modelled: they all show.
 *
 * Each pixel centre shows a label: a triangle of the face buffer by `faceLabel`,
 * whether a draw has its nodes or, for the order of a fold, its corners, and in a
 * frame and in what a frame is looked at with alike; a mask-copy triangle `m<triangle>`,
 * any other element buffer's triangle (a highlight) `h:<the face-buffer
 * triangle with its vertices, by faceLabel>`, a crease `e<edge>`; a face with
 * `:<r,g,b,mix>` where it is tinted; a blended fragment
 * `blend(<function>)[<fragment>@<alpha>|<what was there>]`; a colour clear
 * `clear(<r,g,b,a>)`; a fragment through a partial colour mask
 * `mask(<mask>)[<fragment>|<what was there>]`.
 *
 * Coverage and depth are the app's spatial frame emulator's
 * (`apps/web/src/paper3d/spatialFrameEmulator.testSupport.ts`), so the two
 * agree on a frame drawn right: a triangle covers the pixel centres its
 * barycentric weights hold, edges inclusive, at the reciprocal-w depth the
 * GPU's perspective depth is affine in (the clamped view depth without
 * perspective depth); a crease covers the centres within 0.75 px of its
 * projected segment, a little nearer than the paper, whatever its pen (the pen
 * is a uniform, which `describeGlEvent` compares draw by draw). A cleared
 * depth of 1 is the far plane, Infinity. Positions are the mesh's at rest: the
 * displacement texture is not modelled. Test support only.
 */
import { EDGE_CODE } from './edgeCodes.js';
import { alreadyStacked, type FoldedOrder } from './foldedOrder.js';
import {
  createGlStateMachine,
  GL_ENUMS,
  type GlClear,
  type GlDraw,
  type GlFixedState,
  type GlStateMachine,
} from './testingGl.js';
import { projectViewPoint, toViewSpace, type CameraUniforms, type Mat3 } from './webgl/camera.js';
import { buildEdgeQuads, EDGE_QUAD_VERTICES, type MeshTopology } from './webgl/meshRenderer.js';

export interface GlRasterMesh {
  /** Vertex positions at rest, xyz: what the face and crease draws place. */
  positions: ArrayLike<number>;
  /** The topology the `MeshRenderer` under test was built with. */
  topology: MeshTopology;
  /** The order it was given, if any (`setFoldedOrder`). */
  foldedOrder?: FoldedOrder;
  /** A face-buffer triangle's label. Default `t<triangle>`. */
  faceLabel?: (triangle: number) => string;
}

/** What one framebuffer holds, pixel centre by pixel centre, top row first. */
export interface GlRasterFrame {
  color: string[];
  depth: Float64Array;
  stencil: Uint8Array;
}

export interface GlRaster extends GlStateMachine {
  /** What `framebuffer` (null: the default one) holds now. */
  frame(framebuffer?: unknown): GlRasterFrame;
}

function fail(message: string): never {
  throw new Error(`GL raster: ${message}`);
}

function compare(func: number, a: number, b: number): boolean {
  switch (func) {
    case GL_ENUMS.NEVER:
      return false;
    case GL_ENUMS.LESS:
      return a < b;
    case GL_ENUMS.EQUAL:
      return a === b;
    case GL_ENUMS.LEQUAL:
      return a <= b;
    case GL_ENUMS.GREATER:
      return a > b;
    case GL_ENUMS.NOTEQUAL:
      return a !== b;
    case GL_ENUMS.GEQUAL:
      return a >= b;
    case GL_ENUMS.ALWAYS:
      return true;
    default:
      return fail(`compare function ${func}`);
  }
}

/** A stencil operation on an 8-bit value. */
function stencilOp(op: number, value: number, ref: number): number {
  switch (op) {
    case GL_ENUMS.KEEP:
      return value;
    case GL_ENUMS.ZERO:
      return 0;
    case GL_ENUMS.REPLACE:
      return ref;
    case GL_ENUMS.INCR:
      return Math.min(255, value + 1);
    case GL_ENUMS.DECR:
      return Math.max(0, value - 1);
    case GL_ENUMS.INVERT:
      return ~value & 0xff;
    case GL_ENUMS.INCR_WRAP:
      return (value + 1) & 0xff;
    case GL_ENUMS.DECR_WRAP:
      return (value - 1) & 0xff;
    default:
      return fail(`stencil operation ${op}`);
  }
}

/** Where a draw puts each vertex: buffer pixels (top-left origin), depth, and clip w. */
interface Placed {
  x: Float64Array;
  y: Float64Array;
  depth: Float64Array;
  w: Float64Array;
}

/** A frame of a WebGL2 stream: see the module comment. */
export function createGlRaster(
  mesh: GlRasterMesh,
  size: { width: number; height: number }
): GlRaster {
  const W = size.width;
  const H = size.height;
  const frames = new Map<unknown, GlRasterFrame>();
  const frameOf = (framebuffer: unknown): GlRasterFrame => {
    const key = framebuffer ?? null;
    let frame = frames.get(key);
    if (!frame) {
      frame = {
        color: new Array<string>(W * H).fill(''),
        depth: new Float64Array(W * H).fill(Infinity),
        stencil: new Uint8Array(W * H),
      };
      frames.set(key, frame);
    }
    return frame;
  };
  const { faceIndices, edgeIndices } = mesh.topology;
  const maskIndices = mesh.topology.maskIndices ?? null;
  const { foldedOrder } = mesh;
  const stacked =
    foldedOrder && alreadyStacked(foldedOrder, { positions: mesh.positions, faceIndices });
  const faceLabel = mesh.faceLabel ?? ((triangle: number) => `t${triangle}`);
  const triangleOf = new Map<string, number>();
  for (let t = faceIndices.length / 3 - 1; t >= 0; t -= 1) {
    triangleOf.set(`${faceIndices[3 * t]},${faceIndices[3 * t + 1]},${faceIndices[3 * t + 2]}`, t);
  }
  /** The face-buffer triangle with these vertices, whichever way it turns; -1 for none. */
  const triangleWith = ([a, b, c]: readonly number[]): number =>
    triangleOf.get(`${a},${b},${c}`) ?? triangleOf.get(`${a},${c},${b}`) ?? -1;
  // Each ribbon of the crease buffer's source edge, as `MeshRenderer` lays them out.
  const { vertexStart } = buildEdgeQuads(mesh.topology);
  const ribbonEdge: number[] = [];
  for (let e = 0; e + 1 < vertexStart.length; e += 1) {
    for (let v = vertexStart[e]!; v < vertexStart[e + 1]!; v += EDGE_QUAD_VERTICES)
      ribbonEdge[v / EDGE_QUAD_VERTICES] = e;
  }

  const placements = new Map<string, Placed>();
  /** The vertices placed by a draw's camera uniforms and viewport. */
  const place = (draw: GlDraw): Placed => {
    const uniform = (name: string): readonly unknown[] =>
      draw.uniforms.get(name) ?? fail(`a draw with no ${name}`);
    const number = (name: string, i = 0) => uniform(name)[i] as number;
    const view = uniform('u_view');
    const values = view.slice(1) as number[];
    // Uploaded transposed, as the renderer does, the values are the rotation's rows.
    const rotation = (view[0] === true
      ? values
      : [
          values[0],
          values[3],
          values[6],
          values[1],
          values[4],
          values[7],
          values[2],
          values[5],
          values[8],
        ]) as unknown as Mat3;
    const principal: [number, number] = [number('u_principal', 0), number('u_principal', 1)];
    const camera: CameraUniforms = {
      center: [number('u_center', 0), number('u_center', 1), number('u_center', 2)],
      rotation,
      scale: number('u_scale'),
      width: number('u_viewport', 0),
      height: number('u_viewport', 1),
      depthRange: number('u_depthRange'),
      camDist: number('u_camDist'),
      ...(principal[0] !== 0 || principal[1] !== 0 ? { principal } : {}),
    };
    const perspectiveDepth = number('u_perspectiveDepth') > 0.5;
    const key = JSON.stringify([camera, perspectiveDepth, draw.state.viewport]);
    let placed = placements.get(key);
    if (placed) return placed;
    const n = mesh.positions.length / 3;
    placed = {
      x: new Float64Array(n),
      y: new Float64Array(n),
      depth: new Float64Array(n),
      w: new Float64Array(n),
    };
    const [vx, vy, vw, vh] = draw.state.viewport;
    const whole = vx === 0 && vy === 0 && vw === camera.width && vh === camera.height && vh === H;
    for (let v = 0; v < n; v += 1) {
      const p = toViewSpace(
        mesh.positions[3 * v]!,
        mesh.positions[3 * v + 1]!,
        mesh.positions[3 * v + 2]!,
        camera
      );
      const [x, y] = projectViewPoint(p, camera);
      // The viewport transform: the identity for a viewport that is the frame.
      placed.x[v] = whole ? x : vx + (x * vw) / camera.width;
      placed.y[v] = whole ? y : H - (vy + ((camera.height - y) * vh) / camera.height);
      placed.depth[v] = perspectiveDepth
        ? -1 / (camera.camDist - p[2])
        : Math.min(1, Math.max(-1, -p[2] / camera.depthRange));
      placed.w[v] = perspectiveDepth ? camera.camDist - p[2] : 1;
    }
    placements.set(key, placed);
    return placed;
  };

  /** One fragment through the per-fragment operations, in GL's order. */
  const fragment = (
    frame: GlRasterFrame,
    state: Readonly<GlFixedState>,
    i: number,
    depth: number,
    label: string,
    alpha: number
  ) => {
    if (state.scissorTest && !inScissor(state, i)) return;
    const stencil = frame.stencil[i]!;
    const [func, ref, readMask] = state.stencilFunc;
    const clampedRef = Math.min(255, Math.max(0, ref));
    const write = (op: number) => {
      const next = stencilOp(op, stencil, clampedRef);
      frame.stencil[i] =
        ((stencil & ~state.stencilWriteMask) | (next & state.stencilWriteMask)) & 0xff;
    };
    if (state.stencilTest && !compare(func, clampedRef & readMask, stencil & readMask)) {
      write(state.stencilOp[0]);
      return;
    }
    if (state.depthTest && !compare(state.depthFunc, depth, frame.depth[i]!)) {
      if (state.stencilTest) write(state.stencilOp[1]);
      return;
    }
    if (state.stencilTest) write(state.stencilOp[2]);
    if (state.depthTest && state.depthMask) frame.depth[i] = depth;
    const old = frame.color[i]!;
    const drawn = state.blend
      ? `blend(${state.blendFunc.join(',')})[${label}@${alpha}|${old}]`
      : label;
    frame.color[i] = masked(state.colorMask, drawn, old);
  };
  const inScissor = (state: Readonly<GlFixedState>, i: number) => {
    const x = i % W;
    const y = H - 1 - Math.floor(i / W);
    const [sx, sy, sw, sh] = state.scissor;
    return x >= sx && x < sx + sw && y >= sy && y < sy + sh;
  };
  const masked = (mask: readonly boolean[], drawn: string, old: string) =>
    mask.every(Boolean)
      ? drawn
      : mask.some(Boolean)
        ? `mask(${mask.map(Number).join('')})[${drawn}|${old}]`
        : old;
  const box = (xs: number[], ys: number[], pad: number) => [
    Math.max(0, Math.floor(Math.min(...xs) - pad)),
    Math.min(W - 1, Math.ceil(Math.max(...xs) + pad)),
    Math.max(0, Math.floor(Math.min(...ys) - pad)),
    Math.min(H - 1, Math.ceil(Math.max(...ys) + pad)),
  ];

  /** The vertices a face draw reads, the label each triangle of them has, and whether it is drawn at all. */
  function trianglesOf(draw: GlDraw): {
    data: ArrayLike<number>;
    label: (k: number) => string;
    drawn?: (k: number) => boolean;
  } {
    // Paper in the order of a fold has corners, by their place in the face buffer, and so does
    // a look at a frame's paper, if need be with no element buffer. Every other face draw has nodes.
    const byCorner = draw.uniforms.has('u_triangles') && draw.uniforms.get('u_byCorner')?.[0] !== 0;
    if (byCorner && draw.call === 'drawArrays') {
      return { data: faceIndices, label: (k) => faceLabel(k / 3) };
    }
    const elements = draw.elements ?? fail('a face draw with no element buffer');
    const data = elements.data ?? fail('a face draw from an empty element buffer');
    if (byCorner) {
      const triangle = (k: number) => Math.floor(data[k]! / 3);
      return {
        data: data.map((corner) => faceIndices[corner]!),
        label: (k) => faceLabel(triangle(k)),
        drawn: (k) => covers(triangle(k), draw.uniforms.get('u_covered')?.[0]),
      };
    }
    const { source } = elements.buffer;
    if (source === faceIndices) return { data, label: (k) => faceLabel(k / 3) };
    if (maskIndices && source === maskIndices) return { data, label: (k) => `m${k / 3}` };
    return { data, label: (k) => `h:${faceLabel(triangleWith(data.slice(k, k + 3)))}` };
  }

  /** Whether a triangle is drawn as cover of a layer, or for itself (`u_covered`, `COVER_GLSL`). */
  function covers(triangle: number, covered: unknown = 0): boolean {
    if (typeof covered !== 'number' || covered === 0) return true;
    if (!foldedOrder || !stacked) return fail('paper drawn as cover with no order');
    const [over, under] = [foldedOrder.faces[triangle]!, Math.abs(covered) - 1];
    return covered > 0 ? stacked(over, under) : stacked(under, over);
  }

  function drawFaces(draw: GlDraw) {
    if (draw.mode !== GL_ENUMS.TRIANGLES) fail(`face draw mode ${draw.mode}`);
    const { data, label: labelOf, drawn = () => true } = trianglesOf(draw);
    if (draw.first + draw.count > data.length)
      fail('a face draw past the end of its element buffer');
    const frame = frameOf(draw.state.framebuffer);
    const placed = place(draw);
    const { x: vx, y: vy, depth: vd, w: vw } = placed;
    const scalar = (name: string) => (draw.uniforms.get(name)?.[0] as number | undefined) ?? 0;
    const vector = (name: string) =>
      (draw.uniforms.get(name) as number[] | undefined) ?? [0, 0, 0, 0];
    const tintMix = scalar('u_tintMix');
    const tintColor = vector('u_tintColor');
    const tint = tintMix > 0 ? `:${tintColor.slice(0, 3).join(',')},${tintMix}` : '';
    const clipOn = scalar('u_clipOn') > 0.5;
    const clipPlane = vector('u_clipPlane');
    const clipTint = vector('u_clipTint');
    const clipped = clipTint[3]! > 0 ? `:${clipTint.join(',')}` : '';
    const alpha = scalar('u_alpha');
    const positions = mesh.positions;
    for (let k = draw.first; k + 3 <= draw.first + draw.count; k += 3) {
      if (!drawn(k)) continue;
      const a = data[k]!;
      const b = data[k + 1]!;
      const c = data[k + 2]!;
      const name = labelOf(k);
      const area = (vx[b]! - vx[a]!) * (vy[c]! - vy[a]!) - (vy[b]! - vy[a]!) * (vx[c]! - vx[a]!);
      if (area === 0) continue;
      // Rows run down the frame, so what turns counterclockwise on it has a negative area.
      const facing = area < 0 ? GL_ENUMS.FRONT : GL_ENUMS.BACK;
      if (draw.state.cullFace && draw.state.cullFaceMode === facing) continue;
      const [x0, x1, y0, y1] = box([vx[a]!, vx[b]!, vx[c]!], [vy[a]!, vy[b]!, vy[c]!], 0.5);
      for (let y = y0!; y <= y1!; y += 1)
        for (let x = x0!; x <= x1!; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((vx[b]! - px) * (vy[c]! - py) - (vy[b]! - py) * (vx[c]! - px)) / area;
          const w1 = ((vx[c]! - px) * (vy[a]! - py) - (vy[c]! - py) * (vx[a]! - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          let label = name + tint;
          if (clipOn) {
            // The point at rest under this centre, perspective-correct as a varying is.
            const [p0, p1, p2] = [w0 / vw[a]!, w1 / vw[b]!, w2 / vw[c]!];
            const sum = p0 + p1 + p2;
            let side = clipPlane[3]!;
            for (let axis = 0; axis < 3; axis += 1) {
              const rest =
                (p0 * positions[3 * a + axis]! +
                  p1 * positions[3 * b + axis]! +
                  p2 * positions[3 * c + axis]!) /
                sum;
              side += clipPlane[axis]! * rest;
            }
            if (side > 0) label = name + clipped;
          }
          fragment(
            frame,
            draw.state,
            y * W + x,
            w0 * vd[a]! + w1 * vd[b]! + w2 * vd[c]!,
            label,
            alpha
          );
        }
    }
  }

  function drawCreases(draw: GlDraw) {
    if (draw.mode !== GL_ENUMS.TRIANGLES) fail(`crease draw mode ${draw.mode}`);
    if (draw.state.cullFace) fail('a crease draw with culling on');
    if (draw.first % EDGE_QUAD_VERTICES !== 0 || draw.count % EDGE_QUAD_VERTICES !== 0) {
      fail('a crease draw that is not whole ribbons');
    }
    const attribute = (name: string, vertex: number): number => {
      const location = draw.program.attributes.get(name) ?? fail(`no attribute ${name}`);
      const bound = draw.attributes.get(location) ?? fail(`attribute ${name} not bound`);
      const data = bound.data ?? fail(`attribute ${name} has no buffer`);
      return data[(vertex * bound.stride + bound.offset) / 4]!;
    };
    const frame = frameOf(draw.state.framebuffer);
    const { x: vx, y: vy, depth: vd } = place(draw);
    const showAux = ((draw.uniforms.get('u_showAux')?.[0] as number | undefined) ?? 0) > 0.5;
    const alphas = (draw.uniforms.get('u_creaseAlpha') as number[] | undefined) ?? [];
    // On simulated paper they are drawn in front of all of it.
    const simulated = draw.vertexArray.enabled.has(draw.program.attributes.get('a_own') ?? -1);
    const nearer = simulated ? 1e6 : 1e-4;
    for (let v = draw.first; v < draw.first + draw.count; v += EDGE_QUAD_VERTICES) {
      const edge =
        ribbonEdge[v / EDGE_QUAD_VERTICES] ??
        fail(`a crease draw past the ribbons, at vertex ${v}`);
      const a = attribute('a_a', v);
      const b = attribute('a_b', v);
      const assignment = attribute('a_assignment', v);
      if (a !== edgeIndices[2 * edge] || b !== edgeIndices[2 * edge + 1])
        fail('the bound crease buffer is not this mesh’s');
      if (assignment === EDGE_CODE.aux && !showAux) continue;
      const alpha = alphas[assignment] ?? fail(`no alpha for crease kind ${assignment}`);
      const dx = vx[b]! - vx[a]!;
      const dy = vy[b]! - vy[a]!;
      const length2 = dx * dx + dy * dy;
      const [x0, x1, y0, y1] = box([vx[a]!, vx[b]!], [vy[a]!, vy[b]!], 1);
      for (let y = y0!; y <= y1!; y += 1)
        for (let x = x0!; x <= x1!; x += 1) {
          const px = x + 0.5;
          const py = y + 0.5;
          const t = length2
            ? Math.max(0, Math.min(1, ((px - vx[a]!) * dx + (py - vy[a]!) * dy) / length2))
            : 0;
          const qx = vx[a]! + t * dx - px;
          const qy = vy[a]! + t * dy - py;
          if (qx * qx + qy * qy > 0.5625) continue;
          fragment(
            frame,
            draw.state,
            y * W + x,
            vd[a]! + t * (vd[b]! - vd[a]!) - nearer,
            `e${edge}`,
            alpha
          );
        }
    }
  }

  function onClear({ mask, state }: GlClear) {
    const frame = frameOf(state.framebuffer);
    const colour = `clear(${state.clearColor.join(',')})`;
    if (mask & GL_ENUMS.DEPTH_BUFFER_BIT && state.depthMask && state.clearDepth !== 1) {
      fail(`a depth clear to ${state.clearDepth}: only the far plane is modelled`);
    }
    for (let i = 0; i < W * H; i += 1) {
      if (state.scissorTest && !inScissor(state, i)) continue;
      if (mask & GL_ENUMS.COLOR_BUFFER_BIT)
        frame.color[i] = masked(state.colorMask, colour, frame.color[i]!);
      if (mask & GL_ENUMS.DEPTH_BUFFER_BIT && state.depthMask) frame.depth[i] = Infinity;
      if (mask & GL_ENUMS.STENCIL_BUFFER_BIT) {
        const held = frame.stencil[i]!;
        frame.stencil[i] =
          ((held & ~state.stencilWriteMask) | (state.clearStencil & state.stencilWriteMask)) & 0xff;
      }
    }
  }

  const machine = createGlStateMachine({
    width: W,
    height: H,
    // Only the crease program has kinds of crease.
    onDraw: (draw) =>
      draw.program.attributes.has('a_assignment') ? drawCreases(draw) : drawFaces(draw),
    onClear,
  });
  return { ...machine, frame: (framebuffer = null) => frameOf(framebuffer) };
}
