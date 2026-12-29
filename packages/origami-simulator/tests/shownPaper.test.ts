import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/bsp.js';
import {
  farToNear,
  outside,
  shownPieces,
  shownSpans,
  type FoldedPaper,
  type PaperLine,
  type PaperTriangle,
} from '../src/shownPaper.js';

/** Triangles, in px, and per triangle the ones over it whatever their depths: none unless given. */
const folded = (
  triangles: PaperTriangle[],
  covering: number[][] = triangles.map(() => [])
): FoldedPaper => ({ triangles, covering });

/** A right triangle at one depth, its square corner at (x, y) and its sides `size` long. */
const flat = (x: number, y: number, size: number, depth: number): PaperTriangle => [
  [x, y, depth],
  [x + size, y, depth],
  [x, y + size, depth],
];
/** All the paper there is on one side of y, over what the lines are on. */
const upTo = (y: number): PaperTriangle => [
  [-500, y, 5],
  [500, y, 5],
  [50, -500, 5],
];
const from = (y: number): PaperTriangle => [
  [-500, y, 5],
  [500, y, 5],
  [50, 500, 5],
];

const TIE = 1e-3;

const spansOf = (line: PaperLine, paper: FoldedPaper) => shownSpans([line], paper, TIE)[0]!;

const areaOf = (polygon: readonly (readonly [number, number])[]) =>
  Math.abs(
    polygon.reduce((sum, [x, y], i) => {
      const [u, v] = polygon[(i + 1) % polygon.length]!;
      return sum + (x * v - u * y) / 2;
    }, 0)
  );

/** How much of each triangle shows, in square px. */
const shownAreas = (paper: FoldedPaper) => {
  const areas = paper.triangles.map(() => 0);
  for (const { triangle, polygon } of shownPieces(paper)!) areas[triangle]! += areaOf(polygon);
  return areas.map((area) => Math.round(area * 1e6) / 1e6);
};

describe('what shows of each triangle', () => {
  /** Two of one shape through each other: the first in front on the left, the second on the right. */
  const crossing = (covering?: number[][]) =>
    folded(
      [
        [
          [0, 0, 10],
          [100, 0, -10],
          [50, 100, 0],
        ],
        [
          [0, 0, -10],
          [100, 0, 10],
          [50, 100, 0],
        ],
      ],
      covering
    );

  it('is where it is the nearest', () => {
    expect(shownAreas(crossing())).toEqual([2500, 2500]);
    expect(shownAreas(folded([flat(0, 0, 100, 0), flat(10, 10, 20, 5)]))).toEqual([4800, 200]);
  });

  it('is all of the one the fold lays over the other, whatever their depths', () => {
    expect(shownAreas(crossing([[1], []]))).toEqual([0, 5000]);
    expect(shownAreas(crossing([[], [0]]))).toEqual([5000, 0]);
  });

  it('is by depth again where each is over the other', () => {
    expect(shownAreas(crossing([[1], [0]]))).toEqual([2500, 2500]);
  });

  it('is worked out for many layers under one in many pieces', () => {
    const pieces = Array.from({ length: 24 * 24 }, (_, i) =>
      flat((i % 24) * 4, Math.floor(i / 24) * 4, 4, 0)
    );
    const heap = [...pieces, ...Array.from({ length: 200 }, (_, i) => flat(-50, -50, 400, -1 - i))];
    // Every layer is under all of those before it.
    const covering = heap.map((_, i) => (i < pieces.length ? [] : [...heap.keys()].slice(0, i)));
    const shown = shownPieces(folded(heap, covering));
    // The pieces, and between them the first layer.
    expect(new Set(shown?.map(({ triangle }) => triangle)).size).toBe(pieces.length + 1);
  });

  it('is not worked out for too much paper, whether by depth or in an order', () => {
    const heap = Array.from({ length: 2001 }, (_, i) => flat(0, 0, 100, -i));
    expect(shownPieces(folded(heap))).toBeNull();
    const next = heap.map((_, i) => (i > 0 ? [i - 1] : []));
    expect(shownPieces(folded(heap, next))).toBeNull();
  });
});

