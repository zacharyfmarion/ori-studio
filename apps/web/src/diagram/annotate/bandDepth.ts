/**
 * What a white or solid arrow's Depths hide, by the rule of `markDepth.ts`.
 *
 * Such an arrow is a band as wide as a flap can be. It goes under a flap along
 * the flap's edge, across its whole width. One drawn up the seam between two
 * flaps is under both, though its middle is under neither, and one beside a
 * flap may have no more than a barb under it. So the paper over it is read
 * along several lanes, which follow its taper and its head, and flaps side by
 * side over one stretch of it are one Depth.
 *
 * Pure: no DOM, no store. In the whole picture's units.
 */
import { convexHull } from '../../lib/geometry';
import type { WhiteArrowBand } from '../../lib/stepDiagram/stepDiagramGeometry';
import type { PicturePoint } from './annotationModel';
import { convexPieces, piecesWithin } from './faceOverlap';
import {
  common,
  cutAtFold,
  flapAhead,
  frontFirst,
  HEAD_NEAR,
  JOINED,
  laidUnder,
  LEAST,
  nearestFirst,
  partedAt,
  piecesOf,
  roomOf,
  runOn,
  runsUnder,
  shared,
  shareEnds,
  sidesOf,
  stepsOf,
  takenAt,
  union,
  type Cut,
  type End,
  type Laid,
  type MarkDepths,
  type Piece,
  type Run,
  type Segment,
  type Side,
  type Stretch,
} from './markDepth';
import { pictureCover } from './pictureFlaps';
import type { PictureCover, PictureFlap } from './pictureGeometry';

/** How far out from an arrow's middle its lanes are, to either side, as shares of its half width: the nearest first. */
const LANES = [0.1, 0.5, 0.9] as const;
/** The least angle at which an arrow is cut along the fold line it crosses, as its sine. */
const CUT_ALONG_FOLD = Math.sin(Math.PI / 6);
/** How far out a corner of a flap's edge is mitred, in half widths of the pen it is drawn in. */
const EDGE_MITER = 4;
/** Longer than any picture. */
const FAR = 10;

/** A line along an arrow, off to one side of its middle, and what of the paper is over it. */
interface Lane {
  out: (typeof LANES)[number];
  pieces: readonly Piece[];
  under: ReadonlyMap<PictureFlap, readonly Run[]>;
}

interface LaidBand extends Laid {
  across: readonly Lane[];
}

/** A stretch of an arrow under some flaps, its `runs` along every lane. */
interface BandStretch extends Stretch {
  /** Where it is along the arrow. */
  along: Run;
  /** How much of the arrow each of its flaps is taken over. */
  rooms: readonly { flap: PictureFlap; run: Run }[];
}

/**
 * An arrow's Depths: `band` as the canvas draws it, `folds` the step's fold
 * lines, `drawn` the arrow in the drawing they are asked for, along the same
 * line, and `edge` half the pen the flaps' edges are drawn in there, which the
 * arrow stays clear of where it goes under one.
 */
export function bandDepths(
  band: WhiteArrowBand,
  flaps: readonly PictureFlap[],
  {
    folds = [],
    drawn = band,
    edge = 0,
  }: { folds?: readonly Segment[]; drawn?: WhiteArrowBand; edge?: number } = {}
): MarkDepths {
  const laid = laidBand(band, flaps, folds);
  const { length, lanes } = laid;
  const cut = cutAtFold(laid, laid);
  const stretches = bandStretches(laid, cut);
  const ahead = stretchAhead(band, laid, flaps, stretches.to);
  if (ahead) stretches.to.unshift(ahead);
  const pieces = lanes.flatMap((lane, k) =>
    partedAt(lane, cut.canvas).map((piece) => ({ ...piece, run: inLane(piece.run, k, length) }))
  );
  const taking = { beside: sideBySide, lanes: lanes.length };
  const seen = lanes.map((_, k) => inLane([0, length], k, length));
  const steps = {
    from: stepsOf(frontFirst(stretches.from, pieces, taking), seen),
    to: stepsOf(frontFirst(stretches.to, pieces, taking), seen),
  };
  return {
    shape: 'arrow',
    most: { from: steps.from.length - 1, to: steps.to.length - 1 },
    hidden: ({ hidden: leftOut = false, ...depths }) => {
      const taken = takenAt(steps, depths);
      const sides = bandSides(drawn);
      const far = lengthOf(sides);
      const inDrawing = (at: number) => (at / length) * far;
      const runsThere = (runs: readonly Run[]) =>
        runs.map(([start, end]): Run => [inDrawing(start), inDrawing(end)]);
      const rooms = new Map<PictureFlap, Run[]>();
      for (const { flap, run } of taken.flatMap((stretch) => stretch.rooms))
        rooms.set(flap, [...(rooms.get(flap) ?? []), ...runsThere([run])]);
      const under = middleUnder(sides, rooms);
      const last = under[under.length - 1];
      const tip =
        last?.[1] === far
          ? last[0]
          : ahead && taken.includes(ahead)
            ? far + pastTip(drawn, ahead.flaps)
            : undefined;
      const cutAt = inDrawing(cut.canvas);
      // Left out past a fold line, it has its whole head there, as a fold arrow has: no edge hides it.
      const headShows = leftOut && tip !== undefined && Math.abs(tip - cutAt) <= JOINED;
      const paper = paperAlong(drawn, { at: cutAt, fold: cut.fold });
      const beside = taken.map(({ along }) => along);
      const near = Math.max(...drawn.half);
      return {
        stretches: under.map(([start, end]) => [start / far, end / far]),
        head: tip !== undefined,
        ...(tip === undefined ? {} : { tip: tip / far }),
        cover: flaps.flatMap((flap) => {
          // A bit of it over some other flap, too small to be a stretch, goes under with what it is beside.
          const slight = clearOf(beside, laid.under.get(flap) ?? [], near);
          const over = union([...(rooms.get(flap) ?? []), ...runsThere(slight)]);
          return over
            .filter(([start]) => !headShows || start !== cutAt)
            .flatMap(paper)
            .flatMap((reached) => coverWithin(flap, reached, edge));
        }),
      };
    },
  };
}

