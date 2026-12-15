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
  type PickedPoint,
  type PlacedEnd,
  type PointOntoPointPicks,
} from './pointOntoPoint';

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A point picked on a picture drawn as the paper lies: on the paper where it is drawn. */
const asDrawn = (at: PicturePoint): PickedPoint => ({ at, paper: at });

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
    picks = pointOntoPointPick(picks, asDrawn([0, 0])).picks;
    expect(pointOntoPointStep(picks)).toBe('land');
    expect(pointOntoPointGuide(picks)).toBeNull();
    picks = pointOntoPointPick(picks, asDrawn([0.5, 0.5])).picks;
    expect(pointOntoPointStep(picks)).toBe('ends');
    expect(pointOntoPointGuide(picks)).toEqual(pointOntoPointLine([0, 0], [0.5, 0.5]));
    // A press once the line stands is an end, the canvas's to put down: the picks are as they were.
    expect(pointOntoPointPick(picks, asDrawn([0.9, 0.9]))).toEqual({ picks });
    picks = withFirstEnd(picks, end);
    expect(pointOntoPointStep(picks)).toBe('other-end');
    expect(picks.end).toBe(end);
  });

  it('refuse where it lands on the point to move itself, and keep that point', () => {
    const one = pointOntoPointPick(NO_POINT_PICKS, asDrawn([0.2, 0.3])).picks;
    expect(pointOntoPointPick(one, asDrawn([0.2, 0.3]))).toEqual({
      picks: one,
      refused: 'same-point',
    });
  });

  it('work on the folded paper: the line lays the points on each other there, wherever they are drawn', () => {
    // Under Spread layers: a corner of the top layer drawn 0.1 above where it lies, and a corner of the back one.
    const top: PickedPoint = { at: [0.2, 0.1], paper: [0.2, 0.2] };
    const back: PickedPoint = { at: [0.6, 0.6], paper: [0.6, 0.6] };
    const picks = pointOntoPointPick(pointOntoPointPick(NO_POINT_PICKS, top).picks, back).picks;
    expect(picks.points).toEqual([top, back]);
    expect(pointOntoPointGuide(picks)).toEqual(pointOntoPointLine([0.2, 0.2], [0.6, 0.6]));
    // Two corners drawn apart that lie on one another on the folded paper: no fold moves one onto the other.
    const under: PickedPoint = { at: [0.25, 0.25], paper: [0.2, 0.2] };
    const one = pointOntoPointPick(NO_POINT_PICKS, top).picks;
    expect(pointOntoPointPick(one, under)).toEqual({ picks: one, refused: 'same-point' });
  });

  it('put no end down before the line stands', () => {
    const one = pointOntoPointPick(NO_POINT_PICKS, asDrawn([0.2, 0.3])).picks;
    expect(withFirstEnd(one, end)).toBe(one);
  });

  it('are taken back one at a time for Escape: the first end, where it lands, the point to move', () => {
    const both: PointOntoPointPicks = {
      points: [asDrawn([0, 0]), asDrawn([0.5, 0.5])],
      end: null,
    };
    let picks: PointOntoPointPicks | null = withFirstEnd(both, end);
    picks = pointOntoPointUnpick(picks);
    expect(picks).toEqual(both);
    picks = pointOntoPointUnpick(picks!);
    expect(picks).toEqual({ points: [asDrawn([0, 0])], end: null });
    picks = pointOntoPointUnpick(picks!);
    expect(picks).toEqual(NO_POINT_PICKS);
    expect(pointOntoPointUnpick(picks!)).toBeNull();
  });
});
