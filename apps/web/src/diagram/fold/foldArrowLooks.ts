/**
 * How a Fold step's fold arrows are drawn, as published diagrams draw them,
 * once every action of the step has laid its marks on the one picture
 * (`foldStepPicture.ts`): which valley arrows are hooked, the side each loops
 * or bows to, which mountain arrows hook round the paper's free edge, and
 * where a rabbit ear's heads stop. One pass over the whole step, because a
 * side is chosen against every other mark the step draws.
 *
 * 1. **Hook or not** ({@link mayHook}). A valley arrow, as the viewer sees
 *    it, is hooked unless its tail is behind a flap, it is shorter than
 *    5 mm, a circle sits on its tail, or it is a bare sheet's fold in half or
 *    along a diagonal (`plain`), which diagrams draw as a plain arc.
 * 2. **Side** ({@link sideScore}): each side scored, its terms compared in
 *    order — a hook's loop off the paper, outside the paper that moves; clear
 *    of the step's other marks and of the step number's and the caption's
 *    room; an arc's bow over the paper; for an arrow running sideways, the
 *    side that bows down; the side it was laid with.
 * 3. **Mirrored pairs**: two arrows of one kind whose ends mirror each other
 *    across one line take mirrored sides — opposite signs of bend — scored
 *    together; the mirror is broken only where it would make the two cross
 *    and another choice does not.
 * 4. **Mountain edge hooks** ({@link edgeHookEnds}): a mountain arrow with a
 *    free edge (`edge`) is laid as a U round it, centred where the walk out
 *    from the fold line leaves the paper, 4 mm wide, its tail 1 mm and its tip
 *    0.7 mm inside the edge, running toward the edge's longer stretch, its tip
 *    behind the paper it goes under and hidden there on a front view. Not one
 *    between circled points: it is what joins them. Its middle — from its
 *    tail to its far turn — runs within 25° of the way the fold moves the
 *    paper, square to the fold line ({@link placedEdgeHook}): where it would
 *    not, it runs the other way along the edge if that is within it, and
 *    otherwise is turned toward the fold's way, its ends still inside the
 *    paper and its far turn past the edge.
 * 5. **Mountain tip loops** ({@link tipLoopCubics}): a mountain arrow from a
 *    tip of the paper to where the fold lands it (`tip`) loops over the tip,
 *    off the paper, and runs back across it to the head; its side scored as a
 *    valley hook's is, its curl off the paper and then its body over it.
 * 6. **Heads that meet**: two arrows whose heads land on one point — a rabbit
 *    ear's pair, a mirrored pair — each stop 0.6 mm short of it.
 *
 * Fold-and-unfold arrows, pushes and pleat arrows are left as they are, and a
 * lone mountain arrow with no edge keeps its arc: they are only what a side
 * keeps clear of. Every point is in picture units, y down, and a millimetre is
 * the canvas's (`mmInPictureUnits`).
 *
 * Pure: no React, no store, no engine.
 */

import {
  ARROW_BEND,
  arrowApex,
  type PictureFrame,
  type PicturePoint,
} from '../annotate/annotationModel';
import { INK_UNITS, mmInPictureUnits } from '../annotate/canvasInk';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import { DIAGRAM_FISHTAIL_PUSH_INK, DIAGRAM_PLEAT_INK } from '../../lib/stepDiagram/diagramInk';
import {
  EDGE_HOOK_REACH_MM,
  edgeHookCubics,
  hookSideOf,
  tipLoopCubics,
  valleyHookCubic,
  type HookCubic,
  type HookSide,
} from '../../lib/stepDiagram/hookedArrowGeometry';
import { arcExtent, arcThroughPoints } from '../../lib/stepDiagram/stepDiagramGeometry';

/** One of the step's fold arrows: where its mark is, and what its look is decided by beyond the mark. */
export interface StepFoldArrow {
  /** Where its mark is among the step's marks. */
  index: number;
  /** A plain arc whatever else holds: a bare sheet's fold in half or along a diagonal (`bareSheetFold`). */
  plain?: true;
  /** A mountain arrow's free edge, as the picture shows it: the edge it hooks round. Without one it stays an arc. */
  edge?: PictureEdge;
  /**
   * A mountain arrow from a tip of the paper that moves to where the fold
   * lands it (`FoldFreeEdge.tip`): drawn as a loop over the tip (rule 5).
   */
  tip?: true;
}

/** A free edge of the paper that moves, as the picture shows it. */
export interface PictureEdge {
  /** Where the walk out from the fold line leaves the paper that moves: where the hook is centred. */
  at: PicturePoint;
  /** A unit vector along the edge. */
  along: PicturePoint;
  /** The unit normal across the edge, out of the paper that moves. */
  out: PicturePoint;
  /** How far the edge runs from `at`, back against `along` (≤ 0) and on along it (≥ 0). */
  reach: readonly [number, number];
  /**
   * The way the walk went out from the fold line, a unit vector: square to
   * the fold line, the way the fold moves the paper. Unsaid, a U is laid by
   * its edge alone.
   */
  walk?: PicturePoint;
}

/** The picture a step's arrows are drawn on. */
export interface StepArrowPicture {
  frame: PictureFrame;
  /** Whether a point lies on the paper the picture draws. */
  onPaper: (point: PicturePoint) => boolean;
  /** Whether it shows the paper's front: only there is an edge hook's tip marked behind the paper it goes under. */
  front: boolean;
}

/** A curve as points along it, tail first. */
type Polyline = readonly PicturePoint[];

/** What a fold arrow's side keeps clear of: a curve, or a glyph's line, and how near another stroke may come to it. */
export interface StepObstacle {
  points: Polyline;
  reach: number;
  /** Its ends: where another arrow may meet it, as two heads landing on one point do. */
  ends: readonly PicturePoint[];
}

/** A side of an arrow's travel: +1 its left as the page shows it, the way a positive bend bows; −1 its right. */
type Side = HookSide;

