import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { foldVideoOutdatedNote } from './foldVideoOutdatedNote';

/** Steps 1 to `count`, those numbered in `outdated` no longer Fold's, and a turn, which has no number, after the first. */
const diagram = (count: number, outdated: readonly number[]) =>
  Array.from({ length: count }, (_, k) => k + 1).flatMap((number) => [
    { number, folds: [], ...(outdated.includes(number) && { outdated: true }) },
    ...(number === 1 ? [{ number: null, folds: [1400] }] : []),
  ]);

const note = (
  steps: ReturnType<typeof diagram>,
  range = { first: 0, last: steps.length - 1 },
  language = 'en'
) => foldVideoOutdatedNote({ steps, range }, language, i18n.t.bind(i18n));

describe('foldVideoOutdatedNote', () => {
  it('says nothing where every picture is of what Fold has', () => {
    expect(note(diagram(9, []))).toBeNull();
  });

  it('names the steps by their numbers, those one after another as a run', () => {
    expect(note(diagram(9, [4]))).toBe('Step 4 no longer matches Fold, so it stands still.');
    expect(note(diagram(40, [4, 7, 8, 9, 31]))).toBe(
      'Steps 4, 7–9, and 31 no longer match Fold, so they stand still.'
    );
  });

  it('counts them where they are in more than four runs, of the steps that have a number', () => {
    expect(note(diagram(40, [2, 4, 6, 8, 9, 20]))).toBe(
      '6 of 40 steps no longer match Fold, so they stand still.'
    );
  });

  it('is about the steps the video plays', () => {
    // Behind the turn after the first, step 4 is the fifth.
    expect(note(diagram(9, [4]), { first: 4, last: 4 })).toBe(
      'Step 4 no longer matches Fold, so it stands still.'
    );
    expect(note(diagram(9, [4]), { first: 5, last: 9 })).toBeNull();
  });
});
