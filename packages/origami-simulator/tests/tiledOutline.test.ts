import { describe, expect, it } from 'vitest';
import { tiledOutline } from '../src/tiledOutline.js';

type Ring = [number, number][];

const areaOf = (ring: readonly (readonly [number, number])[]) =>
  ring.reduce((sum, [x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length]!;
    return sum + (x * v - u * y) / 2;
  }, 0);

const box = (x: number, y: number, width: number, height: number): Ring => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];

describe('the outline of pieces that tile a region', () => {
  it('is one ring round pieces that meet', () => {
    const [ring, ...rest] = tiledOutline([box(0, 0, 10, 10), box(10, 0, 10, 10)]);
    expect(rest).toEqual([]);
    expect(ring).toHaveLength(4);
    expect(areaOf(ring!)).toBeCloseTo(200, 9);
  });

  it('joins sides that match only to rounding', () => {
    const outline = tiledOutline([box(0, 0, 10, 10), box(10 + 3e-9, 1e-9, 10, 10)]);
    expect(outline.map((ring) => ring.length)).toEqual([4]);
  });

  it('joins a side one piece has whole and its neighbours have in parts', () => {
    const outline = tiledOutline([box(0, 0, 10, 30), box(10, 0, 10, 12), box(10, 12, 10, 18)]);
    expect(outline.map((ring) => ring.length)).toEqual([4]);
    expect(areaOf(outline[0]!)).toBeCloseTo(600, 9);
  });

  it('is a second ring round a hole', () => {
    const outline = tiledOutline([
      box(0, 0, 30, 10),
      box(0, 10, 10, 10),
      box(20, 10, 10, 10),
      box(0, 20, 30, 10),
    ]);
    expect(outline.map((ring) => ring.length)).toEqual([4, 4]);
    // The hole runs the other way, so the two add up to what the pieces cover.
    expect(outline.reduce((sum, ring) => sum + areaOf(ring), 0)).toBeCloseTo(800, 9);
  });

  it('covers no more and no less where pieces touch at a corner', () => {
    const outline = tiledOutline([box(0, 0, 10, 10), box(10, 10, 10, 10)]);
    expect(outline.reduce((sum, ring) => sum + areaOf(ring), 0)).toBeCloseTo(200, 9);
  });

  it('keeps a corner that has another a hair from it, wherever the ring starts', () => {
    // A box with a corner cut off, by far less than a corner is told by.
    const cut: Ring = [
      [0, 0],
      [100, 0],
      [100, 49.999],
      [99.999, 50],
      [0, 50],
    ];
    for (let start = 0; start < cut.length; start += 1) {
      const [ring] = tiledOutline([[...cut.slice(start), ...cut.slice(0, start)]]);
      expect(areaOf(ring!)).toBeCloseTo(5000, 0);
    }
  });

  it('leaves out what rounding leaves between two pieces', () => {
    expect(
      tiledOutline([
        [
          [0, 0],
          [100, 0],
          [100, 5e-6],
        ],
      ])
    ).toEqual([]);
  });
});
