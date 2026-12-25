import { hasConnectedDrawing } from '../../layer-spread/connectedScene';
import { spreadGeometry } from '../../layer-spread/spreadGeometry';
import earcut from 'earcut';
import type {
  PaperFaceItem,
  PaperLineItem,
  PaperLineRole,
  PaperScene,
  ScenePoint,
} from '@treemaker/origami-simulator';
import { CP_PAPER_RECT, cpModelToSvg } from '../../lib/creasePatternViewport';
import {
  DEFAULT_PAPER_STYLE,
  PT_TO_CSS_PX,
  type Hex,
  type PaperStyle,
  type Pen,
} from '../../lib/paper/paperStyle';
import {
  PAPER_STYLE_POLICIES,
  hexToUnitRgb,
  surfacePaperStyle,
  type SurfaceStylePolicy,
} from '../../lib/paper/paperStyleResolve';
import {
  erodeLine,
  figureDrawsLine,
  faceOutlineLines,
  paperFaceFill,
  penDashPt,
  penForRole,
} from '../../lib/paper/paperSvg';
import { withWholeCreases } from '../../lib/paper/wholeCreases';
import { IDENTITY_FOLDED_PLACEMENT } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type {
  FoldedFigurePlacement,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedRenderEdge,
  OristudioCpFoldedRenderGeometry,
  OristudioCpFoldedRenderPathCommand,
  OristudioCpFoldedRenderPrimitive,
  OristudioCpFoldedRenderSnapshot,
  OristudioCpRgbaColor,
} from '../../engine/oristudioCpTypes';
import {
  MAX_SHADOW_EDGES,
  SHADOW_REACH_RATIO,
  shadowStepReach,
} from '../folded/foldedShadowProfile';
import type { Aabb } from '../picking/lineHitIndex';
import {
  CANVAS_OBJECT_GAP,
  boxAabbInFrame,
  firstFreeSlotBeside,
  pointFromFrame,
  pointToFrame,
  type BesideAnchor,
} from '../canvasObjects/placeBesideCp';
import {
  MAX_DASH_RUNS,
  MAX_DASH_SLOTS,
  type FillGeometry,
  type FoldedGeometry,
  type Rgba,
  type ShadowGeometry,
} from '../renderer/types';
import { folded3dFrameHalfSide } from '../../paper3d/folded3dFrame';
import { folded3dStylePlan } from '../../paper3d/folded3dStyle';
import type { FoldedFlatAuxSegment } from '../folded/foldedFlatAux';
import { foldedFigureSpreadReach } from '../folded/foldedFigureSpreadReach';
import { foldedFigureSpreadPlacement } from '../folded/foldedFigureSpreadFrame';
import type { SpreadGeometry } from '../renderer/programs/spreadProgram';
import type { FoldedSpreadLayer } from '../renderer/types';

/** Steps used to flatten quadratic/cubic path curves into polylines. */
const CURVE_STEPS = 12;
/** Points used to tessellate an ellipse. */
const ELLIPSE_STEPS = 48;
/**
 * Every folded stroke's width multiplier, before the per-figure pen.
 *
 * The kernel stamps Oriedita's Java2D `BasicStroke` width on each stroke —
 * 1.2 with anti-alias, 1.0 without — which upstream is a screen pixel and
 * not a pen. The folded channel draws with the paper style's edge pen
 * instead: the frame's `foldedStrokeWidthPx` is device px *per pt* and
 * {@link cpFoldedToScene} multiplies in each figure's effective pen width in
 * pt, so the kernel's number is not read at all (D6, D10 in
 * `implementation-plans/unified-paper-style-and-export.md`).
 */
const KERNEL_STROKE_WIDTH_MUL = 1;

/** A stroke with no pattern: slot 0, which the program draws solid. */
const SOLID_STROKE = { slot: 0, phase: 0 } as const;

function normColor(c: OristudioCpRgbaColor): Rgba {
  return [c.red / 255, c.green / 255, c.blue / 255, c.alpha / 255];
}

function flattenQuad(from: Point, control: Point, to: Point, out: Point[]): void {
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    out.push({
      x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
    });
  }
}

function flattenCubic(from: Point, c1: Point, c2: Point, to: Point, out: Point[]): void {
  for (let i = 1; i <= CURVE_STEPS; i++) {
    const t = i / CURVE_STEPS;
    const u = 1 - t;
    out.push({
      x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
      y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
    });
  }
}

/** Flatten path commands into subpaths (one polyline per `move_to`). */
function pathSubpaths(commands: readonly OristudioCpFoldedRenderPathCommand[]): Point[][] {
  const subpaths: Point[][] = [];
  let current: Point[] = [];
  let cursor: Point = { x: 0, y: 0 };
  const start = () => {
    if (current.length > 0) subpaths.push(current);
    current = [];
  };
  for (const cmd of commands) {
    switch (cmd.command) {
      case 'move_to':
        start();
        cursor = cmd.point;
        current.push(cursor);
        break;
      case 'line_to':
        cursor = cmd.point;
        current.push(cursor);
        break;
      case 'quad_to':
        flattenQuad(cursor, cmd.control, cmd.point, current);
        cursor = cmd.point;
        break;
      case 'cubic_to':
        flattenCubic(cursor, cmd.control_1, cmd.control_2, cmd.point, current);
        cursor = cmd.point;
        break;
      case 'close':
        if (current.length > 0) current.push(current[0]);
        break;
    }
  }
  if (current.length > 0) subpaths.push(current);
  return subpaths;
}

function ellipsePoints(x: number, y: number, width: number, height: number): Point[] {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const rx = width / 2;
  const ry = height / 2;
  const points: Point[] = [];
  for (let i = 0; i < ELLIPSE_STEPS; i++) {
    const a = (i / ELLIPSE_STEPS) * Math.PI * 2;
    points.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return points;
}

/** Decompose a primitive's geometry into subpaths (local coords). */
function geometrySubpaths(geometry: OristudioCpFoldedRenderGeometry): Point[][] {
  switch (geometry.kind) {
    case 'polygon':
      return [geometry.points];
    case 'segment':
      return [[geometry.from, geometry.to]];
    case 'rect':
      return [
        [
          { x: geometry.x, y: geometry.y },
          { x: geometry.x + geometry.width, y: geometry.y },
          { x: geometry.x + geometry.width, y: geometry.y + geometry.height },
          { x: geometry.x, y: geometry.y + geometry.height },
        ],
      ];
    case 'ellipse':
      return [ellipsePoints(geometry.x, geometry.y, geometry.width, geometry.height)];
    case 'path':
      return pathSubpaths(geometry.commands);
    case 'text':
      return [];
    default:
      return [];
  }
}

/** Earcut over a flat `[x, y, ...]` ring; empty for anything under a triangle. */
function triangulate(flat: number[]): number[] {
  return flat.length < 6 ? [] : earcut(flat);
}

/** One casting-outline segment in user coordinates, with its ledge height. */
export interface ShadowEdge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Sheets tall, ≥ 1; see `shadowStepReach`. */
  step: number;
}

/** The tallest ledge the edge table can record; anything above casts like this. */
const MAX_EDGE_STEP = 255;

function shadowEdgeToUser(
  edge: OristudioCpFoldedRenderEdge,
  toUser: (point: Point) => Point
): ShadowEdge {
  const a = toUser(edge.from);
  const b = toUser(edge.to);
  return {
    ax: a.x,
    ay: a.y,
    bx: b.x,
    by: b.y,
    step: Math.min(MAX_EDGE_STEP, Math.max(1, Math.round(edge.step))),
  };
}

/**
 * The casting edges that can reach `ring`: those whose box comes within their
 * own reach of the ring's box, nearest first when there are too many.
 *
 * Reach is each edge's — a taller ledge casts further — measured with
 * {@link SHADOW_REACH_RATIO}, where the curve is already below anything an
 * 8-bit alpha shows, so an edge outside it would change no pixel of this
 * polygon: dropping it costs nothing and keeps the per-fragment loop short.
 */
export function occluderEdgesNear(
  ring: readonly Point[],
  edges: readonly ShadowEdge[],
  width: number
): ShadowEdge[] {
  if (ring.length < 3) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const near = edges.filter((e) => {
    const reach = width * shadowStepReach(e.step) * SHADOW_REACH_RATIO;
    return (
      Math.min(e.ax, e.bx) <= maxX + reach &&
      Math.max(e.ax, e.bx) >= minX - reach &&
      Math.min(e.ay, e.by) <= maxY + reach &&
      Math.max(e.ay, e.by) >= minY - reach
    );
  });
  if (near.length <= MAX_SHADOW_EDGES) return near;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return near
    .map((edge) => ({ edge, d: segmentDistance(cx, cy, edge) }))
    .sort((l, r) => l.d - r.d)
    .slice(0, MAX_SHADOW_EDGES)
    .map((entry) => entry.edge);
}

