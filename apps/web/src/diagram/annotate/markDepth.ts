/**
 * What a mark's Depth hides under a flat fold's flaps. An arrow has one Depth
 * at its tail and one at its tip; a line or a circle has one.
 *
 * An arrow is cut into its stretches under each flap. It goes under a flap, and
 * comes out from under it, only over an edge that shows or at the fold line. Where
 * it comes onto a flap over such an edge the stretch is its tip's, even back on
 * the flap its tail stands on. Every other stretch is its tail's, as far as the
 * edge it leaves by, or the fold line if it leaves by none. What lies past the
 * fold line is the tip's too, unless the arrow comes back to the flap. An end's
 * Depth takes its stretches one at a time, the front one first where two overlap
 * and otherwise the one nearest that end.
 *
 * A line or a circle lies on one layer of the paper, so its Depth counts the
 * flaps over it.
 *
 * A Depth always puts more under the paper than the one before: a flap that
 * would add nothing that shows is no Depth of its own.
 *
 * What a Depth takes is read along the mark as the canvas draws it, and is the
 * same wherever the mark is drawn. A looped arrow's loop and a plain circle
 * keep their size in print, so on a page they cross the paper elsewhere: there
 * the mark goes under the same flaps, at their edges.
 *
 * A white or solid arrow is as wide as a flap can be, and takes its flaps by
 * the same rule, read along several lines across it (`bandDepth.ts`).
 *
 * Pure: no DOM, no store. In the whole picture's units, an enlarged step's
 * marks too, so that a Depth hides there what it does on the whole picture.
 */
import type { PicturePoint } from './annotationModel';
import { DIAGRAM_ARROWHEAD_INK, DIAGRAM_LINE_INK } from '../../lib/stepDiagram/diagramInk';
import { arrowheadReach } from '../../lib/stepDiagram/stepDiagramGeometry';
import { crossing, distanceToSegment, under, type HiddenStretch } from './behindFlaps';
import { INK_UNITS, mmInPictureUnits } from './canvasInk';
import { facesWithin, paperAlong, type FoldLine } from './edgeCover';
import { PICTURE_POINT_EPSILON, type PictureCover, type PictureFlap } from './pictureGeometry';

/** The least that shows: a stretch any shorter is none, and a Depth hides this much more than the last. */
export const LEAST = mmInPictureUnits(0.3);
/** Two stretches under one flap this near are one, and an end this near a stretch is on it. */
export const JOINED = mmInPictureUnits(0.5);
/** How much of an arrow its head is drawn over, in inks: nothing of the line shows there. */
const HEAD_INKS = arrowheadReach(DIAGRAM_ARROWHEAD_INK.length);
/** An arrow no further than this off a flap, in inks, has not left it: its stroke still touches it. */
const GRAZE_INKS = DIAGRAM_LINE_INK.arrow.width / 2;
/** A head that stops this near a flap goes under its edge. */
export const HEAD_NEAR = mmInPictureUnits(1);
/** A fold line is crossed this far past its ends. */
const FOLD_PAST = mmInPictureUnits(1);
/** A fold line drawn in part is crossed anywhere along it, this near the arrow's own middle. */
const FOLD_NEAR_MIDDLE = mmInPictureUnits(1.5);
/** How far to either side of a line the paper over it is read. */
const BESIDE = 4 * PICTURE_POINT_EPSILON;

export type End = 'from' | 'to';
export type Line = readonly PicturePoint[];
/** From one distance along a mark's line to another, as the canvas draws it. */
export type Run = readonly [number, number];

/** How deep each end of a mark is, one not named in front. */
export type EndDepths = Partial<Record<End, number>>;

/** What a mark's Depths hide. */
export interface HiddenAtDepth {
  /**
   * Its stretches under the paper, as shares of its line from its start. A
   * head that goes under the edge just past its own end is one of no length,
   * at that end.
   */
  stretches: HiddenStretch[];
  /** Whether its head is under the paper. */
  head: boolean;
  /**
   * Where a white or solid arrow's head goes under, as a share of its line:
   * past 1 for one that stops just short of the flap it goes under.
   */
  tip?: number;
}

/** The paper over what of a mark is hidden. */
export interface CoverOver {
  /** In convex rings, each as far as the outside of the line it ends in. None where that hides nothing of it. */
  cover: readonly (readonly PicturePoint[])[];
  /** Half the pen the paper's edges are drawn in, which is how far past them that is. */
  edge: number;
  /** How far over the line it ends in the mark's ink goes, one in colour with it: no way, unsaid. */
  lap?: number;
  /** The part of a white or solid arrow it can hide, as shares of its line: the rest is in front of it. */
  part?: HiddenStretch;
}

export interface MarkDepths {
  /** An arrow has a Depth at each end; a line has one, its `from`, as has a ring, which has no ends. */
  shape: 'arrow' | 'line' | 'ring';
  /** How deep each end can go: 0 where it has nothing to go under. */
  most: Readonly<Record<End, number>>;
  /**
   * What is hidden at `depths`, an end set deeper than it can go taken as deep
   * as it can; `hidden`, of an arrow left out there rather than dotted.
   */
  hidden(depths: EndDepths & { hidden?: boolean }): HiddenAtDepth;
  /** The paper over each stretch hidden at `depths`, in turn. */
  covers(depths: EndDepths & { hidden?: boolean }): CoverOver[];
}

