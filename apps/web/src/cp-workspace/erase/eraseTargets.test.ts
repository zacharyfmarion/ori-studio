import { describe, expect, it } from 'vitest';
import { NO_ERASE_TARGETS, cpEraseClickTargets, cpEraseTakesAny } from './eraseTargets';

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
