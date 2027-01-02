import {
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_HIGHLIGHT_MIX,
  EDGE_CODE,
  auxEdgeInk,
  cameraUniforms,
  creaseFrameScale,
  creaseRunAt,
  creaseWidthsPx,
  erodePx,
  fitExtent,
  foldEdgeTables,
  foldEdgesInFrame,
  reversedRun,
  shadeColor,
  shadeFor,
  shownNormal,
  viewRotationFor,
  withVirtualVertices,
} from '@treemaker/origami-simulator';
import type {
  CameraUniforms,
  CreaseDash,
  FoldDocument as SimulatorFoldDocument,
  FoldEdgeTables,
  FoldEdgeTopology,
  Vec3Like,
} from '@treemaker/origami-simulator';
import {
  createFramingFollow,
  anchorFraming,
  followFraming,
  framingOf,
  type FramingFollow,
} from './framingFollow';
import type { SimulatorFrameView } from './useSimulatorRuntime';
import { pickFacesInFrame, type SimulatorPickQuery } from './pickQuery';
import type { SimulatorRenderModel } from './renderModel';
import type { SimulatorOrbitView as SimulatorView } from '../paper3d/orbit/simulatorOrbit';
import {
  renderColorToRgb,
  renderColorToCss,
  type Rgb,
  type SimulatorPaint,
  type SimulatorSurfaceOptions,
} from './simulatorPalette';

export { type SimulatorSurfaceOptions };

/**
 * The canvas-2D software rasterizer: the simulator's no-WebGL2 fallback.
 *
 * Every interactive path renders on the GPU, in the worker, straight from the
 * solver's position texture. This exists for the machines that cannot do that,
 * and for the solver paths the GPU renderer does not cover (a fold profile falls
 * back to the reference solver, which returns positions rather than drawing).
 * It is the only renderer that can draw a frame from a plain position array, so
 * it is kept rather than deleted.
 *
 * Split out of `SimulatorPanel` so that both the panel and inline simulation
 * windows can present a frame without either of them owning ~900 lines of
 * triangle rasterisation.
 */

/**
 * What a frame emphasises: the creases and faces a sequence step is
 * highlighting, and the pinned faces, by triangle index.
 */
export interface SimulatorHighlights {
  creases: ReadonlySet<number>;
  faces: ReadonlySet<number>;
  /** Tinted the way the GPU's highlight pass tints them. */
  pinned: ReadonlySet<number>;
}

export const EMPTY_HIGHLIGHTS: SimulatorHighlights = {
  creases: new Set(),
  faces: new Set(),
  pinned: new Set(),
};

/**
 * Highlights that tint the pinned crease-pattern faces: every triangle whose
 * source face is pinned. The canvas-2D path's half of the pin overlay; the GPU
 * path's worker tints from its own copy of the set.
 */
export function pinnedHighlights(
  model: SimulatorRenderModel | null,
  faces: readonly number[]
): SimulatorHighlights {
  if (!model || faces.length === 0) return EMPTY_HIGHLIGHTS;
  const wanted = new Set(faces);
  const pinned = new Set<number>();
  for (let triangle = 0; triangle < model.faceGroups.length; triangle += 1) {
    if (wanted.has(model.faceGroups[triangle] ?? -1)) pinned.add(triangle);
  }
  return { ...EMPTY_HIGHLIGHTS, pinned };
}

interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

interface ScreenPoint extends ProjectedPoint {
  sx: number;
  sy: number;
}

interface DepthSurface {
  depths: Float32Array;
  width: number;
  height: number;
}

const PAPER_EDGE_DEPTH_EPSILON = 0.006;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** True when a fold carries any non-triangular face, so it needs triangulating. */
export function foldNeedsTriangulation(fold: SimulatorFoldDocument): boolean {
  return fold.faces_vertices.some((face) => face.length !== 3);
}

/**
 * Per-canvas cache for the things `drawFrame` needs but that do not change per
 * frame: drawing-buffer size (layout), and the camera's framing of the model.
 *
 * Invalidated by the panel on resize, on theme change and on a new model. This
 * is deliberately keyed off the canvas element so it survives re-renders and
 * dies with it.
 */
interface SimulatorSurface {
  width: number;
  height: number;
  dpr: number;
  /** The shape as it is, eased — the same follow the GPU path's camera makes. */
  framing: FramingFollow;
  /**
   * The last frame drawn: the positions and the camera they were drawn with,
   * which is everything a pick needs to answer for what is on screen. The
   * positions are copied because the frame's buffer goes back to the worker.
   */
  drawn?: { positions: Float32Array; camera: CameraUniforms };
  /** The pinned set the framing's anchor was taken for; see `anchorFraming`. */
  anchorFor?: ReadonlySet<number>;
}

