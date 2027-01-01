import { describe, expect, it } from 'vitest';
import { IDENTITY } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { besideCover, boxOf, roomFor } from './stageRoom';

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

describe('a picture beside something that lies over the stage', () => {
  const box = { left: -60, right: 60, top: -50, bottom: 50 };

  it('stays where it is while there is nothing', () => {
    expect(besideCover([box], 0, size)).toEqual({ zoom: 1, x: 0 });
  });

  it('goes to the middle of what is left, as large as it was', () => {
    expect(besideCover([box], 160, size)).toEqual({ zoom: 1, x: -80 });
  });

  it('is smaller where there is too little left, and keeps clear on both sides', () => {
    const { zoom, x } = besideCover([box], 320, size);
    expect(zoom).toBeLessThan(1);
    expect(zoom * box.left + x).toBeGreaterThanOrEqual(-200);
    expect(zoom * box.right + x).toBeLessThanOrEqual(200 - 320);
  });

  it('has a close-up, which has no sides of its own, in what is left too', () => {
    const { zoom, x } = besideCover([], 200, size);
    expect(zoom).toBeLessThan(1);
    expect(x).toBeLessThan(0);
  });
});
