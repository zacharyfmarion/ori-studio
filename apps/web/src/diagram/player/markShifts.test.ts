import { describe, expect, it } from 'vitest';
import { applyMat3, IDENTITY, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import { restingAt } from './layerWays';
import {
  footingsOf,
  markShift,
  pointOnSheet,
  shiftedPoint,
  shotShifted,
  valueAt,
  type MarkShift,
} from './markShifts';
import { lineAt } from './recordedDiagram.testSupport';

/** The strip with its end folded over, x 0 to 0.6: the end is from 0.6 back to 0.2. */
const paper = restingAt(flapOver(3), true);
const lying = Float64Array.from(paper.places);
const NEAR = 1e-3;

/** The places of the strip's vertices once its end has been moved. */
const withEndMoved = (by: Vec3) =>
  lying.map((place, k) => (Math.floor(k / 6) === 2 ? place + by[k % 3]! : place));

const point = (at: readonly [number, number], across: number) => ({
  at,
  sheet: [across, 0.5] as const,
});

/** From one of its ends, on the strip, to the other, on the end that is folded over it. */
const across = {
  points: [
    [0.3, 0.5],
    [0.5, 0.5],
  ],
  on: [point([0.3, 0.5], 0.3), point([0.5, 0.5], 0.9)],
  turns: true,
  isLine: false,
} as const;
/** How that goes as its second end does. */
const shiftTo = (mark: Parameters<typeof markShift>[0], end: Vec3) =>
  markShift(mark, footingsOf(across, paper, lying, NEAR), [[0.3, 0.5, 0], end], 0);
/** How much larger what is drawn is, along it and across. */
const sizesOf = ({ a, b, c, d }: MarkShift) => [Math.hypot(a, b), Math.hypot(c, d)];

describe('a mark on paper whose layers are opened', () => {
  it('goes where the layer it is on goes', () => {
    const [onEnd, onStrip] = [lineAt(0.2, 0.9), lineAt(0.2, 0.3)];
    const seen = withEndMoved([0.1, -0.05, 0.02]);
    const shiftOf = (mark: typeof onEnd) => {
      const footings = footingsOf(mark, paper, lying, NEAR);
      const now = footings.map((footing) => footing && valueAt(footing, seen));
      return markShift(mark, footings, now, 0);
    };
    expect(shiftedPoint(shiftOf(onEnd), [0.2, 0.5])).toEqual([
      expect.closeTo(0.3),
      expect.closeTo(0.45),
    ]);
    expect(shiftOf(onEnd).rise).toBeCloseTo(0.02);
    expect(shiftedPoint(shiftOf(onStrip), [0.2, 0.5])).toEqual([
      expect.closeTo(0.2),
      expect.closeTo(0.5),
    ]);
  });

  it('turns with its ends where those are on two layers, and words only go along', () => {
    expect(footingsOf(across, paper, lying, NEAR).every(Boolean)).toBe(true);
    const shift = shiftTo(across, [0.5, 0.7, 0.1]);
    expect(shiftedPoint(shift, [0.3, 0.5])).toEqual([expect.closeTo(0.3), expect.closeTo(0.5)]);
    expect(shiftedPoint(shift, [0.5, 0.5])).toEqual([expect.closeTo(0.5), expect.closeTo(0.7)]);
    const words = shiftTo({ ...across, turns: false }, [0.5, 0.7, 0.1]);
    expect([words.a, words.b]).toEqual([1, 0]);
    expect(shiftedPoint(words, [0.4, 0.5])).toEqual([expect.closeTo(0.4), expect.closeTo(0.6)]);
  });

  it('is about as large as it was drawn, however far the layers that its ends are on part', () => {
    const [far, near] = [shiftTo(across, [2.3, 0.5, 0]), shiftTo(across, [0.31, 0.5, 0])];
    expect(sizesOf(far)).toEqual([expect.closeTo(1.5), expect.closeTo(1.5)]);
    expect(sizesOf(near)).toEqual([expect.closeTo(1 / 1.5), expect.closeTo(1 / 1.5)]);
    // It stays between them.
    expect(shiftedPoint(far, [0.4, 0.5])).toEqual([expect.closeTo(1.3), expect.closeTo(0.5)]);
  });

  it('is a line from one layer to the other, no thicker than it was drawn', () => {
    const line = { ...across, isLine: true };
    for (const end of [
      [2.3, 0.5, 0],
      [0.3, 1.5, 0],
      [0.32, 0.5, 0],
    ] as const) {
      const shift = shiftTo(line, end);
      expect(shiftedPoint(shift, [0.5, 0.5])).toEqual([
        expect.closeTo(end[0]),
        expect.closeTo(end[1]),
      ]);
      expect(sizesOf(shift)).toEqual([expect.anything(), expect.closeTo(1)]);
    }
    // With both its ends in one place it still has some way to lie.
    const met = shiftTo(line, [0.3, 0.5, 0]);
    expect(met.a * met.d - met.b * met.c).toBeGreaterThan(0);
  });

  it('stays where it was drawn, as near as the rest, where none of it is on the paper', () => {
    const off = lineAt(3, null);
    const footings = footingsOf(off, paper, lying, NEAR);
    expect(footings).toEqual([null, null]);
    const shift = markShift(off, footings, [null, null], 0.25);
    expect(shift).toMatchObject({ a: 1, b: 0, x: 0, y: 0, rise: 0.25 });
  });

  it('slides where only one of its points is known', () => {
    const arrow = {
      points: [
        [0.3, 0.5],
        [1.4, 0.5],
      ],
      on: [point([0.3, 0.5], 0.9), null],
      turns: true,
      isLine: false,
    } as const;
    const footings = footingsOf(arrow, paper, lying, NEAR);
    const shift = markShift(arrow, footings, [[0.35, 0.4, 0], null], 0);
    const [x] = shiftedPoint(shift, [0.3, 0.5]);
    expect(x).toBeGreaterThan(0.3);
  });
});

describe('a place of the sheet', () => {
  it('is found on any paper that it is folded to', () => {
    const [folded, flat] = [paper, restingAt(flapOver(3), false)];
    const at = (one: typeof paper) => valueAt(pointOnSheet(one, [0.9, 0.5])!, one.places);
    // Near the end of the strip, which is over the rest once it is folded.
    expect(at(flat)[0]).toBeCloseTo(0.9);
    expect(at(folded)[0]).toBeCloseTo(0.3);
    expect(at(folded)[1]).toBeCloseTo(at(flat)[1]);
  });
});

describe('the shot of a mark that has gone somewhere', () => {
  const shot: FoldVideoShot = {
    rotation: IDENTITY,
    centre: [0.4, 0.5, 0],
    radius: 1,
    scale: 200,
    principal: [5, 6],
  };
  const seen = (
    { rotation, centre, scale, principal }: FoldVideoShot,
    [x, y]: readonly number[]
  ) => {
    const [u, v, w] = applyMat3(rotation, [x! - centre[0], y! - centre[1], -centre[2]]);
    return [principal[0] + u * scale, principal[1] - v * scale, w * scale];
  };

  it.each([
    ['larger all over', { a: 0.9, b: 0.4, c: -0.4, d: 0.9 }],
    ['longer and no thicker', { a: 2.1, b: 0.3, c: -0.2, d: 0.97 }],
  ])('has each of its points where it went, and as near the eye: %s', (_, size) => {
    const shift = { ...size, x: 0.1, y: -0.2, rise: 0.05, lean: [0.1, -0.3] } as const;
    const shifted = shotShifted(shot, shift);
    for (const at of [
      [0, 0],
      [0.7, 0.1],
      [0.2, 0.9],
    ] as const) {
      const went = shiftedPoint(shift, at);
      const [x, y] = seen(shot, went);
      const [right, up, near] = seen(shifted, at);
      expect(right).toBeCloseTo(x!);
      expect(up).toBeCloseTo(y!);
      expect(near).toBeCloseTo(shot.scale * (0.05 + 0.1 * went[0] - 0.3 * went[1]));
    }
  });
});