/** How the paper over a mark is read. */
interface CoverReading {
  /** Half the pen its edges are drawn in. */
  edge?: number;
  /** How far over them the mark's ink goes ({@link CoverOver}). */
  lap?: number;
  /** How far to either side of the mark it is wanted. */
  room?: number;
}

/** A mark's stretch under one flap; a line's or a circle's, all its stretches under it. */
export interface Stretch {
  /** The flap, and after it those in front that hide the edge an arrow leaves it by, which it comes out from under too. */
  flaps: readonly PictureFlap[];
  runs: readonly Run[];
  /** The mark's head is under the flap too. */
  head?: boolean;
}

interface DrawnStretch extends Stretch {
  /** Where it lies in the drawing its Depths are asked for. */
  drawn: readonly Run[];
  /** The side of where the mark is cut in two there that it is kept to: all of the mark, unsaid. */
  side?: Run;
}

/** What one Depth of an end hides, every Depth before it included. */
interface Step<S extends Stretch> {
  taken: readonly S[];
  runs: readonly Run[];
  head: boolean;
}

const IN_FRONT: Step<never> = { taken: [], runs: [], head: false };

/**
 * An arrow's Depths: `line` its centreline from its tail to its tip as the
 * canvas draws it, one `ink` that long there, `head` the end its head is on,
 * `folds` the step's fold lines, and `drawn` the centreline in the drawing
 * they are asked for, the same point for point.
 */
export function arrowDepths(
  line: Line,
  flaps: readonly PictureFlap[],
  {
    head = 'to',
    folds = [],
    drawn = line,
    ink = INK_UNITS,
    edge = 0,
    lap = 0,
    room = 0,
  }: { head?: End; folds?: readonly FoldLine[]; drawn?: Line; ink?: number } & CoverReading = {}
): MarkDepths {
  const graze = GRAZE_INKS * ink;
  const canvas = laidUnder(line, flaps, { folds, graze });
  const drawing = same(drawn, line)
    ? canvas
    : laidUnder(drawn, flaps, { folds, graze, along: line });
  const { length } = canvas;
  const cut = cutAtFold(canvas, drawing);
  const stretches = arrowStretches(canvas, drawing, cut, head);
  const headLong = HEAD_INKS * ink;
  const ahead = flapAhead(line, canvas, flaps, { head, headLong, own: stretches[head] });
  if (ahead) stretches[head].unshift({ flaps: [ahead], runs: [], drawn: [], head: true });
  const pieces = partedAt(canvas.pieces, cut.canvas);
  // A tip's head is drawn over the end of the line; a fold-and-unfold arrow's is on its return, beside the line.
  const seen: Run = [0, head === 'to' ? length - Math.min(headLong, length / 2) : length];
  const steps = {
    from: stepsOf(frontFirst(stretches.from, pieces), [seen]),
    to: stepsOf(frontFirst(stretches.to, pieces), [seen]),
  };
  const headAt = head === 'to' ? length : 0;
  const under = (depths: EndDepths) => {
    const taken = takenAt(steps, depths);
    const runs = taken.flatMap((stretch) => stretch.drawn);
    const headUnder = taken.some((stretch) => stretch.head);
    const hidden = union(headUnder ? [...runs, [headAt, headAt]] : runs, JOINED);
    return { taken, headUnder, hidden };
  };
  return {
    shape: 'arrow',
    most: { from: steps.from.length - 1, to: steps.to.length - 1 },
    hidden: (depths) => {
      const { headUnder, hidden } = under(depths);
      return { stretches: hidden.map(drawing.share), head: headUnder };
    },
    covers: ({ hidden: leftOut = false, ...depths }) => {
      const { taken, headUnder, hidden } = under(depths);
      const beside = headUnder ? facesBeside(flaps, drawing, taken, headAt) : [];
      const coverOf = coverReader(taken, drawing, { cut, edge, room });
      return hidden.map((run) => {
        const atHead = headUnder && run[0] <= headAt && run[1] >= headAt;
        const [begins, ends] = [endsAtCut(run, 0, cut, taken), endsAtCut(run, 1, cut, taken)];
        // Left out past a fold line, it has its whole head there: no edge hides it.
        const shows = atHead && leftOut && (head === 'to' ? begins : ends);
        return {
          cover: shows ? [] : coverOf(run, atHead ? { headAt, beside } : null),
          edge,
          lap: begins || ends ? lapAtCut(cut, lap) : lap,
        };
      });
    },
  };
}

/**
 * A line's Depth, or, `closed`, a circle's round its ring: its `from`. One
 * that keeps its size however far its step is enlarged has its lengths read
 * `along` itself as the canvas draws it there.
 */
