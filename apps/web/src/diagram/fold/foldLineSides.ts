/**
 * Which way a fold line too short to read runs on, and the stretch past its
 * ends it needs: what the run-on (`foldLineRunOn.ts`) and rule 11, which keeps
 * heads off that stretch as off any line (`foldArrowLooks.ts`), both read.
 *
 * A line lacks what two whole cycles of its dash are longer than it, at the
 * smallest print (`leastLineLength`). It runs on equally past both ends,
 * unless one end opens onto blank page and the other onto the model: then
 * past the end on blank page alone, never onto the model. No end hands its
 * share to the other.
 *
 * An end opens onto blank page only where the page stays blank all along its
 * share — half of what the line lacks — not just past it: an end that opens
 * onto a gap the model closes within its share opens onto the model. The
 * smallest print needs the longest share; where the page past the other end
 * stays blank for its half at the size a page prints the line, the drawing
 * runs it on equally there after all (`runOnDrawn.ts`), so the import keeps
 * how far that is.
 *
 * Two lines that are each other's mirror image decide alike: each end reads
 * the page as blank only as far as its images do.
 *
 * Pure: no React, no store, no engine.
 */

import type { PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits, SMALLEST_PRINTED_PICTURE } from '../annotate/canvasInk';
import type { DiagramLineEnd, KnownDiagramAnnotation } from '../document/diagramDocument';
import { BUILT_IN_PAPER_PRESETS } from '../../lib/paper/paperPresets';
import { PT_PER_MM } from '../../lib/paper/paperSvg';

/** How many whole cycles of its dash a fold line shows, at least. */
export const LINE_CYCLES = 2;

const mm = mmInPictureUnits;

/** Where the page past a line's end is first read: a line that stops a hair inside the outline still opens onto blank page. */
const PAST_THE_END = mm(0.5);
/** How finely a run past an end is read. */
export const READ_EVERY = mm(0.5);
/** Two lines' ends this near meet: a point both are drawn to. */
const MEET = mm(0.25);
/** How near a mirror must lay one line's ends on another's for the two to be mirror images. */
const MIRRORED = mm(0.5);

export const LINE_ENDS: readonly DiagramLineEnd[] = ['from', 'to'];

export type LineKind = 'valley-line' | 'mountain-line';

export type FoldLine = KnownDiagramAnnotation & { kind: LineKind };

/** A stretch of the picture, end to end. */
export type PictureSegment = readonly [PicturePoint, PicturePoint];

export const isFoldLine = (mark: KnownDiagramAnnotation): mark is FoldLine =>
  mark.kind === 'valley-line' || mark.kind === 'mountain-line';

/** Whether a mark is one of the step's lines a run meets: a fold line, or a precrease's dotted rest. */
export const isStepLine = (mark: KnownDiagramAnnotation): boolean =>
  isFoldLine(mark) || mark.kind === 'uncreased-line';

export const along = (p: PicturePoint, u: PicturePoint, t: number): PicturePoint => [
  p[0] + u[0] * t,
  p[1] + u[1] * t,
];

export const distance = (a: PicturePoint, b: PicturePoint): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A pen's dash period, in pt: as `centredDashOffset` repeats it. */
function periodPt(pen: { width: number; dash: readonly number[] | null }): number {
  const runs = pen.dash ?? [];
  const sum = runs.reduce((total, run) => total + run, 0);
  return (runs.length % 2 === 1 ? 2 * sum : sum) * pen.width;
}

/**
 * The shortest a line of `kind` shows {@link LINE_CYCLES} whole cycles of its
 * dash at `print` of the 50 mm frame — the smallest print unless another is
 * asked for — in picture units: in the widest of the built-in styles' pens
 * for it (the Default's 0.825 pt; the Diagram's 0.75 pt needs a tenth less).
 */
export function leastLineLength(kind: LineKind, print = SMALLEST_PRINTED_PICTURE): number {
  const pt = Math.max(
    ...BUILT_IN_PAPER_PRESETS.map(({ style }) =>
      periodPt(kind === 'valley-line' ? style.valleyDiagramCreases : style.mountainDiagramCreases)
    )
  );
  return mm((LINE_CYCLES * pt) / PT_PER_MM) / print;
}

