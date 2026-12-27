/**
 * A step's picture as Annotate reads it for snapping and right-angle marks
 * (implementation-plans/diagram-annotate.md, 3 and 4): the points a mark can
 * land on and the lines that meet there, in picture units, indexed once per
 * picture object.
 *
 * What a picture offers depends on what it was drawn from:
 * - a crease-pattern capture: its lines' ends and the paper's rim, whose
 *   corners are the paper's and whose points along a side are where creases
 *   meet it; lines cross unsplit, so crossings are worked out near a point;
 * - a flat fold: every face's ring, corners covered by a layer over them
 *   included (the stored scene keeps whole faces and cannot say what shows),
 *   and each crease's whole ends where a cut left a piece of it — and, apart,
 *   what of its lines it inks, and where;
 * - a 3D or simulated picture: its lines' whole ends, the projections of the
 *   model's vertices — its faces' rings are cut by the painter's tree, so
 *   their corners are not the paper's, and an angle drawn through a camera is
 *   not the paper's angle;
 * - a References step: its model's lines, marks and sheet, through the map
 *   that draws them, which mirrors on the back;
 * - an upload or a fixed picture: nothing — its marks are pixels or markup.
 *
 * Pure: no DOM, no store.
 */
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import {
  distanceToSegment,
  LineHitIndex,
  type IndexedSegment,
} from '../../cp-workspace/picking/lineHitIndex';
import { sheetCorners } from '../../lib/stepDiagram/stepDiagramGeometry';
import { referencesShowsAux } from '../../cp-workspace/references/referencesAuxCreases';
import {
  posedRenderOf,
  type DiagramAsset,
  type DiagramScenePicture,
  type DiagramStep,
  type DiagramStepDiagramPicture,
  type DiagramStyle,
} from '../document/diagramDocument';
import { auxDrawnAt, auxLinesDrawn, type AuxLinesDrawn } from '../pictures/auxLinesDrawn';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { stepPictureSource } from '../pictures/paintDiagramStep';
import { stepDiagramToPicture } from '../pictures/paintStepDiagram';
import { storedScene } from '../pictures/storedScene';
import { paperFacesOf } from '../zoom/zoomImprint';
import type { PictureBox } from '../zoom/zoomModel';
import type { AnnotationReach, PicturePoint } from './annotationModel';
import { pictureFlaps, withFlaps } from './pictureFlaps';

/** What a step's picture is, as far as its points and angles go. */
export type PictureGeometryKind =
  'crease-pattern' | 'flat-fold' | 'projected' | 'step-diagram' | 'none';

/**
 * What a point of a picture is, for a preview to say: a References mark, a
 * corner of the paper, a vertex where lines meet, or the end of a line that
 * meets nothing there.
 */
export type PicturePointKind = 'point' | 'corner' | 'vertex' | 'end';

export interface PictureVertex {
  at: PicturePoint;
  kind: PicturePointKind;
}

export interface PictureGeometry {
  kind: PictureGeometryKind;
  /**
   * Whether an angle between its lines is drawn as it is on the paper: false
   * for a picture taken through a camera, where a right angle is not square.
   */
  trueAngles: boolean;
  /** Whether two of its lines crossing make a point: its lines are unsplit, so crossings are found near a point. */
  crossings: boolean;
  points: readonly PictureVertex[];
  /** Its lines and edges, each whole — a crease is one segment however many others cross it. */
  segments: readonly IndexedSegment[];
  /** `points` as zero-length segments, each `id` its index. */
  pointIndex: LineHitIndex;
  /** `segments`, each `id` its index. */
  segmentIndex: LineHitIndex;
  /**
   * A flat fold's layers, back to front: each segment's place in the paint
   * order, by its `id`, and the faces over it — so a line a later layer
   * covers is known for one. Null for any other picture.
   */
  layers: PictureLayers | null;
  /**
   * What a flat fold strokes of its lines, piece by piece: a line in a pen the
   * style draws, as far as the scene drew it, and each side of a face that
   * strokes its own outline. A face's side it never strokes — a woven patch's,
   * a spread's fragment's, one whose edges are lines of their own — is none,
   * and nor is the stretch of a crease the scene cut away; so a line is known
   * to show only where some of it is drawn. Null for any other picture.
   */
  ink: PictureInk | null;
}

