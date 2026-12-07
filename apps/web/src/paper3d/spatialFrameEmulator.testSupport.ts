/**
 * The GL that `renderSpatialMesh` drives, as a state machine over pixel
 * centres, for tests: stencil (ALWAYS, EQUAL and GEQUAL, REPLACE, write
 * mask, scissored clears),
 * LEQUAL depth, colour and depth masks. Each triangle covers the centres its
 * barycentric weights hold (edges inclusive, so shared edges are covered
 * twice and draw order is exercised), at the reciprocal-w depth the GPU's
 * perspective depth is affine in; each crease covers the centres within
 * 0.75 px of its projected segment, a little nearer than the paper. A frame
 * is what each centre shows, by face (and tint) or crease. A draw from the
 * mesh's mask copy (`maskRange`) reads that buffer as `MeshRenderer` does,
 * and paints `m<triangle>`, which no frame of a correct renderer shows.
 *
 * Not the GPU's pixels: what it pins is the draws' meaning, so two plans for
 * one mesh can be held to drawing the same frame.
 */
import type {
  CameraUniforms,
  MeshDrawOptions,
  MeshRenderer,
  RenderSettings,
} from '@treemaker/origami-simulator';
import { projectViewPoint, toViewSpace } from '@treemaker/origami-simulator';
import type { SpatialMeshOrder } from './folded3dMaterial';
import type { SpatialDrawPlane } from './spatialDrawPlan';
import type { SpatialInkGroup } from './spatialInkPlan';
import type { SpatialFaceTint } from './spatialFaceFills';
import { spatialInkOwnership } from './spatialInkOwnership';
import type { SpatialMaskCopy } from './spatialMaskCopy';
import { renderSpatialMesh } from './spatialMeshRenderer';

/**
 * The unbatched renderer's plans: every face its own group, in its plane's
 * face order, masked by its blockers written out face by face (per order, every
 * face of the lower display layer under every face of the upper); every
 * drawn crease its own ink group. What the batched plans must draw.
 */
export function perFacePlans(
  order: SpatialMeshOrder,
  edgeIndices: Uint32Array,
  cyclic: readonly boolean[]
): { plan: SpatialDrawPlane[]; ink: SpatialInkGroup[] } {
  const n = order.ranges.length;
  const front = Array.from({ length: n }, () => new Set<number>());
  const back = Array.from({ length: n }, () => new Set<number>());
  for (const p of order.planes) {
    const layerOf = new Map(p.faces.map((f, i) => [f, p.groups[i]!]));
    for (const [lo, hi] of p.orders) {
      if (layerOf.get(lo) === layerOf.get(hi)) continue;
      const lower = p.faces.filter((f) => layerOf.get(f) === layerOf.get(lo));
      const upper = p.faces.filter((f) => layerOf.get(f) === layerOf.get(hi));
      for (const l of lower) for (const u of upper) front[l]!.add(u);
      for (const u of upper) for (const l of lower) back[u]!.add(l);
    }
  }
  const ranges = (faces: Set<number>) =>
    [...faces]
      .sort((a, b) => a - b)
      .map((f) => order.ranges[f]!)
      .filter((r) => r.faceIndexCount > 0)
      .map((r) => ({ start: r.faceIndexStart, count: r.faceIndexCount }));
  const sorted = (faces: Set<number>) => [...faces].sort((a, b) => a - b);
  const owners: SpatialInkGroup['owners'] = [];
  const plan = order.planes.map((plane, p) => {
    const entry: SpatialDrawPlane = {
      plane,
      cyclic: cyclic[p]!,
      front: plane.faces.map((f) => ({
        faces: [f],
        blockers: sorted(front[f]!),
        maskRanges: ranges(front[f]!),
      })),
      back: plane.faces.map((f) => ({
        faces: [f],
        blockers: sorted(back[f]!),
        maskRanges: ranges(back[f]!),
      })),
    };
    plane.faces.forEach((f, i) => {
      owners[f] = {
        plane: entry,
        front: entry.front[i]!.maskRanges,
        back: entry.back[i]!.maskRanges,
      };
    });
    return entry;
  });
  const ink: SpatialInkGroup[] = [];
  spatialInkOwnership(order, edgeIndices).forEach((faces, e) => {
    if (faces) ink.push({ owners: faces.map((f) => owners[f]!), edges: { start: e, count: 1 } });
  });
  return { plan, ink };
}

