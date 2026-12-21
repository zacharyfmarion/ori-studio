/**
 * Round 4 prototype (not for merging as it is): a fold line long enough to
 * read as a valley or a mountain fold.
 *
 * A line's dash is a print size while its picture prints at the size its page
 * gives it, so a fold across a narrow strip can print shorter than one cycle
 * of its pattern and show a lone dash. The painter centres the pattern on the
 * line (`centredDashOffset`): a line two whole cycles long shows a whole dash
 * in the middle, the dot (mountain) or a gap (valley) either side of it, and
 * half a dash at each end — 26 pen widths for a mountain (8:2:1:2), 12 for a
 * valley (4:2). At the Diagram style's 0.75 pt pen that is 19.5 pt (6.9 mm)
 * and 9 pt (3.2 mm).
 *
 * The import cannot know the print size, so it decides at the smallest
 * (`SMALLEST_PRINTED_PICTURE`, a third of the 50 mm frame) with the widest of
 * the built-in styles' diagram crease pens: a line shorter than that is given
 * the end it may run on past (`runsOn`), and every drawing lengthens it there,
 * at the size it prints and in its own pen, just as far as it needs
 * (`annotationPrimitives.tsx`). The end is one beyond which the picture draws
 * open page for as far as the smallest print runs it on — not past a line's
 * end inside the paper, where it would draw a fold on paper that does not
 * fold — and whose run keeps clear of the step's other marks and of the step
 * number's and the caption's room (`clearOf`). Of two such ends, the one whose
 * run keeps farther from the other marks. Neither (round 5): the end whose run
 * over the paper beyond keeps clear of the other marks and farthest from them,
 * so the line still shows whether it is a mountain or a valley; neither of
 * those either, the line stays as it is.
 *
 * Pure: no React, no store, no engine.
 */

import type { PictureFrame, PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits, SMALLEST_PRINTED_PICTURE } from '../annotate/canvasInk';
import type { DiagramLineRunOn, KnownDiagramAnnotation } from '../document/diagramDocument';
import { BUILT_IN_PAPER_PRESETS } from '../../lib/paper/paperPresets';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { clearOf, markObstacle, type StepObstacle } from './foldArrowLooks';

/** How many whole cycles of its dash a fold line shows, at least. */
export const LINE_CYCLES = 2;

const mm = mmInPictureUnits;

/** The first stretch past a line's end not read for open page: a line that stops a hair inside the outline. */
const PAST_THE_END = mm(0.5);
/** How finely a run is read for open page. */
const READ_EVERY = mm(0.5);
/** From this far out, a run keeps this far off the paper either side: it does not graze along an edge. */
const GRAZE = { from: mm(2), off: mm(0.5) } as const;
/** How near another fold line a run may come. */
const LINE_REACH = mm(0.5);

type LineKind = 'valley-line' | 'mountain-line';

/** The run-on picture: its frame and its paper. */
export interface RunOnPicture {
  frame: PictureFrame;
  onPaper: (point: PicturePoint) => boolean;
}

/** A pen's dash period, in pt: as `centredDashOffset` repeats it. */
function periodPt(pen: { width: number; dash: readonly number[] | null }): number {
  const runs = pen.dash ?? [];
  const sum = runs.reduce((total, run) => total + run, 0);
  return (runs.length % 2 === 1 ? 2 * sum : sum) * pen.width;
}

/**
 * The shortest a line of `kind` shows {@link LINE_CYCLES} whole cycles of its
 * dash at the smallest print, in picture units: in the widest of the built-in
 * styles' pens for it (the Default's 0.825 pt; the Diagram's 0.75 pt needs a
 * tenth less).
 */
export function leastLineLength(kind: LineKind): number {
  const pt = Math.max(
    ...BUILT_IN_PAPER_PRESETS.map(({ style }) =>
      periodPt(kind === 'valley-line' ? style.valleyDiagramCreases : style.mountainDiagramCreases)
    )
  );
  return mm((LINE_CYCLES * pt) / PT_PER_MM) / SMALLEST_PRINTED_PICTURE;
}