/** A flat fold's ink, as {@link PictureGeometry.ink} keeps it. */
export interface PictureInk {
  /** The pieces drawn, each `id` its index. */
  pieces: readonly IndexedSegment[];
  /** `pieces`, indexed. */
  index: LineHitIndex;
  /** Per piece `id`, the paint order of the item that draws it. */
  orders: readonly number[];
  /** Per piece `id`, the `id` of the segment it is a piece of. */
  segments: readonly number[];
}

/** A flat fold's paint order, as {@link PictureGeometry.layers} keeps it. */
export interface PictureLayers {
  /** Per segment `id`, the paint order of the item it came from. */
  orders: readonly number[];
  /** The faces as painted, each with its paint order and its box. */
  covers: readonly PictureCover[];
  /**
   * Its flaps (`pictureFlaps.ts`), or null for a capture that kept no faces on
   * the paper to join: the whole picture's, in its units.
   */
  flaps?: () => readonly PictureFlap[] | null;
  /** An enlarged step's window, which all but its flaps are in the units of. */
  window?: PictureBox;
}

/** One flap of a flat fold: its faces joined across the creases it leaves flat. */
export interface PictureFlap {
  faces: readonly PictureCover[];
}

export interface PictureCover {
  ring: readonly PicturePoint[];
  order: number;
  box: readonly [number, number, number, number];
}

/**
 * How near two points are to be one, in picture units. A stored scene keeps
 * its coordinates to 0.01 px of a sheet hundreds of px across, so one vertex
 * written by two faces can differ by a step of that (about 1e-5 of the
 * frame); five steps is still far under anything a pointer can tell apart.
 */
export const PICTURE_POINT_EPSILON = 5e-5;

/** Which kind a point keeps where two meet: a References mark names it, then the paper's corner. */
const KIND_RANK: Readonly<Record<PicturePointKind, number>> = {
  point: 3,
  corner: 2,
  vertex: 1,
  end: 0,
};

/** A ring point the rim runs straight through (within half a degree) is on a side, not a corner. */
const STRAIGHT_SIN = Math.sin((0.5 * Math.PI) / 180);

const NO_GEOMETRY: PictureGeometry = {
  kind: 'none',
  trueAngles: true,
  crossings: false,
  points: [],
  segments: [],
  pointIndex: new LineHitIndex([]),
  segmentIndex: new LineHitIndex([]),
  layers: null,
  ink: null,
};

const scenes = new WeakMap<
  DiagramScenePicture,
  { geometry: PictureGeometry; aux: AuxLinesDrawn }
>();
const stepDiagrams = new WeakMap<
  DiagramStepDiagramPicture,
  { geometry: PictureGeometry; aux: boolean }
>();

/**
 * A step's picture's geometry, worked out once per picture object — a
 * picture is never changed in place, so one worked out is right for as long
 * as anything holds it. Empty for a step with nothing to read. Its aux lines
 * count only where the diagram's `style` draws them, as its painters decide:
 * none it leaves out, and of a fold none too short to read as a line
 * (every one when no style is given).
 */
export function pictureGeometry(
  step: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>,
  style?: DiagramStyle
): PictureGeometry {
  const source = stepPictureSource(step, assets);
  switch (source?.kind) {
    case 'scene': {
      const kind = sceneKind(step, source.picture);
      const aux = auxLinesDrawn(style, source.pattern);
      const cached = scenes.get(source.picture);
      // One picture is shown one way; asked another, it is read again rather than misread.
      if (cached?.geometry.kind === kind && cached.aux === aux) return cached.geometry;
      const scene = storedScene(source.picture);
      const geometry = scene
        ? withStepFlaps(sceneGeometry(scene, kind, auxDrawnAt(scene, aux)), step)
        : { ...NO_GEOMETRY, kind };
      scenes.set(source.picture, { geometry, aux });
      return geometry;
    }
    case 'step-diagram': {
      // As `stepDiagramScene` draws it.
      const aux = !style || referencesShowsAux(diagramPaperStyle(style), null);
      const cached = stepDiagrams.get(source.picture);
      if (cached?.aux === aux) return cached.geometry;
      const geometry = stepDiagramGeometry(source.picture, aux);
      stepDiagrams.set(source.picture, { geometry, aux });
      return geometry;
    }
    case 'asset':
    case 'fixed':
    case undefined:
      return NO_GEOMETRY;
  }
}