/**
 * Precreased stacks side by side in the plane z = 0: each covers `columns`
 * columns of a `rows`-row grid of unit squares with `layers` display layers,
 * every square cut into its own face (two triangles, four creases) and
 * stacking every layer of its stack, the bottom first. Faces are numbered
 * square by square, so no layer's faces are consecutive, and every stack is
 * unrelated to the others. `cycle` adds, in one square of the first stack, an
 * order putting its bottom layer over its top one. `jitter` moves each vertex
 * off the plane by up to that much, deterministically. `run` numbers the
 * faces `run` squares of a row at a time, layer by layer within those squares
 * (1: square by square). `covers` leaves a layer (by its index in its stack)
 * out of the squares it answers false for: its blockers are then the layers
 * over it in the squares it keeps, sets that differ from layer to layer as a
 * partial order's do, which no layout can make every one a run of.
 */
export function precreasedStacks(
  rows: number,
  stacks: readonly { columns: number; layers: number }[],
  {
    cycle = false,
    jitter = 0,
    run = 1,
    covers = () => true,
  }: {
    cycle?: boolean;
    jitter?: number;
    run?: number;
    covers?: (layer: number, row: number, column: number) => boolean;
  } = {}
): { order: SpatialMeshOrder; mesh: EmulatedMesh } {
  const positions: number[] = [];
  const width = stacks.reduce((n, s) => n + s.columns, 0);
  const faceIndices: number[] = [],
    edgeIndices: number[] = [];
  const ranges: SpatialMeshOrder['ranges'] = [];
  const triangleFaces: number[] = [],
    edgeFaces: number[] = [];
  const faces: number[] = [],
    groups: number[] = [];
  const orders: [number, number][] = [];
  // Each layer's own grid of vertices.
  const grids: { first: number; column: number; columns: number }[][] = [];
  let column = 0;
  for (const stack of stacks) {
    const layers: (typeof grids)[number] = [];
    for (let l = 0; l < stack.layers; l++) {
      const first = positions.length / 3;
      for (let r = 0; r <= rows; r++)
        for (let c = 0; c <= stack.columns; c++) {
          const v = positions.length / 3;
          positions.push(
            column + c - width / 2,
            r - rows / 2,
            jitter * Math.sin(12.9898 * v + 78.233)
          );
        }
      layers.push({ first, column, columns: stack.columns });
    }
    grids.push(layers);
    column += stack.columns;
  }
  let firstLayer = 0;
  const firstLayers = stacks.map((s) => {
    const at = firstLayer;
    firstLayer += s.layers;
    return at;
  });
  const stackOf = (c: number) =>
    grids.findIndex(
      (layers) => c >= layers[0]!.column && c < layers[0]!.column + layers[0]!.columns
    );
  for (let r = 0; r < rows; r++)
    for (let c0 = 0; c0 < width; c0 += run) {
      const columns = Array.from({ length: Math.min(run, width - c0) }, (_, i) => c0 + i);
      const squares = columns.map(() => [] as number[]);
      const deepest = Math.max(...columns.map((c) => grids[stackOf(c)]!.length));
      for (let l = 0; l < deepest; l++)
        columns.forEach((c, i) => {
          const s = stackOf(c);
          const grid = grids[s]![l];
          if (!grid || !covers(l, r, c)) return;
          const face = faces.length;
          const local = c - grid.column;
          const at = (rr: number, cc: number) => grid.first + rr * (grid.columns + 1) + cc;
          const [a, b, d, e] = [
            at(r, local),
            at(r, local + 1),
            at(r + 1, local + 1),
            at(r + 1, local),
          ];
          ranges.push({
            faceIndexStart: faceIndices.length,
            faceIndexCount: 6,
            edgeStart: edgeIndices.length / 2,
            edgeCount: 4,
          });
          faceIndices.push(a!, b!, d!, a!, d!, e!);
          triangleFaces.push(face, face);
          edgeIndices.push(a!, b!, b!, d!, d!, e!, e!, a!);
          edgeFaces.push(face, face, face, face);
          faces.push(face);
          groups.push(firstLayers[s]! + l);
          squares[i]!.push(face);
        });
      columns.forEach((c, i) => {
        const stack = squares[i]!;
        // Bottom first: every face under every face after it.
        for (let a = 0; a < stack.length; a++)
          for (let b = a + 1; b < stack.length; b++) orders.push([stack[a]!, stack[b]!]);
        if (cycle && stackOf(c) === 0 && r === 0 && c === 0 && stack.length > 1)
          orders.push([stack.at(-1)!, stack[0]!]);
      });
    }
  return {
    order: {
      planes: [{ normal: [0, 0, 1], origin: [0, 0, 0], faces, groups, orders, witnesses: [] }],
      ranges,
      triangleFaces,
      edgeFaces,
    },
    mesh: {
      positions,
      faceIndices: Uint32Array.from(faceIndices),
      edgeIndices: Uint32Array.from(edgeIndices),
    },
  };
}

