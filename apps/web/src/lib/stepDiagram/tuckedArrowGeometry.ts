/**
 * A fold arrow with its stretches behind a flap left out rather than dotted
 * (`leftOut`, the Layers pane's Behind: Hidden): what is drawn, in the
 * projector's units.
 *
 * Its pieces in front are drawn as ever, and those behind are not. A head
 * whose own end is behind — a valley or a mountain arrow's, at its tip; a
 * fold-and-unfold arrow's, at the end of its return beside its tail — goes
 * under the paper with the arrow. It is laid as though the stroke that
 * carries it ended {@link HEAD_TUCK_MM} past where that stroke last goes
 * under, by the rule every head is laid by: its notch where the stroke stops,
 * a head's reach short of that end, and its axis along the stroke there. The
 * painter clips it by the faces it goes under the edge of, so the paper hides
 * its point. A stroke that stops just short of those faces goes under where it
 * would run straight on to them. A head whose end is in front is drawn where
 * it always is, and an arrow with nothing in front is not drawn at all.
 *
 * Stretches are shares of a stroke's length, as dotted ones are. A
 * fold-and-unfold arrow's return runs back beside its stroke out and takes
 * that stroke's stretches from its other end, measured along the whole
 * return rather than the part of it left once its head is set on — all but
 * the one its head is in. The return is not the stroke out: it starts past
 * the tip and stops short of the tail, a little to one side, so the share
 * where the stroke out goes under lands the return's head well short of the
 * flap's edge. That one is found on the return itself instead, against the
 * faces its head is clipped by; where it goes under at the fold line, which no
 * face says, by its share.
 *
 * Pure.
 */
