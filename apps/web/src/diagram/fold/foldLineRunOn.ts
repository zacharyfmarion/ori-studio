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
 * (`annotationPrimitives.tsx`): half past each end, unless one end opens onto
 * open page — no paper just past it — and the other onto the paper; then past
 * the end on open page alone. An end whose room runs out runs on as far as it
 * may, and the other end takes the rest; where the two ends' rooms together
 * fall short of what it lacks, it runs on as far as they go.
 *
 * The import cannot know the print size, so it measures each end's room once,
 * on the picture as it is drawn (spread, where it is), where a line lacks the
 * most: at the smallest print (`SMALLEST_PRINTED_PICTURE`, a third of the
 * 50 mm frame), in the widest of the built-in styles' diagram crease pens.
 * An end's room is how far past it the run keeps clear of the step's other
 * marks (`clearOfMarks`): every arrow's stroke but its own fold's — an arrow
 * crosses its own fold's line by nature, and diagrams run a line on across
 * its own arrow — push and pleat arrows, and the step's other lines; none
 * into the paper where it meets another line. Not the step number's room or
 * the caption's: the page sets those clear of all the picture draws, a line
 * run on past the frame too. An arrowhead is a print size, so the drawing
 * keeps the run 1.5 mm from every one at the size it draws it, the line's own
 * fold's too, or leads it away from one its end lies nearer already
 * (`runOnHeads.ts`). The room is kept in lengths of the line, which a move
 * that turns or scales the picture leaves true. Two lines that are each
 * other's mirror image run on as mirror images: each end takes the room its
 * image has too, and opens onto open page only where its image does, so where
 * one is hemmed in both run on as far as it can.
 *
 * Pure: no React, no store, no engine.
 */