/**
 * A `covers` for {@link precreasedStacks}: three of every eight consecutive
 * layers in each square, each layer in its own scatter of the squares. Its
 * blockers differ from layer to layer, as a model's one-face layers in a
 * partial order do, so the layout leaves masks in more than one run.
 */
export const scatteredLayers = (layer: number, row: number, column: number) =>
  (layer * 3 + column * 5 + row * 7) % 8 < 3;

export interface EmulatedMesh {
  /** Vertex positions, xyz. */
  positions: ArrayLike<number>;
  /** The index buffer the draw's ranges refer to. */
  faceIndices: Uint32Array;
  edgeIndices: Uint32Array;
  /** The mask copy the mesh was built with (`spatialMaskCopy` over
   * `faceIndices`): its indices are what a `maskRange` reads, and its runs
   * go to the renderer. Absent: none, as a mesh built without one. */
  maskCopy?: SpatialMaskCopy;
}

export interface EmulatedFrame {
  /** What each pixel centre shows: `f<face>[:tint]`, `e<crease>`, or ''. */
  color: string[];
  depth: Float64Array;
  /** `MeshRenderer.render` calls. */
  calls: number;
}

export function emulateSpatialFrame(
  mesh: EmulatedMesh,
  order: SpatialMeshOrder,
  plan: readonly SpatialDrawPlane[],
  ink: readonly SpatialInkGroup[],
  camera: CameraUniforms,
  settings: RenderSettings,
  tints: readonly (SpatialFaceTint | undefined)[] | null = null
): EmulatedFrame {
  const W = camera.width,
    H = camera.height;
  const count = mesh.positions.length / 3;
  const vx = new Float64Array(count),
    vy = new Float64Array(count),
    vd = new Float64Array(count);
  for (let v = 0; v < count; v++) {
    const view = toViewSpace(
      mesh.positions[3 * v]!,
      mesh.positions[3 * v + 1]!,
      mesh.positions[3 * v + 2]!,
      camera
    );
    [vx[v], vy[v]] = projectViewPoint(view, camera);
    vd[v] = -1 / (camera.camDist - view[2]);
  }
  const color: string[] = new Array<string>(W * H).fill('');
  const depth = new Float64Array(W * H).fill(Infinity);
  const stencil = new Uint8Array(W * H);
  const st = {
    color: true,
    depthWrite: true,
    depthTest: true,
    stencilTest: false,
    write: 0xff,
    func: 'ALWAYS',
    ref: 0,
    mask: 0xff,
    sfail: 'KEEP',
    dpfail: 'KEEP',
    dppass: 'KEEP',
    clearStencil: 0,
  };
  const gl = {
    ALWAYS: 'ALWAYS',
    EQUAL: 'EQUAL',
    GEQUAL: 'GEQUAL',
    KEEP: 'KEEP',
    REPLACE: 'REPLACE',
    DEPTH_TEST: 'DEPTH_TEST',
    STENCIL_TEST: 'STENCIL_TEST',
    SCISSOR_TEST: 'SCISSOR_TEST',
    BLEND: 'BLEND',
    STENCIL_BUFFER_BIT: 4,
    FRAMEBUFFER: 'FRAMEBUFFER',
    colorMask: (r: boolean) => void (st.color = r),
    depthMask: (d: boolean) => void (st.depthWrite = d),
    enable: (cap: string) => {
      if (cap === 'DEPTH_TEST') st.depthTest = true;
      if (cap === 'STENCIL_TEST') st.stencilTest = true;
    },
    disable: (cap: string) => {
      if (cap === 'DEPTH_TEST') st.depthTest = false;
      if (cap === 'STENCIL_TEST') st.stencilTest = false;
    },
    stencilMask: (m: number) => void (st.write = m),
    stencilFunc: (func: string, ref: number, mask: number) =>
      void Object.assign(st, { func, ref, mask }),
    stencilOp: (sfail: string, dpfail: string, dppass: string) =>
      void Object.assign(st, { sfail, dpfail, dppass }),
    clearStencil: (v: number) => void (st.clearStencil = v),
    clear: (bits: number) => {
      if (bits & 4)
        for (let i = 0; i < stencil.length; i++)
          stencil[i] = (stencil[i]! & ~st.write) | (st.clearStencil & st.write);
    },
    bindFramebuffer: () => {},
    scissor: () => {},
  } as unknown as WebGL2RenderingContext;

  const apply = (i: number, op: string) => {
    if (op === 'REPLACE') stencil[i] = (stencil[i]! & ~st.write) | (st.ref & st.write);
  };
  const fragment = (i: number, d: number, value: string) => {
    if (st.stencilTest) {
      const [ref, held] = [st.ref & st.mask, stencil[i]! & st.mask];
      const passes =
        st.func === 'ALWAYS' ||
        (st.func === 'EQUAL' && ref === held) ||
        (st.func === 'GEQUAL' && ref >= held);
      if (!passes) return apply(i, st.sfail);
    }
    if (st.depthTest && !(d <= depth[i]!)) {
      if (st.stencilTest) apply(i, st.dpfail);
      return;
    }
    if (st.stencilTest) apply(i, st.dppass);
    if (st.color) color[i] = value;
    if (st.depthWrite && st.depthTest) depth[i] = d;
  };
  const box = (xs: number[], ys: number[], pad: number) => [
    Math.max(0, Math.floor(Math.min(...xs) - pad)),
    Math.min(W - 1, Math.ceil(Math.max(...xs) + pad)),
    Math.max(0, Math.floor(Math.min(...ys) - pad)),
    Math.min(H - 1, Math.ceil(Math.max(...ys) + pad)),
  ];
  const triangle = (a: number, b: number, c: number, value: string) => {
    const area = (vx[b]! - vx[a]!) * (vy[c]! - vy[a]!) - (vy[b]! - vy[a]!) * (vx[c]! - vx[a]!);
    if (area === 0) return;
    const [x0, x1, y0, y1] = box([vx[a]!, vx[b]!, vx[c]!], [vy[a]!, vy[b]!, vy[c]!], 0.5);
    for (let y = y0!; y <= y1!; y++)
      for (let x = x0!; x <= x1!; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        const w0 = ((vx[b]! - px) * (vy[c]! - py) - (vy[b]! - py) * (vx[c]! - px)) / area;
        const w1 = ((vx[c]! - px) * (vy[a]! - py) - (vy[c]! - py) * (vx[a]! - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        fragment(y * W + x, w0 * vd[a]! + w1 * vd[b]! + w2 * vd[c]!, value);
      }
  };
  const crease = (e: number) => {
    const a = mesh.edgeIndices[2 * e]!,
      b = mesh.edgeIndices[2 * e + 1]!;
    const dx = vx[b]! - vx[a]!,
      dy = vy[b]! - vy[a]!,
      length2 = dx * dx + dy * dy;
    const [x0, x1, y0, y1] = box([vx[a]!, vx[b]!], [vy[a]!, vy[b]!], 1);
    for (let y = y0!; y <= y1!; y++)
      for (let x = x0!; x <= x1!; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        const t = length2
          ? Math.max(0, Math.min(1, ((px - vx[a]!) * dx + (py - vy[a]!) * dy) / length2))
          : 0;
        const qx = vx[a]! + t * dx - px,
          qy = vy[a]! + t * dy - py;
        if (qx * qx + qy * qy > 0.5625) continue;
        fragment(y * W + x, vd[a]! + t * (vd[b]! - vd[a]!) - 1e-4, `e${e}`);
      }
  };
  const faceOf = new Int32Array(mesh.faceIndices.length / 3);
  order.ranges.forEach((r, f) => {
    for (let k = 0; k < r.faceIndexCount / 3; k++) faceOf[r.faceIndexStart / 3 + k] = f;
  });
  let calls = 0;
  const renderer = {
    withDrawBatch: (draw: (state: WebGL2RenderingContext) => void) => draw(gl),
    render: (
      _camera: CameraUniforms,
      used: RenderSettings,
      _target: unknown,
      options: MeshDrawOptions = {}
    ) => {
      calls++;
      Object.assign(st, {
        color: true,
        stencilTest: false,
        write: 0xff,
        depthWrite: true,
        depthTest: true,
      });
      if (options.clear ?? true) {
        color.fill('');
        depth.fill(Infinity);
      }
      if (used.showFaces) {
        st.depthWrite = !(used.faceAlpha < 1);
        options.configureDrawState?.(gl);
        const tint = options.tint ? `:${options.tint.join(',')}` : '';
        if (options.maskRange) {
          // The second element buffer, clamped to it: none draws nothing.
          const copy = mesh.maskCopy?.indices ?? new Uint32Array(0);
          const first = Math.min(Math.max(0, options.maskRange.start), copy.length);
          const n = Math.min(Math.max(0, options.maskRange.count), copy.length - first);
          for (let i = first; i + 3 <= first + n; i += 3)
            triangle(copy[i]!, copy[i + 1]!, copy[i + 2]!, `m${i / 3}${tint}`);
        } else {
          const start = options.faceRange?.start ?? 0,
            n = options.faceRange?.count ?? mesh.faceIndices.length - start;
          for (let i = start; i < start + n; i += 3)
            triangle(
              mesh.faceIndices[i]!,
              mesh.faceIndices[i + 1]!,
              mesh.faceIndices[i + 2]!,
              `f${faceOf[i / 3]}${tint}`
            );
        }
      }
      if (used.showEdges) {
        st.depthWrite = used.creaseWritesDepth ?? true;
        options.configureDrawState?.(gl);
        const start = options.edgeRange?.start ?? 0,
          n = options.edgeRange?.count ?? mesh.edgeIndices.length / 2 - start;
        for (let e = start; e < start + n; e++) crease(e);
      }
      Object.assign(st, { depthWrite: true, color: true, stencilTest: false, write: 0xff });
    },
  } as unknown as MeshRenderer;
  renderSpatialMesh(
    renderer,
    order,
    plan,
    ink,
    camera,
    settings,
    null,
    tints,
    null,
    mesh.maskCopy?.runs ?? null
  );
  return { color, depth, calls };
}