/** What a line lacks of {@link leastLineLength}, in picture units: none or less where it is long enough. */
export function lineNeed(line: FoldLine): number {
  return leastLineLength(line.kind) - distance(line.from, line.to);
}

/** A line's end, and the way past it: away from the line's other end. */
export function pastEnd(
  line: FoldLine,
  end: DiagramLineEnd
): { at: PicturePoint; way: PicturePoint } {
  const [at, other] = end === 'to' ? [line.to, line.from] : [line.from, line.to];
  const length = distance(at, other);
  return { at, way: [(at[0] - other[0]) / length, (at[1] - other[1]) / length] };
}

/** How many times the page's edge is halved between two reads either side of it. */
const EDGE_HALVINGS = 6;

/**
 * How far past `end` of `line` the page stays blank, up to `upTo`: read every
 * {@link READ_EVERY} from {@link PAST_THE_END} on, and where a read finds the
 * paper, the edge between it and the read before, halved down to a sixty-fourth
 * of that. None where the paper is there at the first read: the end opens onto
 * the model.
 */
export function blankPast(
  line: FoldLine,
  end: DiagramLineEnd,
  upTo: number,
  onPaper: (point: PicturePoint) => boolean
): number {
  const { at, way } = pastEnd(line, end);
  const paperAt = (t: number) => onPaper(along(at, way, t));
  let blank = 0;
  for (let t = Math.min(PAST_THE_END, upTo); ; t = Math.min(t + READ_EVERY, upTo)) {
    if (paperAt(t)) return blank > 0 ? edgeBetween(blank, t, paperAt) : 0;
    blank = t;
    if (t >= upTo) return upTo;
  }
}

/** Where the paper starts between `blank`, a read off it, and `paper`, a read on it: the last read off it, halving between. */
function edgeBetween(blank: number, paper: number, paperAt: (t: number) => boolean): number {
  let [off, on] = [blank, paper];
  for (let k = 0; k < EDGE_HALVINGS; k += 1) {
    const middle = (off + on) / 2;
    if (paperAt(middle)) on = middle;
    else off = middle;
  }
  return off;
}

/** Whether `end` of `line` meets one of `others`: a point both are drawn to, where folds meet or a line continues it. */
export function meetsAnother(
  line: FoldLine,
  end: DiagramLineEnd,
  others: readonly KnownDiagramAnnotation[]
): boolean {
  const at = end === 'to' ? line.to : line.from;
  return others.some(
    (other) =>
      other !== line &&
      isStepLine(other) &&
      (distance(other.from, at) < MEET || distance(other.to, at) < MEET)
  );
}

/**
 * The end a line that lacks `need` runs on past alone: the one whose page
 * stays blank all along its half of it, where the other's does not. None
 * where both ends are alike — both blank that far, or neither.
 */