const SIDES: readonly Side[] = [1, -1];

const mm = mmInPictureUnits;

/** Shorter than this, a valley arrow is a plain arc: a hook's loop would be most of it (rule 1). */
const SHORTEST_HOOK = mm(5);
/** A circle this near an arrow's tail sits on it (rule 1). */
const ON_THE_TAIL = mm(1);
/** How near another arrow's stroke a curve may come: more than half a head's width, so its head is kept clear too. */
const STROKE_CLEARANCE = mm(1);
/** How far a push's glyph reaches either side of its line: its head's half-width. */
const PUSH_HALF_WIDTH = DIAGRAM_FISHTAIL_PUSH_INK.headHalf * INK_UNITS;
/** How far a pleat arrow's Zs step either side of its line. */
const PLEAT_HALF_WIDTH = DIAGRAM_PLEAT_INK.step * INK_UNITS;
/** Two ends nearer than this are one: two heads landing on one point, say. */
const SAME_END = mm(1);
/** About an end two marks share they meet as they must: a head's length and a little, left out of the test. */
const AT_A_SHARED_END = mm(3);
/** How far past the frame a curve may reach before it is where the step number or the caption is set. */
const PAST_THE_FRAME = mm(1);
/** The step number's corner: this share of the frame's top edge from its left, and of its left edge from its top. */
const NUMBER_CORNER = 1 / 3;
/** Within 30° of horizontal, an arrow runs sideways (rule 2): the tangent of that. */
const SIDEWAYS = Math.tan(Math.PI / 6);
/** Two arrows whose ends mirror to within this, 1% of the picture, are a mirrored pair (rule 3). */
const MIRRORED = 0.01;
/** A mountain fold's edge hook: its width along the edge, and how far inside the edge its tail and its tip are. */
const EDGE_HOOK = { width: mm(4), tail: mm(1), tip: mm(0.7) } as const;
/** The most an edge hook's middle, tail to far turn, leans from the way the fold moves the paper (rule 4): 25°. */
const MOST_LEAN = (25 * Math.PI) / 180;
/** How far past its edge a turned edge hook's far turn reaches, at least, square to the edge (rule 4). */
const TURNED_PAST_THE_EDGE = mm(3);
/** Two heads landing nearer than this each stop {@link STOP_SHORT} short (rule 6). */
const HEADS_MEET = mm(1);
const STOP_SHORT = mm(0.6);
/** A group of mirrored arrows up to this size is tried every way; a larger one only its two mirrored ways. */
const TRIED_EVERY_WAY = 6;
/** Rounds of choosing each group's sides against the others' latest: enough for a step's few arrows to settle. */
const ROUNDS = 4;

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dot = (a: PicturePoint, b: PicturePoint) => a[0] * b[0] + a[1] * b[1];

/** The unit normal to the left of `v` as the page shows it (y down); null for no direction. */
function leftOf(v: PicturePoint): PicturePoint | null {
  const length = Math.hypot(v[0], v[1]);
  return length > 0 ? [v[1] / length, -v[0] / length] : null;
}

/**
 * Rule 1: whether a valley arrow is hooked. Not when it must stay a plain arc
 * (`plain`), its tail is behind a flap, it is shorter than 5 mm, or a circle
 * sits on its tail — a loop round a circled point would hide the point it
 * names.
 */
export function mayHook(
  mark: KnownDiagramAnnotation,
  arrow: Pick<StepFoldArrow, 'plain'>,
  circles: readonly PicturePoint[]
): boolean {
  if (arrow.plain) return false;
  if ((mark.behind?.from ?? 0) > 0) return false;
  if (distance(mark.from, mark.to) < SHORTEST_HOOK) return false;
  return !circles.some((circle) => distance(circle, mark.from) <= ON_THE_TAIL);
}

/** The points of a cubic, tail first. */
function cubicPoints([p0, p1, p2, p3]: HookCubic, count = 32): PicturePoint[] {
  const points: PicturePoint[] = [];
  for (let k = 0; k <= count; k += 1) {
    const t = k / count;
    const [a, b, c, d] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
    points.push([
      a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    ]);
  }
  return points;
}

/** The points of a fold arrow's arc of `bend`, tail first; its chord where it does not bow. */
function arcPoints(from: PicturePoint, to: PicturePoint, bend: number, count = 24): PicturePoint[] {
  const arc = arcThroughPoints(from, arrowApex(from, to, bend), to);
  if (!arc) return [from, to];
  const sweep = arc.ccw ? arcExtent(arc) : -arcExtent(arc);
  const points: PicturePoint[] = [];
  for (let k = 0; k <= count; k += 1) {
    const angle = arc.from + (sweep * k) / count;
    points.push([
      arc.center[0] + arc.radius * Math.cos(angle),
      arc.center[1] + arc.radius * Math.sin(angle),
    ]);
  }
  return points;
}

const svg = ([x, y]: PicturePoint) => ({ x, y });

/** A valley hook's cubic from `from` to `to`, looping to `side`, as the canvas draws it. */
function hookCubic(from: PicturePoint, to: PicturePoint, side: Side): HookCubic | null {
  return valleyHookCubic(svg(from), svg(to), side, INK_UNITS);
}

/** A mountain fold's tip loop from `from` to `to`, curling to `side`, as the canvas draws it. */
function tipLoop(
  from: PicturePoint,
  to: PicturePoint,
  side: Side
): readonly [HookCubic, HookCubic] | null {
  return tipLoopCubics(svg(from), svg(to), side, INK_UNITS);
}

/** A tip loop's points, tail first: its curl over the tip, then its body; its chord where its ends meet. */
function tipLoopPoints(from: PicturePoint, to: PicturePoint, side: Side): Polyline {
  const cubics = tipLoop(from, to, side);
  return cubics
    ? [...cubicPoints(cubics[0], 16), ...cubicPoints(cubics[1], 24).slice(1)]
    : [from, to];
}

