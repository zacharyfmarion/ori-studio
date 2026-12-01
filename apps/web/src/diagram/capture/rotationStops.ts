/**
 * The turns the Rotation slider stops at (Zach, 2026-11-30;
 * `implementation-plans/diagram-rotation-slider.md`): those that stand one of
 * the fold's long edges vertical or horizontal, and those that stand a
 * symmetric flat fold upright on a mirror axis, as Upright stands it.
 *
 * Measured on the fold, never its drawing: a spread tilts and bends edges, so
 * a flat fold is read on its faces on the unspread picture its pose draws
 * (`paperFaces`), and a crease pattern on its own lines, which nothing
 * spreads. A capture with a spread but no faces on the paper (made before
 * they were kept) is read on the fold its Pose holds (`foldTurnMeasure`), as
 * Upright reads its mirror axes there: its drawing is not the fold.
 *
 * Turns are degrees clockwise, as `turnClockwise` turns them, in
 * (−180°, 180°] as the slider shows them.
 *
 * Pure: no DOM, no store.
 */
import { wrapDegrees } from '../../lib/angleUnits';
import type { FoldedPicture } from '../../lib/creaseExportFold';
import type { Point } from '../../lib/geometry';
import type { PaperScene } from '../../lib/paper/paperScene';
import { isLockedStep, type DiagramStep } from '../document/diagramDocument';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { storedScene } from '../pictures/storedScene';
import { foldedMirrorAxes, mirrorAxes } from './mirrorAxes';

export interface RotationStops {
  /** Turns that stand one of the fold's strongest edge directions straight, ascending. */
  straight: number[];
  /** Turns that stand a mirror axis of a flat fold vertical, either way up, ascending; none without symmetry. */
  upright: number[];
}

const NONE: RotationStops = { straight: [], upright: [] };

/**
 * What a fold's stops are read from, as the fold comes out before any turn:
 * its strongest edge directions, each in [0°, 90°), and its mirror axes, each
 * in [0°, 180°) — none for a crease pattern, which Upright does not stand.
 */
export interface TurnMeasure {
  directions: readonly number[];
  axes: readonly number[];
}

/** Edge directions this close are one direction. */
const SAME_DIRECTION_DEG = 1;
/** A direction counts when its edges are at least this share of the strongest one's length. */
const LEAST_SHARE = 0.2;
/** At most this many directions, each straight four ways round. */
const MOST_DIRECTIONS = 3;
/** Stops this close are one stop. */
const SAME_STOP_DEG = 0.05;

/** A turn in (−180°, 180°], as a rotation field reads it (`wrapDegrees`), to a thousandth of a degree. */
export function signedTurn(degrees: number): number {
  // Rounded last, so no wrap brings float noise back; the rounding may land on −180°, which is 180°, and
  // `|| 0` keeps −0 from reading "−0°".
  const turn = Math.round(wrapDegrees(degrees) * 1000) / 1000;
  return turn === -180 ? 180 : turn || 0;
}

/** How far apart two directions are on the quarter circle they repeat on. */
function apartOnQuarter(a: number, b: number): number {
  const gap = Math.abs(a - b) % 90;
  return Math.min(gap, 90 - gap);
}

/** `b` as an offset from `a` on the quarter circle, in (−45°, 45°]. */
function offsetOnQuarter(a: number, b: number): number {
  let offset = (((b - a) % 90) + 90) % 90;
  if (offset > 45) offset -= 90;
  return offset;
}

/** An edge, from one end to the other, on the picture as its pose draws it. */
type Segment = readonly [Point, Point];

/**
 * The fold's strongest edge directions, each in [0°, 90°): its edges' lengths
 * summed by direction on the quarter circle (a direction stands straight
 * whenever it is a multiple of 90° away from upright), directions within a
 * degree taken as one at their length-weighted mean, and those at least a
 * fifth of the strongest kept, the strongest three at most.
 */