function segmentDistance(px: number, py: number, e: ShadowEdge): number {
  const dx = e.bx - e.ax;
  const dy = e.by - e.ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - e.ax) * dx + (py - e.ay) * dy) / len2)) : 0;
  return Math.hypot(px - (e.ax + dx * t), py - (e.ay + dy * t));
}

/** Accumulates GPU-ready fill triangles and edge strokes across all figures. */
/**
 * Whether `inner` lies inside `outer`, rings of one even-odd set, which never
 * cross: read at a vertex of `inner` off `outer`'s boundary, since a ring
 * that only shares edges with another has vertices on it. A ring with no such
 * vertex traces `outer` itself and is not inside it.
 */
function ringInside(inner: readonly Point[], outer: readonly Point[]): boolean {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of outer) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const tolerance = 1e-9 * Math.max(maxX - minX, maxY - minY, 1);
  for (const point of inner) {
    if (onRing(outer, point, tolerance)) continue;
    return pointInRing(outer, point);
  }
  return false;
}

function onRing(ring: readonly Point[], point: Point, tolerance: number): boolean {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[j]!;
    const b = ring[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const t = length2 > 0 ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2 : 0;
    const clamped = Math.min(1, Math.max(0, t));
    if (Math.hypot(point.x - (a.x + dx * clamped), point.y - (a.y + dy * clamped)) <= tolerance)
      return true;
  }
  return false;
}

/** Even-odd containment of `point` in `ring`. */
function pointInRing(ring: readonly Point[], point: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * A stroke geometry's dash patterns, each once: the slot a pattern draws in is
 * shared with any equal pattern already here, and 0 — solid — once the
 * program's {@link MAX_DASH_SLOTS} are taken. One geometry carries one table,
 * so every figure on the channel shares this one.
 */
export class DashTable {
  readonly patterns: number[][] = [];
  private readonly slots = new Map<string, number>();

  slot(runs: readonly number[]): number {
    const key = runs.join(',');
    const known = this.slots.get(key);
    if (known !== undefined) return known;
    if (this.patterns.length >= MAX_DASH_SLOTS) return 0;
    this.patterns.push([...runs]);
    this.slots.set(key, this.patterns.length);
    return this.patterns.length;
  }
}

class FoldedBuilder {
  fillPos: number[] = [];
  fillColor: number[] = [];
  strokeA: number[] = [];
  strokeB: number[] = [];
  strokeColor: number[] = [];
  strokeWidthMul: number[] = [];
  /**
   * Draw order per emitted vertex / segment, in `[0, 1]` with 0 farthest.
   *
   * Set by the caller before each primitive via {@link depth}; the two `add*`
   * methods just stamp whatever is current onto everything they emit. That keeps
   * the depth alongside the geometry it belongs to without threading a parameter
   * through every call.
   */
  fillDepth: number[] = [];
  strokeDepth: number[] = [];
  /** The order stamped onto the next primitive. */
  depth = 0;

  /** Per segment, a slot in {@link dashes} as `StrokeGeometry.dashSlot` numbers it: 0 solid. */
  strokeDashSlot: number[] = [];
  /** Per segment, the user units of its pattern before its start: `StrokeGeometry.dashPhase`. */
  strokeDashPhase: number[] = [];
  /** The patterns the slots name. */
  readonly dashes = new DashTable();

  /** Layer shadows: see {@link ShadowGeometry}. Edge runs index `shadowEdges`. */
  shadowPos: number[] = [];
  shadowDepth: number[] = [];
  shadowEdgeRange: number[] = [];
  shadowFalloff: number[] = [];
  shadowEdges: number[] = [];
  shadowEdgeSteps: number[] = [];

  addFillRing(ring: Point[], color: Rgba): void {
    const flat: number[] = [];
    for (const p of ring) flat.push(p.x, p.y);
    for (const i of triangulate(flat)) {
      this.fillPos.push(flat[i * 2], flat[i * 2 + 1]);
      this.fillColor.push(color[0], color[1], color[2], color[3]);
      this.fillDepth.push(this.depth);
    }
  }

  /**
   * A face's region: its rings as one even-odd set — the shape
   * {@link PaperFaceItem.rings} carries and the painter writes as a single
   * `fill-rule="evenodd"` path, so disjoint pieces and holes alike. A ring
   * inside an even number of the others outlines a piece, triangulated with
   * the rings directly inside it cut out as holes.
   */
  addFillRegion(rings: readonly (readonly Point[])[], color: Rgba): void {
    const usable = rings.filter((ring) => ring.length >= 3);
    if (usable.length === 0) return;
    if (usable.length === 1) {
      this.addFillRing([...usable[0]!], color);
      return;
    }
    const within = (inner: number, outer: number): boolean =>
      inner !== outer && ringInside(usable[inner]!, usable[outer]!);
    const depth = usable.map((_, i) => usable.filter((__, j) => within(i, j)).length);
    usable.forEach((outline, i) => {
      if (depth[i]! % 2 !== 0) return;
      const holes = usable.filter((_, j) => depth[j] === depth[i]! + 1 && within(j, i));
      const flat: number[] = [];
      const starts: number[] = [];
      for (const [index, ring] of [outline, ...holes].entries()) {
        if (index > 0) starts.push(flat.length / 2);
        for (const p of ring) flat.push(p.x, p.y);
      }
      for (const v of earcut(flat, starts)) {
        this.fillPos.push(flat[v * 2]!, flat[v * 2 + 1]!);
        this.fillColor.push(color[0], color[1], color[2], color[3]);
        this.fillDepth.push(this.depth);
      }
    });
  }

  /**
   * Segments from one point to the next, solid unless `dash` names a slot;
   * a dashed polyline's pattern starts `dash.phase` user units before its
   * first point and runs on along it.
   */
  addStrokePolyline(
    points: Point[],
    color: Rgba,
    width: number,
    dash: { slot: number; phase: number } = SOLID_STROKE
  ): void {
    let phase = dash.phase;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      this.strokeA.push(a.x, a.y);
      this.strokeB.push(b.x, b.y);
      this.strokeColor.push(color[0], color[1], color[2], color[3]);
      this.strokeWidthMul.push(width);
      this.strokeDepth.push(this.depth);
      this.strokeDashSlot.push(dash.slot);
      this.strokeDashPhase.push(dash.slot === 0 ? 0 : phase);
      phase += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }

  /**
   * One receiving polygon of a layer shadow, shaded against the casting edges
   * that come within reach of it. A polygon nothing reaches draws nothing, and
   * that is most of a large region: the shadow only ever hugs its boundary.
   */
  addShadowRing(
    ring: Point[],
    edges: readonly ShadowEdge[],
    width: number,
    strength: number
  ): void {
    const near = occluderEdgesNear(ring, edges, width);
    if (near.length === 0) return;
    const start = this.shadowEdges.length / 4;
    for (const edge of near) {
      this.shadowEdges.push(edge.ax, edge.ay, edge.bx, edge.by);
      this.shadowEdgeSteps.push(edge.step);
    }
    const flat: number[] = [];
    for (const p of ring) flat.push(p.x, p.y);
    for (const i of triangulate(flat)) {
      this.shadowPos.push(flat[i * 2], flat[i * 2 + 1]);
      this.shadowDepth.push(this.depth);
      this.shadowEdgeRange.push(start, near.length);
      this.shadowFalloff.push(width, strength);
    }
  }

  build(): FoldedGeometry {
    return {
      fills: {
        position: new Float32Array(this.fillPos),
        color: new Float32Array(this.fillColor),
        count: this.fillPos.length / 2,
        depth: new Float32Array(this.fillDepth),
      },
      strokes: {
        a: new Float32Array(this.strokeA),
        b: new Float32Array(this.strokeB),
        color: new Float32Array(this.strokeColor),
        widthMul: new Float32Array(this.strokeWidthMul),
        count: this.strokeA.length / 2,
        depth: new Float32Array(this.strokeDepth),
      },
    };
  }

  /** Freeze into the cacheable local form, measuring the bbox over every vertex. */
  buildLocal(auxDepth: number): FoldedFigureLocalGeometry {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const measure = (x: number, y: number) => {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };
    for (let i = 0; i < this.fillPos.length; i += 2) measure(this.fillPos[i], this.fillPos[i + 1]);
    for (let i = 0; i < this.strokeA.length; i += 2) {
      measure(this.strokeA[i], this.strokeA[i + 1]);
      measure(this.strokeB[i], this.strokeB[i + 1]);
    }
    const bounds = Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
    return {
      fillPos: new Float32Array(this.fillPos),
      fillColor: new Float32Array(this.fillColor),
      strokeA: new Float32Array(this.strokeA),
      strokeB: new Float32Array(this.strokeB),
      strokeColor: new Float32Array(this.strokeColor),
      strokeWidthMul: new Float32Array(this.strokeWidthMul),
      fillDepth: new Float32Array(this.fillDepth),
      strokeDepth: new Float32Array(this.strokeDepth),
      strokeDashSlot: new Float32Array(this.strokeDashSlot),
      strokeDashPhase: new Float32Array(this.strokeDashPhase),
      dashPatterns: this.dashes.patterns,
      auxDepth,
      shadowPos: new Float32Array(this.shadowPos),
      shadowDepth: new Float32Array(this.shadowDepth),
      shadowEdgeRange: new Float32Array(this.shadowEdgeRange),
      shadowFalloff: new Float32Array(this.shadowFalloff),
      shadowEdges: new Float32Array(this.shadowEdges),
      shadowEdgeSteps: new Uint8Array(this.shadowEdgeSteps),
      bounds,
      center: bounds
        ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 }
        : { x: 0, y: 0 },
    };
  }
}

