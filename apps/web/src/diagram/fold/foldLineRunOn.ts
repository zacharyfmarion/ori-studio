/**
 * A fold line long enough to read as a valley or a mountain fold.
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
 * A shorter line runs on (`runsOn`), and every drawing lengthens it, at the
 * size it prints and in its own pen, just as far as it needs
 * (`annotationPrimitives.tsx`): equally past both ends, unless one end opens
 * onto blank page and the other onto the model; then past the end on blank
 * page alone, never onto the model (`foldLineSides.ts`, which also says when
 * an end opens onto blank page). No end hands its share to the other: an end
 * whose room runs out runs on as far as it may, and the line is that much
 * shorter.
 *
 * The import cannot know the print size, so it measures each end once, on the
 * picture as it is drawn (spread, where it is), where a line lacks the most:
 * at the smallest print (`SMALLEST_PRINTED_PICTURE`, a third of the 50 mm
 * frame), in the widest of the built-in styles' diagram crease pens. An end's
 * room is how far past it the run keeps clear of the step's other marks
 * (`clearOfMarks`): every arrow's stroke but its own fold's — an arrow crosses
 * its own fold's line by nature, and diagrams run a line on across its own
 * arrow — push and pleat arrows, and the step's other lines; none into the
 * paper where it meets another line. Not the step number's room or the
 * caption's: the page sets those clear of all the picture draws, a line run
 * on past the frame too. Where the line runs on past one end alone, each
 * end's room goes only as far as its page stays blank. An arrowhead is a
 * print size, so the drawing passes the heads at the size it draws them
 * (`runOnHeads.ts`), and rule 11 moves the heads it moves off the stretch the
 * line needs (`foldArrowLooks.ts`). The room is kept in lengths of the line,
 * which a move that turns or scales the picture leaves true. Two lines that
 * are each other's mirror image run on as mirror images: each end takes the
 * room its image has too, and reads the page as blank only as far as its
 * image does, so where one is hemmed in both run on as far as it can.
 *
 * Pure: no React, no store, no engine.
 */