/**
 * A tip loop's side's terms but `clear` (rule 5): `loop` 1 where its curl
 * lies mostly off the paper, as a valley hook's loop is scored; `paper` how
 * many of four points along its body, which runs back across the paper, lie
 * over it, 0 to 4 as an arc's are; `kept` 1 on the side it was laid with.
 */
function tipTerms(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  today: Side,
  onPaper: (point: PicturePoint) => boolean
): Omit<SideScore, 'clear'> {
  const kept = side === today ? 1 : 0;
  const cubics = tipLoop(from, to, side);
  if (!cubics) return { loop: 0, paper: 0, down: 0, kept };
  const curl = cubicPoints(cubics[0], 16).slice(1);
  const body = cubicPoints(cubics[1], 5).slice(1, -1);
  return {
    loop: curl.filter((point) => !onPaper(point)).length * 2 >= curl.length ? 1 : 0,
    paper: body.filter(onPaper).length,
    down: 0,
    kept,
  };
}

/** A valley hook's or an arc's curve on `side`. */
function arrowCurve(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  hook: boolean,
  side: Side
): Polyline {
  if (hook) {
    const cubic = hookCubic(from, to, side);
    return cubic ? cubicPoints(cubic) : [from, to];
  }
  return arcPoints(from, to, side * Math.abs(bend));
}

/**
 * A mountain fold's edge hook on `side` round `edge`: its tail and its tip.
 * It runs along the edge the way whose left — or right, for side −1 — is out
 * of the paper, so its U reaches out past the edge. Centred where the walk
 * left the paper, unless that would take it past the end of the edge: then
 * slid along the edge only as far as keeps it on it, and centred on an edge
 * too short for it.
 */
export function edgeHookEnds(
  edge: PictureEdge,
  side: Side
): { tail: PicturePoint; tip: PicturePoint } {
  const left = leftOf(edge.along) ?? [0, 0];
  const runs = dot(left, edge.out) * side > 0 ? 1 : -1;
  const [lo, hi] = edge.reach;
  const half = EDGE_HOOK.width / 2;
  const slide =
    hi - lo <= EDGE_HOOK.width ? (lo + hi) / 2 : Math.min(Math.max(0, lo + half), hi - half);
  const at = (by: number, inside: number): PicturePoint => [
    edge.at[0] + edge.along[0] * (slide + by * runs) - edge.out[0] * inside,
    edge.at[1] + edge.along[1] * (slide + by * runs) - edge.out[1] * inside,
  ];
  return { tail: at(-half, EDGE_HOOK.tail), tip: at(half, EDGE_HOOK.tip) };
}

/**
 * The side on which an edge hook runs toward the longer stretch of its edge —
 * the way the hook stays on the edge — or `otherwise` where the two are equal.
 */
function longerReachSide(edge: PictureEdge, otherwise: Side): Side {
  const [lo, hi] = edge.reach;
  if (Math.abs(hi + lo) < 1e-9) return otherwise;
  const toward = hi > -lo ? 1 : -1;
  const left = leftOf(edge.along) ?? [0, 0];
  return dot(left, edge.out) * toward > 0 ? 1 : -1;
}

/** An edge hook's tail and tip. */
interface HookEnds {
  tail: PicturePoint;
  tip: PicturePoint;
}

/**
 * How far an edge hook laid along its edge on `side` ({@link edgeHookEnds})
 * leans from the way the fold moves the paper: the angle between its middle,
 * from its tail to its far turn, and the walk. Null where the walk is not
 * known.
 */
function edgeHookLean(edge: PictureEdge, side: Side): number | null {
  const { walk } = edge;
  if (!walk) return null;
  const { tail, tip } = edgeHookEnds(edge, side);
  const cubics = edgeHookCubics(svg(tail), svg(tip), side, INK_UNITS);
  if (!cubics) return null;
  const top = cubics[0][3];
  const middle: PicturePoint = [top.x - tail[0], top.y - tail[1]];
  const length = Math.hypot(middle[0], middle[1]);
  if (!(length > 0)) return null;
  return Math.acos(Math.min(1, Math.max(-1, dot(middle, walk) / length)));
}

/** Whether an edge hook leans more than {@link MOST_LEAN} from the fold's way whichever way it runs along its edge. */
function leansEitherWay(edge: PictureEdge): boolean {
  return SIDES.every((side) => (edgeHookLean(edge, side) ?? 0) > MOST_LEAN);
}

/**
 * Rule 4: an edge hook's tail and tip on `side` — laid along its edge
 * ({@link edgeHookEnds}), or, where it leans more than {@link MOST_LEAN} from
 * the way the fold moves the paper whichever way it runs, turned toward that
 * way ({@link turnedHookEnds}).
 */
export function placedEdgeHook(edge: PictureEdge, side: Side): HookEnds {
  return (leansEitherWay(edge) ? turnedHookEnds(edge, side) : null) ?? edgeHookEnds(edge, side);
}

/**
 * An edge hook turned toward the way the fold moves the paper (rule 4), on
 * `side`: its middle, square to its chord, turned from the edge's normal
 * toward the walk — all the way where it can, and otherwise as far as keeps
 * its far turn {@link TURNED_PAST_THE_EDGE} past the edge. Its ends as deep
 * inside the edge as at least an edge hook's, its tail 1 mm and its tip
 * 0.7 mm, the one nearer the edge at that; its middle on the line through
 * where the walk left the paper, slid along the edge only as far as keeps its
 * ends beside the edge's stretch. Null without a walk.
 */