function laidBand(
  band: WhiteArrowBand,
  flaps: readonly PictureFlap[],
  folds: readonly Segment[]
): LaidBand {
  const middle = laidUnder(band.line, flaps, { folds });
  const sides = bandSides(band);
  const across = LANES.flatMap((out) =>
    [out, -out].map((share): Lane => {
      const pieces = piecesOf(laneOf(sides, share), flaps);
      return { out, pieces, under: runsUnder(pieces, middle.length) };
    })
  );
  const met = new Set(across.flatMap(({ under }) => [...under.keys()]));
  const counts = ([start, end]: Run) => end - start >= LEAST || end === middle.length;
  return {
    ...middle,
    lanes: across.map(({ pieces }) => pieces),
    under: new Map([...met].map((flap) => [flap, runsAcross(across, flap).filter(counts)])),
    across,
  };
}

/**
 * An arrow's runs under a flap: where any of its lanes is. Its tail is under
 * the flap if the middle of that is; one with only a corner of its end there
 * comes onto the flap over its edge.
 */
function runsAcross(across: readonly Lane[], flap: PictureFlap): Run[] {
  const runs = across.map(({ out, under }) => ({ out, own: under.get(flap) ?? [] }));
  const [first, ...rest] = union(
    runs.flatMap(({ own }) => own),
    JOINED
  );
  if (!first || first[0] > 0) return first ? [first, ...rest] : [];
  for (const nearest of LANES) {
    const starts = runs
      .filter(({ out }) => out === nearest)
      .flatMap(({ own }) => own.map(([start]) => start))
      .filter((start) => start < first[1]);
    if (starts.length > 0) return [[Math.min(...starts), first[1]], ...rest];
  }
  return [first, ...rest];
}

/** An arrow's stretches under each flap, as its tail's and its tip's. */
function bandStretches(laid: LaidBand, cut: Cut): Record<End, BandStretch[]> {
  const { length } = laid;
  const stretches: Record<End, BandStretch[]> = { from: [], to: [] };
  shareEnds(laid, cut, (own, under, along, side) => {
    const head = along[1] === length;
    if (!head && along[1] - along[0] < LEAST) return;
    stretches[own].push({
      flaps: under.map(({ flap }) => flap),
      runs: laid.across.flatMap((lane, k) =>
        under
          .flatMap(({ flap, run }) => common(lane.under.get(flap) ?? [], common([run], [along])))
          .map((run) => inLane(run, k, length))
      ),
      along,
      rooms: under.flatMap(({ flap, run }) => {
        const runs = laid.under.get(flap)!;
        const room = roomOf(runs, runs.indexOf(run), length);
        return common([room], [side]).map((each) => ({ flap, run: each }));
      }),
      head,
    });
  });
  return nearestFirst(stretches, ({ along }) => along);
}

/** What of some runs is further than `by` from all of `others`. */
function clearOf(runs: readonly Run[], others: readonly Run[], by: number): readonly Run[] {
  return others.reduce<readonly Run[]>((left, [start, end]) => {
    const before: Run = [-Infinity, start - by];
    return common(left, [before, [end + by, Infinity]]);
  }, runs);
}