/**
 * One folded figure's geometry in its *local* user space — mapped through
 * {@link cpModelToSvg} but before any {@link FoldedFigurePlacement}.
 *
 * Curve flattening and earcut triangulation happen once per render snapshot and
 * are cached ({@link foldedFigureLocalGeometry}); a drag then only has to run a
 * similarity transform over these arrays, which is what keeps move/scale/rotate
 * cheap at pointer rate.
 */
export interface FoldedFigureLocalGeometry {
  fillPos: Float32Array;
  fillColor: Float32Array;
  strokeA: Float32Array;
  strokeB: Float32Array;
  strokeColor: Float32Array;
  strokeWidthMul: Float32Array;
  /**
   * Draw order within this figure, `[0, 1]` with 0 farthest — one per fill
   * vertex and one per stroke segment.
   *
   * The figure's primitives are emitted in `sequence` order, so this is just
   * that order made numeric. `cpFoldedToScene` rescales it into a per-figure
   * band so figures cannot interleave with each other.
   */
  fillDepth: Float32Array;
  strokeDepth: Float32Array;
  /**
   * Per stroke segment, its slot in {@link dashPatterns}: 0 solid, `i + 1`
   * pattern `i`, as `StrokeGeometry.dashSlot` numbers them. Only a stored
   * scene's dashed pens fill any; a render snapshot is solid.
   */
  strokeDashSlot: Float32Array;
  /**
   * Per stroke segment, the local user units of its pattern before its start —
   * `StrokeGeometry.dashPhase`, before the placement scales it.
   */
  strokeDashPhase: Float32Array;
  /**
   * The figure's own pattern table, CSS px runs for a stroke whose multiplier
   * is pt ({@link PT_TO_CSS_PX} CSS px each); `cpFoldedToScene` merges every
   * figure's into one.
   */
  dashPatterns: readonly (readonly number[])[];
  /**
   * Where the figure's aux creases go in that order: just above its last fill
   * and below whatever the drawer painted next, so a crease lies on its face
   * and the face's own edges are drawn over its ends.
   */
  auxDepth: number;
  /**
   * Layer shadows, laid out as {@link ShadowGeometry} but in local user coords,
   * with edge runs indexing this figure's own `shadowEdges`. The shadow covers
   * the same polygons as the fills, so it adds nothing to `bounds`.
   */
  shadowPos: Float32Array;
  shadowDepth: Float32Array;
  shadowEdgeRange: Float32Array;
  shadowFalloff: Float32Array;
  shadowEdges: Float32Array;
  shadowEdgeSteps: Uint8Array;
  /** Bounding box of every emitted vertex, local user coords. Null when empty. */
  bounds: Aabb | null;
  /** Centre of {@link bounds} — the pivot placement scales and rotates about. */
  center: Point;
}

/**
 * Everything it takes to draw a folded figure and say where it sits: the two
 * pictures a figure can carry, the placement that moves whichever it has, and
 * the display style, which is the one thing a stored scene does not carry —
 * a scene has no alpha, so X-ray is applied as the picture is inked.
 *
 * Narrower than the entry because that is the honest dependency — the box, the
 * pivot and the geometry do not read a figure's title, its handle or its
 * provenance, and a producer that has not finished building an entry can still
 * ask where its picture would go.
 */
export type FoldedFigureDrawing = Pick<
  OristudioCpFoldedFigureEntry,
  'renderSnapshot' | 'scene' | 'placement' | 'frameRadius' | 'displayStyle'
> &
  /**
   * Which figure and fold, when the drawing is a figure's: what its spread's
   * reach is looked up by (`folded/foldedFigureSpreadReach.ts`). A drawing
   * without them has the box of its flat picture.
   */
  Partial<Pick<OristudioCpFoldedFigureEntry, 'id' | 'snapshot'>>;

/**
 * A flat figure drawn with its layers spread, as `useFoldedFlatSpread` hands
 * it to {@link cpFoldedToScene}: built in the figure's spread frame — Edit's
 * paper map, then the figure's turn about `pivot` — and placed by the figure's
 * scale about `pivot`, then its offset (`folded/foldedFigureSpreadFrame.ts`).
 * It stands in for the figure's render snapshot, its aux overlay and its
 * shadows.
 */
export type FoldedFigureSpreadPicture =
  | {
      /** Default spread: drawn by the renderer's spread pass, in the figure's band. */
      kind: 'connected';
      geometry: SpreadGeometry;
      /** X-ray's see-through fills; null for paper. */
      xray: { faceAlpha: number } | null;
      pivot: Point;
    }
  | {
      /** Affine and Depth: a painter-ordered scene, inked on the folded channel as a stored scene is. */
      kind: 'scene';
      scene: PaperScene;
      /** Every face's fill alpha: 1 for paper, X-ray's below it. */
      faceAlpha: number;
      pivot: Point;
    };

/** A figure's aux creases as the folded channel strokes them. */
export interface FoldedFigureAuxStrokes {
  /** The pieces, in the render snapshot's coordinates (`foldedFlatAuxSegments`). */
  segments: readonly FoldedFlatAuxSegment[];
  /** The aux pen's colour, 0..1 channels. */
  color: Rgba;
  /**
   * The aux pen's width as a multiplier over the frame's `foldedStrokeWidthPx`
   * — device px per pt — so it is the pen's width in pt.
   */
  widthMul: number;
}

/**
 * Cache keyed by the render snapshot object. Snapshots are replaced wholesale
 * whenever the kernel re-renders a figure, so object identity is exactly the
 * right invalidation signal, and a `WeakMap` means a discarded snapshot's
 * geometry is collectable with it.
 */
const localGeometryCache = new WeakMap<
  OristudioCpFoldedRenderSnapshot,
  FoldedFigureLocalGeometry
>();

/**
 * Flatten + triangulate one figure's render snapshot into local user space,
 * memoized on the snapshot's identity. Primitives are emitted in `sequence`
 * order so overlapping, semi-transparent facets composite correctly.
 *
 * Only `color` and `layer_shadow` paints draw; text, textures and paints this
 * renderer has no reading for are skipped, as the SVG export skips them.
 */
export function foldedFigureLocalGeometry(
  snapshot: OristudioCpFoldedRenderSnapshot
): FoldedFigureLocalGeometry {
  const cached = localGeometryCache.get(snapshot);
  if (cached) return cached;

  const builder = new FoldedBuilder();
  const toUser = cpModelToSvg;
  const primitives: OristudioCpFoldedRenderPrimitive[] = [...snapshot.primitives].sort(
    (l, r) => l.sequence - r.sequence
  );

  let lastFill = -1;
  for (const [index, primitive] of primitives.entries()) {
    // The whole point of the depth attribute: the primitives are already in
    // painter order here, and the canvas is about to lose that by batching every
    // fill into one draw and every stroke into another. Stamping the order on
    // now lets the depth test put it back.
    //
    // Strictly increasing and strictly inside (0, 1] so no two primitives share a
    // depth and none lands on the cleared value.
    builder.depth = (index + 1) / (primitives.length + 1);
    const paint = primitive.style.paint;
    if (paint.kind === 'layer_shadow') {
      // Reach and outline come in the snapshot's units, like the geometry.
      const width = paint.width * USER_UNITS_PER_MODEL_UNIT;
      const edges = paint.occluder_edges.map((edge) => shadowEdgeToUser(edge, toUser));
      for (const local of geometrySubpaths(primitive.geometry)) {
        builder.addShadowRing(local.map(toUser), edges, width, paint.strength);
      }
      continue;
    }
    if (paint.kind !== 'color') continue;
    const color = normColor(paint.color);
    const isFill = primitive.kind.startsWith('fill_');
    if (isFill) lastFill = index;
    const width = isFill ? 0 : KERNEL_STROKE_WIDTH_MUL;

    for (const local of geometrySubpaths(primitive.geometry)) {
      const ring = local.map(toUser);
      if (isFill) builder.addFillRing(ring, color);
      else builder.addStrokePolyline(ring, color, width);
    }
  }

  // Half a step past the last fill: between it and the next primitive.
  const local = builder.buildLocal((lastFill + 1.5) / (primitives.length + 1));
  localGeometryCache.set(snapshot, local);
  return local;
}