export function lineDepths(
  line: Line,
  flaps: readonly PictureFlap[],
  {
    closed = false,
    drawn = line,
    along = line,
    edge = 0,
    lap = 0,
    room = 0,
  }: { closed?: boolean; drawn?: Line; along?: Line } & CoverReading = {}
): MarkDepths {
  const canvas = laidUnder(line, flaps, { closed, along });
  const drawing = same(drawn, line) ? canvas : laidUnder(drawn, flaps, { closed, along });
  const long = (runs: readonly Run[] = []) => runs.filter(([start, end]) => end - start >= LEAST);
  const stretches = [...canvas.under]
    .map(([flap, runs]) => ({
      flaps: [flap],
      runs: long(runs),
      drawn: long(drawing.under.get(flap)),
    }))
    .filter(({ runs }) => runs.length > 0);
  const steps = {
    from: stepsOf(frontFirst(stretches, canvas.pieces, { together: true }), [[0, canvas.length]]),
    to: [IN_FRONT],
  };
  const under = (depths: EndDepths) => {
    const taken = takenAt(steps, depths);
    const runs = taken.flatMap((stretch) => stretch.drawn);
    return { taken, hidden: union(runs, JOINED) };
  };
  return {
    shape: closed ? 'ring' : 'line',
    most: { from: steps.from.length - 1, to: 0 },
    hidden: (depths) => ({ stretches: under(depths).hidden.map(drawing.share), head: false }),
    covers: (depths) => {
      const { taken, hidden } = under(depths);
      const coverOf = coverReader(taken, drawing, { closed, edge, room });
      return hidden.map((run) => ({ cover: coverOf(run), edge, lap }));
    },
  };
}

/**
 * The Depths that hide most nearly the stretches `hidden`: each end of an arrow
 * under the paper if one of them reaches it and in front if none does, where
 * it can be, and a line or a circle under it if any of it is.
 */
export function nearestDepths(
  depths: MarkDepths,
  hidden: readonly HiddenStretch[]
): Record<End, number> {
  const wanted = union(hidden);
  const ends = (stretches: readonly Run[]) =>
    depths.shape === 'ring'
      ? []
      : [stretches.some(([start]) => start === 0), stretches.some(([, end]) => end === 1)];
  const first = depths.shape !== 'arrow' && wanted.length > 0 ? Math.min(1, depths.most.from) : 0;
  let [best, least] = [{ from: 0, to: 0 }, Infinity];
  for (let from = first; from <= depths.most.from; from += 1) {
    for (let to = 0; to <= depths.most.to; to += 1) {
      const { stretches } = depths.hidden({ from, to });
      const apart = extent(stretches) + extent(wanted) - 2 * shared(stretches, wanted);
      // An end on the wrong side of the paper is worse than any stretch.
      const wrong = ends(wanted).filter((under, i) => under !== ends(stretches)[i]).length;
      if (wrong + apart < least - 1e-9) [best, least] = [{ from, to }, wrong + apart];
    }
  }
  return best;
}

/** Where an arrow is cut in two, on the canvas and in the drawing, and the fold line that is at, if it is at one. */
export interface Cut {
  canvas: number;
  drawing: number;
  fold: FoldLine | null;
}

/** Where an arrow that meets no edge is cut: at the fold line crossed nearest its middle, else there. */
export function cutAtFold(canvas: Laid, drawing: Laid): Cut {
  const { length, middle } = canvas;
  const inside = canvas.crossed.filter(({ at }) => at > LEAST && at < length - LEAST);
  const met = nearest(inside, middle);
  if (!met) return { canvas: middle, drawing: drawing.middle, fold: null };
  return {
    canvas: met.at,
    drawing: nearest(drawing.crossed, met.at)?.at ?? met.at,
    fold: met.fold,
  };
}

/**
 * Shares out an arrow's runs under each flap between its tail and its tip:
 * `give` is handed each stretch of an end, the flaps it is under, and which side
 * of the cut in the drawing it is kept to.
 */
export function shareEnds(
  laid: Laid,
  cut: Cut,
  give: (own: End, under: readonly FlapRun[], run: Run, side: Run) => void
): void {
  const { length } = laid;
  const edges = edgeReader(laid);
  const fromTail = runsFromTail(laid, edges);
  for (const [flap, runs] of laid.under) {
    runs.forEach((run, i) => {
      const [start, end] = run;
      const whole = { flap, run };
      if (!fromTail.has(run)) return give('to', [whole], run, [0, length]);
      const out = runsOut(whole, edges);
      const edge = Math.max(...out.map((each) => each.run[1]));
      if (edge < length) give('from', out, [start, edge], [0, length]);
      else give('from', out, [start, cut.canvas], [0, cut.drawing]);
      if (edge === length || (cut.fold && i === runs.length - 1))
        give('to', [whole], [Math.max(start, cut.canvas), end], [cut.drawing, length]);
    });
  }
}

/**
 * An arrow's stretches under each flap as its tail's and its tip's: the nearest
 * that end first, and of two that reach it the shorter, whose edge it meets
 * first.
 */
function arrowStretches(
  canvas: Laid,
  drawing: Laid,
  cut: Cut,
  head: End
): Record<End, DrawnStretch[]> {
  const { length } = canvas;
  const stretches: Record<End, DrawnStretch[]> = { from: [], to: [] };
  const drawn = new Map(
    [...canvas.under].flatMap(([flap, runs]) => {
      const there = sharedOut(runs, drawing.under.get(flap) ?? []);
      return runs.map((run, i) => [run, there[i]!] as const);
    })
  );
  shareEnds(canvas, cut, (own, under, run, side) => {
    const atHead = head === 'to' ? run[1] === length : run[0] === 0;
    if (!atHead && run[1] - run[0] < LEAST) return;
    const there = union(
      under.flatMap((each) => drawn.get(each.run)!),
      JOINED
    );
    stretches[own].push({
      flaps: under.map(({ flap }) => flap),
      runs: [run],
      drawn: common(there, [side]),
      side,
      head: atHead,
    });
  });
  return nearestFirst(stretches, ({ runs }) => runs[0]!);
}

