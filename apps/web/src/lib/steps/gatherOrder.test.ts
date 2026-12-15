import { describe, expect, it } from 'vitest';
import { gatherBefore, standTogether } from './gatherOrder';

const order = ['a', 'b', 'c', 'd', 'e', 'f'];
const gather = (moving: string[], beforeId: string | null) =>
  gatherBefore(order, (id) => id, new Set(moving), beforeId);

describe('gatherBefore', () => {
  it('lands the moving entries just before one, in their order, a split selection as one block', () => {
    expect(gather(['e', 'b'], 'd')).toEqual(['a', 'c', 'b', 'e', 'd', 'f']);
    expect(gather(['a'], 'e')).toEqual(['b', 'c', 'd', 'a', 'e', 'f']);
  });

  it('lands them at the end for null', () => {
    expect(gather(['b', 'd'], null)).toEqual(['a', 'c', 'e', 'f', 'b', 'd']);
  });

  it('reads before a moving entry as where it stands among the rest', () => {
    // c stands after a among the rest: the block lands there, gathered.
    expect(gather(['c', 'e'], 'c')).toEqual(['a', 'b', 'c', 'e', 'd', 'f']);
  });

  it('leaves the order as it is for a gap beside a block that stands together', () => {
    expect(gather(['c', 'd'], 'e')).toEqual(order);
    expect(gather(['c', 'd'], 'c')).toEqual(order);
  });

  it('answers null for an entry it does not hold', () => {
    expect(gather(['a'], 'z')).toBeNull();
  });
});

describe('standTogether', () => {
  it('says whether the entries are one run', () => {
    expect(standTogether(order, ['c', 'b', 'd'])).toBe(true);
    expect(standTogether(order, ['b', 'd'])).toBe(false);
    expect(standTogether(order, ['f'])).toBe(true);
    expect(standTogether(order, [])).toBe(true);
  });
});