/**
 * How a stored scene is inked beyond its style: the surface it is read as, and
 * what the drawing lays over its faces. Every field is optional, and absent
 * draws Edit's 3D figure as it has always been drawn.
 */
export interface FoldedSceneInk {
  /**
   * The surface the style is read through: `folded-3d` — Edit's 3D figure,
   * which draws every fold as an edge — unless the caller names another. Fold's
   * folded pane reads its scene as `fold`, a step diagram, whose folds and
   * instructions keep their own pens.
   */
  policy?: SurfaceStylePolicy;
  /** Every face's fill alpha, 0..1. Under 1 is X-ray: see {@link foldedSceneLocalGeometry}. */
  faceAlpha?: number;
  /**
   * Overrides by source face ({@link PaperFaceItem.face}), for every piece of
   * that face: a moving set picked out over the paper, or the layers above it
   * made translucent so it shows through them.
   */
  faces?: ReadonlyMap<number, FoldedFaceInk>;
}

/** One face's override. Its fill only: the lines on it keep their pens. */
export interface FoldedFaceInk {
  /**
   * A colour laid over the face's paper at its own alpha — a theme accent on
   * the faces a fold moves, drawn over the paper and never in place of it.
   */
  tint?: Rgba;
  /**
   * The tint of the face's pieces its clip reaches ({@link PaperFaceItem.clipped}),
   * in place of {@link tint} there: a fold's moving side, cut at its line.
   */
  clipTint?: Rgba;
  /** The face's fill alpha in place of {@link FoldedSceneInk.faceAlpha}, 0..1. */
  alpha?: number;
}

/** The override one piece of a face is filled by: its face's, with the clip's tint where the piece is clipped. */
export function pieceInk(
  faces: ReadonlyMap<number, FoldedFaceInk> | undefined,
  piece: PaperFaceItem
): FoldedFaceInk | undefined {
  const ink = faces?.get(piece.face);
  return piece.clipped && ink?.clipTint ? { ...ink, tint: ink.clipTint } : ink;
}

/**
 * The same, for a stored {@link PaperScene}: a 3D figure's, or any surface's
 * that paints one on the folded channel.
 *
 * A scene is already in the figure's local user space and already in painter's
 * order, so this is only ink: each face filled with the colour its side and
 * shade call for under `style`, each line stroked with its role's pen, and a
 * face's own outline stroked as the lines it stands for — all through the very
 * functions the SVG painter uses, so the canvas and the file cannot disagree
 * about what a style means. Erode is applied here too, for the same reason, and
 * the aux creases it leaves too short to read as lines are left out, as the
 * file of a folded figure leaves them out: every scene drawn here is one.
 *
 * Buried pieces are left out. The canvas shows what the window shows, and a
 * deep figure's hidden layers are thousands of triangles redrawn on every frame
 * of a pan without a pixel to show for it; the scene keeps them marked so an
 * export that wants them still has them.
 *
 * Unless a face is drawn under alpha 1 — every face, by `faceAlpha`, or one by
 * its override — which is X-ray: the hidden test assumes paper the eye cannot
 * see through, so once any can be, it is exactly what must not be applied and
 * every marked piece is drawn in place. A piece behind paper that stays opaque
 * is still covered by it, in the order the scene gives. That is the one thing
 * that makes "Show another solution" visible — under `Paper5` and `Wire2` a
 * figure's solutions hash alike (`foldedFigureCapabilities.ts`) — and the
 * window draws it that way (`folded3dWindowRenderSettings` passes the same
 * alpha), so the canvas has to as well or a figure would change appearance the
 * moment it lost its window. The *export* stays opaque with every layer kept,
 * which is §11's reading and the painter's: a translucent style has no scene
 * form.
 *
 * A dashed pen dashes as the painter dashes it: its runs are multiples of its
 * width, and each line's pattern is centred on that line ({@link lineInk}).
 * The runs are CSS px, so they are right for a frame whose folded stroke width
 * is device px per pt (`ptToDevicePx(1, dpr)`), which is what makes a stroke
 * multiplier a width in pt. The program's caps are butt: a round-capped dash
 * reads square-ended on the canvas, as a solid round-capped line already did.
 *
 * `style` is the figure's effective style; the policy is applied here, where
 * the painter applies it for the same scene, so the canvas and the file cannot
 * draw one crease at two widths.
 */
export function foldedSceneLocalGeometry(
  scene: PaperScene,
  effective: PaperStyle,
  ink: FoldedSceneInk = {}
): FoldedFigureLocalGeometry {
  const style = surfacePaperStyle(effective, ink.policy ?? PAPER_STYLE_POLICIES['folded-3d']);
  const faceAlpha = ink.faceAlpha ?? 1;
  const faces = ink.faces;
  // The policy is in the key through the style it surfaced: two policies that
  // see a style alike draw it alike.
  const key = `${sceneInkKey(style)}|${faceAlpha}|${faces ? faceInkKey(faces) : ''}`;
  const cached = sceneGeometryCache.get(scene);
  if (cached && cached.ink === key) return cached.geometry;

  const opaque = faceAlpha >= 1 && !someFaceSeeThrough(faces);
  const fill = (face: PaperFaceItem): Rgba =>
    faceFill(paperFaceFill(style, face.side, face.shade), faceAlpha, pieceInk(faces, face));
  const builder = new FoldedBuilder();
  const erodePx = style.erode * scene.sheet;
  const steps = scene.items.length + 1;
  // Per role, once: a dense scene is thousands of lines in a handful of pens.
  const inks = new Map<PaperLineRole, LineInk | null>();
  const inkOf = (role: PaperLineRole): LineInk | null => {
    if (!inks.has(role)) inks.set(role, lineInk(penForRole(style, role), builder.dashes));
    return inks.get(role) ?? null;
  };
  const stroke = (line: PaperLineItem): void => {
    const ink = inkOf(line.role);
    if (!ink) return;
    const eroded = erodeLine(line, erodePx);
    if (!eroded) return;
    const [from, to] = eroded.map(scenePoint) as [Point, Point];
    // A phase of minus half the line's length puts the pattern's start — the
    // middle of its first run, when centred — on the line's midpoint.
    const phase = ink.centred ? -Math.hypot(to.x - from.x, to.y - from.y) / 2 : 0;
    builder.addStrokePolyline([from, to], ink.color, ink.width, { slot: ink.slot, phase });
  };
  let lastFill = -1;
  for (const [index, item] of withWholeCreases(scene).items.entries()) {
    if (item.hidden && opaque) continue;
    builder.depth = (index + 1) / steps;
    if (item.kind === 'face') {
      lastFill = index;
      builder.addFillRegion(
        item.rings.map((ring) => ring.map(scenePoint)),
        fill(item)
      );
      // At the face's own depth, which the depth test passes over its fill.
      faceOutlineLines(item).forEach(stroke);
    } else if (item.kind === 'line' && figureDrawsLine(item, erodePx, scene.sheet)) {
      stroke(item);
    }
  }

  const geometry = builder.buildLocal((lastFill + 1.5) / steps);
  sceneGeometryCache.set(scene, { ink: key, geometry });
  return geometry;
}

/**
 * A stored scene as the folded channel's geometry, for a surface that draws a
 * scene of its own rather than a document's figures: no placement, no figure
 * entry, no band — the scene's coordinates are the channel's user space.
 *
 * Widths and dashes are the crease-pattern canvas's: a stroke multiplier is
 * pt, so the frame's folded stroke width is device px per pt. The arrays are
 * the ink cache's ({@link foldedSceneLocalGeometry}), handed over rather than
 * copied, since the renderer only uploads them; nothing may write to them.
 */
export function paperSceneToFoldedGeometry(
  scene: PaperScene,
  effective: PaperStyle,
  ink: FoldedSceneInk = {}
): FoldedGeometry {
  if (hasConnectedDrawing(scene))
    return {
      fills: { position: new Float32Array(), color: new Float32Array(), count: 0 },
      strokes: {
        a: new Float32Array(),
        b: new Float32Array(),
        color: new Float32Array(),
        widthMul: new Float32Array(),
        count: 0,
      },
      // The pane's one picture: the whole depth range, in the pane's user space.
      spreads: [{ key: 'scene', geometry: spreadGeometry(scene, effective, ink) }],
    };
  const local = foldedSceneLocalGeometry(scene, effective, ink);
  return {
    fills: {
      position: local.fillPos,
      color: local.fillColor,
      count: local.fillPos.length / 2,
      depth: local.fillDepth,
    },
    strokes: {
      a: local.strokeA,
      b: local.strokeB,
      color: local.strokeColor,
      widthMul: local.strokeWidthMul,
      count: local.strokeA.length / 2,
      depth: local.strokeDepth,
      ...(local.dashPatterns.length > 0
        ? {
            dashPatterns: local.dashPatterns,
            dashSlot: local.strokeDashSlot,
            dashPhase: local.strokeDashPhase,
          }
        : {}),
    },
  };
}

