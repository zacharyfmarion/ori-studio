/**
 * How far a short fold line may run on past an end (`runsOn`) among the
 * arrowheads, at the size a drawing draws it. A head is a print size, as the
 * run-on is, so the room it leaves past a line's end is the drawing's own: one
 * picture prints at many sizes, and the import, which measures a line's room
 * once for all of them (`foldLineRunOn.ts`), leaves the heads to the drawing.
 *
 * A head beside the run's way it passes, no nearer than
 * {@link RUN_ON_PASSES_HEAD_MM}: rule 11 moves the heads it moves off the
 * stretch a short line needs (`foldArrowLooks.ts`), and one no rule moves — a
 * U's, a tuck's, one on a circled point — the run goes by. A head in its way
 * it never runs into: it keeps {@link RUN_ON_HEAD_ROOM_MM} from it, every head
 * counting, the line's own fold's arrow's too; where the line's end lies
 * nearer such a head than that already, its run may lead away from the head,
 * never toward it.
 *
 * Pure: no DOM, no store.
 */
import { mmToCssPx } from '../../lib/paper/paperSvg';
import { isKnownAnnotation, type DiagramAnnotation } from '../document/diagramDocument';
import { arrowheadDistance, drawnArrowhead, type DrawnArrowhead } from './annotationHit';
import type { PicturePoint } from './annotationModel';

/** How far a run-on keeps from an arrowhead in its way, in mm as it prints. */
export const RUN_ON_HEAD_ROOM_MM = 1.5;

/**
 * How near a run-on passes an arrowhead beside its way, at least, in mm as it
 * prints, middle of the line to the head's outline: the 0.44 mm round 5 drew
 * a line run on past a U's head at, rounded down.
 */
export const RUN_ON_PASSES_HEAD_MM = 0.4;

/** How finely a run is read against the heads, in mm as it prints. */
const READ_EVERY_MM = 0.1;

/**
 * The heads of `annotations`' fold arrows as a drawing `framePx` across at
 * `ink` px to one ink draws them, in its px: each stopped on the ring of a
 * circle it lands in, as it is drawn there.
 */
export function drawnHeads(
  annotations: readonly DiagramAnnotation[],
  framePx: number,
  ink: number
): DrawnArrowhead[] {
  const known = annotations.filter(isKnownAnnotation);
  const rings = known
    .filter((annotation) => annotation.kind === 'circle')
    .map(({ from: [x, y], radius }) => ({ x, y, radius }));
  return known.flatMap((annotation) => {
    const head = drawnArrowhead(annotation, ink / framePx, rings);
    return head ? [head.map(([u, v]): PicturePoint => [u * framePx, v * framePx])] : [];
  });
}

/**
 * Whether a point `distance` from a head keeps clear of it, on a run that
 * starts `start` from it: {@link RUN_ON_HEAD_ROOM_MM} (`keep`) from it, or,
 * where the line's end is that near it already — a line that passes close by
 * a head, its own arrow's lying across it — farther from it than the end is.
 */
function keepsClear(distance: number, start: number, keep: number): boolean {
  return start < keep ? distance > start : distance >= keep;
}

const cross = (u: readonly [number, number], v: readonly [number, number]) =>
  u[0] * v[1] - u[1] * v[0];

/** How near the way from `at` along `way`, as far as it goes, comes to a point. */
function wayToPoint(
  at: readonly [number, number],
  way: readonly [number, number],
  point: PicturePoint
): number {
  const d: [number, number] = [point[0] - at[0], point[1] - at[1]];
  const ahead = d[0] * way[0] + d[1] * way[1];
  return ahead > 0 ? Math.abs(cross(way, d)) : Math.hypot(d[0], d[1]);
}

/** Whether the way from `at` along `way` crosses the segment from `p` to `q`. */
function wayCrosses(
  at: readonly [number, number],
  way: readonly [number, number],
  p: PicturePoint,
  q: PicturePoint
): boolean {
  const side = (point: PicturePoint) => cross(way, [point[0] - at[0], point[1] - at[1]]);
  const [sp, sq] = [side(p), side(q)];
  if (sp * sq > 0 || sp === sq) return false;
  const t = sp / (sp - sq);
  const crossing: PicturePoint = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  return (crossing[0] - at[0]) * way[0] + (crossing[1] - at[1]) * way[1] >= 0;
}

/**
 * How near the way a run takes from `at` along `way` comes to a head's
 * outline, however far it goes: 0 where it starts in it or crosses it.
 */
function wayToHead(
  at: readonly [number, number],
  way: readonly [number, number],
  head: DrawnArrowhead
): number {
  const start: PicturePoint = [at[0], at[1]];
  let least = arrowheadDistance(start, head);
  for (let k = 0; k < head.length && least > 0; k += 1) {
    const [p, q] = [head[k]!, head[(k + 1) % head.length]!];
    least = wayCrosses(at, way, p, q) ? 0 : Math.min(least, wayToPoint(at, way, p));
  }
  return least;
}

/**
 * How far past `at`, the way `way` goes, a run keeps clear of every one of
 * `heads`, up to `upTo`: in a drawing's px, read every {@link READ_EVERY_MM}.
 * It passes a head beside its way no nearer than
 * {@link RUN_ON_PASSES_HEAD_MM}; one nearer, in its way, it keeps clear of
 * (`keepsClear`), leading away from it where its end lies near it already,
 * never toward it.
 */
export function clearOfHeads(
  at: readonly [number, number],
  way: readonly [number, number],
  upTo: number,
  heads: readonly DrawnArrowhead[]
): number {
  if (!(upTo > 0)) return 0;
  const keep = mmToCssPx(RUN_ON_HEAD_ROOM_MM);
  const passes = mmToCssPx(RUN_ON_PASSES_HEAD_MM);
  const along = (t: number): PicturePoint => [at[0] + way[0] * t, at[1] + way[1] * t];
  const inTheWay = heads.filter((head) => wayToHead(at, way, head) < passes);
  const starts = inTheWay.map((head) => ({ head, start: arrowheadDistance(along(0), head) }));
  const clear = (t: number) =>
    starts.every(({ head, start }) => keepsClear(arrowheadDistance(along(t), head), start, keep));
  const steps = Math.max(1, Math.ceil(upTo / mmToCssPx(READ_EVERY_MM)));
  let reached = 0;
  for (let k = 1; k <= steps; k += 1) {
    const t = (upTo * k) / steps;
    if (!clear(t)) return reached;
    reached = t;
  }
  return upTo;
}
