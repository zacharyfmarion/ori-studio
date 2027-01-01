import { describe, expect, it } from 'vitest';
import { applyMat3, IDENTITY, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import { restingAt } from './layerWays';
import { footingsOf, markShift, placeOf, shiftedPoint, shotShifted } from './markShifts';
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

describe('a mark on paper whose layers are opened', () => {
  it('goes where the layer it is on goes', () => {
    const [onEnd, onStrip] = [lineAt(0.2, 0.9), lineAt(0.2, 0.3)];
    const seen = withEndMoved([0.1, -0.05, 0.02]);
    const shiftOf = (mark: typeof onEnd) => {
      const footings = footingsOf(mark, paper, lying, NEAR);
      const now = footings.map((footing) => footing && placeOf(footing, seen));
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
    const line = {
      points: [
        [0.3, 0.5],
        [0.5, 0.5],
      ],
      on: [point([0.3, 0.5], 0.3), point([0.5, 0.5], 0.9)],
      turns: true,
    } as const;
    const footings = footingsOf(line, paper, lying, NEAR);
    expect(footings.every(Boolean)).toBe(true);
    const ends = [
      [0.3, 0.5, 0],
      [0.5, 0.7, 0.1],
    ] as const;
    const shift = markShift(line, footings, ends, 0);
    expect(shiftedPoint(shift, [0.3, 0.5])).toEqual([expect.closeTo(0.3), expect.closeTo(0.5)]);
    expect(shiftedPoint(shift, [0.5, 0.5])).toEqual([expect.closeTo(0.5), expect.closeTo(0.7)]);
    const words = markShift({ ...line, turns: false }, footings, ends, 0);
    expect([words.a, words.b]).toEqual([1, 0]);
    expect(shiftedPoint(words, [0.4, 0.5])).toEqual([expect.closeTo(0.4), expect.closeTo(0.6)]);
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
    } as const;
    const footings = footingsOf(arrow, paper, lying, NEAR);
    const shift = markShift(arrow, footings, [[0.35, 0.4, 0], null], 0);
    const [x] = shiftedPoint(shift, [0.3, 0.5]);
    expect(x).toBeGreaterThan(0.3);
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

  it('has each of its points where it went, and as near the eye', () => {
    const shift = { a: 0.9, b: 0.4, x: 0.1, y: -0.2, rise: 0.05, lean: [0.1, -0.3] } as const;
    const shifted = shotShifted(shot, shift);
    for (const at of [
      [0, 0],
      [0.7, 0.1],
      [0.2, 0.9],
    ] as const) {
      const went = shiftedPoint(shift, at);
      const [x, y] = seen(shot, went);
      const [across, up, near] = seen(shifted, at);
      expect(across).toBeCloseTo(x!);
      expect(up).toBeCloseTo(y!);
      expect(near).toBeCloseTo(shot.scale * (0.05 + 0.1 * went[0] - 0.3 * went[1]));
    }
  });
});
