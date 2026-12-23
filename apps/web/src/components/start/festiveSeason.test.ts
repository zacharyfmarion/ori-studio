import { describe, expect, it } from 'vitest';
import { isFestiveSeason } from './festiveSeason';

describe('isFestiveSeason', () => {
  it.each([
    ['the last evening of November', new Date(2026, 10, 30, 23, 59), false],
    ['the first minute of December', new Date(2026, 11, 1), true],
    ['Christmas Day', new Date(2026, 11, 25, 12), true],
    ['New Year’s Eve', new Date(2026, 11, 31, 23, 59), true],
    ['New Year’s Day', new Date(2027, 0, 1), true],
    ['the last evening of the twelve days', new Date(2027, 0, 6, 23, 59), true],
    ['the morning after', new Date(2027, 0, 7), false],
    ['the middle of the year', new Date(2027, 5, 15), false],
  ])('on %s', (_day, date, up) => {
    expect(isFestiveSeason(date)).toBe(up);
  });
});