describe('what shows of a line', () => {
  /** A line across a big triangle at depth 0, 80 px long. */
  const across: PaperLine = { a: [10, 20, 0], b: [90, 20, 0], on: [0] };
  const under = flat(0, 0, 200, 0);

  it('is cut where other paper hides it', () => {
    // The paper over it runs from x = 30 to x = 50 along the line.
    const [first, second, ...rest] = spansOf(across, folded([under, flat(30, 0, 40, 5)]));
    expect(rest).toEqual([]);
    expect(first![0]).toBe(0);
    expect(first![1]).toBeCloseTo(0.25, 2);
    expect(second![0]).toBeCloseTo(0.5, 2);
    expect(second![1]).toBe(1);
  });

  it('is all of it over paper behind it, or as near as it', () => {
    for (const depth of [-5, 0, TIE / 2]) {
      expect(spansOf(across, folded([under, flat(30, 0, 40, depth)]))).toEqual([[0, 1]]);
    }
  });

  it('is nothing under paper that meets along a fold', () => {
    // Two that meet at x = 50 but for a gap, as rounding leaves one.
    const over = (gap: number) =>
      folded([
        under,
        flat(50, -100, 200, 5),
        [
          [50 - gap, -100, 5],
          [-150 - gap, -100, 5],
          [50 - gap, 100, 5],
        ],
      ]);
    expect(spansOf(across, over(0.03))).toEqual([]);
    expect(spansOf(across, over(1))).toHaveLength(1);
  });

  it('is nothing where paper reaches just past it, though its ink reaches further', () => {
    expect(spansOf(across, folded([under, upTo(20.2)]))).toEqual([]);
    // Right at the edge of what is over it, it shows.
    expect(spansOf(across, folded([under, upTo(20)]))).toEqual([[0, 1]]);
  });

  it('is nothing at the edge of its paper, under a layer that slopes away past it', () => {
    // Both layers at one slope, 0.01 px apart: past the edge the upper one is soon
    // farther from the eye than the edge is, and still over it.
    const slope = (y: number, gap: number): number => gap - 2 * (y - 20);
    const own: PaperTriangle = [
      [10, 20, slope(20, 0)],
      [90, 20, slope(20, 0)],
      [50, -60, slope(-60, 0)],
    ];
    const over: PaperTriangle = [
      [-500, 300, slope(300, 0.01)],
      [500, 300, slope(300, 0.01)],
      [50, -500, slope(-500, 0.01)],
    ];
    expect(spansOf(across, folded([own, over]))).toEqual([]);
    expect(spansOf(across, folded([own]))).toEqual([[0, 1]]);
  });

  it('is asked on its own paper, however thin that looks', () => {
    // Paper seen nearly edge-on, 0.02 px wide and falling away: the line is its near edge,
    // over a layer that would hide the rest of it.
    const wall: PaperTriangle = [
      [10, 20, 0],
      [90, 20, 0],
      [50, 20.02, -40],
    ];
    const line: PaperLine = { a: wall[0], b: wall[1], on: [0] };
    expect(spansOf(line, folded([wall, flat(-300, -300, 900, -1)]))).toEqual([[0, 1]]);
    expect(spansOf(line, folded([wall, flat(-300, -300, 900, 1)]))).toEqual([]);
  });

  it('ends where it does, though its paper is a sliver that reaches far past it', () => {
    // A hair onto this paper is 20 px along it: what hides it there is beside no part of the line.
    const sliver = (corner: number): PaperTriangle => [
      [10, 20, 0],
      [90, 20, 0],
      [corner, 21, 0],
    ];
    const over = (x: number) => flat(x, 0, 60, 5);
    expect(spansOf(across, folded([sliver(410), over(100)]))).toEqual([[0, 1]]);
    expect(spansOf(across, folded([sliver(-310), over(-40)]))).toEqual([[0, 1]]);
    const [first, ...rest] = spansOf(across, folded([sliver(410), over(60)]));
    expect(first![0]).toBe(0);
    expect(first![1]).toBeCloseTo(0.625, 2);
    expect(rest).toEqual([]);
  });

  it('is nothing under a layer folded over thin paper of its own along the other edge', () => {
    // But for a hair at the corner, by rounding.
    const own: PaperTriangle = [
      [10, 20, 0],
      [90, 20, 0],
      [90, 20.3, 0],
    ];
    const over: PaperTriangle = [
      [10, 20 - 1e-6, 5],
      [90, 20.3 - 1e-6, 5],
      [50, -300, 5],
    ];
    expect(spansOf({ a: own[0], b: own[1], on: [0] }, folded([own, over]))).toEqual([]);
  });

  it('is cut where it is hidden on paper thinner than it is looked at from', () => {
    const sliver: PaperTriangle = [
      [10, 20, 0],
      [90, 20, 0],
      [90, 19.9, 0],
    ];
    // Past the edge all of it is hidden, and on the sliver from x = 50 to x = 70.
    const paper = folded([sliver, from(20.01), flat(50, 0, 40, 5)]);
    const spans = spansOf({ a: sliver[0], b: sliver[1], on: [0] }, paper);
    // It is asked a quarter of the way to the corner, along the last three quarters of the line.
    expect(spans.flat().map((at) => Math.round(at * 100))).toEqual([0, 50, 75, 100]);
  });

  describe('at a fold', () => {
    const [a, b]: [Vec3, Vec3] = [
      [10, 20, 0],
      [90, 20, 0],
    ];
    /** A panel folded there, so wide on the page and so near the eye at its far corner. */
    const panel = (wide: number, depth: number): PaperTriangle => [a, b, [50, 20 - wide, depth]];
    const fold: PaperLine = { a, b, on: [0, 1] };
    const sheet = (depth: number) => flat(-300, -300, 900, depth);

    it('goes with the panel on top of two on one side, past the edge of them too', () => {
      // The fold lays the first over the second, which is nearer, and says nothing of that
      // one and the sheet.
      const panels = [panel(80, -1), panel(80, 0)];
      const back: PaperLine = { ...fold, a: b, b: a };
      for (const line of [fold, back, { ...fold, on: [1, 0] }]) {
        const shown = (depth: number, covering: number[][]) =>
          spansOf(line, folded([...panels, sheet(depth)], covering));
        expect(shown(-5, [[2], [0], []])).toEqual([]);
        expect(shown(5, [[], [0], [0]])).toEqual([[0, 1]]);
      }
    });

    it('is looked at a hair past the edge of its panels', () => {
      expect(spansOf(fold, folded([panel(80, 0), panel(80, -1), upTo(20.03)]))).toEqual([[0, 1]]);
      expect(
        spansOf(fold, folded([panel(80, 0), panel(80, -1), upTo(20.03), from(20.02)]))
      ).toEqual([]);
    });

    it('goes with the wider panel where one is seen edge on', () => {
      // The sheet is over the wide panel in the fold, and the narrow one over the sheet.
      const shown = (narrow: number, line = fold) =>
        spansOf(line, folded([panel(80, 0), panel(narrow, 40), sheet(5)], [[2], [], [1]]));
      expect(shown(0.2)).toEqual([]);
      expect(shown(0.3)).toEqual([[0, 1]]);
      // It speaks for a line that has no other.
      expect(shown(0.2, { ...fold, on: [1] })).toEqual([[0, 1]]);
    });

    it('is not hidden by a panel of its own that rises in front of it', () => {
      // Past the edge other paper hides it.
      expect(spansOf(fold, folded([panel(80, 0), panel(0.2, 40), from(20.01)]))).toEqual([[0, 1]]);
    });
  });

  it('goes with the layer it is on in a folded order', () => {
    const over = flat(-300, -300, 900, 5);
    const behind = flat(-300, -300, 900, -5);
    // Behind it, and over it in the fold.
    expect(spansOf(across, folded([under, behind], [[1], []]))).toEqual([]);
    // In front of it, and under it in the fold.
    expect(spansOf(across, folded([under, over], [[], [0]]))).toEqual([[0, 1]]);
    // In front of it, and itself under paper there that is behind the line.
    expect(spansOf(across, folded([under, over, behind], [[], [2], []]))).toEqual([[0, 1]]);
  });

  it('is by depth where layers cover each other in a ring, and there alone', () => {
    // The first is over the second and that over the third, which is over the first. The second
    // ends halfway along the line.
    const second: PaperTriangle = [
      [50, -100, 2],
      [-150, -100, 2],
      [50, 100, 2],
    ];
    const paper = folded([flat(0, 0, 200, 3), second, flat(0, 0, 200, 1)], [[2], [0], [1]]);
    const on = (layer: number, depth: number) =>
      spansOf({ a: [10, 20, depth], b: [90, 20, depth], on: [layer] }, paper).map(([from, to]) => [
        Math.round(from * 100),
        Math.round(to * 100),
      ]);
    expect(on(0, 3)).toEqual([[0, 50]]);
    expect(on(1, 2)).toEqual([]);
    expect(on(2, 1)).toEqual([[50, 100]]);
  });

  it('is nothing of a line seen end-on', () => {
    expect(spansOf({ a: [10, 20, 0], b: [10, 20, 9], on: [0] }, folded([under]))).toEqual([]);
  });
});