const surfaceCache = new WeakMap<HTMLCanvasElement, SimulatorSurface>();

export function invalidateSimulatorSurface(canvas: HTMLCanvasElement | null): void {
  if (canvas) surfaceCache.delete(canvas);
}

function surfaceFor(canvas: HTMLCanvasElement): SimulatorSurface {
  const cached = surfaceCache.get(canvas);
  if (cached) return cached;

  const rect = canvas.getBoundingClientRect();
  const dpr = Math.max(1, window.devicePixelRatio || 1);

  const surface: SimulatorSurface = {
    width: Math.max(360, Math.floor((rect.width || 720) * dpr)),
    height: Math.max(360, Math.floor((rect.height || 720) * dpr)),
    dpr,
    framing: createFramingFollow(),
  };
  surfaceCache.set(canvas, surface);
  return surface;
}

/**
 * Draw one frame, and say whether the camera has arrived at the shape as it is
 * (`framingFollow`). A caller that stops drawing when the model settles has to
 * keep drawing until it has, or the camera stops partway.
 */
export function drawFrame(
  canvas: HTMLCanvasElement,
  model: SimulatorRenderModel,
  frame: SimulatorFrameView,
  view: SimulatorView,
  paint: SimulatorPaint,
  highlights: SimulatorHighlights
): boolean {
  // Canvas size is cached rather than read per frame: getBoundingClientRect
  // forces layout, and a 60fps loop was paying for a full flush per frame purely
  // to learn something that only changes on resize. Colours are no longer cached
  // here at all -- they arrive already resolved on `paint`, which the viewport
  // rebuilds when settings or the theme change.
  const surface = surfaceFor(canvas);
  const { width, height, dpr } = surface;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return true;
  const render = paint.render;
  const palette = paletteFrom(paint, width, height);

  // clearRect alone already leaves the frame transparent; the fill is what makes
  // it a backdrop, so a transparent surface simply skips it.
  ctx.clearRect(0, 0, width, height);
  if ((render.backgroundAlpha ?? 1) > 0) {
    ctx.fillStyle = palette.canvas;
    ctx.fillRect(0, 0, width, height);
  }

  // Only the canvas-2D path calls this, and only with a frame that carries
  // positions (GPU-render frames are null and drawn by the worker).
  const positions = frame.positions;
  if (!positions) return true;
  // What each edge draws as in this frame, when a fold is one only past an angle.
  const lines =
    render.foldEdgeAngle === undefined
      ? model
      : modelInFrame(model, positions, render.foldEdgeAngle);

  // The shape as it is, eased, as the GPU path's camera follows it — held to
  // the pinned faces, when there are any, so they stay put on screen.
  if (surface.anchorFor !== highlights.pinned) {
    surface.anchorFor = highlights.pinned;
    anchorFraming(surface.framing, pinnedNodes(model, highlights.pinned), positions);
  }
  // Held where it is while a pull is in hand or its pose holds, as the worker
  // holds its own camera: see `FramingFollow.held`.
  surface.framing.held = frame.framingHeld ?? false;
  const { framing, arrived } = followFraming(
    surface.framing,
    performance.now(),
    () => framingOf(positions, surface.framing.anchor),
    frame.converged
  );
  surface.drawn = {
    positions: positions.slice(),
    // Exactly this frame's projection: orthographic, centred and scaled as
    // `map` below places it.
    camera: cameraUniforms(view, framing.center, framing.radius, width, height),
  };
  // The drawn-on aux lines' ends ride their triangles, so they are placed from
  // this frame's nodes before anything is projected.
  const projected = projectPositions(
    withVirtualVertices(positions, model.virtual),
    view,
    framing.center
  );
  // Shared with the GPU renderer so the two frame a model identically.
  const availableSize = fitExtent(width, height);
  const scale = (availableSize / (2 * framing.radius)) * view.zoom;
  const map = (point: ProjectedPoint) => ({
    x: width / 2 + point.x * scale,
    y: height / 2 - point.y * scale,
  });
  // The erode distance and the sheet in this frame's pixels — the same sums the
  // GPU pass makes per draw, from the same sheet extent.
  palette.erodePx = erodePx(render, model.sheet, { scale });
  palette.sheetPx = model.sheet * scale;

  const triangles = triangleOrder(model.indices, projected);
  const xray = render.faceAlpha < 1;
  const faceAlpha = render.faceAlpha;
  const surfaceEdgeAlpha = xray ? 0.5 : 0.92;

  if (!xray && render.showFaces) {
    const depthSurface = drawPaperFacesWithDepth(
      ctx,
      model,
      frame,
      triangles,
      projected,
      map,
      width,
      height,
      palette,
      highlights,
      render.lighting
    );
    if (depthSurface) {
      if (render.showEdges) {
        drawVisibleEdges(ctx, lines, projected, map, dpr, 0.94, palette, highlights, depthSurface);
      }
      return arrived;
    }
  }

  for (const triangle of triangles) {
    if (render.showFaces) {
      const highlighted = highlights.faces.has(triangle.faceIndex);
      const a = map(projected[triangle.vertices[0]] ?? { x: 0, y: 0, depth: 0 });
      const b = map(projected[triangle.vertices[1]] ?? { x: 0, y: 0, depth: 0 });
      const c = map(projected[triangle.vertices[2]] ?? { x: 0, y: 0, depth: 0 });
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.closePath();
      ctx.fillStyle = triangleColor(
        triangle.vertices,
        palette,
        faceAlpha,
        projected,
        render.lighting
      );
      ctx.fill();
      if (highlights.pinned.has(triangle.faceIndex)) {
        const [r, g, b] = palette.pinnedRgb;
        ctx.fillStyle = `rgb(${r} ${g} ${b} / ${palette.pinnedMix * faceAlpha})`;
        ctx.fill();
      }
      if (highlighted) {
        ctx.fillStyle = palette.highlightFace;
        ctx.fill();
        ctx.strokeStyle = palette.highlight;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = Math.max(1.4, dpr * 1.2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    if (render.showEdges && render.showFaces) {
      drawTriangleEdges(
        ctx,
        lines,
        triangle,
        projected,
        map,
        dpr,
        surfaceEdgeAlpha,
        palette,
        highlights
      );
    }
  }

  if (render.showEdges && !render.showFaces) {
    drawAllEdges(ctx, lines, projected, map, dpr, 0.95, palette, highlights);
  }
  return arrived;
}

/** Per model, the topology and tables the fold-angle rule reads, built by the first frame that asks. */
const foldEdgeModels = new WeakMap<
  SimulatorRenderModel,
  { topology: FoldEdgeTopology; ownEnds: Uint8Array; tables: FoldEdgeTables }
>();

/**
 * The model with this frame's edge codes and creases, a fold being one only
 * once it is folded to `degrees` (`RenderSettings.foldEdgeAngle`): what the GPU
 * pass and the scene draw, from the same rule.
 */
function modelInFrame(
  model: SimulatorRenderModel,
  positions: Float32Array,
  degrees: number
): SimulatorRenderModel {
  let rule = foldEdgeModels.get(model);
  if (!rule) {
    const topology: FoldEdgeTopology = {
      faceIndices: model.indices,
      edgeIndices: Uint32Array.from(model.edgesVertices.flat()),
      edgeAssignments: model.edgeCodes,
      ...(model.creaseEnds ? { auxRunEnds: model.creaseEnds } : {}),
      ...(model.virtual ? { virtual: model.virtual } : {}),
    };
    // No line's own ends: the fallback erodes and measures each line by its
    // crease alone (`creaseRuns`).
    const ownEnds = new Uint8Array(model.edgeCodes.length);
    rule = { topology, ownEnds, tables: foldEdgeTables(topology, ownEnds, model.creaseRuns) };
    foldEdgeModels.set(model, rule);
  }
  const frame = foldEdgesInFrame(rule.topology, positions, degrees, rule.ownEnds, rule.tables);
  return { ...model, edgeCodes: frame.codes, creaseRuns: frame.runs };
}

/**
 * The camera the frame last drawn on `canvas` used, in its drawing-buffer
 * pixels — what a pull on the canvas-2D path is measured against, since the
 * worker never sees this path's camera. Null before anything is drawn.
 */
export function drawnCameraOf(canvas: HTMLCanvasElement): CameraUniforms | null {
  return surfaceCache.get(canvas)?.drawn?.camera ?? null;
}

/**
 * The crease-pattern faces under a press or a box, in the frame last drawn on
 * `canvas` — or null if nothing has been drawn there. The canvas-2D path's
 * half of a pick; the worker answers for the frames it draws.
 */
export function pickDrawnFrame(
  canvas: HTMLCanvasElement,
  model: SimulatorRenderModel,
  query: SimulatorPickQuery
): number[] | null {
  const drawn = surfaceCache.get(canvas)?.drawn;
  if (!drawn) return null;
  return pickFacesInFrame(
    drawn.positions,
    { indices: model.indices, faceGroups: model.faceGroups },
    drawn.camera,
    false,
    query
  );
}

/** Every node of the pinned triangles, or null when nothing is pinned. */
function pinnedNodes(model: SimulatorRenderModel, pinned: ReadonlySet<number>): Uint32Array | null {
  if (pinned.size === 0) return null;
  const nodes = new Set<number>();
  for (const triangle of pinned) {
    for (let corner = 0; corner < 3; corner += 1) {
      const node = model.indices[triangle * 3 + corner];
      if (node !== undefined) nodes.add(node);
    }
  }
  return nodes.size > 0 ? Uint32Array.from(nodes) : null;
}

export function normalizeVector(vector: { x: number; y: number; z: number }): {
  x: number;
  y: number;
  z: number;
} {
  const length = Math.hypot(vector.x, vector.y, vector.z);
  if (length < 0.0001) return { x: 0, y: 0, z: 1 };
  return {
    x: vector.x / length,
    y: vector.y / length,
    z: vector.z / length,
  };
}

function projectPositions(
  positions: Float32Array,
  view: SimulatorView,
  center: readonly [number, number, number]
): ProjectedPoint[] {
  const points: ProjectedPoint[] = [];
  // The same matrix the GPU path is handed, rather than a sixth transcription of
  // the yaw/pitch products — a machine without WebGL2 draws through here, and
  // "the fallback is the same view" has to be structural, not remembered.
  const m = viewRotationFor(view);

  for (let index = 0; index < positions.length; index += 3) {
    const dx = (positions[index] ?? 0) - center[0];
    const dy = (positions[index + 1] ?? 0) - center[1];
    const dz = (positions[index + 2] ?? 0) - center[2];
    points.push({
      x: m[0] * dx + m[1] * dy + m[2] * dz,
      y: m[3] * dx + m[4] * dy + m[5] * dz,
      depth: m[6] * dx + m[7] * dy + m[8] * dz,
    });
  }
  return points;
}

interface OrderedTriangle {
  faceIndex: number;
  vertices: [number, number, number];
}

interface SimulatorPalette {
  canvas: string;
  mountain: string;
  valley: string;
  border: string;
  flat: string;
  highlight: string;
  highlightFace: string;
  highlightFaceRgb: Rgb;
  /** The pinned faces' tint and how far toward it, from the render settings the GPU uses. */
  pinnedRgb: Rgb;
  pinnedMix: number;
  /** The two sides of the paper as 0..1 channels, the form the shade band multiplies. */
  paperFront: Vec3Like;
  paperBack: Vec3Like;
  /** Where the light comes from, in view space; the same vector the GPU and SVG paths shade with. */
  lightDir: Vec3Like;
  /** How much of the shading band the light applies, as the GPU and SVG paths apply it. */
  lightStrength: number | undefined;
  /**
   * Device-pixel width by crease kind in this frame, indexed by assignment
   * code — the widths the shader gets, shrunk as it shrinks them, so every
   * path draws each pen at its own width.
   */
  widthsPx: readonly [number, number, number, number];
  /** Dash runs by crease kind, or null for solid. Same values the shader gets. */
  dash: CreaseDash | undefined;
  /** The auxiliary crease pen, drawn only when {@link showAux}. */
  aux: string;
  showAux: boolean;
  /** How far a crease end that retreats does, in device px; 0 draws to the ends. */
  erodePx: number;
  /** The unfolded sheet's extent in device px, what the shortest aux crease drawn is a share of. */
  sheetPx: number;
}

/**
 * The palette this rasterizer indexes into, derived from the shared
 * {@link SimulatorPaint} rather than resolved here.
 *
 * It used to read its own colours from CSS, and disagreed with the GPU and SVG
 * renderers: mountains came from `--status-danger` against their `#db1f24`, and
 * valleys from `--accent-primary` — teal — against their blue. A fold profile
 * forces this path even on a machine with WebGL2, so that was what every segment
 * and sequence-step simulation actually drew.
 */
function paletteFrom(paint: SimulatorPaint, width: number, height: number): SimulatorPalette {
  const { render, chrome } = paint;
  // An inline window's frame shrink, as the GPU pass applies it: every kind
  // of line thinner alike below the window's reference edge.
  const shrink = creaseFrameScale(render, width, height);
  const [edge, mountain, valley, aux] = creaseWidthsPx(render);
  return {
    canvas: chrome.canvas,
    mountain: renderColorToCss(render.mountainColor),
    valley: renderColorToCss(render.valleyColor),
    border: renderColorToCss(render.borderColor),
    flat: chrome.flat,
    highlight: chrome.highlight,
    highlightFace: 'rgb(240 198 116 / 0.3)',
    highlightFaceRgb: chrome.highlightFaceRgb,
    pinnedRgb: renderColorToRgb(render.highlightColor ?? DEFAULT_HIGHLIGHT_COLOR),
    pinnedMix: render.highlightMix ?? DEFAULT_HIGHLIGHT_MIX,
    paperFront: render.frontColor,
    paperBack: render.backColor,
    lightDir: render.lightDir,
    lightStrength: render.lightStrength,
    widthsPx: [edge * shrink, mountain * shrink, valley * shrink, aux * shrink],
    dash: render.creaseDash,
    aux: renderColorToCss(render.auxColor ?? render.borderColor),
    showAux: render.showAux ?? false,
    // Set per frame, once the camera's scale is known.
    erodePx: 0,
    sheetPx: 0,
  };
}

/**
 * The pen an edge draws with at `widthScale` of its declared width, or null
 * for an edge this pass leaves out: a facet edge, which nothing drew, and an
 * auxiliary crease the style hides. As the GPU edge pass reads the codes.
 */
function edgeInk(
  code: number,
  assignment: string | undefined,
  palette: SimulatorPalette,
  widthScale: number
): { color: string; width: number; dash: readonly number[] | null } | null {
  if (code === EDGE_CODE.facet) return null;
  if (code === EDGE_CODE.aux) {
    if (!palette.showAux) return null;
    return {
      color: palette.aux,
      width: Math.max(0.5, palette.widthsPx[EDGE_CODE.aux] * widthScale),
      dash: palette.dash?.aux ?? null,
    };
  }
  // Border, mountain or valley: each code is its own pen's width, as the GPU
  // edge pass indexes it.
  const widthPx = palette.widthsPx[code] ?? palette.widthsPx[EDGE_CODE.border];
  return {
    color: edgeColor(assignment, palette),
    width: Math.max(0.5, widthPx * widthScale),
    dash: edgeDash(assignment, palette),
  };
}

/**
 * Where on screen the ink of an edge, drawn from its vertex `from` to `to`,
 * starts and ends; null for none of it. The edge's own ends, but for an aux
 * crease: the pull at its ends and the shortest one drawn are the crease's,
 * which this edge may be a piece of (`auxEdgeInk`), as the GPU pass has it.
 * Taken before the edge is cut into visible pieces, whose ends are nobody's
 * boundary.
 */
function inkEnds(
  model: SimulatorRenderModel,
  edgeIndex: number,
  from: number,
  to: number,
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  palette: SimulatorPalette
): [ProjectedPoint, ProjectedPoint] | null {
  const place = (vertex: number): ProjectedPoint => {
    const point = projected[vertex] ?? { x: 0, y: 0, depth: 0 };
    return { ...map(point), depth: point.depth };
  };
  const a = place(from);
  const b = place(to);
  if (model.edgeCodes[edgeIndex] !== EDGE_CODE.aux) return [a, b];
  const run = creaseRunAt(model.creaseRuns, edgeIndex);
  const span = auxEdgeInk(
    Math.hypot(b.x - a.x, b.y - a.y),
    model.edgesVertices[edgeIndex]?.[0] === from ? run : reversedRun(run),
    palette.erodePx,
    palette.sheetPx
  );
  if (!span) return null;
  const at = (t: number): ProjectedPoint => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    depth: a.depth + (b.depth - a.depth) * t,
  });
  return [at(span[0]), at(span[1])];
}

function triangleOrder(indices: Uint32Array, projected: ProjectedPoint[]): OrderedTriangle[] {
  const triangles: OrderedTriangle[] = [];
  for (let index = 0; index < indices.length; index += 3) {
    triangles.push({
      faceIndex: Math.floor(index / 3),
      vertices: [indices[index] ?? 0, indices[index + 1] ?? 0, indices[index + 2] ?? 0],
    });
  }
  return triangles.sort((a, b) => averageDepth(a, projected) - averageDepth(b, projected));
}

function averageDepth(triangle: OrderedTriangle, projected: ProjectedPoint[]): number {
  return (
    triangle.vertices.reduce((total, vertex) => total + (projected[vertex]?.depth ?? 0), 0) / 3
  );
}

function drawPaperFacesWithDepth(
  ctx: CanvasRenderingContext2D,
  model: SimulatorRenderModel,
  frame: SimulatorFrameView,
  triangles: OrderedTriangle[],
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  width: number,
  height: number,
  palette: SimulatorPalette,
  highlights: SimulatorHighlights,
  lighting: boolean
): DepthSurface | null {
  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, width, height);
  } catch {
    return null;
  }

  const depths = new Float32Array(width * height);
  depths.fill(-Infinity);

  for (const triangle of triangles) {
    const points = triangle.vertices.map((vertex) => {
      const projectedPoint = projected[vertex] ?? { x: 0, y: 0, depth: 0 };
      const screen = map(projectedPoint);
      return {
        ...projectedPoint,
        sx: screen.x,
        sy: screen.y,
      };
    }) as [ScreenPoint, ScreenPoint, ScreenPoint];
    const color = triangleRasterColor(
      triangle.vertices,
      highlights.faces.has(triangle.faceIndex),
      highlights.pinned.has(triangle.faceIndex),
      palette,
      projected,
      lighting
    );
    rasterizeDepthTriangle(imageData, depths, width, height, points, color);
  }

  ctx.putImageData(imageData, 0, 0);
  return { depths, width, height };
}