export function aloneEnd(
  need: number,
  blank: Readonly<Record<DiagramLineEnd, number>>
): DiagramLineEnd | undefined {
  const open = (end: DiagramLineEnd) => blank[end] >= need / 2;
  if (open('from') === open('to')) return undefined;
  return open('from') ? 'from' : 'to';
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

/** What is read past each end of a line: numbers, each in picture units. */
export type EndReadings<T extends Record<string, number>> = Readonly<Record<DiagramLineEnd, T>>;

/**
 * `readings` of each of `lines` with every end and its mirror images sharing
 * the least of each of theirs: a pair of mirror images runs on alike.
 */
export function leastAmongMirrorImages<T extends Record<string, number>>(
  lines: readonly FoldLine[],
  readings: readonly EndReadings<T>[]
): EndReadings<T>[] {
  const node = (k: number, end: DiagramLineEnd) => 2 * k + (end === 'from' ? 0 : 1);
  const parent = Array.from({ length: 2 * lines.length }, (_, k) => k);
  const root = (start: number): number => {
    let at = start;
    while (parent[at] !== at) at = parent[at]!;
    return at;
  };
  lines.forEach((a, i) => {
    lines.slice(i + 1).forEach((b, offset) => {
      const image = mirrorImageEnds(a, b);
      if (!image) return;
      for (const end of LINE_ENDS)
        parent[root(node(i, end))] = root(node(i + 1 + offset, image[end]));
    });
  });
  const shared = new Map<number, T>();
  readings.forEach((reading, k) => {
    for (const end of LINE_ENDS) {
      const at = root(node(k, end));
      const was = shared.get(at);
      const own = reading[end];
      shared.set(at, was ? leastOfEach(was, own) : own);
    }
  });
  return readings.map((_, k) => ({
    from: shared.get(root(node(k, 'from')))!,
    to: shared.get(root(node(k, 'to')))!,
  }));
}

function leastOfEach<T extends Record<string, number>>(a: T, b: T): T {
  const least = { ...a };
  for (const key of Object.keys(b) as (keyof T)[]) {
    least[key] = Math.min(a[key], b[key]) as T[keyof T];
  }
  return least;
}

/** The step's fold lines too short to read, each with what it lacks at the smallest print. */
export function shortLines(
  marks: readonly KnownDiagramAnnotation[]
): { index: number; line: FoldLine; need: number }[] {
  return marks.flatMap((mark, index) => {
    if (!isFoldLine(mark) || !(distance(mark.from, mark.to) > 0)) return [];
    const need = lineNeed(mark);
    return need > 0 ? [{ index, line: mark, need }] : [];
  });
}

/**
 * How far past each end a line that lacks `need` at the smallest print, and
 * `here` at the print in question, may run on there, the page past its ends
 * blank as far as `blank` says: past an end it runs on past alone (decided at
 * the smallest print), all it lacks, as far as the page stays blank; past the
 * other, its half, as far as its page stays blank, for where that holds it;
 * past either end of a line both of whose ends are alike, its half — none,
 * into the paper, past an end where it `meets` another line.
 */
export function stretchLengths(
  need: number,
  blank: Readonly<Record<DiagramLineEnd, number>>,
  meets: Readonly<Record<DiagramLineEnd, boolean>>,
  here = need
): Record<DiagramLineEnd, number> {
  const alone = aloneEnd(need, blank);
  const length = (end: DiagramLineEnd) => {
    if (!(here > 0)) return 0;
    if (alone === end) return Math.min(here, blank[end]);
    if (alone) return Math.min(here / 2, blank[end]);
    return meets[end] && blank[end] === 0 ? 0 : here / 2;
  };
  return { from: length('from'), to: length('to') };
}

/**
 * The stretches past the step's short fold lines' ends that they run on
 * along at `print` of the 50 mm frame — the smallest print unless another is
 * asked for — whichever way a page that size runs one on
 * ({@link stretchLengths}), on the picture `onPaper` reads. Rule 11 keeps the
 * heads it moves off them, as off any line.
 */
export function runOnStretches(
  marks: readonly KnownDiagramAnnotation[],
  onPaper: (point: PicturePoint) => boolean,
  print = SMALLEST_PRINTED_PICTURE
): PictureSegment[] {
  const short = shortLines(marks);
  const blanks = leastAmongMirrorImages(
    short.map(({ line }) => line),
    short.map(({ line, need }) => ({
      from: { blank: blankPast(line, 'from', need, onPaper) },
      to: { blank: blankPast(line, 'to', need, onPaper) },
    }))
  );
  return short.flatMap(({ line, need }, k) => {
    const blank = { from: blanks[k]!.from.blank, to: blanks[k]!.to.blank };
    const meets = { from: meetsAnother(line, 'from', marks), to: meetsAnother(line, 'to', marks) };
    const here = leastLineLength(line.kind, print) - distance(line.from, line.to);
    const lengths = stretchLengths(need, blank, meets, here);
    return LINE_ENDS.flatMap((end): PictureSegment[] => {
      if (!(lengths[end] > 0)) return [];
      const { at, way } = pastEnd(line, end);
      return [[at, along(at, way, lengths[end])]];
    });
  });
}