/** A flat fold's geometry with its flaps, from the faces its step keeps on the paper. */
function withStepFlaps(
  geometry: PictureGeometry,
  { picture, source }: DiagramStep
): PictureGeometry {
  if (!geometry.layers) return geometry;
  const layers = withFlaps(geometry.layers, () => {
    const faces = paperFacesOf({ picture, source });
    return faces && pictureFlaps(faces);
  });
  return { ...geometry, layers };
}

/**
 * How a captured scene was drawn: by its linked pattern's render, or — for a
 * scene with no pattern to say — as its painter takes it, a crease pattern,
 * unless it has no paper scale, which only a picture taken through a camera
 * lacks.
 */
function sceneKind(
  step: DiagramStep,
  picture: DiagramScenePicture
): 'crease-pattern' | 'flat-fold' | 'projected' {
  const render = posedRenderOf(step.source);
  if (render) {
    switch (render.mode) {
      case 'crease-pattern':
        return 'crease-pattern';
      case 'folded-flat':
        return 'flat-fold';
      case 'folded-3d':
      case 'simulated':
        return 'projected';
    }
  }
  return picture.paperScale === null ? 'projected' : 'crease-pattern';
}

function sceneGeometry(
  scene: PaperScene,
  kind: 'crease-pattern' | 'flat-fold' | 'projected',
  auxDrawn: (order: number) => boolean
): PictureGeometry {
  const { minX, minY, maxX, maxY } = scene.bounds;
  const longer = Math.max(maxX - minX, maxY - minY);
  if (!(longer > 0)) return { ...NO_GEOMETRY, kind };
  // Scene px to picture units: the frame is the scene's bounds (`stepPictureFrame`).
  const toPicture = ([x, y]: ScenePoint): PicturePoint => [
    (x - minX) / longer,
    (y - minY) / longer,
  ];
  const builder = new GeometryBuilder();
  // Each line once, by its whole's ends: the segment its pieces are pieces of.
  const lines = new Map<string, number | null>();
  // A flat fold's items go out back to front: a later face covers what it lies over.
  const layered = kind === 'flat-fold';
  for (const [order, item] of scene.items.entries()) {
    if (item.hidden) continue;
    builder.order = order;
    if (item.kind === 'face') {
      // A camera's faces are cut by the painter's tree: their corners are not the paper's.
      if (kind === 'projected') continue;
      // Its sides are inked only by an outline of its own, in a pen the style
      // draws, round a ring it fills (`faceOutlineLines`): a patch strokes
      // none, nor a face whose edges go out as lines of their own.
      const strokes = item.outline !== undefined && (item.outline !== 'aux' || auxDrawn(order));
      for (const ring of item.rings) {
        const corners = ring.map(toPicture);
        builder.ring(corners, kind === 'crease-pattern', strokes && ring.length >= 3);
        if (layered) builder.cover(corners);
      }
    } else if (item.kind === 'line') {
      // An aux line the painters leave out is no line of the picture.
      if (item.role === 'aux' && !auxDrawn(order)) continue;
      // A piece cut where another layer covers it ends at the cut; its crease
      // ends at its vertices, and is one line however many pieces carry it.
      const { a, b } = item.whole ?? item;
      const [from, to] = [toPicture(a), toPicture(b)];
      const key = [pointKey(from), pointKey(to)].sort().join('|');
      let segment = lines.get(key);
      if (segment === undefined) {
        segment = builder.line(from, to);
        lines.set(key, segment);
      }
      // What is drawn of it is the piece, not the crease.
      if (segment !== null) builder.ink(toPicture(item.a), toPicture(item.b), segment);
    }
  }
  return builder.build(kind, {
    layered,
    trueAngles: kind !== 'projected',
    // The plan's v1: a crease pattern's crossings. A flat fold's whole faces
    // cross where one is buried under another, which the scene cannot tell.
    crossings: kind === 'crease-pattern',
  });
}