function rasterizeDepthTriangle(
  imageData: ImageData,
  depths: Float32Array,
  width: number,
  height: number,
  points: [ScreenPoint, ScreenPoint, ScreenPoint],
  color: [number, number, number, number]
): void {
  const [a, b, c] = points;
  const area = edgeFunction(a, b, c);
  if (Math.abs(area) < 0.0001) return;

  const minX = clamp(Math.floor(Math.min(a.sx, b.sx, c.sx)), 0, width - 1);
  const maxX = clamp(Math.ceil(Math.max(a.sx, b.sx, c.sx)), 0, width - 1);
  const minY = clamp(Math.floor(Math.min(a.sy, b.sy, c.sy)), 0, height - 1);
  const maxY = clamp(Math.ceil(Math.max(a.sy, b.sy, c.sy)), 0, height - 1);
  const data = imageData.data;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const sample = { sx: x + 0.5, sy: y + 0.5 };
      const w0 = edgeFunction(b, c, sample);
      const w1 = edgeFunction(c, a, sample);
      const w2 = edgeFunction(a, b, sample);
      const inside =
        area > 0
          ? w0 >= -0.001 && w1 >= -0.001 && w2 >= -0.001
          : w0 <= 0.001 && w1 <= 0.001 && w2 <= 0.001;
      if (!inside) continue;

      const n0 = w0 / area;
      const n1 = w1 / area;
      const n2 = w2 / area;
      const depth = n0 * a.depth + n1 * b.depth + n2 * c.depth;
      const pixelIndex = y * width + x;
      if (depth < (depths[pixelIndex] ?? -Infinity)) continue;

      depths[pixelIndex] = depth;
      const offset = pixelIndex * 4;
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = color[3];
    }
  }
}

