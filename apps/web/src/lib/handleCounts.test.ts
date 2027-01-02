import { describe, expect, it, vi } from 'vitest';
import { createHandleCounts } from './handleCounts';

describe('references to an engine’s handles', () => {
  it('free a handle once, as its last reference goes', () => {
    const free = vi.fn();
    const counts = createHandleCounts(free);
    counts.retain(0);
    counts.retain(0);
    counts.release(0);
    expect(counts.count(0)).toBe(1);
    expect(free).not.toHaveBeenCalled();
    counts.release(0);
    counts.release(0);
    expect(free.mock.calls).toEqual([[0]]);
  });

  it('are one engine’s: another’s handle of the same number is not theirs to free', () => {
    const [ours, theirs] = [vi.fn(), vi.fn()];
    const [us, them] = [createHandleCounts(ours), createHandleCounts(theirs)];
    us.retain(0);
    them.retain(0);
    us.release(0);
    expect(ours.mock.calls).toEqual([[0]]);
    expect(theirs).not.toHaveBeenCalled();
    expect(them.count(0)).toBe(1);
    void us.reset();
    expect([us.epoch(), them.epoch(), them.count(0)]).toEqual([1, 0, 1]);
  });

  it('are all let go of by a reset, which waits for the engine', async () => {
    const freed: number[] = [];
    const counts = createHandleCounts(async (handle) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      freed.push(handle);
      if (handle === 0) throw new Error('gone');
    });
    counts.retain(0);
    counts.retain(1);
    await counts.reset();
    expect(freed).toEqual([0, 1]);
    expect([counts.count(0), counts.count(1)]).toEqual([0, 0]);
  });

  it('are forgotten with an engine that went, and free nothing in the next', () => {
    const free = vi.fn();
    const counts = createHandleCounts(free);
    counts.retain(0);
    counts.forget();
    counts.release(0);
    expect(free).not.toHaveBeenCalled();
    expect([counts.count(0), counts.epoch()]).toEqual([0, 1]);
  });
});