import {
  measurePath,
  pathPointAt,
  pathTangentAt,
  trimPath,
  type Cubic as PathCubic,
  type PathMeasure,
  type Vec2,
} from '../cubicBezier';
import { HOOK_INK_MM } from './hookedArrowGeometry';
import {
  arcEndDirection,
  arcEndPoint,
  arcExtent,
  arcPieces,
  arrowheadAt,
  arrowheadReach,
  arrowheadSize,
  insideOf,
  pathArrowSizes,
  reversedStretches,
  strokePieces,
  type Arrowhead,
  type DiagramArc,
  type DiagramProjector,
  type HiddenStretches,
  type PathArrowFold,
  type PathArrowGeometry,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { DiagramHeadCover } from './stepDiagramModel';

/**
 * How far past where its arrow goes under a tucked head's point reaches, in
 * mm as it prints: under the flap's edge, so the paper hides the point while
 * the rest of the head still reads.
 */
export const HEAD_TUCK_MM = 0.7;

/** An arc arrow with its stretches behind a flap left out. */
export interface TuckedArcArrow {
  /** Its strokes in front: the stroke out's pieces, then the return's. */
  strokes: DiagramArc[];
  head: Arrowhead;
}

/** A path arrow with its stretches behind a flap left out. */
export interface TuckedPathArrow {
  /** The pieces of its stroke out in front. */
  shaft: PathCubic[][];
  /** A fold-and-unfold arrow's return's pieces in front, each from the end nearer the tip. */
  back: Vec2[][];
  head: Arrowhead;
  /** The centre a mountain head's one barb stands away from (`PathArrowGeometry.inside`). */
  inside: SvgPoint;
}

/**
 * Where the stroke that carries a head goes under for the last time before
 * its end, as a share of the stroke: where the stretch behind that its end
 * lies in starts. Null when its end is in front; 0 when none of it is.
 */
export function shareGoingUnder(hidden: HiddenStretches | undefined): number | null {
  const last = strokePieces(0, 1, hidden).at(-1);
  return last?.hidden ? last.start : null;
}

/**
 * A valley or a mountain arc arrow, `out` from its tail to its tip as it was
 * compiled, with its stretches behind a flap (`hidden`, shares of `out`) left
 * out. `drawn` is the arrow as `oneWayArrowDrawn` lays it, which is kept
 * when its tip is in front. With its tip behind, `cover` the faces it goes
 * under the edge of, rings in sheet units, its head is tucked under there, and
 * a ring the tip would land on, under the paper too, is not landed on. Null
 * when none of it is in front.
 */
export function tuckedOneWayArrow(
  out: DiagramArc,
  drawn: { shaft: DiagramArc | null; head: Arrowhead },
  project: DiagramProjector,
  hidden: HiddenStretches,
  cover: DiagramHeadCover | undefined,
  constant = false
): TuckedArcArrow | null {
  const ruler = arcRuler(out, project);
  const size = arrowheadSize(out, project, constant);
  const under = tipGoingUnder(ruler, hidden, cover, project, size);
  if (under === null || !(ruler.length > 0)) {
    const strokes = drawn.shaft ? arcsInFront(drawn.shaft, out, hidden) : [];
    return { strokes, head: drawn.head };
  }
  if (!(under > 0)) return null;
  const { stop, head } = tuckedHead(ruler, under, headTuck(project), size);
  return { strokes: inFront(ruler, 0, stop, hidden), head };
}

/**
 * A fold-and-unfold arc arrow, `out` its stroke out as it was compiled, with
 * its stretches behind a flap left out. `drawn` is the arrow as
 * `foldArrowDrawn` lays it. With its tail behind, `cover` is the faces its
 * head goes under the edge of, rings in sheet units: where the end of its
 * return beside the tail is under them, or stops just short of them, its head
 * is tucked under there; where it is not, the return and its head are kept as
 * laid. Null when none of its stroke out is in front.
 */
export function tuckedFoldArrow(
  out: DiagramArc,
  drawn: { out: DiagramArc; back: DiagramArc | null; head: Arrowhead; wholeBack: DiagramArc },
  project: DiagramProjector,
  hidden: HiddenStretches,
  cover: DiagramHeadCover | undefined,
  constant = false
): TuckedArcArrow | null {
  if (!inFrontAnywhere(hidden)) return null;
  const going = arcsInFront(drawn.out, out, hidden);
  const ruler = arcRuler(drawn.wholeBack, project);
  const size = arrowheadSize(out, project, constant);
  const { returning, under } = returnGoingUnder(ruler, hidden, cover, project, size);
  if (under === null) {
    const back = drawn.back ? arcsInFront(drawn.back, drawn.wholeBack, returning) : [];
    return { strokes: [...going, ...back], head: drawn.head };
  }
  if (!(under > 0)) return null;
  const { stop, head } = tuckedHead(ruler, under, headTuck(project), size);
  return { strokes: [...going, ...inFront(ruler, 0, stop, returning)], head };
}

/**
 * A path arrow, `path` the path it is drawn along in the projector's units,
 * with its stretches behind a flap left out. `drawn` is the arrow as
 * `pathArrowGeometry` lays it along that path, which is kept when the end its
 * head is on is in front. With that end behind — a valley or a mountain
 * arrow's tip, or a fold-and-unfold arrow's tail, beside which its return
 * ends, under `cover` (as the arc arrows read it) — its head is tucked under
 * there, and a ring a tip would land on is not landed on. Null when none of it
 * is in front.
 */
export function tuckedPathArrow(
  path: readonly PathCubic[],
  fold: PathArrowFold,
  drawn: PathArrowGeometry,
  project: DiagramProjector,
  hidden: HiddenStretches,
  cover: DiagramHeadCover | undefined,
  constant = false
): TuckedPathArrow | null {
  const ruler = pathRuler(path);
  const sizes = pathArrowSizes(ruler.length, project, constant);
  const tuck = headTuck(project);
  // The stroke out as drawn, from where it starts (`pathArrowGeometry`) for as long as it runs.
  const { start } = drawn;
  const shaftEnd = drawn.shaft ? start + measurePath(drawn.shaft).length : start;
  const asDrawn = (shaft: PathCubic[][], back: Vec2[][]): TuckedPathArrow => ({
    shaft,
    back,
    head: drawn.head,
    inside: drawn.inside,
  });
  if (fold === 'fold-unfold') {
    if (!inFrontAnywhere(hidden)) return null;
    const going = inFront(ruler, start, shaftEnd, hidden);
    if (!drawn.wholeBack) return asDrawn(going, []);
    const back = polylineRuler(drawn.wholeBack);
    const { returning, under } = returnGoingUnder(back, hidden, cover, project, sizes.head);
    if (under === null) {
      const drawnBack = drawn.back
        ? inFront(back, 0, polylineRuler(drawn.back).length, returning)
        : [];
      return asDrawn(going, drawnBack);
    }
    if (!(under > 0)) return null;
    const { stop, head } = tuckedHead(back, under, tuck, sizes.head);
    return {
      shaft: going,
      back: inFront(back, 0, stop, returning),
      head,
      inside: head.notch,
    };
  }
  const under = tipGoingUnder(ruler, hidden, cover, project, sizes.head);
  if (under === null || !(ruler.length > 0))
    return asDrawn(inFront(ruler, 0, shaftEnd, hidden), []);
  if (!(under > 0)) return null;
  const { stop, head } = tuckedHead(ruler, under, tuck, sizes.head);
  return {
    shaft: inFront(ruler, 0, stop, hidden),
    back: [],
    head,
    inside: insideOf(ruler.measure, stop, sizes.head, head),
  };
}

/** {@link HEAD_TUCK_MM} in a projector's units, through its ink. */
function headTuck(project: DiagramProjector): number {
  return (HEAD_TUCK_MM / HOOK_INK_MM) * project.ink;
}

/** Whether any of a stroke is in front of every flap, `hidden` the shares of it behind one. */
function inFrontAnywhere(hidden: HiddenStretches): boolean {
  return strokePieces(0, 1, hidden).some((piece) => !piece.hidden);
}

/**
 * Where a valley or a mountain arrow goes under for its head, `size` long, as
 * a distance along its stroke: where the stretch behind that its tip is in
 * starts, or, of one whose tip stops just short of the faces its head goes
 * under the edge of (`cover`, rings in sheet units), past its end, where it
 * would run on to them. Null when its tip is in front.
 */
function tipGoingUnder<Stroke>(
  ruler: Ruler<Stroke>,
  hidden: HiddenStretches,
  cover: DiagramHeadCover | undefined,
  project: DiagramProjector,
  size: number
): number | null {
  const share = shareGoingUnder(hidden);
  if (share !== null) return share * ruler.length;
  return cover ? goingUnderAtEnd(ruler, cover, project, size) : null;
}

/**
 * A fold-and-unfold arrow's return, measured by `ruler` from beside its tip,
 * behind the flaps: the stroke out's stretches from its other end
 * (`returning`), all but the one beside the tail, and where it last goes
 * under before its end there for its head, `size` long, as a distance along
 * it — found on the return against the faces its head goes under the edge of
 * (`cover`, rings in sheet units), and null where its end is under none of
 * them; with none, as far along it as the stroke out's.
 */
function returnGoingUnder<Stroke>(
  ruler: Ruler<Stroke>,
  hidden: HiddenStretches,
  cover: DiagramHeadCover | undefined,
  project: DiagramProjector,
  size: number
): { returning: HiddenStretches; under: number | null } {
  const reversed = reversedStretches(hidden) ?? [];
  const returning = reversed.filter(([, end]) => end < 1);
  if (!cover?.length) {
    const share = shareGoingUnder(reversed);
    return { returning, under: share === null ? null : share * ruler.length };
  }
  return { returning, under: goingUnderAtEnd(ruler, cover, project, size) };
}

/**
 * Where a stroke last goes under the faces `cover`, rings in sheet units, for
 * the head at its end, `size` long, as a distance along it: walked back from
 * its end an ink at a time for as long as it lies inside one of them, and the
 * crossing then found between the last step in and the first out. One that
 * ends short of them goes under past its end, where it would run straight on
 * to them, if a head laid on its end would reach a tuck past there. Null where
 * it goes under none.
 */
function goingUnderAtEnd<Stroke>(
  ruler: Ruler<Stroke>,
  cover: DiagramHeadCover,
  project: DiagramProjector,
  size: number
): number | null {
  const step = project.ink;
  if (!(ruler.length > 0) || !(step > 0)) return null;
  const rings = cover.map((ring) => ring.map((point) => project(point)));
  const end = ruler.at(ruler.length);
  const under = (distance: number) => {
    const past = distance - ruler.length;
    const point =
      past > 0
        ? { x: end.point.x + end.direction.x * past, y: end.point.y + end.direction.y * past }
        : ruler.at(distance).point;
    return rings.some((ring) => insideRing(point, ring));
  };
  const farthest = ruler.length + Math.max(0, arrowheadReach(size) - headTuck(project));
  let inside = ruler.length;
  while (!under(inside)) {
    if (inside >= farthest) return null;
    inside = Math.min(inside + step, farthest);
  }
  while (inside > 0) {
    let outside = Math.max(0, inside - step);
    if (!under(outside)) {
      for (let i = 0; i < 24; i += 1) {
        const middle = (outside + inside) / 2;
        if (under(middle)) inside = middle;
        else outside = middle;
      }
      return inside;
    }
    inside = outside;
  }
  return 0;
}

/** Whether a point lies inside a ring (even-odd). */
function insideRing({ x, y }: SvgPoint, ring: readonly SvgPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * A head `size` long on a stroke whose end is behind, `under` along it where
 * it last goes under: laid as though the stroke ended `tuck` past there, its
 * notch a head's reach short of that, where the stroke is drawn to (`stop`),
 * and its axis along the stroke there.
 */
function tuckedHead<Stroke>(
  ruler: Ruler<Stroke>,
  under: number,
  tuck: number,
  size: number
): { stop: number; head: Arrowhead } {
  const stop = Math.min(Math.max(0, under + tuck - arrowheadReach(size)), ruler.length);
  const { point, direction } = ruler.at(stop);
  return { stop, head: arrowheadAt(point, direction, size) };
}

/** An arc stroke's pieces in front of every flap, `hidden` shares of `whole` (`arcPieces`). */
function arcsInFront(
  drawn: DiagramArc,
  whole: DiagramArc,
  hidden: HiddenStretches | undefined
): DiagramArc[] {
  return arcPieces(drawn, whole, hidden)
    .filter((piece) => !piece.hidden)
    .map((piece) => piece.arc);
}

/**
 * The pieces of a stroke between two distances along it that are in front of
 * every flap, `hidden` shares of its whole length.
 */
function inFront<Stroke>(
  ruler: Ruler<Stroke>,
  from: number,
  to: number,
  hidden: HiddenStretches | undefined
): Stroke[] {
  const { length } = ruler;
  if (!(length > 0)) return [];
  return strokePieces(from / length, to / length, hidden)
    .filter((piece) => !piece.hidden)
    .map((piece) => ruler.slice(piece.start * length, piece.end * length));
}

/**
 * A stroke measured along itself, in the projector's units: how long it is,
 * where a distance along it lies and which way it runs there, and the stretch
 * of it between two distances.
 */
interface Ruler<Stroke> {
  length: number;
  at(distance: number): { point: SvgPoint; direction: SvgPoint };
  slice(from: number, to: number): Stroke;
}

/** An arc in sheet units, measured as `project` draws it. */
function arcRuler(arc: DiagramArc, project: DiagramProjector): Ruler<DiagramArc> {
  const extent = arcExtent(arc);
  const length = arc.radius * project.scale * extent;
  const angle = (distance: number) =>
    arc.from + (length > 0 ? (distance / length) * extent : 0) * (arc.ccw ? 1 : -1);
  return {
    length,
    at: (distance) => {
      const there = { ...arc, to: angle(distance) };
      return { point: project(arcEndPoint(there)), direction: arcEndDirection(there, project) };
    },
    slice: (from, to) => ({ ...arc, from: angle(from), to: angle(to) }),
  };
}

/** A path of cubics in the projector's units. */
function pathRuler(path: readonly PathCubic[]): Ruler<PathCubic[]> & { measure: PathMeasure } {
  const measure = measurePath(path);
  return {
    measure,
    length: measure.length,
    at: (distance) => {
      const [x, y] = pathPointAt(measure, distance);
      const [dx, dy] = pathTangentAt(measure, distance) ?? [1, 0];
      return { point: { x, y }, direction: { x: dx, y: dy } };
    },
    slice: (from, to) => trimPath(measure, from, to),
  };
}

/** A run of lines in the projector's units. */
function polylineRuler(points: readonly Vec2[]): Ruler<Vec2[]> {
  const runs = [0];
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!, points[i]!];
    runs.push(runs[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = points.length >= 2 ? runs[runs.length - 1]! : 0;
  // The run a distance falls in, by the index of the point it ends at.
  const runAt = (distance: number) => {
    let i = 1;
    while (i < points.length - 1 && runs[i]! < distance) i += 1;
    return i;
  };
  const pointAt = (distance: number): Vec2 => {
    const i = runAt(distance);
    const [a, b] = [points[i - 1]!, points[i]!];
    const span = runs[i]! - runs[i - 1]!;
    const t = span > 0 ? Math.min(1, Math.max(0, (distance - runs[i - 1]!) / span)) : 0;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const directionOf = (i: number): SvgPoint | null => {
    const [a, b] = [points[i - 1]!, points[i]!];
    const span = runs[i]! - runs[i - 1]!;
    return span > 1e-12 ? { x: (b[0] - a[0]) / span, y: (b[1] - a[1]) / span } : null;
  };
  return {
    length,
    at: (distance) => {
      const i = runAt(distance);
      // A run of no length has no way of its own: the next one's, or the one before's.
      let direction = directionOf(i);
      for (let j = i + 1; !direction && j < points.length; j += 1) direction = directionOf(j);
      for (let j = i - 1; !direction && j >= 1; j -= 1) direction = directionOf(j);
      const [x, y] = pointAt(distance);
      return { point: { x, y }, direction: direction ?? { x: 1, y: 0 } };
    },
    slice: (from, to) => [
      pointAt(from),
      ...points.filter((_, i) => runs[i]! > from && runs[i]! < to),
      pointAt(to),
    ],
  };
}
