import { describe, expect, it } from 'vitest';
import type { DiagramStrokeInk } from './diagramInk';
import { apart } from './outlineDots';
import { createOverlayProjector, type SvgPoint } from './stepDiagramGeometry';
import type { PaperCover } from './stepDiagramModel';
import { lineUnder, middleOf, ringUnder, runsUnderPaper, stretchesUnder } from './strokeUnder';

/** 100 px to the sheet, y down, one px to the ink, so that sheet and drawing are easy to compare. */
const PROJECT = createOverlayProjector({ origin: [0, 0], ex: [100, 0], ey: [0, 100] }, 1);
const PEN = 4;
const BUTT: DiagramStrokeInk = { width: PEN, cap: 'butt' };
/** How nearly the paper's edge is found, in px. */
const NEAR = 1e-3;

const at = (x: number, y: number): SvgPoint => ({ x, y });
/** Paper from one upright to another, in px, top to bottom of the page and past it. */
const between = (x0: number, x1: number): PaperCover => [
  [
    [x0 / 100, -5],
    [x1 / 100, -5],
    [x1 / 100, 5],
    [x0 / 100, 5],
  ],
];
const rightOf = (x: number) => between(x, 500);
const under = (cover: PaperCover, ...hidden: [number, number][]) => ({
  hidden,
  goesUnder: hidden.map(() => ({ cover, edge: 0 })),
});

/** What is drawn of a mark: its pieces in front, and its dots by their middles. */
function read(ink: SvgPoint[][]) {
  const isDot = (outline: SvgPoint[]) =>
    outline.length === 4 &&
    outline.every((a, i) => Math.abs(apart(a, outline[(i + 1) % 4]!) - PEN) < 1e-6);
  const dots = ink.filter(isDot);
  return {
    front: ink.filter((outline) => !isDot(outline)),
    dots: dots.map(([a, , c]) => at((a!.x + c!.x) / 2, (a!.y + c!.y) / 2)),
    corners: dots.flat(),
  };
}
const across = (points: readonly SvgPoint[]) =>
  [Math.min(...points.map(({ x }) => x)), Math.max(...points.map(({ x }) => x))] as const;

describe('a line measured along itself', () => {
  const bent = middleOf([at(0, 0), at(10, 0), at(10, 0), at(10, 10)]);

  it('goes straight on past both its ends, and has a side to either side of it', () => {
    expect(bent.length).toBe(20);
    expect(bent.at(5, 2)).toEqual(at(5, 2));
    expect(bent.at(-3)).toEqual(at(-3, 0));
    expect(bent.at(24)).toEqual(at(10, 14));
    expect(bent.way(15)).toEqual(at(0, 1));
  });

  it('has a corner where it turns, mitred beside it, and none along a curve', () => {
    expect(bent.corners).toEqual([10]);
    expect(bent.beside(5, 15, 1)).toEqual([at(5, 1), at(9, 1), at(9, 5)]);
    const curve = Array.from({ length: 19 }, (_, i) => {
      const angle = (i * Math.PI) / 36;
      return at(50 * Math.cos(angle), 50 * Math.sin(angle));
    });
    expect(middleOf(curve).corners).toEqual([]);
  });
});