/** A run along the `k`th lane of an arrow, with those along every other on one line. */
function inLane([start, end]: Run, k: number, length: number): Run {
  const from = k * (length + 1);
  return [from + start, from + end];
}

/** Whether the flaps two stretches are under lie side by side over the arrow. */
function sideBySide({ along: a }: BandStretch, { along: b }: BandStretch): boolean {
  return shared([a], [b]) > Math.min(a[1] - a[0], b[1] - b[0]) / 2;
}

/** The stretch, of no length, at an arrow's tip that stops just short of a flap's edge (`flapAhead`), or of two's. */
function stretchAhead(
  band: WhiteArrowBand,
  { length, under }: LaidBand,
  flaps: readonly PictureFlap[],
  own: readonly BandStretch[]
): BandStretch | null {
  const found = headLines(band).flatMap((line) => {
    const head = { pieces: piecesOf(sidesOf(line), flaps), length: band.head };
    return flapAhead(line, head, flaps, { head: 'to', headLong: band.head, own }) ?? [];
  });
  if (found.length === 0) return null;
  const ahead = [...new Set(found)];
  return {
    flaps: ahead,
    runs: [],
    along: [length, length],
    rooms: ahead.map((flap) => {
      const runs: Run[] = [...(under.get(flap) ?? []), [length, length]];
      return { flap, run: roomOf(runs, runs.length - 1, length) };
    }),
    head: true,
  };
}

/** How far straight on past its tip an arrow first meets one of some flaps, near by. */
function pastTip(band: WhiteArrowBand, flaps: readonly PictureFlap[]): number {
  const past = headLines(band).map(([back, tip]) => {
    const on = piecesOf(sidesOf([tip!, runOn(back!, tip!, 2 * HEAD_NEAR)]), flaps);
    return on.find(({ over }) => over.size > 0)?.run[0] ?? HEAD_NEAR;
  });
  return Math.min(...past);
}

/** An arrow's head as two lines from its back to its tip, a hair to either side of its middle. */
function headLines(band: WhiteArrowBand): PicturePoint[][] {
  const { a, b, across } = bandSides(band).at(-1)!;
  const hair = (LANES[0] * band.head) / 2;
  return [hair, -hair].map((by) => [aside(a, across, by), aside(b, across, by)]);
}

/** Where the middle of an arrow is under some flaps, each over the runs of it it is taken over. */
function middleUnder(
  sides: readonly BandSide[],
  taken: ReadonlyMap<PictureFlap, readonly Run[]>
): Run[] {
  const [out] = LANES;
  const runs = [out, -out].flatMap((share) => {
    const pieces = piecesOf(laneOf(sides, share), [...taken.keys()]);
    return [...runsUnder(pieces, lengthOf(sides))].flatMap(([flap, own]) =>
      common(own, taken.get(flap)!)
    );
  });
  return union(runs, JOINED);
}

/** A side of the line along an arrow's middle. */
interface BandSide extends Side {
  /** Square across the arrow there, of length 1. */
  across: PicturePoint;
  /** How far the arrow reaches to each side of it, where it starts and where it ends. */
  half: readonly [number, number];
}

function bandSides({ line, half }: WhiteArrowBand): BandSide[] {
  return sidesOf(line).flatMap((side, i): BandSide[] => {
    const { a, b, run } = side;
    if (!(run > 0)) return [];
    const across: PicturePoint = [(a[1] - b[1]) / run, (b[0] - a[0]) / run];
    return [{ ...side, across, half: [half[i]!, half[i + 1]!] }];
  });
}

function lengthOf(sides: readonly Side[]): number {
  const { start, run } = sides[sides.length - 1]!;
  return start + run;
}

/** The line along an arrow `share` of its half width off to one side of its middle or, below 0, the other. */
function laneOf(sides: readonly BandSide[], share: number): Side[] {
  return sides.map(({ a, b, start, run, across, half }) => ({
    a: aside(a, across, half[0] * share),
    b: aside(b, across, half[1] * share),
    start,
    run,
  }));
}

/**
 * The paper under a run of an arrow, in convex parts, with room round it for
 * its pen and past its ends for a head moved on to go under an edge. Where the
 * run starts or ends at the fold line the arrow is cut in two at, it is trimmed
 * along that line; anywhere else, square across the arrow.
 */