export function strongestDirections(segments: Iterable<Segment>): number[] {
  const clusters: { direction: number; weight: number; offsets: number }[] = [];
  const byDirection = new Map<number, number>();
  for (const [a, b] of segments) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-9) continue;
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const direction = ((angle % 90) + 90) % 90;
    // Summed per thousandth of a degree first: a fold's edges repeat a few directions many times.
    const key = Math.round(direction * 1000) / 1000;
    byDirection.set(key, (byDirection.get(key) ?? 0) + length);
  }
  const heaviestFirst = [...byDirection].sort((a, b) => b[1] - a[1]);
  for (const [direction, weight] of heaviestFirst) {
    const near = clusters.find((cluster) => apartOnQuarter(cluster.direction, direction) <= SAME_DIRECTION_DEG);
    if (near) {
      near.offsets += offsetOnQuarter(near.direction, direction) * weight;
      near.weight += weight;
    } else {
      clusters.push({ direction, weight, offsets: 0 });
    }
  }
  if (clusters.length === 0) return [];
  const strongest = Math.max(...clusters.map((cluster) => cluster.weight));
  return clusters
    .filter((cluster) => cluster.weight >= strongest * LEAST_SHARE)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MOST_DIRECTIONS)
    .map((cluster) => (((cluster.direction + cluster.offsets / cluster.weight) % 90) + 90) % 90);
}

/** What a picture's stops are measured on: its edges, and for a flat fold the points its symmetry is read from. */
interface Measured {
  directions: number[];
  /** Mirror axes of the drawn fold, in [0°, 180°); empty for a crease pattern, which Upright does not stand. */
  axes: number[];
}

const measuredPictures = new WeakMap<object, Measured | null>();
const measuredFolds = new WeakMap<FoldedPicture, TurnMeasure>();

/** A face's edges, and its corners with the points a third of the way along each edge, as Upright reads them. */
function addRing(ring: readonly Point[], segments: Segment[], points: Point[] | null): void {
  ring.forEach((point, index) => {
    const next = ring[(index + 1) % ring.length]!;
    segments.push([point, next]);
    if (points) {
      const along = (t: number): Point => ({ x: point.x + (next.x - point.x) * t, y: point.y + (next.y - point.y) * t });
      points.push(point, along(1 / 3), along(2 / 3));
    }
  });
}

function measure(segments: Segment[], points: Point[] | null): Measured {
  return { directions: strongestDirections(segments), axes: points ? mirrorAxes(points) : [] };
}

/** A flat fold's faces on its unspread posed picture, from the faces its capture keeps on the paper. */
function measureFaces(paperFaces: string): Measured | null {
  const read = readPaperFaces(paperFaces);
  if (!read || read === NEWER_PAPER_FACES) return null;
  const { points, rings } = read.faces;
  const segments: Segment[] = [];
  const mirrorPoints: Point[] = [];
  for (const ring of rings) {
    if (ring.length < 3) continue;
    addRing(
      ring.map((index) => ({ x: points[index]![2], y: points[index]![3] })),
      segments,
      mirrorPoints
    );
  }
  return segments.length > 0 ? measure(segments, mirrorPoints) : null;
}

/** A drawing that is the fold itself: an unspread flat fold's faces, or a crease pattern's lines and paper. */
function measureScene(scene: PaperScene, flat: boolean): Measured | null {
  const segments: Segment[] = [];
  const mirrorPoints: Point[] | null = flat ? [] : null;
  for (const item of scene.items) {
    if (item.hidden) continue;
    if (item.kind === 'face') {
      for (const ring of item.rings) addRing(ring.map(([x, y]) => ({ x, y })), segments, mirrorPoints);
    } else if (item.kind === 'line' && !flat) {
      segments.push([
        { x: item.a[0], y: item.a[1] },
        { x: item.b[0], y: item.b[1] },
      ]);
    }
  }
  return segments.length > 0 ? measure(segments, mirrorPoints) : null;
}

/**
 * A held flat fold's measure, before any turn: its faces as the kernel read
 * them for its picture, and its mirror axes as Upright reads them
 * (`foldedMirrorAxes`). Read once per figure read.
 */
export function foldTurnMeasure(read: FoldedPicture): TurnMeasure {
  const known = measuredFolds.get(read);
  if (known) return known;
  const segments: Segment[] = [];
  for (const face of read.scene?.faces ?? []) addRing(face.outline, segments, null);
  const measured = { directions: strongestDirections(segments), axes: foldedMirrorAxes(read) };
  measuredFolds.set(read, measured);
  return measured;
}

