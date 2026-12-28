/**
 * A stroke that goes under the paper, as it is drawn there, in the projector's
 * units.
 *
 * What of it is in front is cut along the paper's edge where it goes under, at
 * the outside of the line that edge is drawn in (`paperOver`), so that it shows
 * to be under it: closed outlines, to be filled. Under the paper it is a row of
 * dots, squares as wide as the pen, from the first place one is clear of that
 * line, and none where one would show past it.
 *
 * Pure.
 */
import type { DiagramStrokeInk } from './diagramInk';
import { apart, dotOutline, isCorner, spaced, type OutlineDot } from './outlineDots';
import { paperOver, type PaperOver } from './paperOver';
import {
  HIDDEN_STROKE_DASH,
  type DiagramProjector,
  type HiddenStretches,
  type SheetPoint,
  type SvgPoint,
} from './stepDiagramGeometry';
import type { GoingUnder } from './stepDiagramModel';

/** A line measured along itself, going straight on past both its ends. */
export interface Middle {
  length: number;
  /** How far along it each of its corners is, where it is not a curve. */
  corners: readonly number[];
  /** The point a distance along it, or `aside` that far off to one side of it. */
  at(distance: number, aside?: number): SvgPoint;
  /** The way it runs there, of length 1. */
  way(distance: number): SvgPoint;
  /** The line `aside` of it from one distance along it to another, mitred at its corners. */
  beside(from: number, to: number, aside: number): SvgPoint[];
}

/** Where a stroke goes under some paper, or comes out from under it. */
export interface Cut {
  /** How far along its middle that is: the last place in front. */
  at: number;
  /** Whether the paper's edge is there, to cut it along; else it is cut square across where the mark is said to go under. */
  atEdge: boolean;
  paper: PaperOver;
}

/** The paper over some of a mark. */
export interface PaperThere {
  paper: PaperOver;
  /** The same in sheet units, for what of a head is in front to be clipped by. */
  said: GoingUnder;
  /** How far past the paper's own edge the mark's ink is hidden. */
  reach: number;
}

/** A stretch of a stroke under some paper: from its own start with no cut `into` it, and to its own end with none `out`. */
export interface UnderRun {
  into: Cut | null;
  out: Cut | null;
  over: PaperThere;
}

/** The pens a stroke is drawn in. */
export interface StrokePens {
  /** How wide it is. */
  pen: number;
  /** How wide its dots are, where that is not the same. */
  dotPen?: number;
  /** Whether its own ends are round. */
  round?: boolean;
  /** Its dashes and gaps, in turn. */
  dash?: readonly number[];
}

/** A piece of a stroke: in front, outlines to fill, or under the paper, dots. */
export type StrokePart =
  { hidden: false; outlines: SvgPoint[][] } | { hidden: true; dots: OutlineDot[] };

/** How far off a stroke's middle the lines along it across its pen are, to either side, in pens: evenly round its round end. */
const LANES = Array.from({ length: 6 }, (_, i) => Math.sin(((i + 1) * Math.PI) / 12) / 2);
/** How finely the paper's edge is looked for along a stroke, in pens. */
const STEP = 1 / 8;
/** How far to either side of where a stroke goes under the paper's edge is looked for, in pens. */
const REACH = 12;
/** How far from an end of a stretch a dot clear of the paper's edge is looked for, in pens. */
const DOT_REACH = 30;
/** The least of a stretch that runs on beside an edge, in pens, that has its dots on the line of that rather than none. */
const RUNS_ON = 24;
/** How far apart a stroke's dots are, in pens. */
const DOT_EVERY = HIDDEN_STROKE_DASH[0] + HIDDEN_STROKE_DASH[1];
/** How much further in from the paper's edge than a dot need be a row of them starts, in pens: so the gap there is much as theirs. */
const DOT_OFF_EDGE = 1;
/** The least of a stretch, in pens, that takes more than one dot. */
const DOTS_APART = 2;
/** The least of a stroke that shows between two stretches under the paper, in pens. */
const LEAST_SHOWN = 0.5;
/** How finely a ring is drawn in lines, in ink, as a white arrow's sides are. */
const FLATNESS_INK = 0.01;
/** How far past a corner of a line is on the run after it, in pens. */
const PAST_CORNER = 1e-6;
/** How near a corner is as good as at it, in pens. */
const AT_CORNER = 1e-3;
/** How far from a corner the point it is mitred to can be, in pens: SVG's own limit. */
const MITER_REACH = 2;
/** How sharp a corner that is, as one more than the cosine of its turn. */
const MITER = 0.125;

