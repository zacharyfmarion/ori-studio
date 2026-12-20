import { describe, expect, it } from 'vitest';
import type { PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import {
  INTO_THE_POCKET,
  landsOffThePocket,
  OFF_THE_POCKET,
  tuckTail,
  type PictureTuckFlap,
} from './foldTuckTail';

const mm = mmInPictureUnits;

/** A fold along y = 0.5: the paper above it lands below it, at its mirror image. */
const LINE: readonly [PicturePoint, PicturePoint] = [
  [0, 0.5],
  [1, 0.5],
];

const box = (x0: number, y0: number, x1: number, y1: number): PicturePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** A flap above the line from y = 0.1, its top corners at its two ends; it lands from y = 0.9 up. */
const FLAP: PictureTuckFlap = {
  corners: [
    [0.2, 0.1],
    [0.8, 0.1],
  ],
  edges: [
    [
      [0.2, 0.1],
      [0.8, 0.1],
    ],
    [
      [0.2, 0.1],
      [0.2, 0.5],
    ],
    [
      [0.8, 0.1],
      [0.8, 0.5],
    ],
  ],
};

const near = (a: PicturePoint, b: PicturePoint, within = 1e-9) =>
  expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(within);

describe('where a tuck’s arrow lands off its pocket', () => {
  it('is past a millimetre outside every ring: in one, on its rim or a hair beside it, the head lands in it', () => {
    const pocket = [box(0.4, 0.8, 0.6, 0.95)];
    expect(OFF_THE_POCKET).toBeCloseTo(mm(1), 12);
    expect(landsOffThePocket([0.5, 0.9], pocket)).toBe(false);
    expect(landsOffThePocket([0.5, 0.8], pocket)).toBe(false);
    expect(landsOffThePocket([0.5, 0.8 - mm(0.5)], pocket)).toBe(false);
    expect(landsOffThePocket([0.5, 0.8 - mm(1.5)], pocket)).toBe(true);
    // No pocket, nothing to land off.
    expect(landsOffThePocket([0.5, 0.8 - mm(1.5)], [])).toBe(false);
  });
});

describe('a tuck’s arrow run into its pocket', () => {
  it('runs from the corner of the flap that goes in, to where the fold lands it', () => {
    const tail = tuckTail(FLAP, LINE, [box(0.15, 0.8, 0.3, 0.95)]);
    expect(tail?.on).toBe('corner');
    near(tail!.at, [0.2, 0.1]);
    near(tail!.image, [0.2, 0.9]);
  });

  it('takes, of the corners that go in, the one that travels farthest', () => {
    const flap: PictureTuckFlap = {
      corners: [
        [0.2, 0.2],
        [0.8, 0.1],
      ],
      edges: [
        [
          [0.2, 0.2],
          [0.8, 0.1],
        ],
      ],
    };
    const tail = tuckTail(flap, LINE, [box(0.15, 0.7, 0.3, 0.95), box(0.7, 0.7, 0.9, 0.95)]);
    near(tail!.at, [0.8, 0.1]);
    near(tail!.image, [0.8, 0.9]);
  });

  it('runs from a point on the flap’s edge where no corner goes in: the middle of the edge that goes in farthest', () => {
    const tail = tuckTail(FLAP, LINE, [box(0.45, 0.85, 0.55, 0.95)]);
    expect(tail?.on).toBe('edge');
    near(tail!.at, [0.5, 0.1], mm(0.2));
    near(tail!.image, [0.5, 0.9], mm(0.2));
  });

  it('lands its head far enough in for its dotted stretch to show, its way going under the paper over the pocket', () => {
    expect(INTO_THE_POCKET).toBeCloseTo(mm(2), 12);
    // A pocket a millimetre deep where the flap goes in: no head lands two in.
    expect(tuckTail(FLAP, LINE, [box(0.15, 0.9 - mm(1), 0.3, 0.95)])).toBeNull();
    // The corner's way in runs along the pocket's side, the landed flap's own edge square to the fold line, and never
    // goes under the paper over it: the arrow runs from the edge beside it, whose way does.
    const along = tuckTail(FLAP, LINE, [box(0.2, 0.8, 0.3, 0.9)]);
    expect(along?.on).toBe('edge');
    near(along!.at, [0.25, 0.1], mm(0.2));
    near(along!.image, [0.25, 0.9], mm(0.2));
    // A way into the pocket's corner, between its sides, goes in, its head on the rim.
    const between = tuckTail({ corners: [[0.2, 0.1]], edges: [] }, LINE, [
      [
        [0.1, 0.8],
        [0.3, 0.8],
        [0.2, 0.9],
      ],
    ]);
    expect(between?.on).toBe('corner');
    near(between!.image, [0.2, 0.9]);
  });

  it('is nowhere where none of the flap as drawn goes in', () => {
    expect(tuckTail(FLAP, LINE, [box(0.85, 0.6, 0.95, 0.95)])).toBeNull();
    expect(tuckTail(FLAP, LINE, [])).toBeNull();
  });
});