function edgeFunction(
  a: Pick<ScreenPoint, 'sx' | 'sy'>,
  b: Pick<ScreenPoint, 'sx' | 'sy'>,
  point: Pick<ScreenPoint, 'sx' | 'sy'>
): number {
  return (point.sx - a.sx) * (b.sy - a.sy) - (point.sy - a.sy) * (b.sx - a.sx);
}

// The paper is two-tone: the colored (front) side shows when a face's screen
// winding matches PAPER_FRONT_WINDING; folded-over faces reveal the light back.
// Flip this if the flat sheet renders white instead of colored.
const PAPER_FRONT_WINDING: 1 | -1 = 1;

function triangleFaceColor(
  triangle: number[],
  projected: ProjectedPoint[],
  palette: SimulatorPalette
): Vec3Like {
  const a = projected[triangle[0]];
  const b = projected[triangle[1]];
  const c = projected[triangle[2]];
  if (!a || !b || !c) return palette.paperFront;
  const winding = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return winding * PAPER_FRONT_WINDING >= 0 ? palette.paperFront : palette.paperBack;
}

/**
 * A face's paper colour under the light, as 0..255 channels. The shade band is
 * the one the GPU and SVG renderers use (`shadeFor`), applied the way the
 * framebuffer applies it — multiplied and clamped, so a face square to the
 * light saturates rather than washing toward white.
 */