function stepDiagramGeometry(
  { model, mirrored }: DiagramStepDiagramPicture,
  aux: boolean
): PictureGeometry {
  const toPicture = stepDiagramToPicture(model, mirrored);
  const builder = new GeometryBuilder();
  builder.ring(sheetCorners(model.sheet).map(toPicture), true);
  for (const primitive of model.primitives) {
    switch (primitive.kind) {
      case 'line':
        // An arrow's shaft is a mark, not a line of the paper.
        // An aux line the style leaves out is no line of the paper either.
        if (primitive.style === 'arrow' || (primitive.style === 'aux' && !aux)) break;
        builder.line(toPicture(primitive.from), toPicture(primitive.to));
        break;
      case 'point':
        builder.point(toPicture(primitive.at), 'point');
        break;
      default:
        // Arcs, arrows, regions, glyphs and letters are marks on the paper, not of it.
        break;
    }
  }
  return builder.build('step-diagram', { trueAngles: true, crossings: true });
}

/** Points merged where they meet, and the segments between them. */
class GeometryBuilder {
  private readonly points: { at: PicturePoint; kind: PicturePointKind; ends: number }[] = [];
  private readonly cells = new Map<string, number[]>();
  private readonly segments: IndexedSegment[] = [];
  private readonly orders: number[] = [];
  private readonly covers: PictureCover[] = [];
  private readonly pieces: IndexedSegment[] = [];
  private readonly pieceOrders: number[] = [];
  private readonly pieceSegments: number[] = [];
  /** The paint order of what is added next. */
  order = 0;

  /** A face over everything painted before it, at {@link order}. */
  cover(ring: readonly PicturePoint[]): void {
    if (ring.length < 3) return;
    const xs = ring.map(([x]) => x);
    const ys = ring.map(([, y]) => y);
    this.covers.push({
      ring,
      order: this.order,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    });
  }

  /**
   * A closed ring: its sides, and its points — a rim's corners the paper's
   * when `rim` — its sides inked when `stroked`.
   */
  ring(ring: readonly PicturePoint[], rim: boolean, stroked = false): void {
    const corners = ring.filter((at, index) => !samePoint(at, ring[(index + 1) % ring.length]!));
    const count = corners.length;
    for (let index = 0; index < count; index += 1) {
      const at = corners[index]!;
      const before = corners[(index + count - 1) % count]!;
      const after = corners[(index + 1) % count]!;
      this.point(at, rim && !runsStraight(before, at, after) ? 'corner' : 'vertex');
      if (count < 2) continue;
      const segment = this.segment(at, after);
      if (stroked) this.ink(at, after, segment);
    }
  }

  /** A line, and its ends; its segment's `id`, or null for none. */
  line(a: PicturePoint, b: PicturePoint): number | null {
    if (samePoint(a, b)) return null;
    const segment = this.segment(a, b);
    this.point(a, 'end', true);
    this.point(b, 'end', true);
    return segment;
  }

  /** A piece of `segment` the picture draws, at {@link order}. */
  ink([ax, ay]: PicturePoint, [bx, by]: PicturePoint, segment: number): void {
    if (samePoint([ax, ay], [bx, by])) return;
    this.pieces.push({ id: this.pieces.length, a: { x: ax, y: ay }, b: { x: bx, y: by } });
    this.pieceOrders.push(this.order);
    this.pieceSegments.push(segment);
  }

  point(at: PicturePoint, kind: PicturePointKind, end = false): void {
    const found = this.find(at);
    if (found) {
      if (KIND_RANK[kind] > KIND_RANK[found.kind]) found.kind = kind;
      if (end) found.ends += 1;
      return;
    }
    const key = cellKey(at, 0, 0);
    const bucket = this.cells.get(key) ?? [];
    bucket.push(this.points.length);
    this.cells.set(key, bucket);
    this.points.push({ at, kind, ends: end ? 1 : 0 });
  }