/** An arrow's stretches, each end's sorted from that end: `at` where one runs along the arrow. */
export function nearestFirst<S extends Stretch>(
  { from, to }: Record<End, S[]>,
  at: (stretch: S) => Run
): Record<End, S[]> {
  return {
    from: from.sort((a, b) => at(a)[0] - at(b)[0] || at(a)[1] - at(b)[1]),
    to: to.sort((a, b) => at(b)[1] - at(a)[1] || at(b)[0] - at(a)[0]),
  };
}

/** An arrow's run under a flap. */
interface FlapRun {
  flap: PictureFlap;
  run: Run;
}

/**
 * The runs an arrow does not come onto over an edge that shows: those that
 * start at its tail, and those whose edge lies out of sight beneath one of them.
 */
function runsFromTail({ under }: Laid, edges: EdgeReader): ReadonlySet<Run> {
  const fromTail = new Set<Run>();
  const all = [...under].flatMap(([flap, runs]) => runs.map((run) => ({ flap, run })));
  for (const each of all.sort((a, b) => a.run[0] - b.run[0]))
    if (each.run[0] === 0 || edges(each, 0).some(({ run }) => fromTail.has(run)))
      fromTail.add(each.run);
  return fromTail;
}

/**
 * The runs an arrow under a flap comes out from under together: its run there,
 * and where that ends out of sight, those over its edge, and over theirs.
 */
function runsOut(own: FlapRun, edges: EdgeReader): FlapRun[] {
  const out = new Map([[own.run, own]]);
  for (const each of out.values()) for (const over of edges(each, 1)) out.set(over.run, over);
  return [...out.values()];
}

/** What hides the edge an arrow's run under a flap starts or ends at ({@link overEdge}). */
type EdgeReader = (own: FlapRun, side: 0 | 1) => readonly FlapRun[];

/** Reads each edge once: in a deep pile of flaps, it is asked for from under every flap beneath it. */
function edgeReader(laid: Laid): EdgeReader {
  const read = [new Map<Run, readonly FlapRun[]>(), new Map<Run, readonly FlapRun[]>()] as const;
  return (own, side) => {
    const over = read[side].get(own.run) ?? overEdge(laid, own, side);
    read[side].set(own.run, over);
    return over;
  };
}

/**
 * What hides a flap's edge where an arrow's run under it starts (`side` 0) or
 * ends: its runs there under flaps in front. None where the edge shows in any
 * of the lines the arrow is read along.
 */
function overEdge({ lanes, under }: Laid, { flap, run }: FlapRun, side: 0 | 1): FlapRun[] {
  const hiding = lanes.flatMap((pieces) => {
    const own = pieces.filter(
      ({ run: [start, end], over }) => start >= run[0] && end <= run[1] && over.has(flap)
    );
    if (own.length === 0) return [];
    const { over } = own[side * (own.length - 1)]!;
    const front = [...over]
      .filter(([, order]) => order > over.get(flap)!)
      .flatMap(([front]) => under.get(front)!.map((each) => ({ flap: front, run: each })))
      .filter(({ run: [start, end] }) => start < run[side] && end - run[side] >= LEAST);
    return [front];
  });
  return hiding.some((front) => front.length === 0) ? [] : hiding.flat();
}

/** The stretches `depths` take, an end set deeper than it can go taken as deep as it can. */
export function takenAt<S extends Stretch>(
  steps: Readonly<Record<End, readonly Step<S>[]>>,
  { from = 0, to = 0 }: EndDepths
): S[] {
  const at = (end: End, deep: number) => steps[end][Math.min(deep, steps[end].length - 1)]!.taken;
  return [...at('from', from), ...at('to', to)];
}

/**
 * An end's steps, from in front: one more for each of `taken` that, with those
 * before it, hides more than the last step of any of what is `seen` of the
 * line, or its head too.
 */
export function stepsOf<S extends Stretch>(
  taken: readonly (readonly S[])[],
  seen: readonly Run[]
): Step<S>[] {
  const steps: Step<S>[] = [IN_FRONT];
  let under: Step<S> = IN_FRONT;
  for (const stretches of taken) {
    under = {
      taken: [...under.taken, ...stretches],
      runs: union([...under.runs, ...stretches.flatMap(({ runs }) => runs)], JOINED),
      head: under.head || stretches.some(({ head }) => head),
    };
    const last = steps[steps.length - 1]!;
    const more = seen.some(
      (each) => shared(under.runs, [each]) - shared(last.runs, [each]) >= LEAST
    );
    if (more || under.head !== last.head) steps.push(under);
  }
  return steps;
}

/**
 * An end's stretches, sorted from that end, as its Depth takes them: the first
 * that no other left lies over, with any of those `beside` it, or, `together`,
 * all of those at once. `pieces` are along as many `lanes`, and what of a
 * stretch another lies over is the mean of theirs.
 */
