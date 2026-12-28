import { describe, expect, it } from 'vitest';
import { foldedSheet } from './foldedSheet';
import { BOOK_CREASE, patternOf, type Drawn, type Pt } from './foldLines.fixtures';
import type { StepPattern } from './stepPattern';

const point = ([x, y]: Pt) => ({ x, y });
const round = (value: number) => Math.round(value * 1e6) / 1e6 + 0;

/** Where a pattern folds the paper at `moved` to, the paper at `held` lying still; or a place that lies on from it. */
const landed = (pattern: StepPattern, held: Pt, moved: Pt, place = moved) => {
  const at = foldedSheet(pattern)(point(held), point(moved))?.(point(place));
  return at ? [round(at.x), round(at.y)] : null;
};
const lands = (creases: readonly Drawn[], held: Pt, moved: Pt, place = moved) =>
  landed(patternOf(creases), held, moved, place);

describe('the paper at one place, the paper at another held', () => {
  it('lies where it is with nothing folded between them', () => {
    expect(lands([], [-0.2, 0.1], [0.3, -0.1])).toEqual([0.3, -0.1]);
    expect(lands([['aux', [0, -0.5], [0, 0.5]]], [-0.2, 0.1], [0.3, -0.1])).toEqual([0.3, -0.1]);
    expect(lands([BOOK_CREASE], [0.2, 0.1], [0.3, -0.1])).toEqual([0.3, -0.1]);
  });

  it('is turned over along a fold between them, a mountain or a valley', () => {
    for (const letter of ['mountain', 'valley'] as const) {
      const fold: Drawn = [letter, [0, -0.5], [0, 0.5]];
      expect(lands([fold], [-0.2, 0.1], [0.3, -0.1])).toEqual([-0.3, -0.1]);
      expect(lands([fold], [0.3, -0.1], [-0.2, 0.1])).toEqual([0.2, 0.1]);
    }
  });

  it('is turned over along each of several, whichever way over the paper they are crossed', () => {
    const pleat: Drawn[] = [
      ['valley', [0, -0.5], [0, 0.5]],
      ['mountain', [0.25, -0.5], [0.25, 0.5]],
    ];
    expect(lands(pleat, [-0.3, 0], [0.4, 0])).toEqual([-0.1, 0]);
    expect(lands(pleat, [-0.3, 0], [0.4, 0], [0.3, 0.2])).toEqual([-0.2, 0.2]);
    expect(lands(pleat, [0.4, 0], [-0.3, 0])).toEqual([0.2, 0]);
  });

  it('is found round a corner of the pattern on the straight way there', () => {
    const quarters: Drawn[] = [
      ['valley', [0, -0.5], [0, 0]],
      ['mountain', [0, 0], [0, 0.5]],
      ['valley', [-0.5, 0], [0, 0]],
      ['valley', [0, 0], [0.5, 0]],
    ];
    expect(lands(quarters, [-0.25, -0.25], [0.25, 0.25])).toEqual([-0.25, -0.25]);
    // One fold drawn in pieces, which meet on that way.
    const pieces: Drawn[] = [
      ['valley', [0, -0.5], [0, 0.1]],
      ['valley', [0, 0.1], [0, 0.5]],
    ];
    expect(lands(pieces, [-0.3, 0.1], [0.3, 0.1])).toEqual([-0.3, 0.1]);
  });

  it('is turned over once along a fold drawn twice', () => {
    expect(lands([BOOK_CREASE, BOOK_CREASE], [-0.3, 0], [0.3, 0])).toEqual([-0.3, 0]);
    const overlapping: Drawn[] = [BOOK_CREASE, ['valley', [0, 0.3], [0, -0.3]]];
    expect(lands(overlapping, [-0.3, 0], [0.3, 0])).toEqual([-0.3, 0]);
  });

  it('is not told where no way over the paper is clear', () => {
    // Off the sheet.
    expect(lands([BOOK_CREASE], [-0.3, 0], [0.6, 0])).toBeNull();
    // On a drawing so coarse that a corner may lie to either side of every way.
    const book = patternOf([BOOK_CREASE]);
    expect(landed({ ...book, rounding: 1e-3 }, [-0.3, 0], [0.3, 0])).toEqual([-0.3, 0]);
    expect(landed({ ...book, rounding: 0.5 }, [-0.3, 0], [0.3, 0])).toBeNull();
  });
});
