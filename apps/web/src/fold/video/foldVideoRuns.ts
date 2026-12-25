/**
 * Which steps of a video are drawn at one size (`foldVideoCamera.ts`). A step
 * beside one that needs more room is drawn smaller than it could be, and every
 * change of size is a zoom: steps stay together for as long as that costs less.
 */
import type { FoldVideoRange } from './foldVideo';

/** What one change of size costs: as much as three steps drawn at half the size they could have, or seven at three quarters of it. */
const CHANGE = 2;

/**
 * The steps drawn at each size, in order. `sizes` is the largest that each step
 * could be drawn on its own; to one that starts `anew` another size costs nothing.
 */
export function foldVideoRuns(
  sizes: readonly number[],
  anew: readonly boolean[] = []
): readonly FoldVideoRange[] {
  /** The least that the steps before each can cost, and where the last run of them starts then. */
  const costs = [0];
  const firsts: number[] = [];
  for (let last = 0; last < sizes.length; last += 1) {
    let least = Infinity;
    let best = last;
    let smallest = Infinity;
    let sum = 0;
    for (let first = last; first >= 0; first -= 1) {
      const size = Math.log(sizes[first]!);
      smallest = Math.min(smallest, size);
      sum += size;
      const drawnSmaller = sum - smallest * (last - first + 1);
      const cost = costs[first]! + (first > 0 && !anew[first] ? CHANGE : 0) + drawnSmaller;
      if (cost >= least) continue;
      least = cost;
      best = first;
    }
    costs.push(least);
    firsts.push(best);
  }
  const runs: FoldVideoRange[] = [];
  for (let last = sizes.length - 1; last >= 0; last = firsts[last]! - 1)
    runs.unshift({ first: firsts[last]!, last });
  return runs;
}
