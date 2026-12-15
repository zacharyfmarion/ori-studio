import { describe, expect, it } from 'vitest';
import type { PicturePoint } from './annotationModel';
import {
  NO_POINT_PICKS,
  pointOntoPointGuide,
  pointOntoPointLine,
  pointOntoPointPick,
  pointOntoPointStep,
  pointOntoPointUnpick,
  withFirstEnd,
  type PlacedEnd,
  type PointOntoPointPicks,
} from './pointOntoPoint';

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

describe('the line that folds one point onto another (Axiom 2)', () => {
  it('runs through their middle, square to the way between them, so a fold along it lays each on the other', () => {
    const from: PicturePoint = [0, 0];
    const onto: PicturePoint = [0.5, 0.5];
    const line = pointOntoPointLine(from, onto)!;
    expect(line.at).toEqual([0.25, 0.25]);
    expect(line.along[0] * 0.5 + line.along[1] * 0.5).toBeCloseTo(0, 12);
    for (const t of [-3, 0.4, 2]) {
      const on: PicturePoint = [line.at[0] + t * line.along[0], line.at[1] + t * line.along[1]];
      expect(distance(on, from)).toBeCloseTo(distance(on, onto), 12);
    }
  });

  it('is none for one point, which no fold moves', () => {
    expect(pointOntoPointLine([0.3, 0.3], [0.3, 0.3])).toBeNull();
    // Closer than two points of a stored picture are told apart.
    expect(pointOntoPointLine([0.3, 0.3], [0.3 + 1e-5, 0.3])).toBeNull();
  });
});

describe('the Axiom 2 picks', () => {
  const end: PlacedEnd = { at: [0.5, 0], target: null, free: false };

  it('take the point to move, then where it lands; then the line stands for its ends', () => {
    let picks = NO_POINT_PICKS;
    expect(pointOntoPointStep(picks)).toBe('point-to-move');
    expect(pointOntoPointGuide(picks)).toBeNull();
    picks = pointOntoPointPick(picks, [0, 0]).picks;
    expect(pointOntoPointStep(picks)).toBe('land');
    expect(pointOntoPointGuide(picks)).toBeNull();
    picks = pointOntoPointPick(picks, [0.5, 0.5]).picks;
    expect(pointOntoPointStep(picks)).toBe('ends');
    expect(pointOntoPointGuide(picks)).toEqual(pointOntoPointLine([0, 0], [0.5, 0.5]));
    // A press once the line stands is an end, the canvas's to put down: the picks are as they were.
    expect(pointOntoPointPick(picks, [0.9, 0.9])).toEqual({ picks });
    picks = withFirstEnd(picks, end);
    expect(pointOntoPointStep(picks)).toBe('other-end');
    expect(picks.end).toBe(end);
  });

  it('refuse where it lands on the point to move itself, and keep that point', () => {
    const one = pointOntoPointPick(NO_POINT_PICKS, [0.2, 0.3]).picks;
    expect(pointOntoPointPick(one, [0.2, 0.3])).toEqual({ picks: one, refused: 'same-point' });
  });

  it('put no end down before the line stands', () => {
    const one = pointOntoPointPick(NO_POINT_PICKS, [0.2, 0.3]).picks;
    expect(withFirstEnd(one, end)).toBe(one);
  });

  it('are taken back one at a time for Escape: the first end, where it lands, the point to move', () => {
    const both: PointOntoPointPicks = {
      points: [
        [0, 0],
        [0.5, 0.5],
      ],
      end: null,
    };
    let picks: PointOntoPointPicks | null = withFirstEnd(both, end);
    picks = pointOntoPointUnpick(picks);
    expect(picks).toEqual(both);
    picks = pointOntoPointUnpick(picks!);
    expect(picks).toEqual({ points: [[0, 0]], end: null });
    picks = pointOntoPointUnpick(picks!);
    expect(picks).toEqual(NO_POINT_PICKS);
    expect(pointOntoPointUnpick(picks!)).toBeNull();
  });
});
