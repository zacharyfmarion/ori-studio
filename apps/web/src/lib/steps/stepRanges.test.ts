import { createInstance, type TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { formatStepRanges } from './stepRanges';

/** English, from the inline defaults: plurals resolved as the app resolves them. */
function englishT(): TFunction {
  const instance = createInstance();
  void instance.init({ lng: 'en', resources: {}, initImmediate: false });
  return instance.t.bind(instance) as TFunction;
}

const t = englishT();

describe('formatStepRanges', () => {
  it('names one step by its number', () => {
    expect(formatStepRanges([7], 0, t)).toBe('Step 7');
  });

  it('lists steps as runs, in order, each once', () => {
    expect(formatStepRanges([6, 7, 8, 10], 0, t)).toBe('Steps 6–8, 10');
    expect(formatStepRanges([10, 8, 6, 7, 7], 0, t)).toBe('Steps 6–8, 10');
    expect(formatStepRanges([3, 5], 0, t)).toBe('Steps 3, 5');
    expect(formatStepRanges([1, 3, 5], 0, t)).toBe('Steps 1, 3, 5');
  });

  it('counts the steps past three runs', () => {
    expect(formatStepRanges([1, 3, 5, 7], 0, t)).toBe('4 steps');
    expect(formatStepRanges([1, 2, 3, 5, 7, 9, 10, 11, 12, 13, 14, 20], 0, t)).toBe('12 steps');
  });

  it('adds the turns, which have no number, and names turns alone by their count', () => {
    expect(formatStepRanges([6, 7, 8, 10], 1, t)).toBe('Steps 6–8, 10 · 1 turn');
    expect(formatStepRanges([7], 2, t)).toBe('Step 7 · 2 turns');
    expect(formatStepRanges([1, 3, 5, 7], 2, t)).toBe('4 steps · 2 turns');
    expect(formatStepRanges([], 2, t)).toBe('2 turns');
    expect(formatStepRanges([], 1, t)).toBe('1 turn');
  });

  it('says nothing for nothing', () => {
    expect(formatStepRanges([], 0, t)).toBe('');
  });
});