export function frontFirst<S extends Stretch>(
  stretches: readonly S[],
  pieces: readonly Piece[],
  {
    together = false,
    beside = () => false,
    lanes = 1,
  }: { together?: boolean; beside?: (a: S, b: S) => boolean; lanes?: number } = {}
): S[][] {
  interface Waiting {
    stretch: S;
    /** How long it is, and how much of that no other left lies over. */
    long: number;
    shows: number;
    stacks: Stack[];
  }
  /** The stretches one piece of the line is in, the front one last. */
  interface Stack {
    long: number;
    pile: Waiting[];
  }
  const waiting = stretches.map((stretch): Waiting => ({ stretch, long: 0, shows: 0, stacks: [] }));
  const underFlap = new Map<PictureFlap, Waiting[]>();
  for (const each of waiting) {
    const [flap] = each.stretch.flaps;
    const own = underFlap.get(flap!);
    if (own) own.push(each);
    else underFlap.set(flap!, [each]);
  }
  for (const { run, over } of pieces) {
    const [long, middle] = [run[1] - run[0], (run[0] + run[1]) / 2];
    const pile = [...over]
      .sort(([, a], [, b]) => a - b)
      .flatMap(([flap]) => underFlap.get(flap) ?? [])
      .filter(({ stretch }) => stretch.runs.some(([a, b]) => a < middle && middle < b));
    const stack = { long, pile };
    for (const each of pile) {
      each.long += long;
      each.stacks.push(stack);
    }
    if (pile.length > 0) pile[pile.length - 1]!.shows += long;
  }
  const left = new Set(waiting);
  const taken: S[][] = [];
  while (left.size > 0) {
    // One is clear with all of it showing but what does not count, which is less of one too short to count itself.
    const clear = [...left].filter(
      ({ long, shows }) => long - shows <= Math.min(LEAST * lanes, long / 2) + 1e-12
    );
    const ready = clear.length > 0 ? clear : [...left];
    const next = ready.filter(
      (each, i) => together || i === 0 || beside(ready[0]!.stretch, each.stretch)
    );
    for (const each of next) left.delete(each);
    for (const { long, pile } of next.flatMap(({ stacks }) => stacks)) {
      if (pile.length === 0 || left.has(pile[pile.length - 1]!)) continue;
      while (pile.length > 0 && !left.has(pile[pile.length - 1]!)) pile.pop();
      if (pile.length > 0) pile[pile.length - 1]!.shows += long;
    }
    taken.push(next.map(({ stretch }) => stretch));
  }
  return taken;
}

/**
 * The paper over a hidden run of a mark, read off the flaps `taken` at its
 * Depths: round it for as far as `room`, each only to its side of where the mark
 * is cut in two. With the mark's head in the run, at `headAt`, the faces
 * `beside` that are over it too.
 */
function coverReader(
  taken: readonly DrawnStretch[],
  laid: Laid,
  {
    cut,
    closed = false,
    edge,
    room,
  }: { cut?: Cut; closed?: boolean } & Required<Pick<CoverReading, 'edge' | 'room'>>
): (
  run: Run,
  head?: { headAt: number; beside: readonly PictureCover[] } | null
) => CoverOver['cover'] {
  // In the drawing's own lengths, as `room` is: a loop's are not the canvas's.
  const sides = sidesOf([laid.sides[0]!.a, ...laid.sides.map(({ b }) => b)]);
  const length = lengthOf(sides);
  const own = (run: Run): Run => {
    const [from, to] = laid.share(run);
    return [from * length, to * length];
  };
  const at = cut && own([cut.drawing, cut.drawing])[0];
  const paper = paperAlong(sides, room, {
    cut: at === undefined ? at : { at, fold: cut!.fold },
    edge,
  });
  return (run, head = null) => {
    const [start, end] = own(run);
    const isCut = (side: 0 | 1) => cut !== undefined && endsAtCut(run, side, cut, taken);
    const round: Run = closed
      ? [0, length]
      : [isCut(0) ? start : start - room, isCut(1) ? end : end + room];
    const rooms = new Map<PictureFlap, Run[]>();
    const over = (flaps: readonly PictureFlap[], within: Run) => {
      for (const flap of flaps)
        rooms.set(flap, [...(rooms.get(flap) ?? []), ...common([round], [within])]);
    };
    for (const { flaps, drawn, side, head: hasHead } of taken)
      if ((head && hasHead) || drawn.some(([a, b]) => a <= run[1] && b >= run[0]))
        over(flaps, side ? own(side) : [0, length]);
    if (head) {
      const [tip] = own([head.headAt, head.headAt]);
      over([{ faces: head.beside }], [tip - room, tip + room]);
    }
    return [...rooms].flatMap(([flap, runs]) =>
      union(runs)
        .flatMap(paper)
        .flatMap((reached) => facesWithin(flap.faces, reached, edge))
    );
  };
}

/** How far over the line where an arrow is cut in two its ink goes, where it goes `lap` over the paper's edges. */
export function lapAtCut({ fold }: Cut, lap: number): number {
  return fold ? Math.min(lap, fold[3] ?? 0) : lap;
}

/** Whether a run of an arrow ends where that is cut in two, and not at a flap's edge that happens to be there. */
function endsAtCut(
  run: Run,
  side: 0 | 1,
  { drawing }: Cut,
  taken: readonly DrawnStretch[]
): boolean {
  return run[side] === drawing && taken.some((stretch) => stretch.side?.[side] === drawing);
}

/**
 * The faces of the flaps an arrow does not cross that are over its head with
 * those `taken`, as one that meets the flap it goes under edge to edge is: all
 * higher than the paper the arrow lies on there.
 */