function triangleShadedRgb(
  triangle: number[],
  projected: ProjectedPoint[],
  palette: SimulatorPalette,
  lighting: boolean
): Rgb {
  const base = triangleFaceColor(triangle, projected, palette);
  const normal = triangleNormal(triangle, projected);
  // This view has no perspective, so the normal's own depth is the winding on screen.
  const shade = lighting
    ? shadeFor(shownNormal(normal, normal[2]), palette.lightDir, palette.lightStrength)
    : 1;
  return renderColorToRgb(shadeColor(base, shade));
}

function triangleColor(
  triangle: number[],
  palette: SimulatorPalette,
  alpha = 1,
  projected?: ProjectedPoint[],
  lighting = false
): string {
  const [r, g, b] = projected
    ? triangleShadedRgb(triangle, projected, palette, lighting)
    : renderColorToRgb(palette.paperFront);
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;
}

function triangleRasterColor(
  triangle: number[],
  highlighted: boolean,
  pinned: boolean,
  palette: SimulatorPalette,
  projected: ProjectedPoint[],
  lighting: boolean
): [number, number, number, number] {
  const shaded = triangleShadedRgb(triangle, projected, palette, lighting);
  const tinted = pinned ? blendRgb(shaded, palette.pinnedRgb, palette.pinnedMix) : shaded;
  const rgb = highlighted ? blendRgb(tinted, palette.highlightFaceRgb, 0.3) : tinted;
  return [rgb[0], rgb[1], rgb[2], 255];
}

