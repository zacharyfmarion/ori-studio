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
import type { WhiteArrowBand } from '../../lib/stepDiagram/stepDiagramGeometry';
import type { PicturePoint } from './annotationModel';
import { aside, facesWithin, paperAlong, slantOfCut, type FoldLine } from './edgeCover';
import {
  common,
  cutAtFold,
  flapAhead,
  frontFirst,
  HEAD_NEAR,
  JOINED,
  laidUnder,
  lapAtCut,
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
  type EndDepths,
  type Laid,
  type MarkDepths,
  type Piece,
  type Run,
  type Side,
  type Stretch,
} from './markDepth';
import type { PictureFlap } from './pictureGeometry';

/** How far out from an arrow's middle its lanes are, to either side, as shares of its half width: the nearest first. */
const LANES = [0.1, 0.5, 0.9] as const;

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
 * line, `edge` half the pen the flaps' edges are drawn in there, which the
 * arrow stays clear of where it goes under one but for its `lap`, and `pen` the
 * arrow's.
 */
export function bandDepths(
  band: WhiteArrowBand,
  flaps: readonly PictureFlap[],
  {
    folds = [],
    drawn = band,
    edge = 0,
    lap = 0,
    pen = 0,
  }: {
    folds?: readonly FoldLine[];
    drawn?: WhiteArrowBand;
    edge?: number;
    lap?: number;
    pen?: number;
  } = {}
): MarkDepths {
  const laid = laidBand(band, flaps, folds);
  const { length, lanes } = laid;
  const cut = cutAtFold(laid, laid);
  const stretches = bandStretches(laid, cut);
  const ahead = stretchAhead(band, laid, flaps, stretches.to);
  if (ahead) stretches.to = [ahead, ...stretches.to.filter((own) => !goesOn(ahead, own))];
  const pieces = lanes.flatMap((lane, k) =>
    partedAt(lane, cut.canvas).map((piece) => ({ ...piece, run: inLane(piece.run, k, length) }))
  );
  const taking = { beside: sideBySide, lanes: lanes.length };
  const seen = lanes.map((_, k) => inLane([0, length], k, length));
  const steps = {
    from: stepsOf(frontFirst(stretches.from, pieces, taking), seen),
    to: stepsOf(frontFirst(stretches.to, pieces, taking), seen),
  };
  const sides = bandSides(drawn);
  const far = lengthOf(sides);
  const inDrawing = (at: number) => (at / length) * far;
  const runsThere = (runs: readonly Run[]) =>
    runs.map(([start, end]): Run => [inDrawing(start), inDrawing(end)]);
  /** How far to either side of the arrow's cut in two its paper ends there, the line round that and the arrow's own. */
  const clearOfCut = (at: number) => {
    const { across, half } = sides.find(({ start, run }) => start + run >= at)!;
    const line = Math.max(edge, cut.fold?.[2] ?? 0);
    return Math.max(...half) * slantOfCut(cut.fold, across) + line + pen;
  };
  const roomsOf = (taken: readonly BandStretch[]) => {
    const rooms = new Map<PictureFlap, Run[]>();
    for (const { flap, run } of taken.flatMap((stretch) => stretch.rooms))
      rooms.set(flap, [...(rooms.get(flap) ?? []), ...runsThere([run])]);
    return rooms;
  };
  const under = (depths: EndDepths) => {
    const taken = takenAt(steps, depths);
    const stretches = middleUnder(sides, roomsOf(taken));
    const last = stretches[stretches.length - 1];
    const tip =
      last?.[1] === far
        ? last[0]
        : ahead && taken.includes(ahead)
          ? far + pastTip(drawn, ahead.flaps)
          : undefined;
    return { taken, stretches, tip };
  };
  return {
    shape: 'arrow',
    most: { from: steps.from.length - 1, to: steps.to.length - 1 },
    hidden: (depths) => {
      const { stretches, tip } = under(depths);
      return {
        stretches: stretches.map(([start, end]) => [start / far, end / far]),
        head: tip !== undefined,
        ...(tip === undefined ? {} : { tip: tip / far }),
      };
    },
    covers: ({ hidden: leftOut = false, ...depths }) => {
      const { taken, tip } = under(depths);
      const at = inDrawing(cut.canvas);
      // Left out past a fold line, it has its whole head there, as a fold arrow has: no edge hides it.
      const headShows = leftOut && tip !== undefined && Math.abs(tip - at) <= JOINED;
      // As far out as a head is moved on, or its dots are kept from an edge (`whiteArrowInk`).
      const wide = Math.max(drawn.head, ...drawn.half) + Math.max(HEAD_NEAR, 2 * edge + pen);
      const paper = paperAlong(sides, wide, { cut: { at, fold: cut.fold }, edge });
      const near = Math.max(...drawn.half);
      const alongs = taken.map(({ along }) => along);
      return union(alongs, JOINED).map((stretch) => {
        const isIn = ([start, end]: Run) => start >= stretch[0] && end <= stretch[1];
        const beside = alongs.filter(isIn);
        const rooms = roomsOf(taken.filter(({ along }) => isIn(along)));
        const over = new Map<PictureFlap, PicturePoint[][]>();
        for (const flap of flaps) {
          // A bit of it over some other flap, too small to be a stretch, goes under with what it is beside.
          const slight = clearOf(beside, laid.under.get(flap) ?? [], near);
          const cover = union([...(rooms.get(flap) ?? []), ...runsThere(slight)])
            .filter(([start]) => !headShows || start !== at)
            .flatMap(paper)
            .flatMap((reached) => facesWithin(flap.faces, reached, edge));
          if (cover.length > 0) over.set(flap, cover);
        }
        const isCut = [...rooms.values()].flat().some((run) => run.includes(at));
        const others = [...stretches.from, ...stretches.to]
          .filter(({ flaps, along }) => !isIn(along) && flaps.some((flap) => over.has(flap)))
          .map(({ along }) => along);
        const [[own], rest] = [runsThere([stretch]), runsThere(others)];
        const [from, to] = partAbout(own!, rest, { length: far, clear: clearOfCut(at) });
        return {
          cover: [...over.values()].flat(),
          edge,
          lap: isCut ? lapAtCut(cut, lap) : lap,
          part: [from / far, to / far],
        };
      });
    },
  };
}