function facesBeside(
  flaps: readonly PictureFlap[],
  { pieces, under }: Laid,
  taken: readonly DrawnStretch[],
  headAt: number
): PictureCover[] {
  const over = new Set(taken.flatMap(({ flaps }) => flaps));
  const crossed = (flap: PictureFlap) =>
    under.get(flap)?.some(([start, end]) => end - start >= LEAST) ?? false;
  const atHead = pieces[headAt > 0 ? pieces.length - 1 : 0]?.over ?? new Map<PictureFlap, number>();
  const lies = Math.max(
    -Infinity,
    ...[...atHead].flatMap(([flap, order]) => (over.has(flap) ? [] : [order]))
  );
  return flaps.flatMap((flap) =>
    over.has(flap) || crossed(flap) ? [] : flap.faces.filter(({ order }) => order > lies)
  );
}

/**
 * Where each of a flap's `runs` along a line lies in another drawing of it,
 * whose runs under the flap are `there`: those it meets, one that meets two of
 * `runs` parted halfway between them.
 */
function sharedOut(runs: readonly Run[], there: readonly Run[]): Run[][] {
  return runs.map(([start, end], i) =>
    common(
      there.filter(([a, b]) => a <= end + JOINED && b >= start - JOINED),
      [roomOf(runs, i)]
    )
  );
}

/** What of a line `end` long one of a flap's `runs` along it has to itself: as far as halfway to those beside it. */
export function roomOf(runs: readonly Run[], i: number, end = Infinity): Run {
  const [before, own, after] = [runs[i - 1], runs[i]!, runs[i + 1]];
  return [before ? (before[1] + own[0]) / 2 : 0, after ? (own[1] + after[0]) / 2 : end];
}

/** A piece of a line between two sides it crosses. */
export interface Piece {
  run: Run;
  /** Its middle, on the paper. */
  middle: PicturePoint;
  /** The flaps over it, each with its face's paint order there. */
  over: ReadonlyMap<PictureFlap, number>;
}

/** A line laid on the paper, and what of the paper is over it. */
export interface Laid {
  pieces: readonly Piece[];
  /** Its pieces along each line it is read along: the one, or a white or solid arrow's several across it. */
  lanes: readonly (readonly Piece[])[];
  length: number;
  /** Where it runs under each flap. */
  under: ReadonlyMap<PictureFlap, readonly Run[]>;
  /** Where it crosses the step's fold lines. */
  crossed: readonly { at: number; fold: FoldLine }[];
  /** Where it would cross the fold that carries its one end onto its other. */
  middle: number;
  /** Its own sides, distances along it read as the rest are. */
  sides: readonly Side[];
  /** A run of it, in shares of its length. */
  share(run: Run): HiddenStretch;
}

/**
 * A line, or, `closed`, a ring, laid on the paper: distances along it read
 * along `along` where that is given ({@link sidesOf}), and one no further than
 * `graze` off a flap still under it.
 */
export function laidUnder(
  points: Line,
  flaps: readonly PictureFlap[],
  {
    folds = [],
    closed = false,
    graze = 0,
    along = points,
  }: { folds?: readonly FoldLine[]; closed?: boolean; graze?: number; along?: Line } = {}
): Laid {
  const whole = (each: Line) => (closed ? [...each, each[0]!] : each);
  const line = whole(points);
  const sides = sidesOf(line, whole(along));
  const length = lengthOf(sides);
  const middle = foldLineCrossing(line, whole(along)) ?? length / 2;
  const crossed = foldsCrossed(sides, folds, middle);
  const pieces = piecesOf(sides, flaps);
  const own = sidesOf(line);
  const share = (at: number) => {
    if (at <= 0) return 0;
    if (at >= length) return 1;
    const i = sides.findIndex(({ start, run }) => at <= start + run);
    const { start, run } = sides[i]!;
    return (own[i]!.start + ((at - start) / run) * own[i]!.run) / lengthOf(own);
  };
  return {
    pieces,
    lanes: [pieces],
    length,
    under: runsUnder(pieces, length, { closed, graze }),
    crossed,
    middle,
    sides,
    share: ([start, end]) => [share(start), share(end)],
  };
}

/** One side of a line, and how far along the line it starts and runs. */
export interface Side {
  a: PicturePoint;
  b: PicturePoint;
  start: number;
  run: number;
}

/** A line's sides, how far along it each is read along `along`, the same line point for point in another drawing. */
export function sidesOf(line: Line, along = line): Side[] {
  let start = 0;
  return line.slice(1).map((b, i) => {
    const run = Math.hypot(along[i + 1]![0] - along[i]![0], along[i + 1]![1] - along[i]![1]);
    const side = { a: line[i]!, b, start, run };
    start += run;
    return side;
  });
}

export function lengthOf(sides: readonly Side[]): number {
  const last = sides[sides.length - 1];
  return last ? last.start + last.run : 0;
}

/**
 * A line in pieces, cut at every face's side. A flap is over a piece when it
 * is over both sides of it: a line along a crease of a flap is under it, and
 * one along its edge is not.
 */
