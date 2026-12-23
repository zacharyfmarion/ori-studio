import { describe, expect, it } from 'vitest';
import type { StepFaces } from '../zoom/zoomImprint';
import { flapsOf, pictureCover, pictureFlaps, withFlaps } from './pictureFlaps';
import type { PictureLayers } from './pictureGeometry';

type Ring = [number, number][];
const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const mirroredAt = (ring: Ring, x: number): Ring => ring.map(([u, v]) => [2 * x - u, v]);

/**
 * A strip of three squares, 300 by 100, creased at 100 and at 200: flat at the
 * first crease, and folded at the second, its last square over the middle one.
 */
const PAPER = [rect(0, 0, 100, 100), rect(100, 0, 200, 100), rect(200, 0, 300, 100)];
const FOLDED = [PAPER[0]!, PAPER[1]!, mirroredAt(PAPER[2]!, 200)];
const strip = (patch: Partial<StepFaces> = {}): StepFaces => ({
  kind: 'flat',
  paper: PAPER,
  unspread: FOLDED,
  drawn: FOLDED,
  levels: [0, 1, 0],
  spread: false,
  clipped: false,
  order: [0, 1, 2],
  pieces: [],
  creases: [],
  bounds: { minX: 0, minY: 0, maxX: 200, maxY: 100 },
  epsilon: 0.01,
  ...patch,
});
const boxes = (faces: StepFaces) =>
  pictureFlaps(faces).map((flap) => flap.faces.map(({ box }) => box));

describe('a flat fold’s flaps', () => {
  it('are its faces joined across the creases it leaves flat, and parted where it is folded', () => {
    expect(boxes(strip())).toEqual([
      [
        [0, 0, 0.5, 0.5],
        [0.5, 0, 1, 0.5],
      ],
      [[0.5, 0, 1, 0.5]],
    ]);
  });

  it('paint a face over those it lies on', () => {
    const [sheet, flap] = pictureFlaps(strip());
    expect(flap!.faces[0]!.order).toBeGreaterThan(sheet!.faces[1]!.order);
  });

  it('are where the picture draws them, spread', () => {
    const drawn = [
      FOLDED[0]!,
      FOLDED[1]!,
      FOLDED[2]!.map(([x, y]): [number, number] => [x, y + 10]),
    ];
    const [sheet, flap] = boxes(strip({ drawn, spread: true }));
    expect(sheet![1]).toEqual([0.5, 0, 1, 0.5]);
    expect(flap).toEqual([[0.5, 0.05, 1, 0.55]]);
  });

  it('are one however its corners go round, seen from either side', () => {
    const turned = strip({ unspread: FOLDED.map((ring) => mirroredAt(ring, 100)) });
    expect(pictureFlaps(turned).map(({ faces }) => faces.length)).toEqual([2, 1]);
    const other = PAPER.map((ring) => [...ring].reverse());
    expect(pictureFlaps(strip({ paper: other })).map(({ faces }) => faces.length)).toEqual([2, 1]);
  });
});

describe('a picture’s flaps', () => {
  const layers: PictureLayers = {
    orders: [],
    covers: [pictureCover(rect(0, 0, 1, 1), 0), pictureCover(rect(0, 0, 0.5, 1), 1)],
  };

  it('are the faces it paints, each its own, where it kept none on the paper', () => {
    const painted = layers.covers.map((face) => ({ faces: [face] }));
    expect(flapsOf(layers)).toEqual(painted);
    expect(flapsOf(withFlaps(layers, () => null))).toEqual(painted);
  });

  it('are read once, when they are first asked for', () => {
    let reads = 0;
    const read = withFlaps(layers, () => {
      reads += 1;
      return pictureFlaps(strip());
    });
    expect(reads).toBe(0);
    expect(flapsOf(read)).toBe(flapsOf(read));
    expect(reads).toBe(1);
  });
});