import type { PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type {
  DiagramLineEnd,
  DiagramLineRunOn,
  KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { clearOfMarks, markObstacle, type StepObstacle } from './foldArrowLooks';
import {
  aloneEnd,
  along,
  blankPast,
  distance,
  isStepLine,
  leastAmongMirrorImages,
  meetsAnother,
  pastEnd,
  READ_EVERY,
  shortLines,
  type EndReadings,
  type FoldLine,
} from './foldLineSides';

/** How near another fold line a run may come. */
const LINE_REACH = mmInPictureUnits(0.5);

/** The picture a run-on is measured on: where its paper is. */
export interface RunOnPicture {
  onPaper: (point: PicturePoint) => boolean;
}

/** The ids of one fold's marks as the step drew them: its lines, and its arrows, which cross them. */
export type FoldMarkIds = ReadonlySet<string>;

const NO_MARKS: FoldMarkIds = new Set();

/** What lies past one end of a line, in picture units: how far the page stays blank, and how far the line may run on. */
type EndReading = { blank: number; room: number };

const isFoldArrow = (mark: KnownDiagramAnnotation): boolean =>
  mark.kind === 'valley-arrow' ||
  mark.kind === 'mountain-arrow' ||
  mark.kind === 'fold-unfold-arrow';

/**
 * How far past `at`, the way `way` goes, the run keeps clear of `obstacles`,
 * up to `length`: read every {@link READ_EVERY}.
 */
function clearRun(
  at: PicturePoint,
  way: PicturePoint,
  length: number,
  obstacles: readonly StepObstacle[]
): number {
  const steps = Math.max(1, Math.ceil(length / READ_EVERY));
  let reached = 0;
  let last = at;
  for (let k = 1; k <= steps; k += 1) {
    const t = (length * k) / steps;
    const point = along(at, way, t);
    if (!clearOfMarks([last, point], [at], obstacles)) return reached;
    reached = t;
    last = point;
  }
  return length;
}

/**
 * What lies past `end` of `line`, up to `need`: how far its page stays blank,
 * and how far past it the line may run on. None into the paper past a point
 * where it meets another line: run on, it would draw a fold on through where
 * folds meet, or over a line that continues it, a precrease's dotted rest.
 * Past such a point on the paper's edge it runs on into blank page, as a fold
 * drawn past the edge does.
 */
function endReading(
  line: FoldLine,
  end: DiagramLineEnd,
  need: number,
  picture: RunOnPicture,
  marks: readonly KnownDiagramAnnotation[],
  obstacles: readonly StepObstacle[]
): EndReading {
  const blank = blankPast(line, end, need, picture.onPaper);
  if (blank === 0 && meetsAnother(line, end, marks)) return { blank, room: 0 };
  const { at, way } = pastEnd(line, end);
  return { blank, room: clearRun(at, way, need, obstacles) };
}

/**
 * What the step's marks other than the one at `index` are to its run: the
 * step's other lines, with the room a run keeps from them, and every other
 * mark's stroke or glyph (`markObstacle`) — but an arrow of `own`, its own
 * fold's marks: the line runs on across it, as the arrow crosses the line.
 */
function obstaclesBesides(
  marks: readonly KnownDiagramAnnotation[],
  index: number,
  own: FoldMarkIds
): StepObstacle[] {
  return marks.flatMap((other, at): StepObstacle[] => {
    if (at === index) return [];
    if (isStepLine(other))
      return [{ points: [other.from, other.to], reach: LINE_REACH, ends: [other.from, other.to] }];
    if (isFoldArrow(other) && own.has(other.id)) return [];
    const obstacle = markObstacle(other);
    return obstacle ? [obstacle] : [];
  });
}

/**
 * How a line `length` long that lacks `need` runs on, its ends read as
 * `ends`: each end's room in lengths of the line; past the end it runs on
 * past alone (`aloneEnd`), named `first`, with each end's room going only as
 * far as its page stays blank — so the drawing runs the line on equally after
 * all where the other end's page stays blank for its half. Null where
 * neither end has room.
 */
function runOnOf(
  ends: EndReadings<EndReading>,
  need: number,
  length: number
): DiagramLineRunOn | null {
  const first = aloneEnd(need, { from: ends.from.blank, to: ends.to.blank });
  const room = (end: DiagramLineEnd) =>
    first ? Math.min(ends[end].room, ends[end].blank) : ends[end].room;
  const rooms = { from: room('from') / length, to: room('to') / length };
  if (!(rooms.from > 0) && !(rooms.to > 0)) return null;
  return first ? { ...rooms, first } : rooms;
}

/**
 * The step's marks, each fold line too short to read given how it runs on
 * past its ends, where it has room to. `folds` are the ids of each of the
 * step's folds' marks: a line runs on across its own fold's arrows.
 */
export function linesRunOn(
  marks: readonly KnownDiagramAnnotation[],
  picture: RunOnPicture,
  folds: readonly FoldMarkIds[] = []
): KnownDiagramAnnotation[] {
  const short = shortLines(marks);
  const readings = short.map(({ index, line, need }): EndReadings<EndReading> => {
    const own = folds.find((ids) => ids.has(line.id)) ?? NO_MARKS;
    const obstacles = obstaclesBesides(marks, index, own);
    const read = (end: DiagramLineEnd) => endReading(line, end, need, picture, marks, obstacles);
    return { from: read('from'), to: read('to') };
  });
  const shared = leastAmongMirrorImages(
    short.map(({ line }) => line),
    readings
  );
  const runOn = new Map(
    short.map(({ index, line, need }, k) => [
      index,
      runOnOf(shared[k]!, need, distance(line.from, line.to)),
    ])
  );
  return marks.map((mark, index) => {
    const runsOn = runOn.get(index);
    return runsOn ? { ...mark, runsOn } : mark;
  });
}