  build(
    kind: PictureGeometryKind,
    {
      trueAngles,
      crossings,
      layered = false,
    }: { trueAngles: boolean; crossings: boolean; layered?: boolean }
  ): PictureGeometry {
    const segmentIndex = new LineHitIndex(this.segments);
    const points = this.points.map(({ at, kind: pointKind, ends }): PictureVertex => {
      if (pointKind !== 'end') return { at, kind: pointKind };
      // A line's end is a vertex where another line ends or runs on through it.
      const met =
        ends > 1 ||
        segmentIndex
          .segmentsNear(at[0], at[1], PICTURE_POINT_EPSILON)
          .some((segment) => !isEndOf(segment, at));
      return { at, kind: met ? 'vertex' : 'end' };
    });
    const pointIndex = new LineHitIndex(
      points.map(({ at: [x, y] }, id) => ({ id, a: { x, y }, b: { x, y } }))
    );
    const layers = layered ? { orders: this.orders, covers: this.covers } : null;
    const ink: PictureInk | null = layered
      ? {
          pieces: this.pieces,
          index: new LineHitIndex(this.pieces),
          orders: this.pieceOrders,
          segments: this.pieceSegments,
        }
      : null;
    return {
      kind,
      trueAngles,
      crossings,
      points,
      segments: this.segments,
      pointIndex,
      segmentIndex,
      layers,
      ink,
    };
  }

  /** A segment, at {@link order}; its `id`. */
  private segment([ax, ay]: PicturePoint, [bx, by]: PicturePoint): number {
    const id = this.segments.length;
    this.segments.push({ id, a: { x: ax, y: ay }, b: { x: bx, y: by } });
    this.orders.push(this.order);
    return id;
  }

  private find(
    at: PicturePoint
  ): { at: PicturePoint; kind: PicturePointKind; ends: number } | null {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const index of this.cells.get(cellKey(at, dx, dy)) ?? []) {
          const point = this.points[index]!;
          if (samePoint(point.at, at)) return point;
        }
      }
    }
    return null;
  }
}

/** A point to a point's tolerance, as a key: pieces of one crease carry its whole ends exactly alike. */
function pointKey([x, y]: PicturePoint): string {
  return `${Math.round(x / PICTURE_POINT_EPSILON)},${Math.round(y / PICTURE_POINT_EPSILON)}`;
}

function cellKey([x, y]: PicturePoint, dx: number, dy: number): string {
  return `${Math.floor(x / PICTURE_POINT_EPSILON) + dx},${Math.floor(y / PICTURE_POINT_EPSILON) + dy}`;
}

export function samePoint(a: PicturePoint, b: PicturePoint): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= PICTURE_POINT_EPSILON;
}

function isEndOf(segment: IndexedSegment, at: PicturePoint): boolean {
  return samePoint([segment.a.x, segment.a.y], at) || samePoint([segment.b.x, segment.b.y], at);
}

/** Whether a ring goes straight on at `at`, rather than turning a corner. */
function runsStraight(before: PicturePoint, at: PicturePoint, after: PicturePoint): boolean {
  const inX = at[0] - before[0];
  const inY = at[1] - before[1];
  const outX = after[0] - at[0];
  const outY = after[1] - at[1];
  const lengths = Math.hypot(inX, inY) * Math.hypot(outX, outY);
  if (!(lengths > 0)) return false;
  return Math.abs(inX * outY - inY * outX) <= STRAIGHT_SIN * lengths && inX * outX + inY * outY > 0;
}

/**
 * Where two segments cross, away from all four ends — an end on the other
 * segment is already a point of its own — or null where they do not, run
 * parallel, or run along one line. "Along one line" is a distance, not an
 * angle: a stored scene keeps its points to 0.01 px, so a line drawn along a
 * crease split where others meet it lies some 1e-5 off parallel with each
 * piece, and their crossing would land anywhere along the piece.
 */
export function segmentCrossing(
  first: IndexedSegment,
  second: IndexedSegment
): PicturePoint | null {
  const rx = first.b.x - first.a.x;
  const ry = first.b.y - first.a.y;
  const sx = second.b.x - second.a.x;
  const sy = second.b.y - second.a.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) <= 1e-12 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) return null;
  if (alongLine(first, second) || alongLine(second, first)) return null;
  const qx = second.a.x - first.a.x;
  const qy = second.a.y - first.a.y;
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  const at: PicturePoint = [first.a.x + t * rx, first.a.y + t * ry];
  if (isEndOf(first, at) || isEndOf(second, at)) return null;
  return at;
}