/** How the scene's lines in one role are stroked: the pen's ink, and its dash. */
export interface LineInk {
  color: Rgba;
  /** pt: a stroke multiplier over a frame's device px per pt. */
  width: number;
  /** The builder's slot for the pen's dash; 0 for a solid pen, or one the table had no room for. */
  slot: number;
  /** Whether the pattern starts at the middle of its first run, to be centred on each line. */
  centred: boolean;
}

/**
 * A role's pen as the folded channel strokes it, or null for a role the style
 * leaves out; a dash takes a slot in `dashes`, the geometry's table.
 *
 * The painter centres each line's pattern on it (`centredDashOffset`): the
 * middle of the first run lands on the line's midpoint. The program measures
 * a pattern from the segment's start, plus a phase in user units — which a
 * centring offset cannot be, since half a run is screen px and the line's
 * length scales with the zoom. So the pattern is handed over already started
 * half way into its first run — that half, the rest, then the first half
 * again — and each line's phase is minus half its length, which puts the
 * pattern's start on the midpoint at every zoom. A pattern with too many
 * runs for the program to take one more pair goes over as it is, from each
 * line's start, as every other surface's dashes are drawn.
 */
export function lineInk(pen: Pen | null, dashes: DashTable): LineInk | null {
  if (!pen) return null;
  const solid = { color: rgbaOf(pen.color, 1), width: pen.width, slot: 0, centred: false };
  const runsPt = penDashPt(pen);
  if (!runsPt) return solid;
  // An odd list is walked twice per period, as SVG walks one, so that on and
  // off keep alternating; the program reads pairs.
  const runs = (runsPt.length % 2 === 1 ? [...runsPt, ...runsPt] : runsPt).map(
    (run) => run * PT_TO_CSS_PX
  );
  const half = runs[0]! / 2;
  const centred = [half, ...runs.slice(1), half, 0];
  const fits = centred.length <= MAX_DASH_RUNS * 2;
  return { ...solid, slot: dashes.slot(fits ? centred : runs), centred: fits };
}

/** A face's fill: its paper, under the override's tint, at the override's alpha or every face's. */
export function faceFill(paper: Hex, faceAlpha: number, override: FoldedFaceInk | undefined): Rgba {
  const [r, g, b] = hexToUnitRgb(paper);
  const alpha = unit(override?.alpha ?? faceAlpha);
  const tint = override?.tint;
  if (!tint) return [r, g, b, alpha];
  const over = unit(tint[3]);
  return [r + (tint[0] - r) * over, g + (tint[1] - g) * over, b + (tint[2] - b) * over, alpha];
}

function someFaceSeeThrough(faces: FoldedSceneInk['faces']): boolean {
  if (!faces) return false;
  for (const face of faces.values()) if (face.alpha !== undefined && face.alpha < 1) return true;
  return false;
}

/** The overrides as one string, in face order, so an equal map built afresh hits the cache. */
function faceInkKey(faces: ReadonlyMap<number, FoldedFaceInk>): string {
  return [...faces]
    .sort(([l], [r]) => l - r)
    .map(
      ([face, { tint, clipTint, alpha }]) =>
        `${face}:${tint ? tint.join(',') : ''}:${clipTint ? clipTint.join(',') : ''}:${alpha ?? ''}`
    )
    .join(';');
}

function unit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Keyed on the scene, and holding the ink it was drawn with — the style's key,
 * the face alpha and the per-face overrides, which decide which pieces are
 * drawn at all: a scene is replaced whenever the picture changes, and a style
 * change re-inks the same geometry. One entry per scene, because a figure
 * follows one style at a time.
 */
const sceneGeometryCache = new WeakMap<
  PaperScene,
  { ink: string; geometry: FoldedFigureLocalGeometry }
>();

/**
 * Everything about a style that moves a vertex, a colour or a dash here, as
 * one string.
 *
 * By value and not by identity, because the effective style is a fresh object
 * on every read — `effectivePaperStyle` merges — so an identity check would
 * miss on every frame and re-triangulate a whole figure at pointer rate. What
 * is left out is left out on purpose: a pen's cap is not drawn by the folded
 * channel, and the light is already baked into each face's shade.
 */
function sceneInkKey(style: PaperStyle): string {
  const pens = PAPER_LINE_ROLES.map((role) => {
    const pen = penForRole(style, role);
    return pen
      ? `${role}${pen.color}${pen.width}${pen.dash ? `/${pen.dash.join(',')}` : ''}`
      : role;
  });
  return `${style.paper.front}${style.paper.back}|${style.erode}|${pens.join('|')}`;
}

const PAPER_LINE_ROLES = [
  'edge',
  'mountain',
  'valley',
  'diagram-mountain',
  'diagram-valley',
  'diagram-hidden',
  'aux',
] as const satisfies readonly PaperLineRole[];

function scenePoint([x, y]: ScenePoint): Point {
  return { x, y };
}

function rgbaOf(hex: Hex, alpha: number): Rgba {
  const [r, g, b] = hexToUnitRgb(hex);
  return [r, g, b, alpha];
}

/**
 * What a figure draws: its stored scene when it has one, its render snapshot
 * otherwise. Null when it draws nothing at all.
 *
 * The one place the two pictures are chosen between. A 3D figure folded or
 * turned by a build that stores scenes has a scene; one reopened from a file
 * written before that has a snapshot, and both draw — which is what lets the
 * field arrive without a schema bump.
 */
export function foldedFigurePicture(
  figure: FoldedFigureDrawing,
  style: PaperStyle
): FoldedFigureLocalGeometry | null {
  const scene = figure.scene;
  if (scene) {
    if (scene.items.length === 0) return null;
    // The alpha is the display style's, not the scene's: a scene is geometry
    // and roles, and X-ray is ink. The flat figure's stream bakes its own.
    return foldedSceneLocalGeometry(scene, style, {
      faceAlpha: folded3dStylePlan(figure.displayStyle).faceAlpha,
    });
  }
  const snapshot = figure.renderSnapshot;
  return snapshot?.primitives.length ? foldedFigureLocalGeometry(snapshot) : null;
}

/**
 * The point a figure's placement pivots about, and the centre its box reports.
 *
 * **These two have to be the same point.** The drawing pivots here and the
 * canvas-object overlay draws its (invisible, click-taking) polygon around the
 * box centre — so if they disagree, the figure is visible in one place and
 * clickable in another. That is exactly what happened when the framed box
 * started reporting the offset alone while the drawing still pivoted on the
 * bbox centre: the figure stopped responding to clicks entirely.
 *
 * A **framed** 3D figure pivots on local `(0, 0)`, which is where the projection
 * puts the model centroid — the same point its bounding-sphere frame is centred
 * on, and a point that does not move as the model turns. A figure with no frame
 * keeps the local bbox centre, which is the only centre it has.
 *
 * At rotation 0 and scale 1 the pivot terms cancel in {@link placementAffine},
 * so switching a figure from one to the other does not move it — only what its
 * rotation and scale turn about.
 *
 * A spread never moves it: a spread figure turns and scales about its flat
 * picture's centre, and its box grows about that same point
 * (`folded/foldedFigureSpreadFrame.ts`).
 */
export function foldedFigurePivot(
  figure: Pick<FoldedFigureDrawing, 'renderSnapshot' | 'scene' | 'frameRadius'>
): Point {
  const frameRadius = figure.frameRadius ?? null;
  if (frameRadius !== null && frameRadius > 0) return FRAMED_PIVOT;
  return foldedFigureLocalBounds(figure)?.center ?? FRAMED_PIVOT;
}

/**
 * A figure's local extent and centre, without an ink to draw it in.
 *
 * The box and the pivot are questions about *where* a figure is, and a style
 * cannot move it — so they are answered from the picture's own extent rather
 * than from inked geometry, and a figure whose aux creases were switched off
 * keeps the box it had. A scene states its bounds; a snapshot's come from the
 * geometry cache, which is where they have always come from.
 */
function foldedFigureLocalBounds(
  figure: Pick<FoldedFigureDrawing, 'renderSnapshot' | 'scene'>
): { bounds: Aabb; center: Point } | null {
  const scene = figure.scene;
  if (scene) {
    if (scene.items.length === 0) return null;
    const { minX, minY, maxX, maxY } = scene.bounds;
    return {
      bounds: { minX, minY, maxX, maxY },
      center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    };
  }
  const snapshot = figure.renderSnapshot;
  if (!snapshot?.primitives.length) return null;
  const local = foldedFigureLocalGeometry(snapshot);
  return local.bounds ? { bounds: local.bounds, center: local.center } : null;
}

