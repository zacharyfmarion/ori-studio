import { describe, expect, it } from 'vitest';
import type { FoldIsometry, FoldScene } from '../../fold/engine/foldEngineWire';
import type { Point } from '../../lib/geometry';
import { tuckPocket } from './foldTuckPocket';

/** A unit square cell from `x` along, its stack top to bottom. */
const cell = (x: number, stack: number[]) => ({
  polygon: [
    { x, y: 0 },
    { x: x + 1, y: 0 },
    { x: x + 1, y: 1 },
    { x, y: 1 },
  ],
  faces_top_to_bottom: stack,
});

/** A landed state of cells only: all the pocket reads. */
const landed = (...subfaces: ReturnType<typeof cell>[]) =>
  ({ sheet: 4, subfaces }) as unknown as FoldScene;

/** Faces 1 and 3 are the flap the fold moved; 0, 2 and 4 stay still. */
const still = (face: number) => face % 2 === 0;
const IDENTITY: FoldIsometry = [1, 0, 0, 0, 1, 0];

/** A ring's corners, sorted, to compare outlines whatever corner they start at. */
const corners = (ring: readonly Point[]) =>
  ring.map(({ x, y }) => `${x.toFixed(6)},${y.toFixed(6)}`).sort();

describe('a tuck’s pocket', () => {
  it('is where paper that stays still lies over the flap, from each side, joined into one outline', () => {
    const pocket = tuckPocket(
      landed(
        // Tucked under a layer that stays, over another.
        cell(0, [0, 1, 2]),
        // The flap on top, over paper that stays: in the pocket only seen from the back.
        cell(1, [1, 2]),
        // The flap alone, two of its layers: its own layers are no pocket.
        cell(2, [1, 3]),
        // Paper the fold leaves alone.
        cell(3, [0, 2])
      ),
      IDENTITY,
      still
    );
    expect(pocket?.front.map(corners)).toEqual([corners(cell(0, []).polygon)]);
    // From the back the first two cells are one area, the square between them gone.
    expect(pocket?.back.map(corners)).toEqual([
      corners([
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 1 },
        { x: 0, y: 1 },
      ]),
    ]);
  });

  it('is placed in the frame of the state the fold folds from', () => {
    const turned: FoldIsometry = [0, -1, 10, 1, 0, 0];
    const pocket = tuckPocket(landed(cell(0, [0, 1, 2])), turned, still);
    expect(pocket?.front.map(corners)).toEqual([
      corners([
        { x: 10, y: 0 },
        { x: 10, y: 1 },
        { x: 9, y: 1 },
        { x: 9, y: 0 },
      ]),
    ]);
  });

  it('is none where the flap lands on top with nothing over it, from either side', () => {
    expect(
      tuckPocket(landed(cell(0, [1, 3]), cell(1, [3]), cell(2, [0, 2])), IDENTITY, still)
    ).toBe(null);
    // Its own layers over a lower one of them, the flap on top of paper that stays: still none from the front.
    expect(tuckPocket(landed(cell(0, [1, 3, 2])), IDENTITY, still)?.front).toEqual([]);
  });
});
