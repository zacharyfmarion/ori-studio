import { describe, expect, it } from 'vitest';
import type { IndexedSegment } from '../../cp-workspace/picking/lineHitIndex';
import type { PicturePoint } from './annotationModel';
import {
  distanceToDrawnGuide,
  drawnGuideCrossings,
  footOnDrawnGuide,
  guideAcross,
  type DrawnGuide,
  type GuideLine,
} from './pictureGeometry';

const segment = ([ax, ay]: PicturePoint, [bx, by]: PicturePoint): IndexedSegment => ({
  id: 0,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

const near = ([x, y]: PicturePoint) => [expect.closeTo(x, 12), expect.closeTo(y, 12)];

describe('a guide as the picture draws it', () => {
  // x + y = 0.5: the line that folds the frame's top-left corner onto its middle.
  const line: GuideLine = { at: [0.25, 0.25], along: [-0.5, 0.5] };
  const reach = { min: [-1, -1] as PicturePoint, max: [1, 1] as PicturePoint };

  it('runs a line across the reach: one piece, from where it enters the box to where it leaves', () => {
    const [run, ...rest] = guideAcross(line, reach);
    expect(rest).toEqual([]);
    expect(run).toEqual([near([1, -0.5]), near([-0.5, 1])]);
    // However long its `along`, the same run; upright and level lines too; none for a line that misses the box.
    expect(guideAcross({ at: [0.5, 0], along: [30, -30] }, reach)[0]).toEqual([
      near([-0.5, 1]),
      near([1, -0.5]),
    ]);
    expect(guideAcross({ at: [0.2, 0], along: [0, 1] }, reach)).toEqual([
      [near([0.2, -1]), near([0.2, 1])],
    ]);
    expect(guideAcross({ at: [2, 0], along: [0, 1] }, reach)).toEqual([]);
    expect(guideAcross({ at: [0, 0], along: [0, 0] }, reach)).toEqual([]);
  });

  it('drops a point square onto its nearest piece, held to the piece, and says how far off it is', () => {
    const guide = guideAcross(line, reach);
    expect(footOnDrawnGuide(guide, [0.5, 0.5])).toEqual(near([0.25, 0.25]));
    expect(footOnDrawnGuide(guide, [0.4, 0])).toEqual(near([0.45, 0.05]));
    expect(distanceToDrawnGuide(guide, [0.5, 0.5])).toBeCloseTo(0.5 * Math.SQRT1_2, 12);
    expect(distanceToDrawnGuide(guide, [0.1, 0.4])).toBeCloseTo(0, 12);
    // Past the box's right side, the end of the run there.
    expect(footOnDrawnGuide(guide, [3, -2])).toEqual(near([1, -0.5]));
    // A guide that steps: the run nearer the point takes it.
    const stepped: DrawnGuide = [
      [
        [0, 0.5],
        [0.2, 0.3],
      ],
      [
        [0.25, 0.35],
        [0.6, 0],
      ],
    ];
    expect(footOnDrawnGuide(stepped, [0.26, 0.24])).toEqual(near([0.31, 0.29]));
    expect(footOnDrawnGuide(stepped, [0.1, 0.38])).toEqual(near([0.11, 0.39]));
    // Nothing drawn: no foot, and nothing near.
    expect(footOnDrawnGuide([], [0.1, 0.1])).toBeNull();
    expect(distanceToDrawnGuide([], [0.1, 0.1])).toBe(Infinity);
  });

  it('crosses a segment where a piece meets it, and nowhere past either’s ends', () => {
    const guide = guideAcross(line, reach);
    expect(drawnGuideCrossings(guide, segment([0, 0], [1, 0]))).toEqual([near([0.5, 0])]);
    expect(drawnGuideCrossings(guide, segment([0, 0], [0, 1]))).toEqual([near([0, 0.5])]);
    expect(drawnGuideCrossings(guide, segment([0.6, 0], [1, 0]))).toEqual([]);
    // A run that stops short of a segment crosses it nowhere; one that ends on it, there.
    const short: DrawnGuide = [
      [
        [0, 0.5],
        [0.2, 0.3],
      ],
    ];
    expect(drawnGuideCrossings(short, segment([0, 0], [1, 1]))).toEqual([]);
    expect(drawnGuideCrossings(short, segment([0, 0.3], [1, 0.3]))).toEqual([near([0.2, 0.3])]);
  });

  it('crosses no segment parallel to it, nor one that runs along it', () => {
    const guide = guideAcross(line, reach);
    expect(drawnGuideCrossings(guide, segment([0, 1], [1, 0]))).toEqual([]);
    expect(drawnGuideCrossings(guide, segment([0.1, 0.4], [0.4, 0.1]))).toEqual([]);
    // A hair off it either side, as a stored picture keeps a crease along it: along it within the tolerance given.
    const almost = segment([0.1, 0.4004], [0.4, 0.0996]);
    expect(drawnGuideCrossings(guide, almost)).toEqual([near([0.25, 0.25])]);
    expect(drawnGuideCrossings(guide, almost, 1e-3)).toEqual([]);
  });
});