function laidBand(
  band: WhiteArrowBand,
  flaps: readonly PictureFlap[],
  folds: readonly FoldLine[]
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

/**
 * The part of an arrow `length` long that goes under with a stretch of it: all
 * of it, or as far as halfway to its `others` under the same flaps. One it meets
 * where the arrow is cut in two starts `clear` of there, past the paper's end.
 */
function partAbout(
  [start, end]: Run,
  others: readonly Run[],
  { length, clear }: { length: number; clear: number }
): Run {
  const before = others.flatMap(([, to]) =>
    to < start ? [(to + start) / 2] : to === start ? [start - clear] : []
  );
  const after = others.flatMap(([from]) =>
    from > end ? [(end + from) / 2] : from === end ? [end + clear] : []
  );
  return [Math.max(0, ...before), Math.min(length, ...after)];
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

/**
 * The stretch at an arrow's tip that stops just short of a flap's edge
 * (`flapAhead`), or of two's: of no length, but for what of its head is under
 * those already.
 */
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
  const begun = own.filter(
    ({ flaps, along }) =>
      along[1] > length - band.head && flaps.some((flap) => ahead.includes(flap))
  );
  return {
    flaps: [...new Set([...ahead, ...begun.flatMap(({ flaps }) => flaps)])],
    runs: begun.flatMap(({ runs }) => runs),
    along: [Math.min(length, ...begun.map(({ along }) => along[0])), length],
    rooms: [
      ...begun.flatMap(({ rooms }) => rooms),
      ...ahead.map((flap) => {
        const runs: Run[] = [...(under.get(flap) ?? []), [length, length]];
        return { flap, run: roomOf(runs, runs.length - 1, length) };
      }),
    ],
    head: true,
  };
}

/** Whether a stretch at an arrow's tip has another in it. */
function goesOn(ahead: BandStretch, { flaps, along }: BandStretch): boolean {
  return along[0] >= ahead.along[0] && flaps.every((flap) => ahead.flaps.includes(flap));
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
