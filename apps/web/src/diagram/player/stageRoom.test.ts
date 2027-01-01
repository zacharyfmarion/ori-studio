import { describe, expect, it } from 'vitest';
import { IDENTITY } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { boxOf, freeOf, roomFor } from './stageRoom';

const size = { width: 400, height: 300 };
const shot: FoldVideoShot = {
  rotation: IDENTITY,
  centre: [1, 1, 0],
  radius: 1,
  scale: 100,
  principal: [10, 0],
};

describe('the room a picture has', () => {
  it('is told from what its places take up, in pixels from the middle', () => {
    expect(boxOf(shot, [0, 0, 0, 2, 1.5, 4])).toEqual({
      left: -90,
      right: 110,
      top: -50,
      bottom: 100,
    });
  });

  it('makes a picture smaller only where it would leave the stage', () => {
    expect(roomFor({ left: -90, right: 90, top: -50, bottom: 50 }, size)).toBe(1);
    const room = roomFor({ left: -90, right: 382, top: -50, bottom: 50 }, size);
    expect(room * 382).toBeCloseTo(200 - 9);
  });
});

describe('what is left of a stage', () => {
  it('is what lies beside the thing over its right', () => {
    expect(freeOf(size, 0)).toEqual(size);
    expect(freeOf(size, 160)).toEqual({ width: 240, height: 300 });
    expect(freeOf(size, 900).width).toBeGreaterThan(0);
  });
});