export function piecesOf(sides: readonly Side[], flaps: readonly PictureFlap[]): Piece[] {
  const faces = flaps.flatMap((flap) => flap.faces.map((face) => ({ flap, face })));
  return sides.flatMap(({ a, b, start, run }) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const far = Math.hypot(dx, dy);
    if (!(far > 0)) return [];
    const near = faces
      .filter(({ face }) => meets(face.box, a, b))
      .map(({ flap, face }) => ({ flap, face, within: passing(face.box, a, b) }));
    const crossed = near.flatMap(({ face: { ring } }) =>
      ring.flatMap((corner, j) => crossing(a, b, corner, ring[(j + 1) % ring.length]!)?.t ?? [])
    );
    const ends = [0, ...crossed, 1].sort((x, y) => x - y);
    return ends.slice(1).flatMap((to, k): Piece[] => {
      const from = ends[k]!;
      // Stacked faces share their sides, each stored to its own rounding.
      if (to - from < Math.min(BESIDE / far, 0.5)) return [];
      const share = (from + to) / 2;
      const middle: PicturePoint = [a[0] + dx * share, a[1] + dy * share];
      const here = near.filter(({ within: [first, last] }) => first <= share && share <= last);
      const over = (side: 1 | -1) => {
        const at: PicturePoint = [
          middle[0] - (side * BESIDE * dy) / far,
          middle[1] + (side * BESIDE * dx) / far,
        ];
        const found = new Map<PictureFlap, number>();
        for (const { flap, face } of here) if (under(face, at)) found.set(flap, face.order);
        return found;
      };
      const [left, right] = [over(1), over(-1)];
      for (const [flap, order] of left) {
        const other = right.get(flap);
        if (other === undefined) left.delete(flap);
        else if (other > order) left.set(flap, other);
      }
      return [{ run: [start + from * run, start + to * run], middle, over: left }];
    });
  });
}

/** Pieces of a line, the one that runs through `cut` in two there. */
export function partedAt(pieces: readonly Piece[], cut: number): Piece[] {
  return pieces.flatMap((piece): Piece[] => {
    const [start, end] = piece.run;
    if (cut <= start || cut >= end) return [piece];
    return [
      { ...piece, run: [start, cut] },
      { ...piece, run: [cut, end] },
    ];
  });
}

function meets([minX, minY, maxX, maxY]: PictureCover['box'], a: PicturePoint, b: PicturePoint) {
  return (
    Math.max(a[0], b[0]) >= minX - BESIDE &&
    Math.min(a[0], b[0]) <= maxX + BESIDE &&
    Math.max(a[1], b[1]) >= minY - BESIDE &&
    Math.min(a[1], b[1]) <= maxY + BESIDE
  );
}

/** From which share of the way from `a` to `b` to which a face could lie over either side of it, by the face's box. */
function passing(
  [minX, minY, maxX, maxY]: PictureCover['box'],
  a: PicturePoint,
  b: PicturePoint
): readonly [number, number] {
  const [left, right] = between(a[0], b[0], minX, maxX);
  const [top, bottom] = between(a[1], b[1], minY, maxY);
  return [Math.max(left, top), Math.min(right, bottom)];
}

/** Where on its way from `from` to `to` a number is no further than twice {@link BESIDE} outside `min` and `max`. */
function between(from: number, to: number, min: number, max: number): [number, number] {
  const [low, high] = [min - 2 * BESIDE - from, max + 2 * BESIDE - from];
  const way = to - from;
  if (way === 0) return low <= 0 && high >= 0 ? [0, 1] : [1, 0];
  return way > 0 ? [low / way, high / way] : [high / way, low / way];
}

/**
 * Where a line runs under each flap: a stretch that all but reaches an end
 * reaches it, and one that all but meets itself round a ring does.
 */
export function runsUnder(
  pieces: readonly Piece[],
  length: number,
  { closed = false, graze = 0 }: { closed?: boolean; graze?: number } = {}
): Map<PictureFlap, Run[]> {
  const runs = new Map<PictureFlap, Run[]>();
  for (const { run, over } of pieces) {
    for (const flap of over.keys()) {
      const own = runs.get(flap);
      if (own) own.push(run);
      else runs.set(flap, [run]);
    }
  }
  return new Map(
    [...runs].map(([flap, each]) => {
      const joined =
        graze > 0 ? unlessLeft(flap, each, { pieces, length, graze }) : union(each, JOINED);
      const [before, after] = [joined[0]![0], length - joined[joined.length - 1]![1]];
      const [first, last] = closed
        ? [before + after < JOINED, before + after < JOINED]
        : [before < JOINED, after < JOINED];
      return [
        flap,
        joined.map(([start, end], i): Run => [
          first && i === 0 ? 0 : start,
          last && i === joined.length - 1 ? length : end,
        ]),
      ];
    })
  );
}

/** An arrow's runs under a flap, one where it strays no further than `graze` off the flap in between. */
function unlessLeft(
  flap: PictureFlap,
  runs: readonly Run[],
  { pieces, length, graze }: { pieces: readonly Piece[]; length: number; graze: number }
): Run[] {
  const strays = (from: number, to: number) =>
    pieces.some(
      ({ run: [start, end], middle }) =>
        start + end > 2 * from && start + end < 2 * to && !isNear(flap, middle, graze)
    );
  const out: [number, number][] = [[0, 0]];
  for (const [start, end] of [...union(runs), [length, length]] as const) {
    const last = out[out.length - 1]!;
    if (strays(last[1], start)) out.push([start, end]);
    else last[1] = end;
  }
  return out.filter(([start, end]) => end > start);
}

