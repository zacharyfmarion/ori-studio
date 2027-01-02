/**
 * Where a step's marks go as the layers under them open, as the app carries
 * them when an author spreads a picture otherwise
 * (`diagram/annotate/annotationCarry.ts`): each point that a mark was put down
 * by belongs to a layer, and goes where that goes.
 *
 * Pure.
 */
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import { meanValueWeights } from '../../cp-workspace/folded/foldedLayerSpread';
import type { Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { cornersOf, panelAt, sheetPointAt } from './layerWays';
import type { PlanePoint, RecordedMark, SheetPlace } from './recordedDiagram';

/**
 * A slide, a turn and a change of size in the picture's plane: (u, v) goes to
 * (a u + c v + x, b u + d v + y). `rise` is how far it goes toward the eye at
 * the plane's origin, and `lean` how much further for each step across and up.
 */
export interface MarkShift {
  a: number;
  b: number;
  c: number;
  d: number;
  x: number;
  y: number;
  rise: number;
  lean: PlanePoint;
}

/** A point of the paper: the corners of the panel it is on, and how much of each makes it up. */
export interface PaperPoint {
  corners: readonly number[];
  weights: readonly number[];
}

/** A point of a mark on the paper, and where that is in the picture. */
export interface Footing extends PaperPoint {
  at: PlanePoint;
}

const UNMOVED: MarkShift = { a: 1, b: 0, c: 0, d: 1, x: 0, y: 0, rise: 0, lean: [0, 0] };
/** How much of a mark the points of it that are known must span, for a turn of them to be a turn of it. */
const SPANS = 0.4;
/** Points that come this much nearer to each other, as a share, all but meet: they say nothing of a turn. */
const MEETS = 0.2;
/** The most that what is no line grows or shrinks: its pen and its head do with it, however far its points part. */
const GROWS = 1.5;
/** The shortest that a line gets, as a share: with no length at all it would have no way to lie. */
const SHORTEST = 0.02;

export const shiftedPoint = ({ a, b, c, d, x, y }: MarkShift, [u, v]: PlanePoint): PlanePoint => [
  a * u + c * v + x,
  b * u + d * v + y,
];

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const middleOf = (points: readonly PlanePoint[]): PlanePoint => [
  mean(points.map(([x]) => x)),
  mean(points.map(([, y]) => y)),
];
const spanOf = (points: readonly PlanePoint[]) =>
  Math.max(0, ...points.flatMap(([x, y]) => points.map(([u, v]) => Math.hypot(u - x, v - y))));

/**
 * What each of a mark's points is on, for `seen`: where every vertex of the
 * paper is from the picture's plane, `x, y, z` of each. Null for one that is on
 * none of it, or was said to be off the paper.
 */
export function footingsOf(
  { on }: Pick<RecordedMark, 'on'>,
  paper: FoldMovingPaper,
  seen: Float64Array,
  near: number
): (Footing | null)[] {
  return on.map((foot) => {
    const panel = foot && panelAt(paper, foot.sheet);
    if (!foot || panel === null) return null;
    const corners = cornersOf(paper, panel);
    const outline = corners.map((v) => ({ x: seen[3 * v]!, y: seen[3 * v + 1]! }));
    const weights = meanValueWeights(outline, { x: foot.at[0], y: foot.at[1] }, near);
    return weights && { at: foot.at, corners, weights };
  });
}

/** How near a side of a panel a point of the sheet is on it, as a share of the sheet. */
const ON_SIDE = 1e-6;

/** The same place of the sheet on another paper, folded further: null off the sheet. */
export function pointOnSheet(paper: FoldMovingPaper, place: SheetPlace): PaperPoint | null {
  const panel = panelAt(paper, place);
  if (panel === null) return null;
  const corners = cornersOf(paper, panel);
  const outline = corners.map((v) => ({ x: paper.sheet[2 * v]!, y: paper.sheet[2 * v + 1]! }));
  const [x, y] = sheetPointAt(paper, place);
  const [right] = sheetPointAt(paper, [1, 0]);
  const [left] = sheetPointAt(paper, [0, 0]);
  const weights = meanValueWeights(outline, { x, y }, ON_SIDE * (right - left));
  return weights && { corners, weights };
}

/** What a point of the paper has of something that is given for each vertex, as `x, y, z`. */
export function valueAt(
  { corners, weights }: PaperPoint,
  values: Float64Array | Float32Array
): Vec3 {
  const along = (axis: number) =>
    weights.reduce((sum, weight, c) => sum + weight * values[3 * corners[c]! + axis]!, 0);
  return [along(0), along(1), along(2)];
}

/**
 * How a mark goes: each of its points to where it now is, and where it is not
 * on the paper with the rest. `level` is how near the eye it is when none of
 * it is.
 */
export function markShift(
  mark: Pick<RecordedMark, 'points' | 'turns' | 'isLine'>,
  footings: readonly (Footing | null)[],
  now: readonly (Vec3 | null)[],
  level: number
): MarkShift {
  const { points } = mark;
  const from = points.map((point, k) => footings[k]?.at ?? point);
  const to = points.map((point, k): PlanePoint => {
    const at = now[k];
    return at ? [at[0], at[1]] : point;
  });
  const shift = shiftTaking(mark, from, to);
  const [start, end] = now;
  if (points.length === 2 && start && end) {
    const leaning = leanBetween(start, end, spanOf(points));
    if (leaning) return { ...shift, ...leaning };
  }
  const levels = now.flatMap((at) => (at ? [at[2]] : []));
  return { ...shift, rise: levels.length > 0 ? mean(levels) : level };
}

/**
 * The shift that takes the points nearest to where they are to go. Known in one
 * spot only, a mark slides and does not turn.
 */
function shiftTaking(
  { points, turns, isLine }: Pick<RecordedMark, 'points' | 'turns' | 'isLine'>,
  from: readonly PlanePoint[],
  to: readonly PlanePoint[]
): MarkShift {
  if (from.length === 0) return UNMOVED;
  const [[fx, fy], [tx, ty]] = [middleOf(from), middleOf(to)];
  let [size, a, b] = [0, 0, 0];
  if (turns && spanOf(from) > SPANS * spanOf(points)) {
    from.forEach(([x, y], k) => {
      const [p, q, u, v] = [x - fx, y - fy, to[k]![0] - tx, to[k]![1] - ty];
      size += p * p + q * q;
      a += p * u + q * v;
      b += p * v - q * u;
    });
  }
  const long = Math.hypot(a, b);
  const grown = size > 0 ? long / size : 1;
  const way: PlanePoint = long > 0 ? [a / long, b / long] : [1, 0];
  const turned =
    isLine && points.length === 2
      ? stretchedAlong(points, way, grown)
      : sized(grown > MEETS ? way : [1, 0], grown);
  return {
    ...UNMOVED,
    ...turned,
    x: tx - (turned.a * fx + turned.c * fy),
    y: ty - (turned.b * fx + turned.d * fy),
  };
}

type Turned = Pick<MarkShift, 'a' | 'b' | 'c' | 'd'>;

/** Turned by the angle that has that cosine and sine, and larger or smaller all over. */
function sized([cos, sin]: PlanePoint, grown: number): Turned {
  const size = Math.min(GROWS, Math.max(1 / GROWS, grown));
  return { a: size * cos, b: size * sin, c: -size * sin, d: size * cos };
}

/** A line goes from one of its ends to the other, and is no thicker for it. */
function stretchedAlong(
  [[x0, y0], [x1, y1]]: readonly PlanePoint[],
  [cos, sin]: PlanePoint,
  grown: number
): Turned {
  const long = Math.hypot(x1 - x0, y1 - y0);
  const [x, y] = [(x1 - x0) / long, (y1 - y0) / long];
  // What is along it grows, and then all of it turns.
  const more = Math.max(SHORTEST, grown) - 1;
  const [p, q, r] = [1 + more * x * x, more * x * y, 1 + more * y * y];
  return { a: cos * p - sin * q, b: sin * p + cos * q, c: cos * q - sin * r, d: sin * q + cos * r };
}

/** A line rises with the layer at each of its ends: the tip of a flap comes nearer than its foot. */
function leanBetween(
  [ax, ay, az]: Vec3,
  [bx, by, bz]: Vec3,
  drawn: number
): Pick<MarkShift, 'rise' | 'lean'> | null {
  const [x, y] = [bx - ax, by - ay];
  const long = x * x + y * y;
  if (Math.sqrt(long) <= SPANS * drawn) return null;
  const lean: PlanePoint = [(x * (bz - az)) / long, (y * (bz - az)) / long];
  return { lean, rise: az - lean[0] * ax - lean[1] * ay };
}

/** The shot of a plane with what is drawn on it shifted. */
export function shotShifted(shot: FoldVideoShot, shift: MarkShift): FoldVideoShot {
  const { x, y, rise, lean } = shift;
  const size = Math.max(Math.hypot(shift.a, shift.b), Math.hypot(shift.c, shift.d));
  const [a, b, c, d] = [shift.a / size, shift.b / size, shift.c / size, shift.d / size];
  const [p, q] = lean;
  const turn: Mat3 = [a, c, 0, b, d, 0, p * a + q * b, p * c + q * d, 1];
  const [cx, cy, cz] = shot.centre;
  const [u, v] = [(cx - x) / size, (cy - y) / size];
  const area = a * d - b * c;
  return {
    ...shot,
    rotation: multiplyMat3(shot.rotation, turn),
    centre: [(d * u - c * v) / area, (a * v - b * u) / area, (cz - rise - p * cx - q * cy) / size],
    scale: shot.scale * size,
    radius: shot.radius / size,
  };
}