/**
 * Where a framed figure's model centroid lands, and how big a model unit is,
 * both in the **user** coordinates a render snapshot's points already live in.
 *
 * The projection puts the centroid at its own local `(0, 0)`, but a snapshot
 * reaches this module through `cpModelToSvg` — so local `(0, 0)` is *not* user
 * `(0, 0)`, and `frameRadius` is in model units while the box is in user ones.
 * Getting that wrong put the frame at the origin while the penguin drew around
 * user (383, 343): the click polygon and the figure were 380 units apart, and
 * the figure stopped responding to clicks entirely.
 *
 * `cpModelToSvg` is a fixed affine — paper bounds onto a fixed rect, no camera —
 * so both constants are derived from it once rather than restated.
 */
const FRAMED_PIVOT: Point = cpModelToSvg({ x: 0, y: 0 });
const USER_UNITS_PER_MODEL_UNIT: number =
  cpModelToSvg({ x: 1, y: 0 }).x - cpModelToSvg({ x: 0, y: 0 }).x;

/**
 * Where a framed 3D figure's model centroid sits in **local user space**, and
 * so where its stored scene is centred. Exported because the producer of that
 * scene has to put the picture here for the placement below to move it.
 */
export const FOLDED_3D_LOCAL_CENTER: Point = FRAMED_PIVOT;

/**
 * The side of a framed 3D figure's square frame in local user units — before
 * any placement, which is the whole point: a stored picture is built once and
 * then scaled by {@link FoldedFigurePlacement.scale} every time it is drawn,
 * so the size it is built at must not already carry that scale or a resize
 * would square it.
 */
export function folded3dLocalFrameSide(frameRadius: number): number {
  return 2 * folded3dFrameHalfSide(frameRadius) * USER_UNITS_PER_MODEL_UNIT;
}

/**
 * User units per kernel model unit of a placed figure: the paper affine's fixed
 * scale times the placement's. A flat figure's picture is this many user units
 * per unit of its render snapshot before the camera, so its export reads it to
 * make the page the figure's on-screen size.
 */
export function foldedFigureUserPerModelUnit(
  figure: Pick<OristudioCpFoldedFigureEntry, 'placement'>
): number {
  return USER_UNITS_PER_MODEL_UNIT * figure.placement.scale;
}

/**
 * The affine a placement applies to local user coordinates:
 * `p ↦ c0 + offset + R(rotation) · scale · (p − c0)`, with `c0` the pivot from
 * {@link foldedFigurePivot}. Returned in the flat form the per-vertex loops want.
 */
function placementAffine(
  placement: FoldedFigurePlacement,
  center: Point
): { a: number; b: number; tx: number; ty: number } {
  const cos = Math.cos(placement.rotation) * placement.scale;
  const sin = Math.sin(placement.rotation) * placement.scale;
  return {
    a: cos,
    b: sin,
    tx: center.x + placement.offset.x - center.x * cos + center.y * sin,
    ty: center.y + placement.offset.y - center.x * sin - center.y * cos,
  };
}

/** Map a single local user-space point through a placement. */
export function applyFoldedPlacementToPoint(
  point: Point,
  placement: FoldedFigurePlacement,
  center: Point
): Point {
  const { a, b, tx, ty } = placementAffine(placement, center);
  return { x: a * point.x - b * point.y + tx, y: b * point.x + a * point.y + ty };
}

/**
 * Build folded-figure geometry (triangulated fills + edge strokes) in SVG user
 * coordinates from the figures' render snapshots and placements.
 *
 * The expensive half (curve flattening, triangulation) is cached per render
 * snapshot; this call only walks the cached vertices through each figure's
 * placement affine, so it is safe to run on every frame of a drag.
 */
