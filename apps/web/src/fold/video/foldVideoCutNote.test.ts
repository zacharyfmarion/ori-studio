import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { foldVideoCutNote } from './foldVideoCutNote';

/** Steps 1 to `count`, and a turn of the model, which has no number, after each of `turnsAfter`. */
function sequence(count: number, turnsAfter: readonly number[] = []) {
  return Array.from({ length: count }, (_, index) => index + 1).flatMap((number) => [
    { number, folds: [1000] },
    ...(turnsAfter.includes(number) ? [{ number: null, folds: [700] }] : []),
  ]);
}

/** The note for the whole of `steps`, or `range` of them, of which the ones at `cuts` jump. */
const note = (
  steps: ReturnType<typeof sequence>,
  cuts: readonly number[],
  range = { first: 0, last: steps.length - 1 }
) => foldVideoCutNote({ steps, range, cuts }, 'en', i18n.t.bind(i18n));

describe('foldVideoCutNote', () => {
  it('says nothing when every step moves', () => {
    expect(note(sequence(26), [])).toBeNull();
  });

  it('names up to four steps by their numbers in the strip', () => {
    expect(note(sequence(26), [17])).toBe('Step 18 cuts to its result; everything else moves.');
    expect(note(sequence(26), [2, 17, 21])).toBe(
      'Steps 3, 18, and 22 cut to their results; everything else moves.'
    );
    // The turn after step 5 moves the ones after it along, but not their numbers.
    expect(note(sequence(26, [5]), [18])).toBe(
      'Step 18 cuts to its result; everything else moves.'
    );
  });

  it('counts more than four, of the steps that have a number', () => {
    expect(note(sequence(40, [7]), [0, 1, 2, 3, 4])).toBe('5 of 40 steps cut to their results.');
  });

  it('is about the steps the video plays', () => {
    const steps = sequence(26);
    expect(note(steps, [17], { first: 3, last: 3 })).toBeNull();
    expect(note(steps, [17], { first: 17, last: 17 })).toBe('Step 18 cuts to its result.');
    expect(note(sequence(2), [0, 1])).toBe('Steps 1 and 2 cut to their results.');
  });

  it('leaves out a turn of the model, which has no number to give', () => {
    expect(note(sequence(3, [1]), [1])).toBeNull();
  });
});