import type { PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits, SMALLEST_PRINTED_PICTURE } from '../annotate/canvasInk';
import type {
  DiagramLineEnd,
  DiagramLineRunOn,
  KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { BUILT_IN_PAPER_PRESETS } from '../../lib/paper/paperPresets';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import { clearOfMarks, markObstacle, type StepObstacle } from './foldArrowLooks';

/** How many whole cycles of its dash a fold line shows, at least. */
export const LINE_CYCLES = 2;

const mm = mmInPictureUnits;

/** How far past a line's end the paper is read, for whether the end opens onto open page: a line that stops a hair inside the outline still does. */
const PAST_THE_END = mm(0.5);
/** How finely a run is read. */
const READ_EVERY = mm(0.5);
/** How near another fold line a run may come. */
const LINE_REACH = mm(0.5);
/** Two lines' ends this near meet: a point both are drawn to. */
const MEET = mm(0.25);
/** How near a mirror must lay one line's ends on another's for the two to be mirror images. */
const MIRRORED = mm(0.5);

const ENDS: readonly DiagramLineEnd[] = ['from', 'to'];

type LineKind = 'valley-line' | 'mountain-line';

type FoldLine = KnownDiagramAnnotation & { kind: LineKind };

/** The picture a run-on is measured on: where its paper is. */
export interface RunOnPicture {
  onPaper: (point: PicturePoint) => boolean;
}

/** The ids of one fold's marks as the step drew them: its lines, and its arrows, which cross them. */
export type FoldMarkIds = ReadonlySet<string>;

const NO_MARKS: FoldMarkIds = new Set();

/** What lies past one end of a line, and how far past it the line may run on, in picture units. */
interface EndRoom {
  /** Open page — no paper — rather than the paper. */
  openPage: boolean;
  room: number;
}

/** A line too short to read: where it is among the step's marks, and its ends' rooms. */
interface ShortLine {
  index: number;
  line: FoldLine;
  ends: Record<DiagramLineEnd, EndRoom>;
}

/** The step's marks other than one line, as its run meets them. */
interface OtherMarks {
  /** The step's other lines: fold lines, and precreases' dotted rests. */
  lines: readonly KnownDiagramAnnotation[];
  /** What every other mark is to a run: a line with the room it keeps, a glyph's or an arrow's stroke. */
  obstacles: readonly StepObstacle[];
}

const isFoldLine = (mark: KnownDiagramAnnotation): mark is FoldLine =>
  mark.kind === 'valley-line' || mark.kind === 'mountain-line';

const isFoldArrow = (mark: KnownDiagramAnnotation): boolean =>
  mark.kind === 'valley-arrow' ||
  mark.kind === 'mountain-arrow' ||
  mark.kind === 'fold-unfold-arrow';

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

const distance = (a: PicturePoint, b: PicturePoint): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A line's end, and the way past it: away from the line's other end. */
function pastEnd(line: FoldLine, end: DiagramLineEnd): { at: PicturePoint; way: PicturePoint } {
  const [at, other] = end === 'to' ? [line.to, line.from] : [line.from, line.to];
  const length = distance(at, other);
  return { at, way: [(at[0] - other[0]) / length, (at[1] - other[1]) / length] };
}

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
 * What lies past `end` of `line`, and how far past it the line may run on, up
 * to `need`. None into the paper past a point where it meets another line:
 * run on, it would draw a fold on through where folds meet, or over a line
 * that continues it, a precrease's dotted rest. Past such a point on the
 * paper's edge it runs on into open page, as a fold drawn past the edge does.
 */
function endRoom(
  line: FoldLine,
  end: DiagramLineEnd,
  need: number,
  picture: RunOnPicture,
  others: OtherMarks
): EndRoom {
  const { at, way } = pastEnd(line, end);
  const openPage = !picture.onPaper(along(at, way, PAST_THE_END));
  const meets = others.lines.some(
    ({ from, to }) => distance(from, at) < MEET || distance(to, at) < MEET
  );
  if (meets && !openPage) return { openPage, room: 0 };
  return { openPage, room: clearRun(at, way, need, others.obstacles) };
}

/**
 * The step's marks other than the one at `index`, as a run meets them: of
 * `own`, its own fold's marks, an arrow's stroke is none — the line runs on
 * across it, as the arrow crosses the line.
 */
function marksBesides(
  marks: readonly KnownDiagramAnnotation[],
  index: number,
  own: FoldMarkIds
): OtherMarks {
  const besides = marks.filter((_, at) => at !== index);
  const lines = besides.filter((other) => isFoldLine(other) || other.kind === 'uncreased-line');
  const obstacles = besides.flatMap((other): StepObstacle[] => {
    if (lines.includes(other))
      return [{ points: [other.from, other.to], reach: LINE_REACH, ends: [other.from, other.to] }];
    if (isFoldArrow(other) && own.has(other.id)) return [];
    const obstacle = markObstacle(other);
    return obstacle ? [obstacle] : [];
  });
  return { lines, obstacles };
}

/** Whether one mirror lays `p`'s two points on `q`'s, each on its own. */
function reflectsOnto(
  p: readonly [PicturePoint, PicturePoint],
  q: readonly [PicturePoint, PicturePoint]
): boolean {
  // The mirror is square to the pair that lies farther apart, through its middle; the other pair lies across it too.
  const [far, near] = distance(p[0], q[0]) >= distance(p[1], q[1]) ? [0, 1] : [1, 0];
  const [pFar, qFar, pNear, qNear] = [p[far]!, q[far]!, p[near]!, q[near]!];
  const apart = distance(pFar, qFar);
  if (apart < MIRRORED) return false;
  const w: PicturePoint = [(qFar[0] - pFar[0]) / apart, (qFar[1] - pFar[1]) / apart];
  const middle: PicturePoint = [(pFar[0] + qFar[0]) / 2, (pFar[1] + qFar[1]) / 2];
  const by = 2 * ((pNear[0] - middle[0]) * w[0] + (pNear[1] - middle[1]) * w[1]);
  return distance([pNear[0] - w[0] * by, pNear[1] - w[1] * by], qNear) <= MIRRORED;
}

/** The end of `b` each end of `a` is the mirror image of, where the two lines are mirror images; null where not. */
function mirrorImageEnds(a: FoldLine, b: FoldLine): Record<DiagramLineEnd, DiagramLineEnd> | null {
  if (a.kind !== b.kind) return null;
  if (reflectsOnto([a.from, a.to], [b.from, b.to])) return { from: 'from', to: 'to' };
  if (reflectsOnto([a.from, a.to], [b.to, b.from])) return { from: 'to', to: 'from' };
  return null;
}

/**
 * The short lines with every end and its mirror images sharing one room: the
 * least of theirs, open page only where all of them open onto it.
 */
function mirroredRooms(lines: readonly ShortLine[]): ShortLine[] {
  const node = (k: number, end: DiagramLineEnd) => 2 * k + (end === 'from' ? 0 : 1);
  const parent = Array.from({ length: 2 * lines.length }, (_, k) => k);
  const root = (start: number): number => {
    let at = start;
    while (parent[at] !== at) at = parent[at]!;
    return at;
  };
  lines.forEach((a, i) => {
    lines.slice(i + 1).forEach((b, offset) => {
      const image = mirrorImageEnds(a.line, b.line);
      if (!image) return;
      for (const end of ENDS) parent[root(node(i, end))] = root(node(i + 1 + offset, image[end]));
    });
  });
  const shared = new Map<number, EndRoom>();
  lines.forEach((line, k) => {
    for (const end of ENDS) {
      const at = root(node(k, end));
      const was = shared.get(at);
      const own = line.ends[end];
      shared.set(
        at,
        was ? { openPage: was.openPage && own.openPage, room: Math.min(was.room, own.room) } : own
      );
    }
  });
  return lines.map((line, k) => ({
    ...line,
    ends: { from: shared.get(root(node(k, 'from')))!, to: shared.get(root(node(k, 'to')))! },
  }));
}

/**
 * How a line `length` long whose ends have these rooms runs on: each room in
 * lengths of the line, past the end on open page first where the other opens
 * onto the paper, else half past each. Null where neither end has room.
 */
function runOnOf(
  { from, to }: Record<DiagramLineEnd, EndRoom>,
  length: number
): DiagramLineRunOn | null {
  if (!(from.room > 0) && !(to.room > 0)) return null;
  const rooms = { from: from.room / length, to: to.room / length };
  if (from.openPage === to.openPage) return rooms;
  return { ...rooms, first: from.openPage ? 'from' : 'to' };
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
  const short = marks.flatMap((mark, index): ShortLine[] => {
    if (!isFoldLine(mark)) return [];
    const length = distance(mark.from, mark.to);
    const need = leastLineLength(mark.kind) - length;
    if (!(length > 0) || need <= 0) return [];
    const own = folds.find((ids) => ids.has(mark.id)) ?? NO_MARKS;
    const others = marksBesides(marks, index, own);
    const room = (end: DiagramLineEnd) => endRoom(mark, end, need, picture, others);
    return [{ index, line: mark, ends: { from: room('from'), to: room('to') } }];
  });
  const runOn = new Map(
    mirroredRooms(short).map(({ index, line, ends }) => [
      index,
      runOnOf(ends, distance(line.from, line.to)),
    ])
  );
  return marks.map((mark, index) => {
    const runsOn = runOn.get(index);
    return runsOn ? { ...mark, runsOn } : mark;
  });
}
