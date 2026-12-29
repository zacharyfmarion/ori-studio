import { describe, expect, it } from 'vitest';
import { FOLD_NO_MOTION, type FoldFrameMotion } from '../canvas/placed/foldPlacedViews';
import { FOLD_PANEL_EDGE, type FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { foldedStrip } from './foldMovingPaper.testSupport';
import { foldPaperUnderMarks } from './foldPaperUnderMarks';
import { marksOf } from './foldVideoPaper.fixtures';

const { none, border, crease } = FOLD_PANEL_EDGE;

/** Creased along its middle and folded over at 0.6, with a pinch across the fold and one that comes later. */
const STRIP = foldedStrip({
  columns: [0, 0.6, 1],
  rows: [0, 0.5, 1],
  folds: [[0, 180]],
  start: [[0, 1]],
  goal: [[0], [1]],
  marks: [0.1, 0.2, 0.9, 0.2, 0.3, 0.7, 0.3, 0.9],
  has: [
    [0, 1],
    [0, 1],
    [0, 2],
  ],
});

const under = (
  lines: readonly (readonly number[])[],
  { progress = 0, lies = FOLD_NO_MOTION, paper = STRIP } = {}
) =>
  foldPaperUnderMarks(paper, progress, lies, marksOf({ lines: Float32Array.from(lines.flat()) }));

type Drawn = [number, number, number, number];
const rounded = (value: number) => Number(value.toFixed(5));

/** Each line a paper at rest is drawn with, where it lies, in one pen: once for every panel it is a side of. */
function drawnIn({ ring, ring_start, places, goal }: FoldMovingPaper, pen: number): Drawn[] {
  const drawn: Drawn[] = [];
  for (let panel = 0; panel < ring_start.length - 1; panel += 1) {
    const corners = ring.subarray(ring_start[panel], ring_start[panel + 1]);
    corners.forEach((corner, k) => {
      if (goal.edges[ring_start[panel]! + k] !== pen) return;
      const ends = [corner, corners[(k + 1) % corners.length]!]
        .map((v) => [rounded(places[3 * v]!), rounded(places[3 * v + 1]!)] as const)
        .sort(([a, c], [b, d]) => a - b || c - d);
      drawn.push([...ends[0]!, ...ends[1]!]);
    });
  }
  return drawn.sort((a, b) => a.reduce((order, value, k) => order || value - b[k]!, 0));
}

const marksIn = ({ marks }: FoldMovingPaper) =>
  Array.from({ length: marks.length / 4 }, (_, k) =>
    [...marks.subarray(4 * k, 4 * k + 4)].map(rounded)
  );

const twice = <T>(lines: T[]) => lines.flatMap((line) => [line, line]);

describe('the paper under marks', () => {
  it('is the paper itself where no line of it is under one', () => {
    expect(under([])).toBeNull();
    // Across it, beside it, and past its end.
    expect(
      under([
        [0.2, 0, 0.8, 1],
        [0, 0.52, 1, 0.52],
        [1.2, 0.5, 1.6, 0.5],
      ])
    ).toBeNull();
  });

  it('is at rest without a line that is all under one, and otherwise as it was', () => {
    const left = under([[0, 0.5, 1, 0.5]])!;
    expect(left).toMatchObject({ start: null, moving: [], moments: Float32Array.of(1) });
    expect(drawnIn(left, crease)).toEqual([]);
    expect(drawnIn(left, border)).toHaveLength(8);
    expect(left.sheet).toEqual(STRIP.sheet);
    expect(left.ring).toEqual(STRIP.ring);
    expect(left.goal).toMatchObject({ orders: STRIP.start!.orders, layer: STRIP.start!.layer });
    expect(marksIn(left)).toEqual([[0.1, 0.2, 0.9, 0.2]]);
  });

  it('keeps what goes on past one, on both of the panels that share it', () => {
    const left = under([[0.2, 0.5, 0.45, 0.5]])!;
    expect(drawnIn(left, crease)).toEqual(
      twice([
        [0, 0.5, 0.2, 0.5],
        [0.45, 0.5, 0.6, 0.5],
        [0.6, 0.5, 1, 0.5],
      ])
    );
    expect(drawnIn(left, none).filter(([, a, , b]) => a === b)).toEqual(
      twice([[0.2, 0.5, 0.45, 0.5]])
    );
    // Two corners more, which the panels have in common.
    expect(left.sheet).toHaveLength(STRIP.sheet.length + 4);
    expect([...left.sheet.subarray(-4)].map(rounded)).toEqual([0.2, 0.5, 0.45, 0.5]);
  });

  it('leaves out a raw edge as it does a crease', () => {
    const left = under([[0, 0, 0.3, 0]])!;
    expect(drawnIn(left, border)).toContainEqual([0.3, 0, 0.6, 0]);
    expect(drawnIn(left, border)).not.toContainEqual([0, 0, 0.6, 0]);
  });

  it('cuts a crease mark where one lies along it, panel by panel', () => {
    const left = under([[0.5, 0.2, 0.7, 0.2]])!;
    expect(marksIn(left)).toEqual([
      [0.1, 0.2, 0.5, 0.2],
      [0.7, 0.2, 0.9, 0.2],
    ]);
    expect(left.goal.marks).toEqual(Uint32Array.of(0, 2));
  });

  it('is the folded paper once it has landed, where each layer has its lines', () => {
    // The flap has gone over: what was at 0.9 lies at 0.3.
    const left = under([[0.3, 0.2, 0.5, 0.2]], { progress: 1 })!;
    expect(marksIn(left)).toEqual([
      [0.1, 0.2, 0.3, 0.2],
      [0.5, 0.2, 0.6, 0.2],
      [0.6, 0.2, 0.7, 0.2],
      [0.3, 0.7, 0.3, 0.9],
    ]);
  });

  it('is found where the paper lies in the picture the marks are in', () => {
    // Turned over, and off to one side.
    const lies: FoldFrameMotion = { r: [-1, 0, 0, 0, 1, 0, 0, 0, -1], t: [3, 1, 0] };
    expect(under([[0, 0.5, 1, 0.5]], { lies })).toBeNull();
    const left = under([[2.4, 1.5, 3, 1.5]], { lies })!;
    expect(drawnIn(left, crease)).toEqual(twice([[0.6, 0.5, 1, 0.5]]));
  });
});