/**
 * The view-space normal of a projected triangle, unnormalised — `shadeFor`
 * normalises, and treats a sliver's near-zero cross product as unlit.
 */
function triangleNormal(triangle: number[], projected: ProjectedPoint[]): Vec3Like {
  const a = projected[triangle[0]];
  const b = projected[triangle[1]];
  const c = projected[triangle[2]];
  if (!a || !b || !c) return [0, 0, 0];
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.depth - a.depth;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.depth - a.depth;
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

function blendRgb(
  base: [number, number, number],
  overlay: [number, number, number],
  alpha: number
): [number, number, number] {
  return [
    Math.round(base[0] * (1 - alpha) + overlay[0] * alpha),
    Math.round(base[1] * (1 - alpha) + overlay[1] * alpha),
    Math.round(base[2] * (1 - alpha) + overlay[2] * alpha),
  ];
}

function drawTriangleEdges(
  ctx: CanvasRenderingContext2D,
  model: SimulatorRenderModel,
  triangle: OrderedTriangle,
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  dpr: number,
  alpha: number,
  palette: SimulatorPalette,
  highlights: SimulatorHighlights
): void {
  const faceEdges = model.facesEdges[triangle.faceIndex] ?? [];
  const pairs: Array<[number, number]> = [
    [triangle.vertices[0], triangle.vertices[1]],
    [triangle.vertices[1], triangle.vertices[2]],
    [triangle.vertices[2], triangle.vertices[0]],
  ];
  ctx.setLineDash([]);
  pairs.forEach(([from, to], side) => {
    drawEdgeSegment(
      ctx,
      model,
      projected,
      map,
      from,
      to,
      faceEdges[side] ?? findEdge(model.edgesVertices, from, to),
      alpha,
      palette,
      highlights,
      dpr,
      0.85
    );
  });
  // Aux lines drawn on this triangle go down with it, in its place in the
  // painter's order, so the paper in front still covers them.
  for (const edge of model.trianglePieces?.get(triangle.faceIndex) ?? []) {
    const [from, to] = model.edgesVertices[edge]!;
    drawEdgeSegment(
      ctx,
      model,
      projected,
      map,
      from,
      to,
      edge,
      alpha,
      palette,
      highlights,
      dpr,
      0.85
    );
  }
}

/** Every edge, front and back alike: the wireframe drawn when faces are off. */
function drawAllEdges(
  ctx: CanvasRenderingContext2D,
  model: SimulatorRenderModel,
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  dpr: number,
  alpha: number,
  palette: SimulatorPalette,
  highlights: SimulatorHighlights
): void {
  ctx.setLineDash([]);
  // Thinner than the visible-edge pass over faces, which keeps a wireframe of
  // every layer from reading as one solid mass. `drawEdgeSegment` applies each
  // crease kind's own pen and dash pattern per edge.
  model.edgesVertices.forEach((edge, index) => {
    drawEdgeSegment(
      ctx,
      model,
      projected,
      map,
      edge[0],
      edge[1],
      index,
      alpha,
      palette,
      highlights,
      dpr,
      0.7
    );
  });
  ctx.setLineDash([]);
}

function drawVisibleEdges(
  ctx: CanvasRenderingContext2D,
  model: SimulatorRenderModel,
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  dpr: number,
  alpha: number,
  palette: SimulatorPalette,
  highlights: SimulatorHighlights,
  depthSurface: DepthSurface
): void {
  ctx.setLineDash([]);
  model.edgesVertices.forEach((edge, index) => {
    drawVisibleEdgeSegment(
      ctx,
      model,
      projected,
      map,
      edge[0],
      edge[1],
      index,
      alpha,
      palette,
      highlights,
      dpr,
      depthSurface
    );
  });
}

function drawEdgeSegment(
  ctx: CanvasRenderingContext2D,
  model: SimulatorRenderModel,
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  from: number,
  to: number,
  edgeIndex: number,
  alpha: number,
  palette: SimulatorPalette,
  highlights: SimulatorHighlights,
  dpr: number,
  widthScale: number
): void {
  const assignment = model.edgesAssignment[edgeIndex];
  const ink = edgeInk(
    model.edgeCodes[edgeIndex] ?? EDGE_CODE.border,
    assignment,
    palette,
    widthScale
  );
  if (!ink) return;
  const ends = inkEnds(model, edgeIndex, from, to, projected, map, palette);
  if (!ends) return;
  const [a, b] = ends;
  const highlighted = highlights.creases.has(edgeIndex);
  const previousLineWidth = ctx.lineWidth;
  ctx.lineWidth = ink.width;
  if (!highlighted) applyEdgeDash(ctx, ink.dash);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = highlighted ? palette.highlight : ink.color;
  ctx.globalAlpha = highlighted ? 1 : edgeAlpha(assignment, alpha);
  if (highlighted) ctx.lineWidth = Math.max(ctx.lineWidth, dpr * 3);
  ctx.stroke();
  ctx.lineWidth = previousLineWidth;
  ctx.globalAlpha = 1;
}

function drawVisibleEdgeSegment(
  ctx: CanvasRenderingContext2D,
  model: SimulatorRenderModel,
  projected: ProjectedPoint[],
  map: (point: ProjectedPoint) => { x: number; y: number },
  from: number,
  to: number,
  edgeIndex: number,
  alpha: number,
  palette: SimulatorPalette,
  highlights: SimulatorHighlights,
  dpr: number,
  depthSurface: DepthSurface
): void {
  const assignment = model.edgesAssignment[edgeIndex];
  const ink = edgeInk(model.edgeCodes[edgeIndex] ?? EDGE_CODE.border, assignment, palette, 1);
  if (!ink) return;
  const ends = inkEnds(model, edgeIndex, from, to, projected, map, palette);
  if (!ends) return;
  const [a, b] = ends;
  const highlighted = highlights.creases.has(edgeIndex);
  const previousLineWidth = ctx.lineWidth;
  ctx.lineWidth = ink.width;
  if (!highlighted) applyEdgeDash(ctx, ink.dash);
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
  let segmentStart: { x: number; y: number } | null = null;
  let previousVisible: { x: number; y: number } | null = null;

  ctx.strokeStyle = highlighted ? palette.highlight : ink.color;
  ctx.globalAlpha = highlighted ? 1 : edgeAlpha(assignment, alpha);
  if (highlighted) ctx.lineWidth = Math.max(ctx.lineWidth, dpr * 3);

  const flushSegment = () => {
    if (!segmentStart || !previousVisible) return;
    ctx.beginPath();
    ctx.moveTo(segmentStart.x, segmentStart.y);
    ctx.lineTo(previousVisible.x, previousVisible.y);
    ctx.stroke();
  };

  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const point = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      depth: a.depth + (b.depth - a.depth) * t,
    };
    if (edgePointIsVisible(point, depthSurface)) {
      segmentStart ??= point;
      previousVisible = point;
    } else {
      flushSegment();
      segmentStart = null;
      previousVisible = null;
    }
  }
  flushSegment();

  ctx.lineWidth = previousLineWidth;
  ctx.globalAlpha = 1;
}