function turnedHookEnds(edge: PictureEdge, side: Side): HookEnds | null {
  const { walk, out, at } = edge;
  if (!walk) return null;
  // The turn from the edge's normal to the walk, signed.
  const full = Math.atan2(out[0] * walk[1] - out[1] * walk[0], dot(out, walk));
  const reach = mm(EDGE_HOOK_REACH_MM);
  const half = EDGE_HOOK.width / 2;
  const steps = Math.ceil(Math.abs(full) / (Math.PI / 180));
  for (let step = steps; step >= 0; step -= 1) {
    const by = steps > 0 ? (full * step) / steps : 0;
    const axis: PicturePoint = [
      out[0] * Math.cos(by) - out[1] * Math.sin(by),
      out[0] * Math.sin(by) + out[1] * Math.cos(by),
    ];
    // Tail to tip, so the U reaches out along `axis` on `side`.
    const along: PicturePoint = [-axis[1] * side, axis[0] * side];
    const across = dot(along, out);
    // How deep the chord's middle is: each end at least as deep as an edge hook's.
    const depth = Math.max(EDGE_HOOK.tail - half * across, EDGE_HOOK.tip + half * across);
    const square = dot(axis, out);
    if (!(square > 0) || reach * square - depth < TURNED_PAST_THE_EDGE) continue;
    const inward = depth / square;
    const middle: PicturePoint = [at[0] - axis[0] * inward, at[1] - axis[1] * inward];
    // Along the edge, its ends beside its stretch where it is long enough.
    const [lo, hi] = edge.reach;
    const offsets = [-half, half].map(
      (by) =>
        (middle[0] + along[0] * by - at[0]) * edge.along[0] +
        (middle[1] + along[1] * by - at[1]) * edge.along[1]
    );
    const [first, last] = [Math.min(...offsets), Math.max(...offsets)];
    const slide =
      last - first >= hi - lo
        ? (lo + hi) / 2 - (first + last) / 2
        : Math.max(lo - first, Math.min(0, hi - last));
    const placed = (by: number): PicturePoint => [
      middle[0] + along[0] * by + edge.along[0] * slide,
      middle[1] + along[1] * by + edge.along[1] * slide,
    ];
    return { tail: placed(-half), tip: placed(half) };
  }
  return null;
}

/**
 * The side an edge hook is laid on where no other mark decides (rule 4):
 * toward the longer stretch of its edge ({@link longerReachSide}) where its
 * middle leans within {@link MOST_LEAN} of the fold's way that way, the other
 * way where only that does; turned, the side whose tail is nearer the edge.
 */
function preferredEdgeSide(edge: PictureEdge, otherwise: Side): Side {
  const longer = longerReachSide(edge, otherwise);
  const other: Side = longer === 1 ? -1 : 1;
  const lean = (side: Side) => edgeHookLean(edge, side) ?? 0;
  if (lean(longer) <= MOST_LEAN) return longer;
  if (lean(other) <= MOST_LEAN) return other;
  const [one, two] = [turnedHookEnds(edge, longer), turnedHookEnds(edge, other)];
  if (!one || !two) return longer;
  const depth = ([x, y]: PicturePoint) =>
    (edge.at[0] - x) * edge.out[0] + (edge.at[1] - y) * edge.out[1];
  return depth(two.tail) < depth(one.tail) - 1e-12 ? other : longer;
}

/**
 * What a side is scored by (rule 2), each term larger for the better side,
 * compared in this order:
 * - `loop`: for a hook, 1 when its loop — the stretch behind its tail, until
 *   it crosses back beside it — lies mostly off the paper, outside the paper
 *   that moves, as diagrams loop it. First: the page makes room for a loop
 *   wherever it reaches, so it is laid outside even past the frame.
 * - `clear`: 1 unless its curve runs into another mark of the step — another
 *   arrow's stroke or head, a push, a pleat arrow — or past the frame where
 *   the step number is set (above the top edge near its left, left of the left
 *   edge near its top) or the caption (below the bottom edge).
 * - `paper`: for an arc, how much of its bow is over the paper, 0 to 4
 *   ({@link arcOverPaper}), as arcs were always bowed.
 * - `down`: for an arrow running sideways, within 30° of horizontal, 1 on the
 *   side that bows down the page, as a sideways arrow sags.
 * - `kept`: 1 on the side it was laid with — away from the picture's middle,
 *   or a pair bowed apart (`foldStepPicture.ts`) — which settles the rest.
 */
export interface SideScore {
  loop: number;
  clear: number;
  paper: number;
  down: number;
  kept: number;
}

/** A valley arrow, or a mountain arrow with no edge, as a side is scored for it: `bend` the one it was laid with. */
export interface ScoredArrow {
  from: PicturePoint;
  to: PicturePoint;
  bend: number;
  hook: boolean;
}

/** An arrow's side scored (rule 2), against the step's other marks. */
export function sideScore(
  arrow: ScoredArrow,
  side: Side,
  picture: StepArrowPicture,
  others: readonly StepObstacle[]
): SideScore {
  const curve = arrowCurve(arrow.from, arrow.to, arrow.bend, arrow.hook, side);
  const { loop, ...rest } = ownTerms(arrow, side, picture);
  return {
    loop,
    clear: clearOf(curve, [arrow.from, arrow.to], picture.frame, others) ? 1 : 0,
    ...rest,
  };
}

/** A side's terms no other mark changes: rule 2 but `clear`. */
function ownTerms(
  arrow: ScoredArrow,
  side: Side,
  picture: StepArrowPicture
): Omit<SideScore, 'clear'> {
  const { from, to, hook } = arrow;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const sideways = dx !== 0 && Math.abs(dy) <= SIDEWAYS * Math.abs(dx);
  return {
    loop: hook && loopOffPaper(from, to, side, picture.onPaper) ? 1 : 0,
    paper: hook ? 0 : arcOverPaper(from, to, side * Math.abs(arrow.bend), picture.onPaper),
    // Down the page (y down) is the left of an arrow running left, the right of one running right.
    down: sideways && side === (dx < 0 ? 1 : -1) ? 1 : 0,
    kept: side === hookSideOf(arrow.bend) ? 1 : 0,
  };
}

