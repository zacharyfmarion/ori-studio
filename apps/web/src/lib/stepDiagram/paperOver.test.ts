import { describe, expect, it } from 'vitest';
import { convexHull } from '../geometry';
import { coverOfInk, grown, leftOpen, paperOver } from './paperOver';
import { createOverlayProjector, type SvgPoint } from './stepDiagramGeometry';
import type { PaperCover } from './stepDiagramModel';

/** 100 px to the sheet, y down, so that sheet and drawing are easy to compare. */
const PROJECT = createOverlayProjector({ origin: [0, 0], ex: [100, 0], ey: [0, 100] }, 1);
/** Paper over the right half of the sheet, and everything past it. */
const RIGHT: PaperCover = [
  [
    [0.5, -1],
    [2, -1],
    [2, 2],
    [0.5, 2],
  ],
];
const PEN = 2;
const dot = (x: number, along: SvgPoint = { x: 1, y: 0 }) => ({ at: { x, y: 50 }, along });

describe('the paper over a mark', () => {
  it('touches what is under it, up to the outside of the line its edge is drawn in', () => {
    const paper = paperOver({ cover: RIGHT }, PROJECT, PEN);
    expect(paper.hasEdge).toBe(true);
    expect(paper.touches({ x: 50.01, y: 50 })).toBe(true);
    expect(paper.touches({ x: 49.99, y: 50 })).toBe(false);
  });

  it('hides a dot none of which shows past it, and holds one that is clear of the line of its edge too', () => {
    // Its faces reach half a pen of 1 px past the flap's own edge, at 50.5: the line runs on as far in.
    const paper = paperOver({ cover: RIGHT, edge: 0.005 }, PROJECT, PEN);
    expect(paper.hides(dot(50.9))).toBe(false);
    expect(paper.hides(dot(51.1))).toBe(true);
    // Turned, its corners reach further.
    expect(paper.hides(dot(51.1, { x: Math.SQRT1_2, y: Math.SQRT1_2 }))).toBe(false);
    // Past its corners however it is turned, and the line, and no gap or the usual one.
    const least = 50 + Math.SQRT1_2 * PEN + 1;
    expect(paper.holds(dot(least + 0.01), 0)).toBe(true);
    expect(paper.holds(dot(least - 0.01), 0)).toBe(false);
    expect(paper.holds(dot(least + 0.3 * PEN + 0.01))).toBe(true);
    expect(paper.holds(dot(least + 0.3 * PEN - 0.01))).toBe(false);
  });

  it('lets ink a lap over that line, and no dot', () => {
    const over = { cover: RIGHT, edge: 0.005, lap: 0.002 };
    const [paper, flush] = [over, { ...over, lap: 0 }].map((one) => paperOver(one, PROJECT, PEN));
    expect(paper!.touches({ x: 50.19, y: 50 })).toBe(false);
    expect(paper!.touches({ x: 50.21, y: 50 })).toBe(true);
    expect(coverOfInk(over)[0]![0]![0]).toBeCloseTo(0.502, 9);
    for (let x = 50; x < 54; x += 0.05) {
      expect(paper!.hides(dot(x))).toBe(flush!.hides(dot(x)));
      expect(paper!.holds(dot(x))).toBe(flush!.holds(dot(x)));
    }
  });

  it('is one across the faces it is in', () => {
    const halves: PaperCover = [
      [
        [0.5, -1],
        [0.7, -1],
        [0.7, 2],
        [0.5, 2],
      ],
      [
        [0.69, -1],
        [2, -1],
        [2, 2],
        [0.69, 2],
      ],
    ];
    const paper = paperOver({ cover: halves }, PROJECT, PEN);
    for (let x = 53; x < 90; x += 0.5) expect(paper.holds(dot(x))).toBe(true);
  });

  it('goes on past the drawing with none said, and has no edge', () => {
    const paper = paperOver({ cover: [] }, PROJECT, PEN);
    expect(paper.hasEdge).toBe(false);
    expect(paper.touches({ x: -1e6, y: 0 })).toBe(true);
    expect(paper.holds(dot(0))).toBe(true);
  });
});