export function cpFoldedToScene(
  figures: readonly OristudioCpFoldedFigureEntry[],
  /**
   * Per-figure opacity multiplier, 0..1. Used to fade a figure that no longer
   * matches its creases; defaults to fully opaque.
   *
   * Applied while copying the cached colours into the merged buffers, *not*
   * baked into the cached local geometry — that cache is keyed on the render
   * snapshot, so a figure changing opacity would otherwise keep serving its
   * previous vertices.
   */
  figureOpacity?: (figure: OristudioCpFoldedFigureEntry) => number,
  /**
   * Per-figure stroke width, as a multiplier over the frame's
   * `foldedStrokeWidthPx` — the effective edge pen's width in pt, with the
   * frame supplying device px per pt. Defaults to 1. Applied while copying,
   * like the opacity, so a figure pinning its own pen does not invalidate the
   * cached local geometry.
   */
  figureStrokeWidth?: (figure: OristudioCpFoldedFigureEntry) => number,
  /**
   * Per-figure aux creases to draw over its fills, or null for none — the
   * flat figure's overlay (`useFoldedFlatAux`). The pieces are in the render
   * snapshot's coordinates and go through the same map and placement as the
   * snapshot's own primitives; they are stroked in their own colour and width,
   * at the figure's opacity, at {@link FoldedFigureLocalGeometry.auxDepth}.
   */
  figureAux?: (figure: OristudioCpFoldedFigureEntry) => FoldedFigureAuxStrokes | null,
  /**
   * Per-figure effective paper style — the app slot with the figure's pins on
   * top. Read only by a figure drawing a stored {@link PaperScene}, which
   * carries geometry and roles and no ink: its faces take the style's paper
   * under each piece's shade and its lines their role's pen, through the same
   * two functions the SVG painter uses. Defaults to the app default, so a test
   * or a surface with no style still draws a scene.
   */
  figurePaperStyle?: (figure: OristudioCpFoldedFigureEntry) => PaperStyle,
  /**
   * Per-figure spread picture, or null for a figure drawn as its render
   * snapshot (`useFoldedFlatSpread`). A figure with one is drawn from it in
   * its own band, at its opacity, in place of its snapshot fills, strokes,
   * shadows and aux overlay; until its spread is ready, or if it cannot be,
   * the reader answers null and the figure draws its snapshot as it always has.
   */
  figureSpread?: (figure: OristudioCpFoldedFigureEntry) => FoldedFigureSpreadPicture | null
): FoldedGeometry {
  const spreads: FoldedSpreadLayer[] = [];
  const fillPos: number[] = [];
  const fillColor: number[] = [];
  const strokeA: number[] = [];
  const strokeB: number[] = [];
  const strokeColor: number[] = [];
  const strokeWidthMul: number[] = [];
  const fillDepth: number[] = [];
  const strokeDepth: number[] = [];
  const dashSlot: number[] = [];
  const dashPhase: number[] = [];
  // Every figure's patterns in the one table the channel's geometry carries.
  const dashes = new DashTable();
  const shadowPos: number[] = [];
  const shadowDepth: number[] = [];
  const shadowEdgeRange: number[] = [];
  const shadowFalloff: number[] = [];
  const shadowEdges: number[] = [];
  const shadowEdgeSteps: number[] = [];

  // Each figure gets its own band of the depth range, in draw order, so a later
  // figure always covers an earlier one however their own primitives are
  // ordered internally. Without this two overlapping figures would interleave.
  const bands = Math.max(1, figures.length);
  let bandIndex = -1;

  for (const figure of figures) {
    const spread = figureSpread?.(figure) ?? null;
    const style = figurePaperStyle?.(figure) ?? DEFAULT_PAPER_STYLE;
    const local =
      spread?.kind === 'connected'
        ? null
        : spread
          ? foldedSceneLocalGeometry(spread.scene, style, {
              policy: PAPER_STYLE_POLICIES['folded-flat'],
              faceAlpha: spread.faceAlpha,
            })
          : foldedFigurePicture(figure, style);
    if (!local && spread?.kind !== 'connected') continue;
    bandIndex += 1;
    // Later figures are nearer, so their band sits closer to 1.
    const bandBase = bandIndex / bands;
    const bandSpan = 1 / bands;
    const opacity = figureOpacity?.(figure) ?? 1;
    // A spread picture is built turned; only its scale and offset remain.
    const placed = spread ? spreadPictureAffine(figure.placement, spread.pivot) : null;
    if (spread?.kind === 'connected') {
      spreads.push({
        key: figure.id,
        geometry: spread.geometry,
        layout: { band: { base: bandBase, span: bandSpan }, opacity, xray: spread.xray },
        transform: { scale: placed!.a, x: placed!.tx, y: placed!.ty },
      });
      continue;
    }
    if (!local) continue;
    // A scene's lines already carry their role's pen, in pt, because the style
    // is what inked them; only the kernel's stream needs the figure's edge pen
    // multiplied in on the way past.
    const strokeWidth = figure.scene || spread ? 1 : (figureStrokeWidth?.(figure) ?? 1);
    const { a, b, tx, ty } = placed ?? placementAffine(figure.placement, foldedFigurePivot(figure));

    for (let i = 0; i < local.fillPos.length; i += 2) {
      const x = local.fillPos[i];
      const y = local.fillPos[i + 1];
      fillPos.push(a * x - b * y + tx, b * x + a * y + ty);
    }
    for (let i = 0; i < local.fillColor.length; i++) {
      fillColor.push(i % 4 === 3 ? local.fillColor[i] * opacity : local.fillColor[i]);
    }
    for (let i = 0; i < local.fillDepth.length; i++) {
      fillDepth.push(bandBase + local.fillDepth[i] * bandSpan);
    }

    for (let i = 0; i < local.strokeA.length; i += 2) {
      const ax = local.strokeA[i];
      const ay = local.strokeA[i + 1];
      const bx = local.strokeB[i];
      const by = local.strokeB[i + 1];
      strokeA.push(a * ax - b * ay + tx, b * ax + a * ay + ty);
      strokeB.push(a * bx - b * by + tx, b * bx + a * by + ty);
    }
    for (let i = 0; i < local.strokeColor.length; i++) {
      strokeColor.push(i % 4 === 3 ? local.strokeColor[i] * opacity : local.strokeColor[i]);
    }
    for (let i = 0; i < local.strokeWidthMul.length; i++) {
      strokeWidthMul.push(local.strokeWidthMul[i] * strokeWidth);
    }
    // X-ray draws a spread scene's lines over all its fills, as the kernel's
    // X-ray stream and a Default spread do: just above its last fill.
    const linesOnTop = spread?.kind === 'scene' && spread.faceAlpha < 1;
    for (let i = 0; i < local.strokeDepth.length; i++) {
      strokeDepth.push(bandBase + (linesOnTop ? local.auxDepth : local.strokeDepth[i]) * bandSpan);
    }
    // The figure's slots renumbered into the shared table; a phase is a length
    // along the stroke, so it scales with the figure and nothing else moves it.
    const slotOf = [0, ...local.dashPatterns.map((pattern) => dashes.slot(pattern))];
    for (let i = 0; i < local.strokeDashSlot.length; i++) {
      const slot = slotOf[local.strokeDashSlot[i]] ?? 0;
      dashSlot.push(slot);
      dashPhase.push(slot === 0 ? 0 : local.strokeDashPhase[i] * figure.placement.scale);
    }

    // The shadow's outline moves with the paper it is cast on, and its reach
    // scales with the figure the way a real shadow would; a similarity keeps
    // distances, so nothing else about it changes under the placement.
    const edgeBase = shadowEdges.length / 4;
    for (let i = 0; i < local.shadowEdges.length; i += 2) {
      const x = local.shadowEdges[i];
      const y = local.shadowEdges[i + 1];
      shadowEdges.push(a * x - b * y + tx, b * x + a * y + ty);
    }
    for (let i = 0; i < local.shadowEdgeSteps.length; i++) {
      shadowEdgeSteps.push(local.shadowEdgeSteps[i]);
    }
    for (let i = 0; i < local.shadowPos.length; i += 2) {
      const x = local.shadowPos[i];
      const y = local.shadowPos[i + 1];
      shadowPos.push(a * x - b * y + tx, b * x + a * y + ty);
    }
    for (let i = 0; i < local.shadowDepth.length; i++) {
      shadowDepth.push(bandBase + local.shadowDepth[i] * bandSpan);
    }
    for (let i = 0; i < local.shadowEdgeRange.length; i += 2) {
      shadowEdgeRange.push(local.shadowEdgeRange[i] + edgeBase, local.shadowEdgeRange[i + 1]);
    }
    for (let i = 0; i < local.shadowFalloff.length; i += 2) {
      shadowFalloff.push(
        local.shadowFalloff[i] * figure.placement.scale,
        local.shadowFalloff[i + 1] * opacity
      );
    }

    // A spread picture carries its aux creases as lines of its own faces.
    const aux = spread ? null : figureAux?.(figure);
    if (!aux || aux.segments.length === 0) continue;
    const [r, g, bl, alpha] = aux.color;
    const auxDepth = bandBase + local.auxDepth * bandSpan;
    for (const segment of aux.segments) {
      // The snapshot's coordinates to local user space, as the primitives went,
      // then the placement — one affine for both ends.
      const pa = cpModelToSvg(segment.a);
      const pb = cpModelToSvg(segment.b);
      strokeA.push(a * pa.x - b * pa.y + tx, b * pa.x + a * pa.y + ty);
      strokeB.push(a * pb.x - b * pb.y + tx, b * pb.x + a * pb.y + ty);
      strokeColor.push(r, g, bl, alpha * opacity);
      strokeWidthMul.push(aux.widthMul);
      strokeDepth.push(auxDepth);
      dashSlot.push(0);
      dashPhase.push(0);
    }
  }

  const shadows: ShadowGeometry = {
    position: new Float32Array(shadowPos),
    depth: new Float32Array(shadowDepth),
    edgeRange: new Float32Array(shadowEdgeRange),
    falloff: new Float32Array(shadowFalloff),
    edges: new Float32Array(shadowEdges),
    edgeSteps: new Uint8Array(shadowEdgeSteps),
    count: shadowPos.length / 2,
    edgeCount: shadowEdges.length / 4,
  };

  return {
    // Only when a figure is spread: a channel without one is what it always was.
    ...(spreads.length > 0 ? { spreads } : {}),
    fills: {
      position: new Float32Array(fillPos),
      color: new Float32Array(fillColor),
      count: fillPos.length / 2,
      depth: new Float32Array(fillDepth),
    },
    strokes: {
      a: new Float32Array(strokeA),
      b: new Float32Array(strokeB),
      color: new Float32Array(strokeColor),
      widthMul: new Float32Array(strokeWidthMul),
      count: strokeA.length / 2,
      depth: new Float32Array(strokeDepth),
      // Only when something dashes: a channel of solid pens uploads exactly
      // what it always has.
      ...(dashes.patterns.length > 0
        ? {
            dashPatterns: dashes.patterns,
            dashSlot: new Float32Array(dashSlot),
            dashPhase: new Float32Array(dashPhase),
          }
        : {}),
    },
    shadows,
  };
}

/**
 * The affine a spread picture is drawn through, in {@link placementAffine}'s
 * flat form: the figure's scale about the pivot it was built about, then its
 * offset. Its turn is in the picture already (`foldedFigureSpreadFrame.ts`).
 */
function spreadPictureAffine(
  placement: FoldedFigurePlacement,
  pivot: Point
): { a: number; b: number; tx: number; ty: number } {
  const { scale, x, y } = foldedFigureSpreadPlacement(placement, pivot);
  return { a: scale, b: 0, tx: x, ty: y };
}

/**
 * Build folded geometry from explicit face rings + edge segments already in SVG user
 * coordinates. Used for imported `.fold` folded-form frames (faces → triangulated
 * fills, edges → strokes), which the surface draws through the same `userView` as the
 * generated folded figures.
 */
export function foldedGeometryFromShapes(
  faces: readonly { ring: readonly Point[]; color: Rgba }[],
  edges: readonly { a: Point; b: Point; color: Rgba; width: number }[]
): FoldedGeometry {
  const builder = new FoldedBuilder();
  for (const face of faces) builder.addFillRing([...face.ring], face.color);
  for (const edge of edges) builder.addStrokePolyline([edge.a, edge.b], edge.color, edge.width);
  return builder.build();
}

/**
 * Translucent red (Oriedita `(255,0,0,75)`) used to fill the two faces a fold
 * could not consistently stack — the flat-CP half of `drawSelfIntersectingSubFaces`.
 *
 * Exported because it is the ink of a *failure*, not of paper, so it belongs to
 * neither a style nor a surface: whatever draws a fold that could not be
 * ordered says so in this one red rather than in a copy that can drift.
 */
export const CONTRADICTION_FILL: Rgba = [1, 0, 0, 75 / 255];

/**
 * Build a model-space filled-triangle overlay for the contradicting faces of any
 * folded figures whose fold hit a global layer-ordering contradiction. Polygons
 * are the flat CP faces (CP model coordinates, straight from
 * `snapshot.contradiction_faces`) so they draw in the CP editor's model view —
 * no coordinate mapping, unlike the folded scene. Empty when nothing contradicts.
 */
export function cpContradictionFaceFills(
  figures: readonly OristudioCpFoldedFigureEntry[]
): FillGeometry {
  const position: number[] = [];
  const color: number[] = [];
  const addRing = (ring: readonly Point[]): void => {
    if (ring.length < 3) return;
    const flat: number[] = [];
    for (const p of ring) flat.push(p.x, p.y);
    for (const i of earcut(flat)) {
      position.push(flat[i * 2], flat[i * 2 + 1]);
      color.push(
        CONTRADICTION_FILL[0],
        CONTRADICTION_FILL[1],
        CONTRADICTION_FILL[2],
        CONTRADICTION_FILL[3]
      );
    }
  };
  for (const figure of figures) {
    const faces = figure.snapshot?.contradiction_faces;
    if (!faces) continue;
    addRing(faces.upper);
    addRing(faces.lower);
  }
  return {
    position: new Float32Array(position),
    color: new Float32Array(color),
    count: position.length / 2,
  };
}