/**
 * How much of a fold arrow's arc lies over the paper, 0 to 4: its apex, the
 * stretch past it, and beside each end on the side it bows to — where a
 * fold-and-unfold arrow's return runs.
 */
export function arcOverPaper(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  onPaper: (point: PicturePoint) => boolean
): number {
  const chord = distance(from, to);
  const middle: PicturePoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const apex = arrowApex(from, to, bend);
  const out: PicturePoint = [apex[0] - middle[0], apex[1] - middle[1]];
  const length = Math.hypot(out[0], out[1]);
  if (!(length > 0) || !(chord > 0)) return 0;
  const beside = (end: PicturePoint): PicturePoint => [
    end[0] + (out[0] / length) * chord * 0.12,
    end[1] + (out[1] / length) * chord * 0.12,
  ];
  return [
    apex,
    [middle[0] + out[0] * 1.6, middle[1] + out[1] * 1.6] as PicturePoint,
    beside(from),
    beside(to),
  ].filter(onPaper).length;
}

/**
 * Whether a valley hook's loop on `side` — its stretch behind the tail,
 * before it crosses back beside it — lies mostly off the paper.
 */
function loopOffPaper(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  onPaper: (point: PicturePoint) => boolean
): boolean {
  const cubic = hookCubic(from, to, side);
  if (!cubic) return false;
  const length = distance(from, to);
  const along: PicturePoint = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const loop: PicturePoint[] = [];
  for (const point of cubicPoints(cubic, 64).slice(1)) {
    if (dot([point[0] - from[0], point[1] - from[1]], along) < 0) loop.push(point);
    else if (loop.length > 0) break;
  }
  const off = loop.filter((point) => !onPaper(point)).length;
  return loop.length > 0 && off * 2 >= loop.length;
}

/**
 * Whether a curve with ends `ends` keeps clear of every one of `others`, and
 * of the step number's and the caption's room past the frame. Near an end it
 * shares with another mark — two heads landing on one point — it meets that
 * mark as it must, so that stretch is left out of the test.
 */
function clearOf(
  curve: Polyline,
  ends: readonly PicturePoint[],
  frame: PictureFrame,
  others: readonly StepObstacle[]
): boolean {
  if (curve.some((point) => pastTheFrame(point, frame))) return false;
  for (const other of others) {
    const shared = ends.filter((end) => other.ends.some((each) => distance(each, end) < SAME_END));
    for (const run of runsAwayFrom(curve, shared)) {
      if (polylinesWithin(run, other.points, other.reach)) return false;
    }
  }
  return true;
}

/** Whether a point is where the step number (the frame's top left) or the caption (under the frame) is set. */
function pastTheFrame([u, v]: PicturePoint, frame: PictureFrame): boolean {
  const number =
    (v < -PAST_THE_FRAME && u < frame.width * NUMBER_CORNER) ||
    (u < -PAST_THE_FRAME && v < frame.height * NUMBER_CORNER);
  return number || v > frame.height + PAST_THE_FRAME;
}