/** Whether both of `other`'s ends lie on `line` run on past its ends, within a point's tolerance. */
export function alongLine(line: IndexedSegment, other: IndexedSegment): boolean {
  const dx = line.b.x - line.a.x;
  const dy = line.b.y - line.a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return false;
  const off = (point: { x: number; y: number }) =>
    Math.abs((point.x - line.a.x) * dy - (point.y - line.a.y) * dx) / length;
  return off(other.a) <= PICTURE_POINT_EPSILON && off(other.b) <= PICTURE_POINT_EPSILON;
}

/** Shortest distance from a point to a segment, in picture units. */
export function distanceTo([x, y]: PicturePoint, segment: IndexedSegment): number {
  return distanceToSegment(x, y, segment.a, segment.b);
}

/** The point of a segment nearest a point, in picture units. */
export function footOnSegment(point: PicturePoint, segment: IndexedSegment): PicturePoint {
  return nearestOnPiece(point, [segment.a.x, segment.a.y], [segment.b.x, segment.b.y]);
}

/**
 * A line without ends, as an axiom gives one: through `at`, running both ways
 * along `along`, which has a length but no say in it. The Line tool's axiom
 * modes put a line's ends down along one (implementation-plans/
 * annotate-axiom-line-mode.md).
 */
export interface GuideLine {
  at: PicturePoint;
  along: PicturePoint;
}

/**
 * A guide as the picture draws it, in picture units: runs of straight
 * pieces, each run unbroken, a point after a point. A line drawn as it lies
 * is one run across the step's reach ({@link guideAcross}); under Spread
 * layers, the line of the folded paper is drawn on each layer where the
 * spread puts it, and on past the paper (`foldedPaper.ts`).
 */
export type DrawnGuide = readonly (readonly PicturePoint[])[];

/** Each straight piece of a drawn guide, by its two ends. */
function piecesOf(guide: DrawnGuide): [PicturePoint, PicturePoint][] {
  const pieces: [PicturePoint, PicturePoint][] = [];
  for (const run of guide) {
    for (let k = 1; k < run.length; k += 1) pieces.push([run[k - 1]!, run[k]!]);
  }
  return pieces;
}

/** The point of the segment from `a` to `b` nearest `point`. */
function nearestOnPiece([x, y]: PicturePoint, a: PicturePoint, b: PicturePoint): PicturePoint {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}

/**
 * `line`'s run across `reach`, as a drawn guide: one piece, from where it
 * enters the box to where it leaves it; none where it misses the box.
 */
export function guideAcross(line: GuideLine, { min, max }: AnnotationReach): DrawnGuide {
  if (line.along[0] === 0 && line.along[1] === 0) return [];
  let low = -Infinity;
  let high = Infinity;
  for (const axis of [0, 1] as const) {
    const at = line.at[axis];
    const along = line.along[axis];
    if (along === 0) {
      if (at < min[axis] || at > max[axis]) return [];
      continue;
    }
    const first = (min[axis] - at) / along;
    const second = (max[axis] - at) / along;
    low = Math.max(low, Math.min(first, second));
    high = Math.min(high, Math.max(first, second));
  }
  if (!(low < high)) return [];
  const at = (t: number): PicturePoint => [
    line.at[0] + t * line.along[0],
    line.at[1] + t * line.along[1],
  ];
  return [[at(low), at(high)]];
}

/** The point of `guide` nearest `point`: the foot of the square dropped onto its nearest piece; null for a guide with none. */
export function footOnDrawnGuide(guide: DrawnGuide, point: PicturePoint): PicturePoint | null {
  let best: PicturePoint | null = null;
  let bestDistance = Infinity;
  for (const [a, b] of piecesOf(guide)) {
    const foot = nearestOnPiece(point, a, b);
    const distance = Math.hypot(foot[0] - point[0], foot[1] - point[1]);
    if (distance < bestDistance) {
      best = foot;
      bestDistance = distance;
    }
  }
  return best;
}