/** Whether a point off a flap is within `far` of it. */
function isNear({ faces }: PictureFlap, at: PicturePoint, far: number): boolean {
  return faces.some(
    ({ box: [minX, minY, maxX, maxY], ring }) =>
      at[0] >= minX - far &&
      at[0] <= maxX + far &&
      at[1] >= minY - far &&
      at[1] <= maxY + far &&
      ring.some((a, i) => distanceToSegment(at, a, ring[(i + 1) % ring.length]!) <= far)
  );
}

/**
 * The flap whose edge shows just past an arrow's head, for the head to go
 * under: none for one drawn over the edge of a flap its end is under, which is
 * the edge it goes under. A flap that starts beneath another shows no edge.
 */
export function flapAhead(
  line: Line,
  { pieces, length }: Pick<Laid, 'pieces' | 'length'>,
  flaps: readonly PictureFlap[],
  { head, headLong, own }: { head: End; headLong: number; own: readonly Stretch[] }
): PictureFlap | undefined {
  const [points, along] =
    head === 'to' ? [line, pieces] : [[...line].reverse(), [...pieces].reverse()];
  const end = points[points.length - 1]!;
  const before = [...points].reverse().find(([x, y]) => x !== end[0] || y !== end[1]);
  if (!before) return undefined;
  const near = along.filter(({ run }) =>
    head === 'to' ? run[1] > length - headLong : run[0] < headLong
  );
  const begun = new Set(near[0]?.over.keys());
  /** The flaps whose edges show on the way through some pieces. */
  const beginIn = (way: readonly Piece[]) =>
    way.flatMap(({ over }) => {
      const front = Math.max(...over.values());
      const shown = [...over].filter(([flap, order]) => order === front && !begun.has(flap));
      for (const flap of over.keys()) begun.add(flap);
      return shown.map(([flap]) => flap);
    });
  const touched = beginIn(near);
  if (own.some(({ head, flaps: [flap] }) => head && touched.includes(flap!))) return undefined;
  return beginIn(piecesOf(sidesOf([end, runOn(before, end, HEAD_NEAR)]), flaps))[0];
}

/** Where a line crosses the step's fold lines, one drawn only in part crossed anywhere near the line's `middle`. */
function foldsCrossed(
  sides: readonly Side[],
  folds: readonly FoldLine[],
  middle: number
): Laid['crossed'] {
  const crossings = (fold: FoldLine, past: number) => {
    const [a, b] = fold;
    const [c, d] = [runOn(b, a, past), runOn(a, b, past)];
    return sides.flatMap((side) => {
      const met = crossing(side.a, side.b, c, d);
      return met ? [{ at: side.start + met.t * side.run, fold }] : [];
    });
  };
  const everywhere = 2 + lengthOf(sides);
  return folds.flatMap((fold) => [
    ...crossings(fold, FOLD_PAST),
    ...crossings(fold, everywhere).filter(({ at }) => Math.abs(at - middle) <= FOLD_NEAR_MIDDLE),
  ]);
}

/**
 * How far along a line from its start it last crosses the perpendicular
 * bisector of its ends, onto its end's side: where the fold that carries one
 * end onto the other lies. Null for a line whose ends meet.
 */
export function foldLineCrossing(line: Line, along = line): number | null {
  const [first, last] = [line[0]!, line[line.length - 1]!];
  const chord = Math.hypot(last[0] - first[0], last[1] - first[1]);
  if (!(chord > 0)) return null;
  const middle: PicturePoint = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
  const past = ([x, y]: PicturePoint) =>
    ((x - middle[0]) * (last[0] - first[0]) + (y - middle[1]) * (last[1] - first[1])) / chord;
  let crossed = 0;
  for (const { a, b, start, run } of sidesOf(line, along)) {
    const [pa, pb] = [past(a), past(b)];
    if (pa <= 0 && pb > 0) crossed = start + (run * -pa) / (pb - pa);
  }
  return crossed;
}

function same(a: Line, b: Line): boolean {
  return a === b || a.every(([x, y], i) => x === b[i]![0] && y === b[i]![1]);
}

/** `b` moved on, away from `a`, by a distance. */
export function runOn(a: PicturePoint, b: PicturePoint, by: number): PicturePoint {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(length > 0)) return b;
  return [b[0] + ((b[0] - a[0]) / length) * by, b[1] + ((b[1] - a[1]) / length) * by];
}

function nearest<T extends { at: number }>(places: readonly T[], to: number): T | undefined {
  return places.reduce<T | undefined>(
    (best, place) => (!best || Math.abs(place.at - to) < Math.abs(best.at - to) ? place : best),
    undefined
  );
}

/** Runs in order, those within `gap` of each other one. */
export function union(runs: readonly Run[], gap = 1e-9): Run[] {
  const out: [number, number][] = [];
  for (const [start, end] of [...runs].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && start <= last[1] + gap) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

export function common(a: readonly Run[], b: readonly Run[]): Run[] {
  return a.flatMap(([a0, a1]) =>
    b.flatMap(([b0, b1]): Run[] => {
      const [start, end] = [Math.max(a0, b0), Math.min(a1, b1)];
      return end > start ? [[start, end]] : [];
    })
  );
}

function extent(runs: readonly Run[]): number {
  return runs.reduce((sum, [start, end]) => sum + end - start, 0);
}

export function shared(a: readonly Run[], b: readonly Run[]): number {
  return extent(common(a, b));
}