/** The runs of a curve's points that stay {@link AT_A_SHARED_END} from every one of `ends`. */
function runsAwayFrom(curve: Polyline, ends: readonly PicturePoint[]): PicturePoint[][] {
  if (ends.length === 0) return [[...curve]];
  const runs: PicturePoint[][] = [];
  let run: PicturePoint[] = [];
  for (const point of curve) {
    if (ends.some((end) => distance(point, end) < AT_A_SHARED_END)) {
      if (run.length > 0) runs.push(run);
      run = [];
    } else run.push(point);
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

function distanceToSegment(p: PicturePoint, a: PicturePoint, b: PicturePoint): number {
  const ab: PicturePoint = [b[0] - a[0], b[1] - a[1]];
  const length2 = dot(ab, ab);
  const t =
    length2 > 0 ? Math.min(1, Math.max(0, dot([p[0] - a[0], p[1] - a[1]], ab) / length2)) : 0;
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}

/** Where segments a–b and c–d cross, as the share along a–b; null where they do not. */
function crossing(
  a: PicturePoint,
  b: PicturePoint,
  c: PicturePoint,
  d: PicturePoint
): number | null {
  const r: PicturePoint = [b[0] - a[0], b[1] - a[1]];
  const s: PicturePoint = [d[0] - c[0], d[1] - c[1]];
  const denominator = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(denominator) < 1e-15) return null;
  const ac: PicturePoint = [c[0] - a[0], c[1] - a[1]];
  const t = (ac[0] * s[1] - ac[1] * s[0]) / denominator;
  const u = (ac[0] * r[1] - ac[1] * r[0]) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** A polyline's segments; a lone point as a segment of no length. */
function segmentsOf(line: Polyline): (readonly [PicturePoint, PicturePoint])[] {
  if (line.length === 1) return [[line[0]!, line[0]!]];
  return line.slice(1).map((end, k) => [line[k]!, end] as const);
}

/** Whether two polylines come within `reach` of each other anywhere. */
function polylinesWithin(p: Polyline, q: Polyline, reach: number): boolean {
  const others = segmentsOf(q);
  for (const [a, b] of segmentsOf(p)) {
    for (const [c, d] of others) {
      if (crossing(a, b, c, d) !== null) return true;
      const near = Math.min(
        distanceToSegment(a, c, d),
        distanceToSegment(b, c, d),
        distanceToSegment(c, a, b),
        distanceToSegment(d, a, b)
      );
      if (near < reach) return true;
    }
  }
  return false;
}

/** Whether two arrows' curves cross each other away from an end they share. */
function curvesCross(
  p: Polyline,
  pEnds: readonly PicturePoint[],
  q: Polyline,
  qEnds: readonly PicturePoint[]
): boolean {
  const shared = pEnds.filter((end) => qEnds.some((each) => distance(each, end) < SAME_END));
  for (const [a, b] of segmentsOf(p)) {
    for (const [c, d] of segmentsOf(q)) {
      const t = crossing(a, b, c, d);
      if (t === null) continue;
      const at: PicturePoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!shared.some((end) => distance(at, end) < AT_A_SHARED_END)) return true;
    }
  }
  return false;
}

/**
 * What a mark that is not one of the arrows being laid is to them: a fold
 * arrow's curve as drawn, a push's or a pleat arrow's line with the room its
 * glyph takes either side; nothing for any other mark — a fold's line is what
 * an arrow crosses, and a circle is rule 1's.
 */
export function markObstacle(mark: KnownDiagramAnnotation): StepObstacle | null {
  const ends = [mark.from, mark.to];
  switch (mark.kind) {
    case 'valley-arrow':
    case 'mountain-arrow':
    case 'fold-unfold-arrow': {
      const points = mark.path
        ? mark.path.map((node) => node.at)
        : mark.hook === 'tip' && mark.kind !== 'fold-unfold-arrow'
          ? tipLoopPoints(mark.from, mark.to, hookSideOf(mark.bend))
          : arrowCurve(
              mark.from,
              mark.to,
              mark.bend ?? 0,
              mark.hook === true,
              hookSideOf(mark.bend)
            );
      return { points, reach: STROKE_CLEARANCE, ends };
    }
    case 'push-arrow':
    case 'white-arrow':
      return { points: ends, reach: PUSH_HALF_WIDTH, ends };
    case 'pleat-arrow':
      return { points: ends, reach: PLEAT_HALF_WIDTH, ends };
    default:
      return null;
  }
}

/**
 * Whether `a` and `b` are a mirrored pair: `a`'s tail and tip, reflected
 * across the perpendicular bisector of the two tails, on `b`'s.
 */
function mirroredEnds(a: KnownDiagramAnnotation, b: KnownDiagramAnnotation): boolean {
  const apart = distance(a.from, b.from);
  if (apart < MIRRORED) return false;
  const w: PicturePoint = [(b.from[0] - a.from[0]) / apart, (b.from[1] - a.from[1]) / apart];
  const middle: PicturePoint = [(a.from[0] + b.from[0]) / 2, (a.from[1] + b.from[1]) / 2];
  const reflected = (p: PicturePoint): PicturePoint => {
    const by = 2 * dot([p[0] - middle[0], p[1] - middle[1]], w);
    return [p[0] - w[0] * by, p[1] - w[1] * by];
  };
  return (
    distance(reflected(a.from), b.from) <= MIRRORED && distance(reflected(a.to), b.to) <= MIRRORED
  );
}

/** One of the step's valley or mountain arrows, as the pass lays it. */
interface Laid {
  index: number;
  mark: KnownDiagramAnnotation;
  look: 'hook' | 'arc' | 'edge' | 'tip';
  /** The side it was laid with: the sign of its bend. */
  today: Side;
  edge: PictureEdge | null;
}

/** What a laid arrow is to another's side, on `side`: its curve as it will be drawn, and its ends. */
function laidObstacle(arrow: Laid, side: Side): StepObstacle {
  if (arrow.look === 'tip') {
    const { from, to } = arrow.mark;
    return { points: tipLoopPoints(from, to, side), reach: STROKE_CLEARANCE, ends: [from, to] };
  }
  if (arrow.look === 'edge' && arrow.edge) {
    const { tail, tip } = placedEdgeHook(arrow.edge, side);
    const cubics = edgeHookCubics(svg(tail), svg(tip), side, INK_UNITS);
    const points = cubics
      ? [...cubicPoints(cubics[0], 16), ...cubicPoints(cubics[1], 16).slice(1)]
      : [tail, tip];
    return { points, reach: STROKE_CLEARANCE, ends: [tail, tip] };
  }
  const { from, to, bend } = arrow.mark;
  return {
    points: arrowCurve(from, to, bend ?? ARROW_BEND, arrow.look === 'hook', side),
    reach: STROKE_CLEARANCE,
    ends: [from, to],
  };
}

/** A laid arrow's mark on `side`. */
function laidMark(arrow: Laid, side: Side, front: boolean): KnownDiagramAnnotation {
  const { mark } = arrow;
  // A tip loop's ends are the tip and where it lands; its way behind the paper that stays still, dotted.
  if (arrow.look === 'tip') return { ...mark, bend: side * ARROW_BEND, hook: 'tip' };
  if (arrow.look === 'edge' && arrow.edge) {
    const { tail, tip } = placedEdgeHook(arrow.edge, side);
    const { behind: _grip, behindLook: _look, ...rest } = mark;
    return {
      ...rest,
      from: tail,
      to: tip,
      bend: side * ARROW_BEND,
      hook: true,
      // Its tip tucked under the paper that goes behind, which hides it; seen from the back no end is marked behind.
      ...(front ? { behind: { to: 1 }, behindLook: 'hidden' as const } : {}),
    };
  }
  const bowed = { ...mark, bend: side * (Math.abs(mark.bend ?? ARROW_BEND) || ARROW_BEND) };
  return arrow.look === 'hook' ? { ...bowed, hook: true } : bowed;
}

/**
 * The step's fold arrows laid (rules 1–6 of the module docs): `marks` with
 * each of `arrows` hooked or not, on its side, a mountain arrow with a free
 * edge hooked round it or from a tip looped over it, and two heads that land
 * on one point stopped short of it. Every other mark as it was.
 */
export function laidFoldArrows(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly StepFoldArrow[],
  picture: StepArrowPicture
): KnownDiagramAnnotation[] {
  const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
  const circled = (point: PicturePoint) =>
    circles.some((circle) => distance(circle, point) <= ON_THE_TAIL);
  const laid: Laid[] = arrows.flatMap((arrow) => {
    const mark = marks[arrow.index];
    if (!mark || (mark.kind !== 'valley-arrow' && mark.kind !== 'mountain-arrow')) return [];
    // A mountain arrow between circled points joins them: hooked round the edge, it would leave them.
    const joins = circled(mark.from) || circled(mark.to);
    const mountain = mark.kind === 'mountain-arrow' && !joins;
    const edge = mountain ? (arrow.edge ?? null) : null;
    const look: Laid['look'] =
      mountain && arrow.tip
        ? 'tip'
        : edge
          ? 'edge'
          : mark.kind === 'valley-arrow' && mayHook(mark, arrow, circles)
            ? 'hook'
            : 'arc';
    return [
      {
        index: arrow.index,
        mark,
        look,
        today: hookSideOf(mark.bend),
        edge,
      },
    ];
  });
  if (laid.length === 0) return [...marks];
  const sides = chosenSides(marks, laid, picture);
  const out = [...marks];
  for (const [k, arrow] of laid.entries()) {
    out[arrow.index] = laidMark(arrow, sides[k]!, picture.front);
  }
  return stoppedShort(out, laid, sides);
}

/** A side's terms but `clear`, for an arrow: an edge hook's only the way its edge is longer. */
type OwnTerms = Omit<SideScore, 'clear'>;

/**
 * Every laid arrow's side: rule 2 for each, rule 3 for mirrored pairs, and a
 * lone mountain arc on the side it was laid with. Each group of mirrored
 * arrows is chosen against the others' latest sides, round after round, until
 * none changes.
 */
function chosenSides(
  marks: readonly KnownDiagramAnnotation[],
  laid: readonly Laid[],
  picture: StepArrowPicture
): Side[] {
  const sides: Side[] = laid.map((arrow) =>
    arrow.edge ? preferredEdgeSide(arrow.edge, arrow.today) : arrow.today
  );
  // Rule 3: mirrored pairs, of one kind, laid alike (an edge hook only with an edge hook, a tip loop with a tip loop).
  const mirrors: [number, number][] = [];
  for (let i = 0; i < laid.length; i += 1) {
    for (let j = i + 1; j < laid.length; j += 1) {
      const [a, b] = [laid[i]!, laid[j]!];
      if (a.mark.kind !== b.mark.kind || (a.look === 'edge') !== (b.look === 'edge')) continue;
      if ((a.look === 'tip') !== (b.look === 'tip')) continue;
      if (mirroredEnds(a.mark, b.mark)) mirrors.push([i, j]);
    }
  }
  // A lone mountain arc keeps its side; every other arrow, and a mountain arc in a pair, is chosen.
  const chosen = laid.map(
    (arrow, k) =>
      arrow.mark.kind === 'valley-arrow' ||
      arrow.look === 'edge' ||
      arrow.look === 'tip' ||
      mirrors.some(([i, j]) => i === k || j === k)
  );
  const groups = groupsOf(laid.length, mirrors).filter((group) => chosen[group[0]!]);
  const indices = new Set(laid.map((arrow) => arrow.index));
  const fixed = marks.flatMap((mark, index) => {
    const obstacle = indices.has(index) ? null : markObstacle(mark);
    return obstacle ? [obstacle] : [];
  });
  const own: OwnTerms[][] = laid.map((arrow) =>
    SIDES.map((side) =>
      arrow.look === 'tip'
        ? tipTerms(arrow.mark.from, arrow.mark.to, side, arrow.today, picture.onPaper)
        : arrow.edge
          ? {
              loop: 0,
              paper: 0,
              down: 0,
              kept: side === preferredEdgeSide(arrow.edge, arrow.today) ? 1 : 0,
            }
          : ownTerms(
              {
                from: arrow.mark.from,
                to: arrow.mark.to,
                bend: arrow.mark.bend ?? ARROW_BEND,
                hook: arrow.look === 'hook',
              },
              side,
              picture
            )
    )
  );
  for (let round = 0; round < ROUNDS; round += 1) {
    let changed = false;
    for (const group of groups) {
      const outside = [
        ...fixed,
        ...laid.flatMap((arrow, k) => (group.includes(k) ? [] : [laidObstacle(arrow, sides[k]!)])),
      ];
      const best = bestSides(group, laid, sides, mirrors, own, outside, picture.frame);
      for (const [n, k] of group.entries()) {
        if (sides[k] !== best[n]) changed = true;
        sides[k] = best[n]!;
      }
    }
    if (!changed) break;
  }
  return sides;
}

/** The groups mirrored pairs join, each in the order of its arrows; a lone arrow its own. */
function groupsOf(count: number, mirrors: readonly [number, number][]): number[][] {
  const root = Array.from({ length: count }, (_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k]!)));
  for (const [i, j] of mirrors) root[find(j)] = find(i);
  const groups = new Map<number, number[]>();
  for (let k = 0; k < count; k += 1) {
    const group = groups.get(find(k)) ?? [];
    group.push(k);
    groups.set(find(k), group);
  }
  return [...groups.values()];
}

