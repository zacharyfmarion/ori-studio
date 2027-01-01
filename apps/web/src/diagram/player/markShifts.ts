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
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { panelAt } from './layerWays';
import type { PlanePoint, RecordedMark } from './recordedDiagram';

/**
 * A slide, a turn and a change of size in the picture's plane: (u, v) goes to
 * (a u - b v + x, b u + a v + y). `rise` is how far it goes toward the eye at
 * the plane's origin, and `lean` how much further for each step across and up.
 */
export interface MarkShift {
  a: number;
  b: number;
  x: number;
  y: number;
  rise: number;
  lean: PlanePoint;
}

/** A point of a mark on the paper: the corners of the panel it is on, and how much of each makes it up. */
export interface Footing {
  at: PlanePoint;
  corners: readonly number[];
  weights: readonly number[];
}

/** A place across, up and toward the eye from the picture's plane. */
export type PlaceInView = readonly [x: number, y: number, z: number];

const UNMOVED: MarkShift = { a: 1, b: 0, x: 0, y: 0, rise: 0, lean: [0, 0] };
/** How much of a mark the points of it that are known must span, for a turn of them to be a turn of it. */
const SPANS = 0.4;
/** Points that come this much nearer to each other, as a share, all but meet: they say nothing of a turn. */
const MEETS = 0.2;

export const shiftedPoint = ({ a, b, x, y }: MarkShift, [u, v]: PlanePoint): PlanePoint => [
  a * u - b * v + x,
  b * u + a * v + y,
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
    const corners = [...paper.ring.subarray(paper.ring_start[panel], paper.ring_start[panel + 1])];
    const outline = corners.map((v) => ({ x: seen[3 * v]!, y: seen[3 * v + 1]! }));
    const weights = meanValueWeights(outline, { x: foot.at[0], y: foot.at[1] }, near);
    return weights && { at: foot.at, corners, weights };
  });
}

/** Where a footing is now, with the vertices where `seen` has them. */
export function placeOf({ corners, weights }: Footing, seen: Float64Array): PlaceInView {
  const along = (axis: number) =>
    weights.reduce((sum, weight, c) => sum + weight * seen[3 * corners[c]! + axis]!, 0);
  return [along(0), along(1), along(2)];
}

/**
 * How a mark goes: each of its points to where it now is, and where it is not
 * on the paper with the rest. `level` is how near the eye it is when none of
 * it is.
 */
export function markShift(
  { points, turns }: Pick<RecordedMark, 'points' | 'turns'>,
  footings: readonly (Footing | null)[],
  now: readonly (PlaceInView | null)[],
  level: number
): MarkShift {
  const from = points.map((point, k) => footings[k]?.at ?? point);
  const to = points.map((point, k): PlanePoint => {
    const at = now[k];
    return at ? [at[0], at[1]] : point;
  });
  const shift = shiftTaking(points, from, to, turns);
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
  points: readonly PlanePoint[],
  from: readonly PlanePoint[],
  to: readonly PlanePoint[],
  turns: boolean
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
  [a, b] = size > 0 && Math.hypot(a, b) > MEETS * size ? [a / size, b / size] : [1, 0];
  return { ...UNMOVED, a, b, x: tx - (a * fx - b * fy), y: ty - (b * fx + a * fy) };
}

/** A line rises with the layer at each of its ends: the tip of a flap comes nearer than its foot. */
function leanBetween(
  [ax, ay, az]: PlaceInView,
  [bx, by, bz]: PlaceInView,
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
  const { a, b, x, y, rise, lean } = shift;
  const size = Math.hypot(a, b);
  const [c, s] = [a / size, b / size];
  const [p, q] = lean;
  const turn: Mat3 = [c, -s, 0, s, c, 0, p * c + q * s, q * c - p * s, 1];
  const [cx, cy, cz] = shot.centre;
  const [u, v] = [(cx - x) / size, (cy - y) / size];
  return {
    ...shot,
    rotation: multiplyMat3(shot.rotation, turn),
    centre: [c * u + s * v, c * v - s * u, (cz - rise - p * cx - q * cy) / size],
    scale: shot.scale * size,
    radius: shot.radius / size,
  };
}