function edgePointIsVisible(
  point: { x: number; y: number; depth: number },
  depthSurface: DepthSurface
): boolean {
  const x = Math.round(point.x);
  const y = Math.round(point.y);
  if (x < 0 || y < 0 || x >= depthSurface.width || y >= depthSurface.height) return false;
  const surfaceDepth = depthSurface.depths[y * depthSurface.width + x];
  if (surfaceDepth === undefined || !Number.isFinite(surfaceDepth)) return true;
  return point.depth >= surfaceDepth - PAPER_EDGE_DEPTH_EPSILON;
}

function findEdge(edges: [number, number][], from: number, to: number): number {
  return edges.findIndex(
    (edge) => (edge[0] === from && edge[1] === to) || (edge[0] === to && edge[1] === from)
  );
}

/** The crease kind's dash pattern, or null for solid. */
function edgeDash(
  assignment: string | undefined,
  palette: SimulatorPalette
): readonly number[] | null {
  const dash = palette.dash;
  if (!dash) return null;
  return assignment === 'M' ? dash.mountain : assignment === 'V' ? dash.valley : dash.border;
}

/**
 * Apply an edge's dash pattern.
 *
 * A highlighted crease stays solid: the sequence highlight is a different
 * signal, and dashing it would make it read as a hidden line instead.
 */
function applyEdgeDash(ctx: CanvasRenderingContext2D, pattern: readonly number[] | null): void {
  ctx.setLineDash(pattern ? [...pattern] : []);
}

function edgeColor(assignment: string | undefined, palette: SimulatorPalette): string {
  if (assignment === 'M') return palette.mountain;
  if (assignment === 'V') return palette.valley;
  if (assignment === 'B') return palette.border;
  return palette.flat;
}

function edgeAlpha(assignment: string | undefined, alpha: number): number {
  // An auxiliary crease used to be dimmed here; it draws in its own pen now,
  // at the pass's alpha, as the GPU pass draws it.
  if (!assignment) return alpha * 0.32;
  return alpha;
}
