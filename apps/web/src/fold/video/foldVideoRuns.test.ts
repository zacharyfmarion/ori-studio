import { describe, expect, it } from 'vitest';
import type { FoldVideoRange } from './foldVideo';
import { foldVideoRuns } from './foldVideoRuns';

/** The runs, each as how many steps it is. */
const lengths = (sizes: readonly number[]) =>
  foldVideoRuns(sizes).map(({ first, last }) => last - first + 1);

describe('foldVideoRuns', () => {
  it('keeps steps of one size together, and has none for a video of none', () => {
    expect(foldVideoRuns([])).toEqual([]);
    expect(foldVideoRuns([500])).toEqual([{ first: 0, last: 0 }]);
    expect(lengths([500, 480, 510, 490, 505, 520])).toEqual([6]);
  });

  it('draws a few steps smaller rather than changing size for them', () => {
    expect(lengths([500, 250, 500, 250, 500])).toEqual([5]);
    expect(lengths([500, 250])).toEqual([2]);
    expect(lengths([500, 500, 500, 400])).toEqual([4]);
  });

  it('changes size where many steps would be drawn much smaller than they could be', () => {
    expect(lengths([250, 250, 500, 500])).toEqual([2, 2]);
    expect(lengths([500, 500, 500, 500, 250, 250, 1000, 1000, 1000, 1000])).toEqual([4, 2, 4]);
  });

  it('changes size freely where a step starts anew', () => {
    const anew = [false, true, true, false];
    expect(foldVideoRuns([500, 400, 100, 110], anew)).toEqual([
      { first: 0, last: 0 },
      { first: 1, last: 1 },
      { first: 2, last: 3 },
    ]);
  });

  it('covers every step once, in order', () => {
    const sizes = Array.from({ length: 60 }, (_, k) => 300 * (1.5 + Math.sin(k * 1.7)) * 1.03 ** k);
    let next = 0;
    for (const { first, last } of foldVideoRuns(sizes) as FoldVideoRange[]) {
      expect(first).toBe(next);
      expect(last).toBeGreaterThanOrEqual(first);
      next = last + 1;
    }
    expect(next).toBe(sizes.length);
  });
});