const quarter = (degrees: number) => ((degrees % 90) + 90) % 90;
const half = (degrees: number) => ((degrees % 180) + 180) % 180;

/** The step's stored picture's measure, before its turn; null for a picture that is not the fold. */
function measuredOf(step: DiagramStep): TurnMeasure | null {
  if (isLockedStep(step)) return null;
  const source = step.source;
  if (source?.kind !== 'cp' && source?.kind !== 'fold-step') return null;
  const { render } = source;
  const picture = step.picture;
  if (picture?.kind !== 'scene') return null;
  if (render.mode === 'folded-flat') {
    if (render.presentation?.kind === 'perspective') return null;
    if (!measuredPictures.has(picture)) {
      // With no spread its drawing is the fold, faces on the paper or not.
      const unspread = render.spread ? null : storedScene(picture);
      measuredPictures.set(
        picture,
        picture.paperFaces ? measureFaces(picture.paperFaces) : unspread ? measureScene(unspread, true) : null
      );
    }
  } else if (render.mode === 'crease-pattern') {
    if (!measuredPictures.has(picture)) {
      const scene = storedScene(picture);
      measuredPictures.set(picture, scene ? measureScene(scene, false) : null);
    }
  } else {
    return null;
  }
  const measured = measuredPictures.get(picture);
  if (!measured) return null;
  // Read on the picture as its pose drew it, turned by its own turn: taken back to before it.
  const turn = render.rotationDeg;
  return {
    directions: measured.directions.map((direction) => quarter(direction - turn)),
    axes: measured.axes.map((axis) => half(axis - turn)),
  };
}

/** Turns, each in (−180°, 180°], ascending, those within a twentieth of a degree of one before them dropped. */
function distinctTurns(turns: Iterable<number>): number[] {
  const sorted = [...turns].map(signedTurn).sort((a, b) => a - b);
  const kept: number[] = [];
  for (const turn of sorted) {
    const last = kept[kept.length - 1];
    if (last === undefined || turn - last >= SAME_STOP_DEG) kept.push(turn);
  }
  // −179.99° and 180° are one stop, at either end of the track.
  if (kept.length > 1 && kept[0]! + 360 - kept[kept.length - 1]! < SAME_STOP_DEG) kept.shift();
  return kept;
}

/**
 * The step's stops: read on its stored picture when that is the fold, else
 * on the fold its Pose holds (`held`), else none. A direction at α before
 * any turn stands straight at a turn of −α, and a quarter turn on from
 * there; a mirror axis at α stands upright at 90° less α, either way up
 * (`uprightTurn`).
 */
export function rotationStops(step: DiagramStep, held: TurnMeasure | null = null): RotationStops {
  const measured = measuredOf(step) ?? held;
  if (!measured) return NONE;
  const straight = measured.directions.flatMap((direction) => [0, 1, 2, 3].map((k) => 90 * k - direction));
  const upright = measured.axes.flatMap((axis) => [90 - axis, 270 - axis]);
  return { straight: distinctTurns(straight), upright: distinctTurns(upright) };
}

/** Whether a step's stops need the fold its Pose holds: a flat capture with a spread and no faces on the paper. */
export function stopsNeedHeldFold(step: DiagramStep): boolean {
  const source = step.source;
  if (source?.kind !== 'cp' || source.render.mode !== 'folded-flat') return false;
  if (source.render.presentation?.kind === 'perspective' || !source.render.spread) return false;
  return step.picture?.kind === 'scene' && !step.picture.paperFaces;
}

/**
 * The stop nearest `turn` within `within` degrees, the short way round, or
 * null: where a dragged thumb settles.
 */
export function nearestStop(stops: readonly number[], turn: number, within: number): number | null {
  let best: number | null = null;
  let bestGap = Infinity;
  for (const stop of stops) {
    const gap = Math.abs(signedTurn(stop - turn));
    if (gap <= within && gap < bestGap) {
      best = stop;
      bestGap = gap;
    }
  }
  return best;
}
