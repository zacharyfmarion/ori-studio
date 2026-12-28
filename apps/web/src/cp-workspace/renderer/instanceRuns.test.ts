import { describe, expect, it } from 'vitest';
import { instanceRuns } from './instanceRuns';

describe('instanceRuns', () => {
  it('is empty for no instances', () => {
    expect(instanceRuns([])).toEqual([]);
  });

  it('sorts, drops repeats and joins neighbours', () => {
    expect(instanceRuns([7, 5, 6, 6, 5], 0)).toEqual([{ first: 5, count: 3 }]);
  });

  it('joins runs a short gap apart and keeps far ones apart', () => {
    // 10 → 14 leaves 3 instances between: joined under a gap of 3, not of 2.
    expect(instanceRuns([10, 14, 100], 3)).toEqual([
      { first: 10, count: 5 },
      { first: 100, count: 1 },
    ]);
    expect(instanceRuns([10, 14, 100], 2)).toEqual([
      { first: 10, count: 1 },
      { first: 14, count: 1 },
      { first: 100, count: 1 },
    ]);
  });

  it('covers every instance it was given, and only within its runs', () => {
    const instances = [3, 900, 64, 65, 1000, 2, 500, 129];
    const runs = instanceRuns(instances);
    for (const at of instances) {
      expect(runs.some((run) => at >= run.first && at < run.first + run.count)).toBe(true);
    }
    for (let k = 1; k < runs.length; k++) {
      expect(runs[k].first).toBeGreaterThan(runs[k - 1].first + runs[k - 1].count);
    }
  });
});