const along = (p: PicturePoint, u: PicturePoint, t: number): PicturePoint => [
  p[0] + u[0] * t,
  p[1] + u[1] * t,
];

/** Whether the run from `end` the way `u` goes, `length` long, lies over open page all along. */
function overOpenPage(
  end: PicturePoint,
  u: PicturePoint,
  length: number,
  onPaper: RunOnPicture['onPaper']
): boolean {
  const side: PicturePoint = [-u[1], u[0]];
  const steps = Math.max(2, Math.ceil((length - PAST_THE_END) / READ_EVERY));
  for (let k = 0; k <= steps; k += 1) {
    const t = PAST_THE_END + ((length - PAST_THE_END) * k) / steps;
    const at = along(end, u, t);
    if (onPaper(at)) return false;
    if (t >= GRAZE.from && (onPaper(along(at, side, GRAZE.off)) || onPaper(along(at, side, -GRAZE.off))))
      return false;
  }
  return true;
}

function distanceToSegment(p: PicturePoint, a: PicturePoint, b: PicturePoint): number {
  const ab: PicturePoint = [b[0] - a[0], b[1] - a[1]];
  const length2 = ab[0] ** 2 + ab[1] ** 2;
  const t =
    length2 > 0
      ? Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / length2))
      : 0;
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}

/** How near a run comes to any of `others`: what of two clear ends the farther is picked by. */
function nearest(run: readonly PicturePoint[], others: readonly StepObstacle[]): number {
  let least = Infinity;
  for (const other of others) {
    const points = other.points;
    for (const p of run) {
      if (points.length === 1) least = Math.min(least, Math.hypot(p[0] - points[0]![0], p[1] - points[0]![1]));
      for (let k = 1; k < points.length; k += 1)
        least = Math.min(least, distanceToSegment(p, points[k - 1]!, points[k]!));
    }
  }
  return least;
}

/** The step's marks, each fold line too short to read given the end it runs on past where one is clear. */
export function linesRunOn(
  marks: readonly KnownDiagramAnnotation[],
  picture: RunOnPicture
): KnownDiagramAnnotation[] {
  return marks.map((mark, index) => {
    if (mark.kind !== 'valley-line' && mark.kind !== 'mountain-line') return mark;
    const length = Math.hypot(mark.to[0] - mark.from[0], mark.to[1] - mark.from[1]);
    const need = leastLineLength(mark.kind) - length;
    if (!(length > 0) || need <= 0) return mark;
    const others = marks.flatMap((other, at): StepObstacle[] => {
      if (at === index) return [];
      if (
        other.kind === 'valley-line' ||
        other.kind === 'mountain-line' ||
        other.kind === 'uncreased-line'
      )
        return [{ points: [other.from, other.to], reach: LINE_REACH, ends: [other.from, other.to] }];
      const obstacle = markObstacle(other);
      return obstacle ? [obstacle] : [];
    });
    let best: { end: DiagramLineRunOn; room: number } | null = null;
    // Round 5 prototype: where neither end has open page beyond it clear of the marks, the line still has to show
    // whether it is a mountain or a valley, so it runs on over the paper beyond the end with the most room — ties to
    // the run with more of it off the paper.
    let overPaper: { end: DiagramLineRunOn; room: number; off: number } | null = null;
    for (const end of ['to', 'from'] as const) {
      const [tail, head] = end === 'to' ? [mark.from, mark.to] : [mark.to, mark.from];
      const u: PicturePoint = [(head[0] - tail[0]) / length, (head[1] - tail[1]) / length];
      const run = Array.from({ length: 9 }, (_, k) => along(head, u, (need * k) / 8));
      if (!clearOf(run, [head], picture.frame, others)) continue;
      const room = nearest(run, others);
      if (overOpenPage(head, u, need, picture.onPaper)) {
        if (!best || room > best.room) best = { end, room };
        continue;
      }
      const off = run.filter((point) => !picture.onPaper(point)).length;
      if (!overPaper || room > overPaper.room || (room === overPaper.room && off > overPaper.off))
        overPaper = { end, room, off };
    }
    const chosen = best ?? overPaper;
    return chosen ? { ...mark, runsOn: chosen.end } : mark;
  });
}