describe('what some faces leave open of a box', () => {
  const THIN = 0.01;
  const rect = (x0: number, y0: number, x1: number, y1: number): SvgPoint[] => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const BOX = rect(0, 0, 100, 100);
  /** Whether a point is inside some loops taken together, as a clip reads them (even-odd). */
  const isIn = (loops: readonly (readonly SvgPoint[])[], { x, y }: SvgPoint) => {
    const sides = loops.flatMap((loop) =>
      loop.map((a, i) => [a, loop[(i + 1) % loop.length]!] as const)
    );
    const crossed = sides.filter(
      ([a, b]) => a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)
    );
    return crossed.length % 2 === 1;
  };

  it('is wherever none of them is, however they lie over each other', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const somewhere = (from: SvgPoint, wide: number) => ({
      x: from.x + wide * random(),
      y: from.y + wide * random(),
    });
    let [seen, hidden] = [0, 0];
    for (let count = 1; count <= 40; count += 1) {
      const faces = Array.from({ length: count }, (_, i) => {
        const near = somewhere({ x: -30, y: -30 }, 110);
        const face = convexHull(Array.from({ length: 5 }, () => somewhere(near, 50)));
        return i % 2 === 0 ? face : face.reverse();
      });
      const open = leftOpen(BOX, faces, THIN) ?? [BOX];
      const isUnder = (at: SvgPoint) => faces.some((face) => isIn([face], at));
      for (let i = 0; i < 100; i += 1) {
        const at = somewhere({ x: 1, y: 1 }, 98);
        // Not on an edge, nor in a sliver.
        const beside = [-2 * THIN, 2 * THIN].flatMap((by) => [
          { x: at.x + by, y: at.y },
          { x: at.x, y: at.y + by },
        ]);
        if (beside.some((other) => isUnder(other) !== isUnder(at))) continue;
        if (isUnder(at)) hidden += 1;
        else seen += 1;
        expect(isIn(open, at)).toBe(!isUnder(at));
      }
    }
    expect(Math.min(seen, hidden)).toBeGreaterThan(500);
  });

  it('has a loop round it and one round each hole, and no line between two faces that meet', () => {
    const hole = [rect(40, 40, 50, 60), rect(50, 40, 60, 60)];
    const open = leftOpen(BOX, hole, THIN)!;
    expect(open).toHaveLength(2);
    expect(open.flat()).toHaveLength(8);
    expect(isIn(open, { x: 50, y: 50 })).toBe(false);
    expect(isIn(open, { x: 50, y: 20 })).toBe(true);
  });

  it('leaves out a sliver between two faces too narrow to see, and keeps a wider gap', () => {
    const gap = (wide: number) =>
      leftOpen(BOX, [rect(-1, -1, 50, 101), rect(50 + wide, -1, 101, 101)], THIN);
    expect(gap(0)).toEqual([]);
    expect(gap(THIN / 2)).toEqual([]);
    expect(gap(THIN * 2)).toHaveLength(1);
  });

  it('is not under a face of which a short side turned round as it was moved back in', () => {
    // A thin one, its point cut off by a hair.
    const thin = [
      [10, 50],
      [70, 50],
      [69.99, 50.004],
      [10, 55],
    ] as const;
    const [ring] = coverOfInk({ cover: [grown(thin, 1)], lap: 0.3 });
    const face = ring!.map(([x, y]) => ({ x, y }));
    const turns = face.map((b, i) => {
      const [a, c] = [face.at(i - 1)!, face[(i + 1) % face.length]!];
      return Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
    });
    expect(new Set(turns).size).toBe(2);
    const open = leftOpen(BOX, [face], THIN)!;
    expect(isIn(open, { x: 40, y: 51 })).toBe(false);
    expect(isIn(open, { x: 40, y: 55 })).toBe(true);
  });

  it('is nothing to clip by where none is over it: one that only touches it, or of no area', () => {
    const [here, there] = [
      { x: 20, y: 50 },
      { x: 80, y: 50 },
    ];
    const none = [rect(100, 0, 120, 100), rect(20, -30, 40, 0), [], [here], [here, there]];
    expect(leftOpen(BOX, none, THIN)).toBeNull();
    expect(leftOpen(BOX, [], THIN)).toBeNull();
  });
});

describe('a ring moved out by some of a pen', () => {
  it('moved back in by some of that is as one moved out by the rest', () => {
    const ring = [
      [0, 0],
      [0, 1],
      [0.5, 1.2],
      [1, 0.2],
    ] as const;
    for (const way of [ring, [...ring].reverse()]) {
      const [back, less] = [grown(grown(way, 0.03), -0.01), grown(way, 0.02)];
      expect(back).toHaveLength(ring.length);
      back.forEach((corner, i) =>
        corner.forEach((at, axis) => expect(at).toBeCloseTo(less[i]![axis]!, 9))
      );
    }
  });
});
