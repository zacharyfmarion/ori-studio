import { describe, expect, it } from 'vitest';
import type { IndexedSegment } from '../../cp-workspace/picking/lineHitIndex';
import type { PicturePoint } from './annotationModel';
import {
  distanceToGuide,
  footOnGuide,
  footWithin,
  guideCrossing,
  type GuideLine,
} from './pictureGeometry';

const segment = ([ax, ay]: PicturePoint, [bx, by]: PicturePoint): IndexedSegment => ({
  id: 0,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

const near = ([x, y]: PicturePoint) => [expect.closeTo(x, 12), expect.closeTo(y, 12)];

describe('a guide line: a line without ends', () => {
  // x + y = 0.5: the line that folds the frame's top-left corner onto its middle.
  const guide: GuideLine = { at: [0.25, 0.25], along: [-0.5, 0.5] };

  it('drops a point square onto it, and says how far off it the point is', () => {
    expect(footOnGuide(guide, [0.5, 0.5])).toEqual(near([0.25, 0.25]));
    expect(footOnGuide(guide, [0.4, 0])).toEqual(near([0.45, 0.05]));
    expect(distanceToGuide(guide, [0.5, 0.5])).toBeCloseTo(0.5 * Math.SQRT1_2, 12);
    expect(distanceToGuide(guide, [0.1, 0.4])).toBeCloseTo(0, 12);
    // However long its `along`, the same line.
    const longer: GuideLine = { at: [0.5, 0], along: [-30, 30] };
    expect(footOnGuide(longer, [0.4, 0])).toEqual(near([0.45, 0.05]));
    expect(distanceToGuide(longer, [0.5, 0.5])).toBeCloseTo(0.5 * Math.SQRT1_2, 12);
  });

  it('crosses a segment where it meets it, and nowhere past the segment’s ends', () => {
    expect(guideCrossing(guide, segment([0, 0], [1, 0]))).toEqual(near([0.5, 0]));
    expect(guideCrossing(guide, segment([0, 0], [0, 1]))).toEqual(near([0, 0.5]));
    expect(guideCrossing(guide, segment([0.6, 0], [1, 0]))).toBeNull();
  });

  it('crosses no segment parallel to it, nor one that runs along it', () => {
    expect(guideCrossing(guide, segment([0, 1], [1, 0]))).toBeNull();
    expect(guideCrossing(guide, segment([0.1, 0.4], [0.4, 0.1]))).toBeNull();
    // A hair off it either side, as a stored picture keeps a crease along it: along it within the tolerance given.
    const almost = segment([0.1, 0.4004], [0.4, 0.0996]);
    expect(guideCrossing(guide, almost)).toEqual(near([0.25, 0.25]));
    expect(guideCrossing(guide, almost, 1e-3)).toBeNull();
  });

  it('keeps a foot within the reach on the line: the end of its run across the box', () => {
    const reach = { min: [-1, -1] as PicturePoint, max: [1, 1] as PicturePoint };
    expect(footWithin(guide, [0.4, 0], reach)).toEqual(near([0.45, 0.05]));
    // Past the box's right side, where the line leaves it at (1, -0.5).
    expect(footWithin(guide, [3, -2], reach)).toEqual(near([1, -0.5]));
    expect(footWithin(guide, [-3, 4], reach)).toEqual(near([-0.5, 1]));
    // A line that misses the box: the foot, as it is.
    const outside: GuideLine = { at: [2, 0], along: [0, 1] };
    expect(footWithin(outside, [0, 0.3], reach)).toEqual(near([2, 0.3]));
  });
});
