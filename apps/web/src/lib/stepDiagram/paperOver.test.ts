import { describe, expect, it } from 'vitest';
import { coverOfInk, grown, paperOver } from './paperOver';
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
