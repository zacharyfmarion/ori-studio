import { describe, expect, it } from 'vitest';
import type { Point } from './geometry';
import { tiledLoops, tiledOutline } from './tiledOutline';

const TOLERANCE = 1e-9;

const square = (x: number, y: number, side = 1): Point[] => [
  { x, y },
  { x: x + side, y },
  { x: x + side, y: y + side },
  { x, y: y + side },
];

/** The area a ring fills nonzero: its signed area, a hole joined to it counted against it. */
function filled(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}

/** A ring's corners as `x,y` strings, sorted: the same set whichever corner it starts at. */
const cornersOf = (ring: readonly Point[]) =>
  ring.map(({ x, y }) => `${+x.toFixed(9)},${+y.toFixed(9)}`).sort();

describe('tiledOutline', () => {
  it('makes two squares that share an edge one rectangle, its corners on the straight runs dropped', () => {
    const [ring, ...rest] = tiledOutline([square(0, 0), square(1, 0)], TOLERANCE);
    expect(rest).toEqual([]);
    expect(cornersOf(ring!)).toEqual(['0,0', '0,1', '2,0', '2,1']);
    expect(filled(ring!)).toBeCloseTo(2, 12);
  });

  it('cancels an edge shared in part with each of two smaller pieces', () => {
    // One square beside two half-height ones: its right edge meets their corner mid-way.
    const pieces = [
      square(0, 0),
      [
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 0.5 },
        { x: 1, y: 0.5 },
      ],
      [
        { x: 1, y: 0.5 },
        { x: 2, y: 0.5 },
        { x: 2, y: 1 },
        { x: 1, y: 1 },
      ],
    ];
    const rings = tiledOutline(pieces, TOLERANCE);
    expect(rings).toHaveLength(1);
    expect(cornersOf(rings[0]!)).toEqual(['0,0', '0,1', '2,0', '2,1']);
  });

  it('takes pieces either way round and runs its ring counter-clockwise', () => {
    const [ring] = tiledOutline([[...square(0, 0)].reverse(), square(0, 1)], TOLERANCE);
    expect(filled(ring!)).toBeCloseTo(2, 12);
  });

  it('keeps two parts that meet only at a corner two rings', () => {
    const rings = tiledOutline([square(0, 0), square(1, 1)], TOLERANCE);
    expect(rings).toHaveLength(2);
    expect(rings.map(filled).map((area) => +area.toFixed(9))).toEqual([1, 1]);
  });

  it('joins a hole to the ring round it, so the ring fills the region and not the hole', () => {
    // Three by three with the middle missing.
    const pieces: Point[][] = [];
    for (let x = 0; x < 3; x += 1) {
      for (let y = 0; y < 3; y += 1) if (x !== 1 || y !== 1) pieces.push(square(x, y));
    }
    const rings = tiledOutline(pieces, TOLERANCE);
    expect(rings).toHaveLength(1);
    expect(filled(rings[0]!)).toBeCloseTo(8, 9);
    // As loops they are two, the hole's the other way round.
    const loops = tiledLoops(pieces, TOLERANCE).map(filled);
    expect(loops.sort((a, b) => a - b).map((area) => +area.toFixed(9))).toEqual([-1, 9]);
  });

  it('takes corners that differ by roundoff as one', () => {
    const nudged = square(1, 0).map(({ x, y }) => ({ x: x + 1e-12, y: y - 1e-12 }));
    const rings = tiledOutline([square(0, 0), nudged], TOLERANCE);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(4);
  });

  it('gives nothing for no pieces, or pieces that close no area', () => {
    expect(tiledOutline([], TOLERANCE)).toEqual([]);
    expect(
      tiledOutline(
        [
          [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 2, y: 0 },
          ],
        ],
        TOLERANCE
      )
    ).toEqual([]);
  });
});
