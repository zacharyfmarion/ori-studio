import { describe, expect, it } from 'vitest';
import { halfFoldKernelScene, halfFoldOnSheetKernelScene } from './capture.fixtures';
import { foldedOrderOfScene } from './stepFoldedOrder';

describe('foldedOrderOfScene', () => {
  // A 100 by 100 sheet folded in half, its near half (face 0) front up over its far one.
  const halved = {
    width: 100,
    height: 100,
    faces: [
      {
        frontUp: true,
        ring: [
          [-50, -50],
          [50, -50],
          [50, 0],
          [-50, 0],
        ],
      },
      {
        frontUp: false,
        ring: [
          [-50, 50],
          [50, 50],
          [50, 0],
          [-50, 0],
        ],
      },
    ],
    pairs: Uint32Array.of(0, 1),
  };

  it('names each face by its outline on the paper, and what lies over what', () => {
    expect(foldedOrderOfScene(halfFoldOnSheetKernelScene())).toEqual(halved);
  });

  it('reads one order from either side of the fold', () => {
    expect(foldedOrderOfScene(halfFoldOnSheetKernelScene({ flipped: true }))).toEqual(halved);
  });

  it('has none for a fold that names nothing on its paper', () => {
    expect(foldedOrderOfScene(halfFoldKernelScene())).toBeNull();
  });
});