describe('a line that goes under the paper', () => {
  const LINE = [at(10, 50), at(90, 50)];

  it('is cut along the paper’s edge, however that slants, none of it over that', () => {
    // An edge from 40 px across at the top to 60 at the bottom, and the line's own middle on it at 50.
    const slanted: PaperCover = [
      [
        [0.4, 0],
        [5, 0],
        [5, 1],
        [0.6, 1],
      ],
    ];
    const { front, corners } = read(lineUnder(LINE, under(slanted, [0.5, 1]), PROJECT, BUTT));
    const past = ({ x, y }: SvgPoint) => x - (40 + y / 5);
    expect(front).toHaveLength(1);
    const ends = front[0]!.filter(({ x }) => x > 30);
    expect(ends.map(({ y }) => y).sort()).toEqual([48, 52]);
    for (const end of ends) {
      expect(past(end)).toBeLessThanOrEqual(0);
      expect(past(end)).toBeGreaterThan(-NEAR);
    }
    for (const corner of corners) expect(past(corner)).toBeGreaterThan(0.3 * PEN);
  });

  it('is in dots there as evenly as comes out, the first clear of the edge and the last at its end', () => {
    const long = [at(10, 50), at(490, 50)];
    const { dots } = read(lineUnder(long, under(rightOf(250), [0.5, 1]), PROJECT, BUTT));
    const xs = dots.map(({ x }) => x).sort((a, b) => a - b);
    // Its near side about as far off the edge as the gaps are, two pens.
    expect(xs[0]! - PEN / 2 - 250).toBeGreaterThan(PEN);
    expect(xs[0]! - PEN / 2 - 250).toBeLessThan(2 * PEN);
    expect(xs.at(-1)).toBeCloseTo(490 - PEN / 2, 6);
    const gaps = xs.slice(1).map((x, i) => x - xs[i]!);
    for (const gap of gaps) expect(gap).toBeCloseTo(gaps[0]!, 6);
    expect(gaps[0]! / PEN).toBeCloseTo(3, 0);
  });

  it('comes out again on the paper’s other side, and has no dots with no room for one between', () => {
    const { front, corners } = read(
      lineUnder(LINE, under(between(40, 70), [0.375, 0.75]), PROJECT, BUTT)
    );
    expect(front.map((outline) => across(outline).map(Math.round))).toEqual([
      [10, 40],
      [70, 90],
    ]);
    const [first, last] = across(corners);
    expect(first).toBeGreaterThan(40);
    expect(last).toBeLessThan(70);
    const narrow = read(lineUnder(LINE, under(between(40, 43), [0.375, 0.4125]), PROJECT, BUTT));
    expect(narrow.front).toHaveLength(2);
    expect(narrow.dots).toEqual([]);
  });

  it('is cut square across where it is said to go under, with no edge there', () => {
    const { front, dots } = read(lineUnder(LINE, under([], [0.5, 1]), PROJECT, BUTT));
    expect(front).toEqual([[at(10, 48), at(50, 48), at(50, 52), at(10, 52)]]);
    expect(across(dots)[0]).toBeCloseTo(50 + PEN, 6);
  });

  it('is round at its own end in a round pen, and not where it goes under', () => {
    const round = read(
      lineUnder(LINE, under(rightOf(50), [0.5, 1]), PROJECT, { width: PEN, cap: 'round' })
    );
    const [first, last] = across(round.front[0]!);
    expect(first).toBeCloseTo(10 - PEN / 2, 2);
    expect(last).toBeLessThanOrEqual(50);
    expect(last).toBeGreaterThan(50 - NEAR);
  });

  it('has its own dashes in front, a whole one at either end of them', () => {
    const dash = [8 / PROJECT.dashScale, 4 / PROJECT.dashScale];
    const { front } = read(
      lineUnder(LINE, under(rightOf(50), [0.5, 1]), PROJECT, { ...BUTT, dash })
    );
    const runs = front.map((outline) => across(outline));
    expect(runs.length).toBe(4);
    expect(runs[0]![0]).toBeCloseTo(10, 6);
    expect(runs.at(-1)![1]).toBeCloseTo(50, 2);
    const long = runs.map(([from, to]) => to - from);
    for (const each of long) expect(each).toBeCloseTo(long[0]!, 2);
    expect(long[0]).toBeCloseTo((8 * 40) / 44, 2);
  });

  it('has none of it in front where it never clears the line of the paper’s edge', () => {
    // Said to be in front for a little, but the line its edge is drawn in takes that up.
    const { front } = read(
      lineUnder(LINE, under(between(-500, 500), [0, 0.45], [0.55, 1]), PROJECT, BUTT)
    );
    expect(front).toEqual([]);
  });
});

