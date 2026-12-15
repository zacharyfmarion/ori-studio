import { describe, expect, it } from 'vitest';
import {
  NO_ERASE_TARGETS,
  cpEraseBoxTargets,
  cpEraseClickTargets,
  cpEraseTakesAny,
  sameEraseTargets,
} from './eraseTargets';
import type { ConvexQuad } from '../picking/convexQuad';

const at = (x: number, y: number) => ({ x, y });

/** One-based ids: 1 edge, 2 mountain, 3 valley, 4 aux. */
const LINES = [
  { a: at(0, 0), b: at(100, 0), color: 'Black0' },
  { a: at(0, 20), b: at(100, 20), color: 'Red1' },
  { a: at(0, 40), b: at(100, 40), color: 'Blue2' },
  { a: at(0, 60), b: at(100, 60), color: 'Cyan3' },
];

const line = (id: number) => ({ kind: 'line', id }) as const;

describe('cpEraseClickTargets', () => {
  it('takes the line under the cursor when it is of the type the eraser takes', () => {
    expect(cpEraseClickTargets(line(2), LINES, 'Any')).toEqual({ lineIds: [2], circleIds: [] });
    expect(cpEraseClickTargets(line(2), LINES, 'Mountain')).toEqual({
      lineIds: [2],
      circleIds: [],
    });
    expect(cpEraseClickTargets(line(3), LINES, 'MountainAndValley').lineIds).toEqual([3]);
    expect(cpEraseClickTargets(line(1), LINES, 'Edge').lineIds).toEqual([1]);
    expect(cpEraseClickTargets(line(4), LINES, 'Aux').lineIds).toEqual([4]);
  });

  it('takes nothing when the line under the cursor is of another type', () => {
    expect(cpEraseClickTargets(line(2), LINES, 'Aux')).toBe(NO_ERASE_TARGETS);
    expect(cpEraseClickTargets(line(4), LINES, 'MountainAndValley')).toBe(NO_ERASE_TARGETS);
    expect(cpEraseClickTargets(line(1), LINES, 'Valley')).toBe(NO_ERASE_TARGETS);
  });

  it('takes a circle only when it takes any type', () => {
    const circle = { kind: 'circle', id: 1 } as const;
    expect(cpEraseClickTargets(circle, LINES, 'Any')).toEqual({ lineIds: [], circleIds: [1] });
    expect(cpEraseClickTargets(circle, LINES, 'Aux')).toBe(NO_ERASE_TARGETS);
  });

  it('never takes a point, and takes nothing off a miss or a stale id', () => {
    expect(cpEraseClickTargets({ kind: 'point', id: 1 }, LINES, 'Any')).toBe(NO_ERASE_TARGETS);
    expect(cpEraseClickTargets(null, LINES, 'Any')).toBe(NO_ERASE_TARGETS);
    expect(cpEraseClickTargets(line(9), LINES, 'Any')).toBe(NO_ERASE_TARGETS);
  });
});

describe('cpEraseTakesAny', () => {
  it('says whether an erase takes a line or a circle', () => {
    expect(cpEraseTakesAny(NO_ERASE_TARGETS)).toBe(false);
    expect(cpEraseTakesAny({ lineIds: [3], circleIds: [] })).toBe(true);
    expect(cpEraseTakesAny({ lineIds: [], circleIds: [1] })).toBe(true);
  });
});

/** An axis-aligned box from its two opposite corners, in perimeter order. */
const box = (x0: number, y0: number, x1: number, y1: number): ConvexQuad => [
  at(x0, y0),
  at(x0, y1),
  at(x1, y1),
  at(x1, y0),
];

describe('cpEraseBoxTargets', () => {
  /** Centre (50, 130), radius 20: its ring spans y 110–150. */
  const CIRCLES = [{ x: 50, y: 130, r: 20 }];

  it('takes every line the box crosses or holds, whatever its type, under Any', () => {
    // Crosses the mountain and the valley; holds nothing else.
    expect(cpEraseBoxTargets(box(40, 10, 60, 50), LINES, CIRCLES, 'Any')).toEqual({
      lineIds: [2, 3],
      circleIds: [],
    });
    // A line wholly inside the box counts as well.
    const inside = [{ a: at(45, 30), b: at(55, 30), color: 'Red1' }];
    expect(cpEraseBoxTargets(box(40, 10, 60, 50), inside, [], 'Any').lineIds).toEqual([1]);
  });

  it('takes only the lines of the type it erases, and no circle, under any other type', () => {
    const everything = box(-10, -10, 110, 160);
    expect(cpEraseBoxTargets(everything, LINES, CIRCLES, 'MountainAndValley')).toEqual({
      lineIds: [2, 3],
      circleIds: [],
    });
    expect(cpEraseBoxTargets(everything, LINES, CIRCLES, 'Aux')).toEqual({
      lineIds: [4],
      circleIds: [],
    });
    expect(cpEraseBoxTargets(everything, LINES, CIRCLES, 'Any')).toEqual({
      lineIds: [1, 2, 3, 4],
      circleIds: [1],
    });
  });

  it('takes a circle its box crosses the ring of, or holds the centre of', () => {
    // Across the ring's top.
    expect(cpEraseBoxTargets(box(40, 105, 60, 115), [], CIRCLES, 'Any').circleIds).toEqual([1]);
    // Wholly inside the ring, around the centre: the kernel takes it too.
    expect(cpEraseBoxTargets(box(45, 125, 55, 135), [], CIRCLES, 'Any').circleIds).toEqual([1]);
    // Inside the ring but off the centre: neither.
    expect(cpEraseBoxTargets(box(52, 125, 56, 129), [], CIRCLES, 'Any')).toBe(NO_ERASE_TARGETS);
  });

  it('takes nothing from a box that touches nothing', () => {
    expect(cpEraseBoxTargets(box(200, 200, 220, 220), LINES, CIRCLES, 'Any')).toBe(
      NO_ERASE_TARGETS
    );
  });
});

describe('sameEraseTargets', () => {
  it('compares what two erases take, line for line and circle for circle', () => {
    expect(sameEraseTargets(NO_ERASE_TARGETS, { lineIds: [], circleIds: [] })).toBe(true);
    expect(
      sameEraseTargets({ lineIds: [1, 2], circleIds: [] }, { lineIds: [1, 2], circleIds: [] })
    ).toBe(true);
    expect(sameEraseTargets({ lineIds: [1], circleIds: [] }, { lineIds: [2], circleIds: [] })).toBe(
      false
    );
    expect(sameEraseTargets({ lineIds: [], circleIds: [1] }, NO_ERASE_TARGETS)).toBe(false);
  });
});
