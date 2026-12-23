import { describe, expect, it } from 'vitest';
import { displayToOrbitDirection, pointerInDrawnFrame } from './roomCamera';

/**
 * The room's camera (`roomCamera.ts`). Its orbit's turn of the display frame
 * is pinned against Fold's home camera and named views in
 * `fold/canvas/placed/foldPlacedCamera.test.ts`, which this core's tests may
 * not import (`implementation-plans/pose-floor-rotation.md`, L17).
 */
describe('the orbit camera at the top view', () => {
  it('names the display z as the cube’s Top: the frame the camera’s angles turn in', () => {
    expect(displayToOrbitDirection([0, 0, 1])).toEqual([0, 1, 0]);
    expect(displayToOrbitDirection([1, 0, 0])).toEqual([1, 0, 0]);
  });
});

describe('pointerInDrawnFrame', () => {
  it('maps a client point into the frame the worker drew, whose pixels can be fewer than asked', () => {
    const box = { left: 100, top: 50, width: 450, height: 300 };
    // Asked for 900 × 600 device px; the shared buffer clamped it to 600 × 400.
    expect(pointerInDrawnFrame({ x: 325, y: 200 }, box, { width: 600, height: 400 })).toEqual({
      x: 300,
      y: 200,
    });
    expect(pointerInDrawnFrame({ x: 100, y: 50 }, box, { width: 600, height: 400 })).toEqual({
      x: 0,
      y: 0,
    });
    expect(pointerInDrawnFrame({ x: 550, y: 350 }, box, { width: 900, height: 600 })).toEqual({
      x: 900,
      y: 600,
    });
    expect(
      pointerInDrawnFrame({ x: 1, y: 1 }, { ...box, width: 0 }, { width: 10, height: 10 })
    ).toBeNull();
  });
});