function paperAlong(
  band: WhiteArrowBand,
  cut: { at: number; fold: Segment | null }
): (run: Run) => (readonly PicturePoint[])[] {
  const sides = bandSides(band);
  const far = lengthOf(sides);
  const wide = Math.max(band.head, ...band.half) + HEAD_NEAR;
  const between = (one: number, other: number): PicturePoint[] => {
    const [from, to] = [Math.min(one, other), Math.max(one, other)];
    const corners = sides.flatMap(({ a, start, run, across }, i) => {
      const begins = i === 0 ? from : Math.max(from, start);
      const ends = i === sides.length - 1 ? to : Math.min(to, start + run);
      if (ends < begins) return [];
      return [begins, ends].flatMap((at) => {
        const middle = aside(a, [across[1], -across[0]], at - start);
        return [aside(middle, across, wide), aside(middle, across, -wide)];
      });
    });
    return convexHull(corners.map(([x, y]) => ({ x, y }))).map(({ x, y }) => [x, y]);
  };
  const cutIn = sides.find(({ start, run }) => start + run >= cut.at) ?? sides[sides.length - 1]!;
  const beside = cut.fold && besideFold(cut.fold, cutIn);
  /** How far along the arrow a fold line it is cut along can take to cross it. */
  const slant = (wide * Math.sqrt(1 - CUT_ALONG_FOLD ** 2)) / CUT_ALONG_FOLD;
  return ([start, end]) => {
    const [from, to] = [start > 0 ? start : -wide, end < far ? end : far + wide];
    const way = start === cut.at ? 1 : end === cut.at ? -1 : 0;
    if (!beside || way === 0) return [between(from, to)];
    // Trimmed only near by: an arrow that bends back over the fold line is still under the paper.
    const last = way === 1 ? to : from;
    const long = way * (last - cut.at);
    const at = (past: number) => cut.at + way * past;
    const near = between(at(-slant), at(Math.min(long, slant + wide)));
    const rest = long > slant ? [between(at(slant), last)] : [];
    return [...piecesWithin([near], beside(way)), ...rest];
  };
}

/**
 * The paper to either side of the fold line an arrow is cut at along `side`:
 * past it the way the arrow runs (1), and before it (-1). Null for one too
 * nearly in line with the arrow to cut it.
 */
function besideFold(
  [a, b]: Segment,
  { across }: BandSide
): ((way: 1 | -1) => PicturePoint[]) | null {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along: PicturePoint = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const steep = along[0] * across[0] + along[1] * across[1];
  if (!(Math.abs(steep) >= CUT_ALONG_FOLD)) return null;
  const past: PicturePoint = [along[1] * Math.sign(steep), -along[0] * Math.sign(steep)];
  const [c, d] = [aside(a, along, -FAR), aside(a, along, FAR)];
  return (way) => [c, d, aside(d, past, way * FAR), aside(c, past, way * FAR)];
}

/** A flap's faces as far as they lie on some paper, `reached`, in convex parts with room round them for the pen of its edge. */
function coverWithin(
  { faces }: PictureFlap,
  reached: readonly PicturePoint[],
  edge: number
): PictureCover[] {
  const [minX, minY, maxX, maxY] = pictureCover(reached, 0).box;
  return faces
    .filter(({ box: [x0, y0, x1, y1] }) => x0 < maxX && x1 > minX && y0 < maxY && y1 > minY)
    .flatMap(({ ring, order }) =>
      piecesWithin(convexPieces(ring), reached).map((piece) =>
        pictureCover(grown(piece, edge), order)
      )
    );
}

/** The point `by` off from another, the way `way` runs. */
function aside([x, y]: PicturePoint, way: PicturePoint, by: number): PicturePoint {
  return [x + way[0] * by, y + way[1] * by];
}

/** A convex ring with each side moved out by a distance, its corners mitred as a pen's are, a sharp one cut across. */
function grown(ring: readonly PicturePoint[], by: number): PicturePoint[] {
  const corners = ring.filter(([x, y], i) => {
    const [px, py] = ring[(i || ring.length) - 1]!;
    return Math.hypot(x - px, y - py) > 1e-9;
  });
  if (!(by > 0) || corners.length < 3) return [...ring];
  const next = (i: number) => corners[(i + 1) % corners.length]!;
  const turn = Math.sign(
    corners.reduce((sum, [x, y], i) => sum + x * next(i)[1] - next(i)[0] * y, 0)
  );
  const out = corners.map(([x, y], i): PicturePoint => {
    const [nx, ny] = next(i);
    const long = Math.hypot(nx - x, ny - y);
    return [(turn * (ny - y)) / long, (turn * (x - nx)) / long];
  });
  return corners.flatMap((corner, i) => {
    const [before, after] = [out[(i || corners.length) - 1]!, out[i]!];
    const both: PicturePoint = [before[0] + after[0], before[1] + after[1]];
    // The mitre stands `by` over the cosine of half the turn out, which is half as long as `both`.
    const cosine = Math.hypot(...both) / 2;
    return cosine * EDGE_MITER >= 1
      ? [aside(corner, both, by / (2 * cosine * cosine))]
      : [aside(corner, before, by), aside(corner, after, by)];
  });
}