/** Compares two lists of terms in order: positive when `a` is better. */
function compareTerms(a: readonly number[], b: readonly number[]): number {
  for (let k = 0; k < a.length; k += 1) {
    const difference = (a[k] ?? 0) - (b[k] ?? 0);
    if (Math.abs(difference) > 1e-12) return difference;
  }
  return 0;
}

/**
 * A group's best sides against everything outside it: fewest crossings
 * between its own arrows, then the most mirrored pairs kept mirrored, then
 * rule 2's terms summed over it. The sides it has are kept where nothing is
 * better.
 */
function bestSides(
  group: readonly number[],
  laid: readonly Laid[],
  sides: readonly Side[],
  mirrors: readonly [number, number][],
  own: readonly (readonly OwnTerms[])[],
  outside: readonly StepObstacle[],
  frame: PictureFrame
): Side[] {
  const pairs = mirrors
    .filter(([i]) => group.includes(i))
    .map(([i, j]) => [group.indexOf(i), group.indexOf(j)] as const);
  const current = group.map((k) => sides[k]!);
  let best = current;
  let bestTerms: number[] | null = null;
  for (const option of sideOptions(group.length, pairs, current)) {
    const drawn = group.map((k, n) => laidObstacle(laid[k]!, option[n]!));
    let crossings = 0;
    for (let n = 0; n < drawn.length; n += 1) {
      for (let m = n + 1; m < drawn.length; m += 1) {
        const [p, q] = [drawn[n]!, drawn[m]!];
        if (curvesCross(p.points, p.ends, q.points, q.ends)) crossings += 1;
      }
    }
    const mirrored = pairs.filter(([n, m]) => option[n] === -option[m]!).length;
    // Rule 2's terms in their order (`SideScore`), summed over the group.
    const sums = [0, 0, 0, 0, 0];
    for (const [n, k] of group.entries()) {
      const arrow = laid[k]!;
      const terms = own[k]![option[n] === 1 ? 0 : 1]!;
      const others = [...outside, ...drawn.filter((_, m) => m !== n)];
      // An edge hook's place is its edge's, whatever is near: only the way it runs is chosen.
      const clear =
        arrow.look === 'edge' || clearOf(drawn[n]!.points, drawn[n]!.ends, frame, others);
      sums[0] += terms.loop;
      sums[1] += clear ? 1 : 0;
      sums[2] += terms.paper;
      sums[3] += terms.down;
      sums[4] += terms.kept;
    }
    const terms = [-crossings, mirrored, ...sums];
    const compared = bestTerms === null ? 1 : compareTerms(terms, bestTerms);
    if (compared > 0 || (compared === 0 && sameSides(option, current))) {
      best = option;
      bestTerms = terms;
    }
  }
  return best;
}