/** What of a mark is under the paper, and the paper over each stretch of that. */
export interface MarkUnder {
  hidden: HiddenStretches;
  goesUnder: readonly GoingUnder[];
}

/** One of those stretches in a drawing, from one share of the mark to another. */
export interface StretchUnder extends PaperThere {
  start: number;
  end: number;
}

/** A line of a mark at its Depth, drawn in one of a drawing's pens, as closed outlines to fill. */
export function lineUnder(
  points: readonly SvgPoint[],
  under: MarkUnder,
  project: DiagramProjector,
  { width, cap, dash }: DiagramStrokeInk
): SvgPoint[][] {
  const middle = middleOf(points);
  const pens: StrokePens = {
    pen: width * project.ink,
    round: cap === 'round',
    dash: dash?.map((run) => run * project.ink * project.dashScale),
  };
  const runs = runsUnderPaper(
    middle,
    middle.length,
    stretchesUnder(under, project, pens.pen),
    pens
  );
  return strokeParts(middle, runs, pens).flatMap((part) => partOutlines(part, pens));
}

/** A mark's stretches under the paper as `project` draws them, their dots `pen` wide. */
export function stretchesUnder(
  { hidden, goesUnder }: MarkUnder,
  project: DiagramProjector,
  pen: number
): StretchUnder[] {
  return hidden.map(([start, end], i) => ({
    start,
    end,
    ...paperThere(goesUnder[i] ?? { cover: [], edge: 0 }, project, pen),
  }));
}

function paperThere(said: GoingUnder, project: DiagramProjector, pen: number): PaperThere {
  const { edge, lap = 0 } = said;
  return { paper: paperOver(said, project, pen), said, reach: (edge - lap) * project.scale };
}

/**
 * A ring at its Depth, `radius` round a point of the sheet in the projector's
 * units, in a pen `pen` wide, as closed outlines to fill. Its stretches run as
 * `ringPieces` has them.
 */
export function ringUnder(
  [x, y]: SheetPoint,
  radius: number,
  { hidden, goesUnder }: MarkUnder,
  project: DiagramProjector,
  pen: number
): SvgPoint[][] {
  const pens = { pen };
  const steps = Math.ceil(
    Math.PI / Math.acos(Math.max(0, 1 - (FLATNESS_INK * project.ink) / radius))
  );
  // Three times round, so that what goes on past where the ring starts is one run.
  const middle = middleOf(
    Array.from({ length: 3 * steps + 1 }, (_, i) => {
      const angle = (2 * Math.PI * i) / steps;
      const out = radius / project.scale;
      return project([x + out * Math.cos(angle), y - out * Math.sin(angle)]);
    })
  );
  const round = middle.length / 3;
  const whole = { from: 0, to: middle.length };
  const stretches = stretchesUnder({ hidden, goesUnder }, project, pen);
  const [first, last] = [stretches[0], stretches[stretches.length - 1]];
  if (!first || !last) return [];
  if (first.start === 0 && first.end === 1) {
    const dots = Math.max(1, Math.round(round / (DOT_EVERY * pen)));
    return Array.from({ length: dots }, (_, k) => dotAt(middle, (round * (dots + k)) / dots))
      .filter((dot) => first.paper.holds(dot, 0))
      .map((dot) => dotOutline(dot, pen));
  }
  // One across where the ring starts is two in turn.
  if (first !== last && first.start === 0 && last.end === 1) {
    const said = { ...last.said, cover: [...last.said.cover, ...first.said.cover] };
    stretches.shift();
    stretches[stretches.length - 1] = {
      ...last,
      ...paperThere(said, project, pen),
      end: 1 + first.end,
    };
  }
  const runs = stretches.map(({ start, end, ...over }) => ({
    into: cutFrom(middle, (1 + start) * round, 1, over.paper, pens),
    out: cutFrom(middle, (1 + end) * round, -1, over.paper, pens),
    over,
  }));
  return runs.flatMap((run, i) => {
    const next = runs[i + 1]?.into ?? { ...runs[0]!.into, at: runs[0]!.into.at + round };
    return [
      ...dotsUnder(middle, run, pen, whole).map((dot) => dotOutline(dot, pen)),
      ...outlinesInFront(middle, run.out, next, pens, whole),
    ];
  });
}