describe('a line with corners that goes under the paper', () => {
  /** A bolt that crosses the upright at 50 px three times. */
  const BOLT = [at(10, 30), at(65, 45), at(35, 55), at(90, 70)];

  it('goes under at every edge it crosses, with a dot on a corner that is under there', () => {
    const middle = middleOf(BOLT);
    const first = (40 / 55) * middle.corners[0]!;
    const hidden = under(rightOf(50), [first / middle.length, 1]);
    const runs = runsUnderPaper(middle, middle.length, stretchesUnder(hidden, PROJECT, PEN), {
      pen: PEN,
    });
    const places = runs.map(({ into, out }) =>
      [into, out].map((cut) => cut && Math.round(middle.at(cut.at).x))
    );
    expect(places).toEqual([
      [50, 50],
      [50, null],
    ]);
    const { front, dots, corners } = read(lineUnder(BOLT, hidden, PROJECT, BUTT));
    expect(front).toHaveLength(2);
    for (const outline of front) expect(across(outline)[1]).toBeLessThan(50 + NEAR);
    expect(across(corners)[0]).toBeGreaterThan(50);
    expect(dots.filter((dot) => apart(dot, BOLT[1]!) < 1e-6)).toHaveLength(1);
  });

  it('has the point of a corner in front cut off where that reaches over the edge', () => {
    // Its first corner stops short of the upright at 50 px, the point its pen has there does not.
    const line = [at(10, 40), at(48, 50), at(10, 60), at(90, 75)];
    const middle = middleOf(line);
    const goes = middle.corners[1]! + (40 / 80) * (middle.length - middle.corners[1]!);
    const hidden = under(rightOf(50), [goes / middle.length, 1]);
    const { front } = read(lineUnder(line, hidden, PROJECT, BUTT));
    expect(front).toHaveLength(1);
    const [, last] = across(front[0]!);
    expect(last).toBeLessThanOrEqual(50);
    expect(last).toBeGreaterThan(50 - NEAR);
    // With nothing over it there, it has it.
    const [, whole] = across(read(lineUnder(line, under([], [0.999, 1]), PROJECT, BUTT)).front[0]!);
    expect(whole).toBeGreaterThan(50);
  });

  it('has its edge looked for no further along than is said', () => {
    const middle = middleOf([at(10, 50), at(490, 50)]);
    const stretches = stretchesUnder(under(rightOf(300), [0.1, 1]), PROJECT, PEN);
    const [near] = runsUnderPaper(middle, middle.length, stretches, { pen: PEN });
    expect(near!.into).toMatchObject({ at: 48, atEdge: false });
    const [far] = runsUnderPaper(middle, middle.length, stretches, { pen: PEN }, 300);
    expect(far!.into!.atEdge).toBe(true);
    expect(middle.at(far!.into!.at).x).toBeCloseTo(300, 3);
  });
});

describe('a ring that goes under the paper', () => {
  const RADIUS = 20;
  const ring = (cover: PaperCover, ...hidden: [number, number][]) =>
    read(ringUnder([0.5, 0.5], RADIUS, under(cover, ...hidden), PROJECT, PEN));
  const nearest = (dots: readonly SvgPoint[]) =>
    dots.map((a, i) => Math.min(...dots.flatMap((b, j) => (i === j ? [] : [apart(a, b)]))));

  it('is one piece in front and one row of dots under it, across where the ring starts too', () => {
    // Its stretches run from its rightmost point, round and back to it: the right half in two.
    const { front, dots, corners } = ring(rightOf(50), [0, 0.25], [0.75, 1]);
    expect(front).toHaveLength(1);
    const [left, right] = across(front[0]!);
    expect(left).toBeCloseTo(50 - RADIUS - PEN / 2, 1);
    expect(right).toBeLessThan(50 + NEAR);
    expect(across(corners)[0]).toBeGreaterThan(50);
    // Alike above its middle and below, and evenly.
    for (const dot of dots)
      expect(dots.some((other) => apart(other, at(dot.x, 100 - dot.y)) < 0.05)).toBe(true);
    const gaps = nearest(dots);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.05);
    expect(gaps[0]! / PEN).toBeGreaterThan(2.4);
    expect(gaps[0]! / PEN).toBeLessThan(3.6);
  });

  it('is in dots all the way round with all of it under the paper', () => {
    const { front, dots } = ring(between(0, 100), [0, 1]);
    expect(front).toEqual([]);
    expect(dots).toHaveLength(Math.round((2 * Math.PI * RADIUS) / (3 * PEN)));
    const gaps = nearest(dots);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.05);
  });

  it('shows none of what only comes out onto the line of the paper’s edge', () => {
    // The paper's own edge would be a hair inside its leftmost point, and the line that is drawn in goes past it.
    const { front, corners } = ring(rightOf(29.9), [0, 0.49], [0.51, 1]);
    expect(front).toEqual([]);
    expect(across(corners)[0]).toBeGreaterThan(29.9);
  });
});