/** A folded figure's id paired with its bounding box in SVG user coordinates. */
export interface FoldedFigureBounds {
  id: string;
  bounds: Aabb;
}

/**
 * The placed, rotated box of a folded figure: its local bbox carried through the
 * placement. `width`/`height` are the *unrotated* extents (local size × scale)
 * and `center`/`rotation` describe where that box sits, matching the shape the
 * canvas-object overlay draws chrome for. Null when the figure draws nothing.
 */
export function foldedFigureBox(figure: FoldedFigureDrawing): {
  center: Point;
  width: number;
  height: number;
  rotation: number;
} | null {
  // A 3D figure is a window onto the model, so its frame is fixed and square:
  // sized once at fold time from the bounding sphere, whose perspective
  // silhouette is the same circle at every orientation
  // (`folded3dFrameHalfSide`). Deriving it from the projection instead is what
  // made the chrome resize and jump on every orbit.
  //
  // The centre is the placement offset alone, because the projection anchors the
  // model centroid at local (0, 0) — so the model stays put inside its frame
  // while it turns, rather than sliding as its bounds change.
  const local = foldedFigureLocalBounds(figure);
  if (!local) return null;

  const frameRadius = figure.frameRadius ?? null;
  if (frameRadius !== null && frameRadius > 0) {
    const pivot = foldedFigurePivot(figure);
    const side = folded3dLocalFrameSide(frameRadius) * figure.placement.scale;
    return {
      // The pivot, not the drawing's bounds — the same point `cpFoldedToScene`
      // pivots about, so the click polygon lands exactly on the figure.
      center: { x: pivot.x + figure.placement.offset.x, y: pivot.y + figure.placement.offset.y },
      width: side,
      height: side,
      rotation: figure.placement.rotation,
    };
  }

  const { minX, minY, maxX, maxY } = local.bounds;
  // A spread figure's box takes its spread picture in once it is drawn, grown
  // about the same centre, so the pivot — and so every turn, resize and drag
  // the overlay writes back — is the flat figure's.
  const reach = foldedFigureSpreadReach(figure);
  const halfWidth = Math.max((maxX - minX) / 2, reach?.halfWidth ?? 0);
  const halfHeight = Math.max((maxY - minY) / 2, reach?.halfHeight ?? 0);
  return {
    // The local centre is the placement's pivot, so it only ever translates.
    center: {
      x: local.center.x + figure.placement.offset.x,
      y: local.center.y + figure.placement.offset.y,
    },
    width: 2 * halfWidth * figure.placement.scale,
    height: 2 * halfHeight * figure.placement.scale,
    rotation: figure.placement.rotation,
  };
}

/** Gap (SVG user units) between the crease pattern and a figure parked beside it. */
/** The edges a parked folded figure lines up against, in SVG user coordinates. */
export type FoldedFigureAnchor = BesideAnchor;

/**
 * Where a fold's *source* creases sit, in SVG user coordinates — the edges a
 * new folded figure parks against.
 *
 * Anchoring to the nominal paper square instead would leave the figure adrift
 * whenever the pattern does not fill the sheet, which is the common case: a
 * pattern can be drawn anywhere in it. Falls back to the paper square when the
 * ids resolve to nothing, so a figure still lands somewhere sensible.
 */
export function cpUserAnchorForLineIds(
  document: { crease_pattern: { line_segments: readonly { a: Point; b: Point }[] } },
  lineIds: readonly number[],
  frameAngle = 0
): FoldedFigureAnchor {
  const segments = document.crease_pattern.line_segments;
  let minY = Infinity;
  let maxX = -Infinity;
  for (const id of lineIds) {
    // Crease ids are 1-based.
    const line = segments[id - 1];
    if (!line) continue;
    for (const point of [line.a, line.b]) {
      // "Right" and "top" are measured along the *view's* axes, so the figure
      // parks beside the pattern on screen rather than diagonally from it.
      const user = pointToFrame(cpModelToSvg(point), frameAngle);
      if (user.y < minY) minY = user.y;
      if (user.x > maxX) maxX = user.x;
    }
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxX)) {
    const fallback = pointToFrame(
      { x: CP_PAPER_RECT.x + CP_PAPER_RECT.width, y: CP_PAPER_RECT.y },
      frameAngle
    );
    return { right: fallback.x, top: fallback.y };
  }
  return { right: maxX, top: minY };
}

/**
 * Where to park a newly folded figure: just right of the crease pattern it came
 * from, clear of any figures already parked there.
 *
 * The kernel folds a figure into roughly the same coordinates as the flat CP
 * (Oriedita anchors it to the flat bounds), so left alone it lands *on top* of
 * the pattern it was folded from and hides it. Both axes are placed here: the
 * figure's top edge lines up with the paper's top edge, so the two read as a
 * row rather than the figure floating at whatever height the fold produced.
 *
 * `existing` should be the figures already on the canvas. Only those sharing the
 * new figure's horizontal band can displace it, and the band is scanned left to
 * right for the first slot wide enough — so repeated folds line up in a row,
 * a figure parked above or below is correctly ignored, and a hole left by a
 * deleted figure gets reused rather than the row growing forever.
 */
export function placeFoldedFigureBesideCp(
  figure: OristudioCpFoldedFigureEntry,
  existing: readonly OristudioCpFoldedFigureEntry[],
  paper: FoldedFigureAnchor,
  frameAngle = 0
): FoldedFigurePlacement {
  // The box this figure will *have*, at identity placement — not the extent of
  // what it draws.
  //
  // Those are the same rectangle for a flat figure and a different one for a
  // framed 3D figure, whose box is the square its bounding sphere images to and
  // whose centre is the projected centroid rather than the drawing's bbox
  // centre. Reserving the drawing's extent and then giving the figure a larger
  // box centred elsewhere is what let a fresh 3D fold's chrome overlap the
  // crease pattern it was parked beside.
  //
  // An inline simulation cannot have this bug because the rectangle it reserves
  // *is* the box it is given (`inlineSimulation.ts`). This is the same property,
  // reached the only way it can be here: ask for the box.
  const identity = foldedFigureBox({ ...figure, placement: IDENTITY_FOLDED_PLACEMENT });
  if (!identity) return IDENTITY_FOLDED_PLACEMENT;

  // Packed in the view's frame, where a figure created upright is axis-aligned —
  // so its footprint is exactly its box, and the row runs across the screen.
  // `paper` is already expressed in that frame by `cpUserAnchorForLineIds`.
  const width = identity.width;
  const height = identity.height;
  const { left, top } = firstFreeSlotBeside({
    anchor: paper,
    width,
    height,
    gap: CANVAS_OBJECT_GAP,
    blockers: existing
      .filter((other) => other.id !== figure.id)
      .map((other) => {
        const box = foldedFigureBox(other);
        return box ? boxAabbInFrame(box, frameAngle) : null;
      })
      .filter((aabb): aabb is Aabb => aabb !== null),
  });

  // Placement rotates about the figure's pivot, so the centre only ever
  // translates — the offset is box-centre to slot-centre and the rotation rides
  // along. Measured from the identity box for the same reason it was sized from
  // it: the two must describe one rectangle.
  const centre = pointFromFrame({ x: left + width / 2, y: top + height / 2 }, frameAngle);
  return {
    offset: { x: centre.x - identity.center.x, y: centre.y - identity.center.y },
    scale: 1,
    rotation: frameAngle,
  };
}

/**
 * Axis-aligned bounding box (SVG user coords) of each folded figure *as placed*,
 * derived from the same cached local geometry {@link cpFoldedToScene} draws, so
 * the pick box matches what is on screen — including under rotation, where the
 * AABB is taken over the rotated corners. Figures with no drawable geometry are
 * omitted. Order follows `figures`, i.e. draw order — later entries render on top.
 */
/**
 * Axis-aligned bounding box (SVG user coords) of one folded figure *as placed*,
 * taken over its rotated corners so a turned figure is fully enclosed. Null when
 * the figure draws nothing.
 */
export function foldedFigureUserAabb(figure: OristudioCpFoldedFigureEntry): Aabb | null {
  const box = foldedFigureBox(figure);
  if (!box) return null;
  const hw = box.width / 2;
  const hh = box.height / 2;
  const cos = Math.cos(box.rotation);
  const sin = Math.sin(box.rotation);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [dx, dy] of [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ]) {
    const x = box.center.x + dx * cos - dy * sin;
    const y = box.center.y + dx * sin + dy * cos;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function foldedFigureUserBounds(
  figures: readonly OristudioCpFoldedFigureEntry[]
): FoldedFigureBounds[] {
  const result: FoldedFigureBounds[] = [];
  for (const figure of figures) {
    const bounds = foldedFigureUserAabb(figure);
    if (bounds) result.push({ id: figure.id, bounds });
  }
  return result;
}