/** A piece of a stroke as closed outlines to fill. */
export function partOutlines(part: StrokePart, { pen, dotPen = pen }: StrokePens): SvgPoint[][] {
  return part.hidden ? part.dots.map((dot) => dotOutline(dot, dotPen)) : part.outlines;
}

/** A line through `points`, measured. */
export function middleOf(points: readonly SvgPoint[]): Middle {
  const corners: SvgPoint[] = [];
  const reached: number[] = [];
  const ways: SvgPoint[] = [];
  for (const point of points) {
    const last = corners[corners.length - 1];
    const run = last ? Math.hypot(point.x - last.x, point.y - last.y) : 0;
    if (last && !(run > 1e-9)) continue;
    if (last) ways.push({ x: (point.x - last.x) / run, y: (point.y - last.y) / run });
    reached.push((reached[reached.length - 1] ?? 0) + run);
    corners.push(point);
  }
  if (ways.length === 0) ways.push({ x: 1, y: 0 });
  /** The run of the line a distance along it falls in. */
  const runAt = (distance: number) => {
    let [low, high] = [0, ways.length - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (reached[middle + 1]! < distance) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const at = (distance: number, aside = 0): SvgPoint => {
    const i = runAt(distance);
    const [corner, way, on] = [corners[i]!, ways[i]!, distance - reached[i]!];
    return {
      x: corner.x + way.x * on - way.y * aside,
      y: corner.y + way.y * on + way.x * aside,
    };
  };
  return {
    length: reached[reached.length - 1] ?? 0,
    corners: ways.flatMap((way, i) => (i > 0 && isCorner(ways[i - 1]!, way) ? [reached[i]!] : [])),
    at,
    way: (distance) => ways[runAt(distance)]!,
    beside: (from, to, aside) => {
      const between = corners.flatMap((corner, i) => {
        const [before, after] = [ways[i - 1], ways[i]];
        if (!before || !after || !(reached[i]! > from && reached[i]! < to)) return [];
        const out = aside / Math.max(1 + before.x * after.x + before.y * after.y, MITER);
        return [
          { x: corner.x - (before.y + after.y) * out, y: corner.y + (before.x + after.x) * out },
        ];
      });
      return [at(from, aside), ...between, at(to, aside)];
    },
  };
}

/**
 * Some stretches of a mark under the paper on one of its strokes, shares of
 * `length` along `middle`: where it goes under the paper's edge at each of their
 * ends, looked for no further than `reach` from there. One that turns corners, as
 * a pleat arrow does, may cross one edge several times.
 */
export function runsUnderPaper(
  middle: Middle,
  length: number,
  stretches: readonly StretchUnder[],
  pens: StrokePens,
  reach?: number
): UnderRun[] {
  const runs = stretches.map(({ start, end, ...over }) => ({
    into: start > 0 ? cutFrom(middle, start * length, 1, over.paper, pens, reach) : null,
    out: end < 1 ? cutFrom(middle, end * length, -1, over.paper, pens, reach) : null,
    over,
  }));
  if (middle.corners.length === 0) return runs;
  const ends = ({ out }: UnderRun) => out?.at ?? Infinity;
  return runs
    .flatMap((run) => partedAtCorners(middle, run, pens))
    .sort((a, b) => ends(a) - ends(b));
}

/** A run under some paper, parted at every edge of that its line crosses about its corners. */
function partedAtCorners(middle: Middle, run: UnderRun, pens: StrokePens): UnderRun[] {
  const { over } = run;
  if (!over.paper.hasEdge) return [run];
  const { corners, length } = middle;
  const step = STEP * pens.pen;
  const [start, end] = [run.into?.at ?? -Infinity, run.out?.at ?? Infinity];
  const isUnder = (at: number) => over.paper.touches(middle.at(at));
  // Out from its corners either way, as far as it is under the paper only where the mark is.
  let first = Math.min(corners[0]!, end);
  while (first > 0 && isUnder(first) !== start < first) first -= step;
  let last = Math.max(corners[corners.length - 1]!, start);
  while (last < length && isUnder(last) !== end > last) last += step;
  const parted: UnderRun[] = [];
  let into = run.into;
  let under = start < first;
  const cross = (at: number) => {
    const cut = cutFrom(middle, at, under ? -1 : 1, over.paper, pens, 2 * step);
    if (under) parted.push({ into, out: cut, over });
    else into = cut;
    under = !under;
  };
  for (let at = first; at <= last; at += step) if (isUnder(at) !== under) cross(at);
  if (under !== end > last) cross(last);
  return under ? [...parted, { into, out: run.out, over }] : parted;
}

/**
 * A stroke's cut where it goes under some paper `way` along `middle`: at the
 * place nearest `from`, or, with none within `reach`, there.
 */
function cutFrom(
  middle: Middle,
  from: number,
  way: 1 | -1,
  paper: PaperOver,
  { pen }: StrokePens,
  reach = REACH * pen
): Cut {
  const step = way * STEP * pen;
  const isUnder = (at: number) => paper.touches(middle.at(at));
  for (let k = 0; paper.hasEdge && k * STEP * pen <= reach; k += 1) {
    for (const first of k === 0 ? [0] : [-k, k]) {
      const [clear, met] = [from + first * step, from + (first + 1) * step];
      if (!isUnder(clear) && isUnder(met))
        return { at: lastClear(clear, met, isUnder), atEdge: true, paper };
    }
  }
  return { at: from, atEdge: false, paper };
}

/** The last place from a clear one on toward one that is under the paper that is clear. */
function lastClear(clear: number, met: number, isUnder: (at: number) => boolean): number {
  for (let i = 0; i < 16; i += 1) {
    const half = (clear + met) / 2;
    if (isUnder(half)) met = half;
    else clear = half;
  }
  return clear;
}

/**
 * A stroke from one distance along `middle` to another, in its pieces: those
 * between the stretches `under` the paper in front, and those stretches in
 * dots, up to `dotsTo` where its last goes on to its end.
 */
export function strokeParts(
  middle: Middle,
  under: readonly UnderRun[],
  pens: StrokePens,
  { from = 0, to = middle.length, dotsTo }: { from?: number; to?: number; dotsTo?: number } = {}
): StrokePart[] {
  const dotPen = pens.dotPen ?? pens.pen;
  const front = (start: Cut | null, end: Cut | null): StrokePart => ({
    hidden: false,
    outlines: outlinesInFront(middle, start, end, pens, { from, to }),
  });
  const parts: StrokePart[] = [];
  let out: Cut | null = null;
  let done = false;
  for (const run of under) {
    if (run.into) parts.push(front(out, run.into));
    parts.push({
      hidden: true,
      dots: dotsUnder(middle, run, dotPen, {
        from: from + dotPen / 2,
        to: dotsTo ?? to - dotPen / 2,
      }),
    });
    out = run.out;
    done = run.out === null;
  }
  if (!done) parts.push(front(out, null));
  return parts;
}

/**
 * A stretch's dots, as near {@link DOT_EVERY} pens apart as comes out even: its
 * first and last standing off the paper's edges there, or at `from` and `to`
 * where it goes on to those, and one on each corner between. None where one
 * would show past the paper.
 */
function dotsUnder(
  middle: Middle,
  { into, out, over: { paper } }: UnderRun,
  pen: number,
  { from, to }: { from: number; to: number }
): OutlineDot[] {
  const [start, end] = [Math.max(into?.at ?? from, from), Math.min(out?.at ?? to, to)];
  /** The first place from one distance along the line on toward another that some dot is held; null for none. */
  const firstHeld = (from: number, to: number, held: (dot: OutlineDot) => boolean) => {
    const long = Math.min(Math.abs(to - from), DOT_REACH * pen);
    for (let by = 0; by <= long; by += STEP * pen) {
      const at = from + Math.sign(to - from) * by;
      if (held(dotAt(middle, at))) return at;
    }
    return null;
  };
  const row = (held: (dot: OutlineDot) => boolean) => {
    const [first, last] = [firstHeld(start, end, held), firstHeld(end, start, held)];
    // Each edge's is found to within a step.
    return first === null || last === null || first - last > STEP * pen ? null : { first, last };
  };
  const near = row((dot) => paper.holds(dot, 0));
  const clear = near && row((dot) => paper.holds(dot));
  // One that runs on beside an edge has its dots as much on the line of that as it is.
  const isWhole = !into && !out;
  const runsOn = !near && (isWhole || end - start >= RUNS_ON * pen);
  const shown = clear ?? near ?? (runsOn ? row(paper.hides) : null);
  if (!shown) return [];
  const off = clear ? DOT_OFF_EDGE * pen : 0;
  const [begins, ends] = [
    into ? shown.first + off : shown.first,
    out ? shown.last - off : shown.last,
  ];
  const corners = middle.corners.filter((at) => at > shown.first && at < shown.last);
  // With no room for more, one: at the stroke's own end, on a corner, or half way between two edges.
  if (ends - begins < DOTS_APART * pen) {
    const between = corners[0] ?? (begins + ends) / 2;
    return [dotAt(middle, !out ? shown.last : !into ? shown.first : between)];
  }
  const stops = [begins, ...corners.filter((at) => at > begins && at < ends), ends];
  const places = stops.slice(1).flatMap((stop, i) => evenly(stops[i]!, stop, DOT_EVERY * pen));
  const dots = [...corners, ...places, ends]
    .map((at) => dotAt(middle, at))
    .filter((dot) => (near ? paper.holds(dot, 0) : paper.hides(dot)));
  return corners.length === 0
    ? dots
    : spaced(
        dots.map((dot) => [dot]),
        pen
      );
}

/** Places from one along a line as far as another, but for that, as near `every` apart as comes out even. */
function evenly(from: number, to: number, every: number): number[] {
  const gaps = Math.max(1, Math.round((to - from) / every));
  return Array.from({ length: gaps }, (_, k) => from + ((to - from) * k) / gaps);
}

function dotAt(middle: Middle, at: number): OutlineDot {
  return { at: middle.at(at), along: middle.way(at) };
}

/**
 * What of a stroke is in front between two cuts, or from its own end `from` or
 * to its own end `to` with none: one outline, or one for each of its dashes, a
 * whole one at either end.
 */
function outlinesInFront(
  middle: Middle,
  start: Cut | null,
  end: Cut | null,
  { pen, round = false, dash }: StrokePens,
  { from, to }: { from: number; to: number }
): SvgPoint[][] {
  const [first, last] = [Math.max(from, start?.at ?? from), Math.min(to, end?.at ?? to)];
  // One said to come out from under the paper that never clears the line of its edge does not show.
  const hides = (cut: Cut | null) =>
    cut !== null &&
    !cut.atEdge &&
    cut.paper.hasEdge &&
    cut.paper.touches(middle.at((first + last) / 2));
  if (last - first < LEAST_SHOWN * pen || hides(start) || hides(end)) return [];
  const lanes = lanesInFront(middle, start, end, [first, last], pen);
  const cap = (lane: Lane) => (round ? Math.sqrt((pen / 2) ** 2 - lane.aside ** 2) : 0);
  const own = lanes.map((lane) => ({
    ...lane,
    start: start ? Math.max(from - cap(lane), lane.start) : from - cap(lane),
    end: end ? Math.min(to + cap(lane), lane.end) : to + cap(lane),
  }));
  if (!dash?.length) {
    const cuts = [start, end].flatMap((cut) => (cut?.atEdge ? [cut.paper] : []));
    const outline = outlineOf(middle, own);
    return [cuts.reduce((clear, paper) => cornersCut(clear, middle, paper, pen), outline)];
  }
  return dashesOf(last - first, dash).map(([a, b], i, all) =>
    outlineOf(
      middle,
      own.map((lane) => ({
        ...lane,
        start: i === 0 ? lane.start : first + a - cap(lane),
        end: i === all.length - 1 ? lane.end : first + b + cap(lane),
      }))
    )
  );
}

/** A line along a stroke, `aside` of its middle, and from where to where along that it is in front. */
interface Lane {
  aside: number;
  start: number;
  end: number;
}

/**
 * The lines across a stroke's pen that are in front, in order, between two cuts
 * whose middle is from `first` to `last`: each as far as the paper's edge, which
 * is looked for on from where the one before it meets that.
 */
function lanesInFront(
  middle: Middle,
  start: Cut | null,
  end: Cut | null,
  [first, last]: readonly [number, number],
  pen: number
): Lane[] {
  const out = (side: 1 | -1): Lane[] => {
    const lanes: Lane[] = [];
    let near = { start: first, end: last };
    for (const share of LANES) {
      const aside = side * share * pen;
      const begins = start?.atEdge
        ? clearAlong(middle, aside, near.start, near.end, start.paper, pen)
        : near.start;
      const ends = end?.atEdge
        ? clearAlong(middle, aside, near.end, near.start, end.paper, pen)
        : near.end;
      if (begins === null || ends === null || begins > ends) break;
      near = { start: begins, end: ends };
      lanes.push({ aside, ...near });
    }
    return lanes;
  };
  return [...out(-1).reverse(), { aside: 0, start: first, end: last }, ...out(1)];
}

/**
 * Where a line `aside` of a stroke's middle meets some paper's edge by the end
 * `at` of what of it is in front, the last place that is clear: on toward its
 * `other` end from under the paper, or else back, as far as the corner before
 * that. One that comes to a corner round the outside has the point of that too,
 * for `cornersCut`. Null for one that is under the paper as far as its other end.
 */
function clearAlong(
  middle: Middle,
  aside: number,
  at: number,
  other: number,
  paper: PaperOver,
  pen: number
): number | null {
  const toward = other > at ? 1 : -1;
  const step = toward * STEP * pen;
  const past = toward * PAST_CORNER * pen;
  const isUnder = (place: number) => paper.touches(middle.at(place, aside));
  const byCorner = (corner: number) => {
    const [before, after] = [middle.way(corner), middle.way(corner + PAST_CORNER * pen)];
    const isOutside = aside * (before.x * after.y - before.y * after.x) < 0;
    return isOutside ? corner - past : corner + past;
  };
  if (isUnder(at)) {
    for (let place = at; (other - place) * toward > 0; place += step) {
      if (isUnder(place + step)) continue;
      const clear = lastClear(place + step, place, isUnder);
      const corner = middle.corners.find((each) => Math.abs(each - clear) < AT_CORNER * pen);
      return corner === undefined ? clear : byCorner(corner);
    }
    return null;
  }
  const behind = middle.corners.filter((corner) => (at - corner) * toward > 0);
  const corner = toward * Math.max(-Infinity, ...behind.map((each) => each * toward));
  for (let k = 1; k * STEP <= REACH; k += 1) {
    const place = at - k * step;
    if ((place - corner) * toward <= 0) return byCorner(corner);
    if (isUnder(place)) return lastClear(place + step, place, isUnder);
  }
  return at;
}

/** Dashes along a length, the pattern stretched so that a whole one of its first is at both ends. */
function dashesOf(length: number, pattern: readonly number[]): [number, number][] {
  // One of an odd number of runs is taken twice over, as SVG's is.
  const dash = pattern.length % 2 === 1 ? [...pattern, ...pattern] : pattern;
  const period = dash.reduce((sum, run) => sum + run, 0);
  const on = dash[0]!;
  const times = Math.max(0, Math.round((length - on) / period));
  const scale = length / (times * period + on);
  return Array.from({ length: times + 1 }, (_, time) => time * period).flatMap((begins, time) => {
    let at = begins;
    const runs: [number, number][] = [];
    for (let i = 0; i < (time === times ? 1 : dash.length); i += 2) {
      runs.push([at * scale, (at + dash[i]!) * scale]);
      at += dash[i]! + dash[i + 1]!;
    }
    return runs;
  });
}

/** The outline of what of a stroke its `lanes` cover. */
function outlineOf(middle: Middle, lanes: readonly Lane[]): SvgPoint[] {
  const [left, right] = [lanes[0]!, lanes[lanes.length - 1]!];
  const across = (end: 'start' | 'end') =>
    unlessStraight(lanes.map((lane) => middle.at(lane[end], lane.aside))).slice(1, -1);
  return [
    ...middle.beside(left.start, left.end, left.aside),
    ...across('end'),
    ...middle.beside(right.start, right.end, right.aside).reverse(),
    ...across('start').reverse(),
  ];
}

/** An outline with what the points of its line's corners reach over some paper cut off along the edge of that. */
function cornersCut(
  outline: SvgPoint[],
  { corners, at }: Middle,
  { touches }: PaperOver,
  pen: number
): SvgPoint[] {
  if (corners.length === 0) return outline;
  const turns = corners.map((corner) => at(corner));
  const isOver = outline.map(
    (point) => touches(point) && turns.some((turn) => apart(turn, point) <= MITER_REACH * pen)
  );
  return outline.flatMap((point, i) => {
    if (!isOver[i]) return [point];
    const beside = [(i || outline.length) - 1, (i + 1) % outline.length];
    return beside.flatMap((j) => {
      if (isOver[j]) return [];
      const from = outline[j]!;
      const on = (share: number) => ({
        x: from.x + (point.x - from.x) * share,
        y: from.y + (point.y - from.y) * share,
      });
      return [on(lastClear(0, 1, (share) => touches(on(share))))];
    });
  });
}

/** Some points, or only the ends of them where they are all in line. */
function unlessStraight(points: readonly SvgPoint[]): readonly SvgPoint[] {
  const [a, b] = [points[0]!, points[points.length - 1]!];
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  const off = ({ x, y }: SvgPoint) => Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x));
  return points.every((point) => off(point) <= 1e-3 * long * long) ? [a, b] : points;
}
