import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';
import { ballAround, joinPoints, outerPoints } from './foldVideoExtent';

/** A sheet of many corners, half of it caught on its way over, and the tip of a flap standing on it. */
const sheet = Array.from({ length: 41 * 41 }, (_, k): Vec3 => {
  const [x, y] = [(k % 41) / 40, Math.floor(k / 41) / 40];
  return x <= 0.5 ? [x, y, 0] : [0.5 + (x - 0.5) * Math.cos(y * 3), y, (x - 0.5) * Math.sin(y * 3)];
});
const cloud = Float64Array.from([...sheet, [0.2, 0.3, 0.35]].flat());

/** How far points reach along a direction. */
const reach = (points: Float64Array, [x, y, z]: Vec3) => {
  let most = -Infinity;
  for (let at = 0; at < points.length; at += 3)
    most = Math.max(most, x * points[at]! + y * points[at + 1]! + z * points[at + 2]!);
  return most;
};

describe('outerPoints', () => {
  it('keeps a few hundred of many points, which reach as far every way', () => {
    const outer = outerPoints(cloud);
    expect(outer.length / 3).toBeLessThan(700);
    for (let yaw = 0; yaw < 6; yaw += 0.37) {
      for (let pitch = -1.5; pitch < 1.6; pitch += 0.23) {
        const way: Vec3 = [
          Math.cos(yaw) * Math.cos(pitch),
          Math.sin(yaw) * Math.cos(pitch),
          Math.sin(pitch),
        ];
        const short = reach(cloud, way) - reach(outer, way);
        expect(short).toBeGreaterThanOrEqual(0);
        expect(short).toBeLessThan(0.02);
      }
    }
  });

  it('keeps all of a few points', () => {
    const few = cloud.slice(0, 300);
    expect(outerPoints(few)).toEqual(few);
  });
});

describe('ballAround', () => {
  it('holds every point, in a ball hardly larger than the smallest', () => {
    const square = Float64Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0.5, 0.6, 0]);
    const { centre, radius } = ballAround(square);
    for (let at = 0; at < square.length; at += 3) {
      const distance = Math.hypot(
        square[at]! - centre[0],
        square[at + 1]! - centre[1],
        square[at + 2]! - centre[2]
      );
      expect(distance).toBeLessThanOrEqual(radius + 1e-12);
    }
    expect(radius).toBeLessThan(Math.SQRT1_2 * 1.02);
  });
});

describe('joinPoints', () => {
  it('puts clouds one after another', () => {
    expect([...joinPoints([new Float64Array([1, 2, 3]), new Float64Array([4, 5, 6])])]).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
});
