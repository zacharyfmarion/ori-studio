import { describe, expect, it } from 'vitest';
import { shaderScreenPoint } from '@treemaker/origami-simulator/testing';
import { cameraOf, flapOver, shotOf } from './foldMovingPaper.testSupport';
import { foldVideoPlacePixel } from './foldVideoProgram';

const size = { width: 1080, height: 1350 };

describe('where a place in the plane of a drawing is drawn', () => {
  it.each([
    ['from straight above', { up: 90 }],
    ['leaning away', { up: 35, round: 30 }],
    ['from behind', { up: -50, round: -20 }],
  ])('is where the painter has that place of paper seen %s', (_, seen) => {
    const shot = { ...shotOf(flapOver(), size, seen), principal: [40, -90] as const };
    for (const [u, v] of [
      [0, 0],
      [0.3, 0.8],
      [1.3, -0.2],
    ] as const) {
      const [x, y, far] = foldVideoPlacePixel(shot, u, v);
      const painted = shaderScreenPoint([u, v, 0], cameraOf(shot, size), {
        perspectiveDepth: true,
      });
      expect(size.width / 2 + x / far).toBeCloseTo(painted.x, 2);
      expect(size.height / 2 - y / far).toBeCloseTo(painted.y, 2);
    }
  });
});
