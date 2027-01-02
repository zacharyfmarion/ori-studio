import { describe, expect, it } from 'vitest';
import { applyMat3, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { flapOver, shotOf } from '../../fold/video/foldMovingPaper.testSupport';
import {
  AUTHORS_VIEW,
  betweenViews,
  isAuthorsView,
  isFromBehind,
  MOST_ZOOM,
  seenFrom,
  turnedBy,
  turnedShare,
  unwound,
  zoomedBy,
} from './playerView';

const shot: FoldVideoShot = {
  ...shotOf(flapOver(3), { width: 400, height: 300 }, { up: 60, round: 20 }),
  principal: [30, -12],
};

/** Where a place is seen, in pixels from the middle and y down, and how near the eye. */
function seen({ rotation, centre, scale, principal }: FoldVideoShot, place: Vec3) {
  const [x, y, z] = applyMat3(rotation, [
    place[0] - centre[0],
    place[1] - centre[1],
    place[2] - centre[2],
  ]);
  return [principal[0] + x * scale, principal[1] - y * scale, z * scale] as const;
}
const PLACES: Vec3[] = [
  [0, 0, 0],
  [0.6, 1, 0],
  [0.2, 0.4, 0.3],
];

describe('a view', () => {
  it('leaves a picture as its author has it until it is changed', () => {
    expect(seenFrom(shot, AUTHORS_VIEW)).toEqual(shot);
    expect(isAuthorsView(AUTHORS_VIEW)).toBe(true);
    expect(turnedShare(AUTHORS_VIEW)).toBe(0);
  });

  it('turns about what is in the middle of the picture', () => {
    const { rotation, centre, scale, principal } = shot;
    const [x, y] = [-principal[0] / scale, principal[1] / scale];
    const middle = centre.map(
      (at, k) => at + rotation[k]! * x + rotation[3 + k]! * y
    ) as unknown as Vec3;
    expect(seen(shot, middle).slice(0, 2)).toEqual([expect.closeTo(0), expect.closeTo(0)]);
    for (const view of [turnedBy(AUTHORS_VIEW, 1.1, 0.4), turnedBy(AUTHORS_VIEW, Math.PI, 0)]) {
      const [across, down] = seen(seenFrom(shot, view), middle);
      expect(across).toBeCloseTo(0);
      expect(down).toBeCloseTo(0);
    }
  });

  it('shows what was on the right on the left from behind', () => {
    const behind = seenFrom(shot, turnedBy(AUTHORS_VIEW, Math.PI, 0));
    for (const place of PLACES) {
      const [x, y, z] = seen(shot, place);
      const [across, down, near] = seen(behind, place);
      expect(across).toBeCloseTo(-x);
      expect(down).toBeCloseTo(y);
      expect(near).toBeCloseTo(-z);
    }
    expect(isFromBehind(turnedBy(AUTHORS_VIEW, Math.PI, 0))).toBe(true);
    expect(isFromBehind(turnedBy(AUTHORS_VIEW, 1.5, 0))).toBe(false);
  });

  it('brings the picture closer about the point that is pointed at', () => {
    const at = [80, -40] as const;
    const view = zoomedBy(zoomedBy(AUTHORS_VIEW, 1.7, ...at), 1.3, ...at);
    const close = seenFrom(shot, view);
    for (const place of PLACES) {
      const [x, y] = seen(shot, place);
      const [across, down] = seen(close, place);
      expect(across - at[0]).toBeCloseTo(1.7 * 1.3 * (x - at[0]));
      expect(down - at[1]).toBeCloseTo(1.7 * 1.3 * (y - at[1]));
    }
  });

  it('comes no closer than there is to see, and is in its place again once it is as far off as it was', () => {
    expect(zoomedBy(AUTHORS_VIEW, 100, 0, 0).zoom).toBe(MOST_ZOOM);
    expect(zoomedBy(zoomedBy(AUTHORS_VIEW, 3, 50, 50), 0.1, -20, 9)).toEqual(AUTHORS_VIEW);
  });

  it('goes no further up or down than from straight above or below', () => {
    expect(turnedBy(AUTHORS_VIEW, 0, 9).pitch).toBeLessThan(Math.PI / 2);
    expect(turnedBy(AUTHORS_VIEW, 0, -9).pitch).toBeGreaterThan(-Math.PI / 2);
  });

  it('has the author’s flat picture gone once it is turned a little', () => {
    expect(turnedShare(turnedBy(AUTHORS_VIEW, 0.05, 0))).toBeLessThan(1);
    expect(turnedShare(turnedBy(AUTHORS_VIEW, 0.2, 0))).toBe(1);
  });

  it('goes back the short way round', () => {
    const spun = turnedBy(AUTHORS_VIEW, 2 * Math.PI + 0.3, 0);
    expect(unwound(spun).yaw).toBeCloseTo(0.3);
    expect(betweenViews(unwound(spun), AUTHORS_VIEW, 0.5).yaw).toBeCloseTo(0.15);
    expect(betweenViews(spun, AUTHORS_VIEW, 1)).toBe(AUTHORS_VIEW);
  });
});
