import { describe, expect, it } from 'vitest';
import { FOLD_SEEN_HALVINGS, FOLD_SEEN_SAMPLES, foldSeenRuns } from './foldSeenRuns';

/**
 * Where along a line on a 3D state's paper the eye sees it (`foldSeenRuns`):
 * what a plane's landmark lines keep and what Repeat's axes draw.
 */
describe('where along a line the eye sees it', () => {
  /** How near a change between two samples is placed: a sixteenth of a sample's gap along [0, 1]. */
  const within = 1 / FOLD_SEEN_SAMPLES / 2 ** FOLD_SEEN_HALVINGS;

  it('keeps the whole stretch where every sample is seen, and none where none is', () => {
    expect(foldSeenRuns(() => true, 0.2, 0.9)).toEqual([[0.2, 0.9]]);
    expect(foldSeenRuns(() => false, 0, 1)).toEqual([]);
  });

  it('narrows each change between two samples down by halving', () => {
    const runs = foldSeenRuns((t) => t < 0.3 || t > 0.62, 0, 1);
    expect(runs).toHaveLength(2);
    const [first, second] = runs;
    expect(first![0]).toBe(0);
    expect(Math.abs(first![1] - 0.3)).toBeLessThan(within);
    expect(Math.abs(second![0] - 0.62)).toBeLessThan(within);
    expect(second![1]).toBe(1);
  });

  it('starts a run where the line comes out from behind other paper, and misses a cover narrower than a sample’s gap', () => {
    const [run, ...more] = foldSeenRuns((t) => t > 0.41, 0, 1);
    expect(more).toEqual([]);
    expect(Math.abs(run![0] - 0.41)).toBeLessThan(within);
    expect(run![1]).toBe(1);
    // Covered between two samples (0.5 and 0.625): no sample sees the change.
    expect(foldSeenRuns((t) => t < 0.52 || t > 0.6, 0, 1)).toEqual([[0, 1]]);
  });

  it('meets a cover however narrow when told where what covers the line can change, its edges there exactly', () => {
    const covered = (t: number) => t < 0.52 || t > 0.53;
    expect(foldSeenRuns(covered, 0, 1, [0.53, 0.52])).toEqual([
      [0, 0.52],
      [0.53, 1],
    ]);
    // Places off the stretch, or one place named twice, change nothing; none named, sampled evenly as ever.
    expect(foldSeenRuns(covered, 0, 1, [-1, 0.52, 0.52, 0.53, 2])).toEqual([
      [0, 0.52],
      [0.53, 1],
    ]);
    expect(foldSeenRuns(covered, 0, 1, [])).toEqual([[0, 1]]);
    // A change at no place named is narrowed down as ever.
    const [run] = foldSeenRuns((t) => t > 0.41, 0, 1, [0.7]);
    expect(Math.abs(run![0] - 0.41)).toBeLessThan(within);
  });
});