const sameSides = (a: readonly Side[], b: readonly Side[]) => a.every((side, k) => side === b[k]);

/**
 * The sides a group of `count` arrows is tried with: every way for a small
 * group; for a larger one, its sides as they are and the two ways that
 * mirror every pair, read across its pairs from its first arrow.
 */
function sideOptions(
  count: number,
  pairs: readonly (readonly [number, number])[],
  current: readonly Side[]
): Side[][] {
  if (count <= TRIED_EVERY_WAY) {
    return Array.from({ length: 2 ** count }, (_, bits) =>
      Array.from({ length: count }, (_, n): Side => ((bits >> n) & 1 ? -1 : 1))
    );
  }
  const mirrored: Side[] = Array.from({ length: count }, () => 1);
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length > 0) {
    const n = queue.shift()!;
    for (const [a, b] of pairs) {
      const other = a === n ? b : b === n ? a : null;
      if (other === null || seen.has(other)) continue;
      mirrored[other] = mirrored[n] === 1 ? -1 : 1;
      seen.add(other);
      queue.push(other);
    }
  }
  return [[...current], mirrored, mirrored.map((side): Side => (side === 1 ? -1 : 1))];
}

/** The way a laid arrow arrives at its tip, as a unit vector. */
function endDirection(
  mark: KnownDiagramAnnotation,
  look: Laid['look'],
  side: Side
): PicturePoint | null {
  const { from, to } = mark;
  if (look === 'hook' || look === 'tip') {
    const cubic = look === 'tip' ? tipLoop(from, to, side)?.[1] : hookCubic(from, to, side);
    if (!cubic) return null;
    const [, , handle, tip] = cubic;
    const length = Math.hypot(tip.x - handle.x, tip.y - handle.y);
    return length > 0 ? [(tip.x - handle.x) / length, (tip.y - handle.y) / length] : null;
  }
  // An arc arrives turned from its chord, away from its bow, by the angle it leaves at: 2·atan(2·bend).
  const chord = distance(from, to);
  const left = leftOf([to[0] - from[0], to[1] - from[1]]);
  if (!(chord > 0) || !left) return null;
  const bend = mark.bend ?? 0;
  const turn = 2 * Math.atan(2 * Math.abs(bend));
  const bow = Math.sign(bend) || 1;
  const along: PicturePoint = [(to[0] - from[0]) / chord, (to[1] - from[1]) / chord];
  return [
    Math.cos(turn) * along[0] - Math.sin(turn) * bow * left[0],
    Math.cos(turn) * along[1] - Math.sin(turn) * bow * left[1],
  ];
}

/**
 * Rule 6: arrows whose heads land within {@link HEADS_MEET} of one another —
 * a rabbit ear's pair, a mirrored pair — each stop {@link STOP_SHORT} short,
 * pulled back along the way they arrive, so the two heads do not run into
 * each other. An edge hook's tip is its edge's, and is left where it is.
 */
function stoppedShort(
  marks: KnownDiagramAnnotation[],
  laid: readonly Laid[],
  sides: readonly Side[]
): KnownDiagramAnnotation[] {
  const ears = laid.flatMap((arrow, k) =>
    arrow.look === 'edge' ? [] : [{ arrow, side: sides[k]! }]
  );
  const meeting = new Set<number>();
  for (let n = 0; n < ears.length; n += 1) {
    for (let m = n + 1; m < ears.length; m += 1) {
      const [a, b] = [marks[ears[n]!.arrow.index]!, marks[ears[m]!.arrow.index]!];
      if (distance(a.to, b.to) < HEADS_MEET) {
        meeting.add(n);
        meeting.add(m);
      }
    }
  }
  const out = [...marks];
  for (const n of meeting) {
    const { arrow, side } = ears[n]!;
    const mark = marks[arrow.index]!;
    const way = endDirection(mark, arrow.look, side);
    if (!way) continue;
    out[arrow.index] = {
      ...mark,
      to: [mark.to[0] - way[0] * STOP_SHORT, mark.to[1] - way[1] * STOP_SHORT],
    };
  }
  return out;
}