/** How far `point` is from `guide`, in picture units; Infinity for a guide with no piece. */
export function distanceToDrawnGuide(guide: DrawnGuide, point: PicturePoint): number {
  const foot = footOnDrawnGuide(guide, point);
  return foot ? Math.hypot(foot[0] - point[0], foot[1] - point[1]) : Infinity;
}

/**
 * Where `guide` crosses `segment`: once for each piece of it that does, ends
 * and all. A segment whose two ends both lie within `along` of a piece's line
 * runs along it, as {@link segmentCrossing} reads one: its ends are points on
 * the guide, and its crossing would land anywhere along it.
 */
export function drawnGuideCrossings(
  guide: DrawnGuide,
  segment: IndexedSegment,
  along: number = PICTURE_POINT_EPSILON
): PicturePoint[] {
  const crossings: PicturePoint[] = [];
  const sx = segment.b.x - segment.a.x;
  const sy = segment.b.y - segment.a.y;
  for (const [a, b] of piecesOf(guide)) {
    const rx = b[0] - a[0];
    const ry = b[1] - a[1];
    const length = Math.hypot(rx, ry);
    const denominator = rx * sy - ry * sx;
    if (Math.abs(denominator) <= 1e-12 * length * Math.hypot(sx, sy)) continue;
    const off = (x: number, y: number) => Math.abs((x - a[0]) * ry - (y - a[1]) * rx) / length;
    if (off(segment.a.x, segment.a.y) <= along && off(segment.b.x, segment.b.y) <= along) continue;
    const qx = segment.a.x - a[0];
    const qy = segment.a.y - a[1];
    const t = (qx * sy - qy * sx) / denominator;
    const u = (qx * ry - qy * rx) / denominator;
    // A hair past either end of a piece is still on it: the next piece of its run starts there.
    if (t < -1e-9 || t > 1 + 1e-9 || u < 0 || u > 1) continue;
    crossings.push([segment.a.x + u * sx, segment.a.y + u * sy]);
  }
  return crossings;
}

/**
 * How many of the lines nearest a point are paired for crossings. Any
 * crossing nearer than the farthest of them is on two of them, so the
 * nearest crossings are exact; past that, a picture seen whole at a far zoom
 * would otherwise pair thousands of creases on one move.
 */
const CROSSING_LINES = 64;

/**
 * Crossings within `reach` of a point: of the picture's own lines where it
 * has them ({@link PictureGeometry.crossings}), and of `drawn` — lines drawn
 * on it — with each other and with the picture's, which cross on the page
 * whatever the picture is. Without `pictureLines`, of the drawn lines alone.
 * `shownLines` are lines of the picture beside its own, met as they are: the
 * edges of the faces an x-ray's window shows (Revision 3, R3-22 B).
 */
export function crossingsNear(
  geometry: PictureGeometry,
  drawn: readonly IndexedSegment[],
  at: PicturePoint,
  reach: number,
  {
    pictureLines = true,
    shownLines = [],
  }: { pictureLines?: boolean; shownLines?: readonly IndexedSegment[] } = {}
): PicturePoint[] {
  const near: { segment: IndexedSegment; drawn: boolean; distance: number }[] = [];
  for (const segment of drawn) {
    const distance = distanceTo(at, segment);
    if (distance <= reach) near.push({ segment, drawn: true, distance });
  }
  if (geometry.crossings || near.length > 0) {
    if (pictureLines) {
      for (const segment of geometry.segmentIndex.segmentsNear(at[0], at[1], reach)) {
        near.push({ segment, drawn: false, distance: distanceTo(at, segment) });
      }
    }
    for (const segment of shownLines) {
      const distance = distanceTo(at, segment);
      if (distance <= reach) near.push({ segment, drawn: false, distance });
    }
  }
  if (near.length < 2) return [];
  near.sort((left, right) => left.distance - right.distance);
  const paired = near.slice(0, CROSSING_LINES);
  const found: PicturePoint[] = [];
  paired.forEach((first, i) => {
    for (const second of paired.slice(i + 1)) {
      if (!first.drawn && !second.drawn && !geometry.crossings) continue;
      const crossing = segmentCrossing(first.segment, second.segment);
      if (crossing && Math.hypot(crossing[0] - at[0], crossing[1] - at[1]) <= reach)
        found.push(crossing);
    }
  });
  return found;
}