describe('the order lines are drawn in', () => {
  /** A line named for its pen. */
  const line = (pen: string, a: Vec3, b: Vec3) => ({ pen, a, b });
  type Line = ReturnType<typeof line>;
  const drawn = (...lines: Line[]) => farToNear(lines, TIE).map(({ pen }) => pen);

  it('is far to near where two run close by each other, whichever comes first', () => {
    const far = line('far', [0, 0, 0], [100, 0, 0]);
    const near = line('near', [0, 3.5, 5], [100, 3.5, 5]);
    expect(drawn(far, near)).toEqual(['far', 'near']);
    expect(drawn(near, far)).toEqual(['far', 'near']);
  });

  it('goes by where they run together, not by their middles', () => {
    // It falls away from the eye: in front where the short one is, far behind at its middle.
    const long = line('long', [0, 0, 10], [1000, 0, -990]);
    const short = line('short', [0, 1, 0], [10, 1, 0]);
    expect(drawn(long, short)).toEqual(['short', 'long']);
    // So does one that ends at the side of another.
    const across = line('across', [0, 0, 0], [100, 0, 0]);
    const ends = line('ends', [50, 0, 10], [50, 80, -90]);
    expect(drawn(ends, across)).toEqual(['across', 'ends']);
  });

  it('is as they come for two at one depth, in one pen, or too far apart to touch', () => {
    const first = line('first', [0, 0, 5], [100, 0, 5]);
    expect(drawn(first, line('level', [0, 1, 5 - TIE / 4], [100, 1, 5 - TIE / 4]))).toEqual([
      'first',
      'level',
    ]);
    expect(drawn(first, line('apart', [0, 4.5, 0], [100, 4.5, 0]))).toEqual(['first', 'apart']);
    const behind = line('first', [0, 1, 0], [100, 1, 0]);
    expect(farToNear([first, behind], TIE)).toEqual([first, behind]);
  });

  it('keeps two at one depth as they come where one of them has to wait', () => {
    const waits = line('waits', [0, 0, 5], [100, 0, 5]);
    const level = line('level', [80, -40, 5], [80, 40, 5]);
    const behind = line('behind', [0, 1, 0], [20, 1, 0]);
    expect(drawn(waits, level, behind)).toEqual(['behind', 'waits', 'level']);
  });

  it('is wrong only where they touch least when three lie over one another in a ring', () => {
    // The left one is over the long one, that over the right one, and the right one's end
    // over the left one's.
    const left = line('left', [0, 0, 9], [50, 0, -1]);
    const long = line('long', [0, 1, 0], [100, 1, 0]);
    const right = line('right', [48, 0, 1], [100, 0, -9]);
    for (const ring of [
      [left, long, right],
      [right, left, long],
      [long, right, left],
    ]) {
      expect(drawn(...ring)).toEqual(['right', 'long', 'left']);
    }
  });
});

describe('the rest of a line', () => {
  it('is what its spans leave', () => {
    expect(outside([])).toEqual([[0, 1]]);
    expect(outside([[0, 1]])).toEqual([]);
    expect(
      outside([
        [0, 0.25],
        [0.5, 0.75],
      ])
    ).toEqual([
      [0.25, 0.5],
      [0.75, 1],
    ]);
  });
});
