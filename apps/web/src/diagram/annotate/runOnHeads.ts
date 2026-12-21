/**
 * How far a short fold line may run on past an end (`runsOn`) before it comes
 * near an arrowhead, at the size a drawing draws it. A head is a print size,
 * as the run-on is, so the room it leaves past a line's end is the drawing's
 * own: one picture prints at many sizes, and the import, which measures a
 * line's room once for all of them (`foldLineRunOn.ts`), leaves the heads to
 * the drawing. Every head counts, the line's own fold's arrow's too; where a
 * line's end lies nearer a head than that already, its run may lead away from
 * the head, never toward it.
 *
 * Pure: no DOM, no store.
 */
import { mmToCssPx } from '../../lib/paper/paperSvg';
import { isKnownAnnotation, type DiagramAnnotation } from '../document/diagramDocument';
import { arrowheadDistance, drawnArrowhead, type DrawnArrowhead } from './annotationHit';
import type { PicturePoint } from './annotationModel';

/** How far a run-on keeps from every arrowhead, in mm as it prints. */
export const RUN_ON_HEAD_ROOM_MM = 1.5;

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

/**
 * How far past `at`, the way `way` goes, a run keeps clear of every one of
 * `heads` (`keepsClear`), up to `upTo`: in a drawing's px, read every
 * {@link READ_EVERY_MM}. A run may lead away from a head its end lies near,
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
  const along = (t: number): PicturePoint => [at[0] + way[0] * t, at[1] + way[1] * t];
  const starts = heads.map((head) => ({ head, start: arrowheadDistance(along(0), head) }));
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
