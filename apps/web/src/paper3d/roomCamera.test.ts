import { describe, expect, it } from 'vitest';
import { displayToOrbitDirection } from './roomCamera';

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
