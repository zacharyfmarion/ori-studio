import { describe, expect, it } from 'vitest';
import {
  collapseAngleOf,
  collapseNewLinesKey,
  collapseNewLists,
  mergeNewLines,
  newLinesRelettered,
  newLinesWith,
  newLinesWithout,
  type FoldCollapseNewLine,
} from './creaseCollapseStretches';

const line = (
  a: [number, number],
  b: [number, number],
  to: FoldCollapseNewLine['to'],
  letter: FoldCollapseNewLine['letter'] = to === 'open' ? 'valley' : to
): FoldCollapseNewLine => ({ a, b, to, letter });

describe('Collapse’s new lines', () => {
  it('merge where they overlap or continue one another folded alike, and nowhere else', () => {
    const lines = [
      line([0, 0.5], [0.3, 0.5], 'valley'),
      line([0.3, 0.5], [0.6, 0.5], 'valley'),
      line([0.5, 0.5], [0.8, 0.5], 'valley'),
      // Continues them, but folds the other way.
      line([0.8, 0.5], [1, 0.5], 'mountain'),
      // Folded alike, but not on their line.
      line([0, 0.6], [1, 0.6], 'valley'),
    ];
    expect(mergeNewLines(lines)).toEqual([
      line([0, 0.5], [0.8, 0.5], 'valley'),
      line([0.8, 0.5], [1, 0.5], 'mountain'),
      line([0, 0.6], [1, 0.6], 'valley'),
    ]);
    const apart = [line([0, 0.5], [0.3, 0.5], 'valley'), line([0.4, 0.5], [1, 0.5], 'valley')];
    expect(mergeNewLines(apart)).toBe(apart);
  });

  it('are stored as new creases where they fold and new crease marks where they are flat', () => {
    expect(
      collapseNewLists([
        line([0, 0.5], [0.5, 0.5], 'valley'),
        line([0.5, 0.5], [1, 0.5], 'valley'),
        line([0.5, 0], [0.5, 1], 'open', 'mountain'),
      ])
    ).toEqual({
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
      newMarks: [{ a: [0.5, 0], b: [0.5, 1], letter: 'mountain' }],
    });
  });

  it('are cut, re-lettered and added to by stretch, whichever lines the stretch runs along', () => {
    const lines = [line([0, 0.5], [1, 0.5], 'valley')];
    const middle = { a: [0.25, 0.5] as const, b: [0.75, 0.5] as const };
    expect(newLinesWithout(lines, middle)).toEqual([
      line([0, 0.5], [0.25, 0.5], 'valley'),
      line([0.75, 0.5], [1, 0.5], 'valley'),
    ]);
    expect(newLinesWithout(lines, { a: [0.5, 0], b: [0.5, 1] })).toBe(lines);
    expect(newLinesRelettered(lines, { ...middle, to: 'mountain', letter: 'mountain' })).toEqual([
      line([0, 0.5], [0.25, 0.5], 'valley'),
      line([0.75, 0.5], [1, 0.5], 'valley'),
      line([0.25, 0.5], [0.75, 0.5], 'mountain'),
    ]);
    // Re-lettered as it already is: nothing changes.
    expect(newLinesRelettered(lines, { ...middle, to: 'valley', letter: 'valley' })).toBe(lines);
    expect(newLinesWith(lines, [line([1, 0.5], [1, 0.5], 'valley')])).toEqual(lines);
    expect(newLinesWith(lines, [])).toBe(lines);
  });

  it('are keyed whatever order they were drawn in and whichever way each runs', () => {
    const one = [line([0, 0.5], [1, 0.5], 'valley'), line([0.5, 0], [0.5, 1], 'open')];
    const other = [line([0.5, 1], [0.5, 0], 'open'), line([1, 0.5], [0, 0.5], 'valley')];
    expect(collapseNewLinesKey(one)).toBe(collapseNewLinesKey(other));
    expect(collapseNewLinesKey(one)).not.toBe(
      collapseNewLinesKey([line([0, 0.5], [1, 0.5], 'mountain'), one[1]!])
    );
  });
});

describe('Collapse’s new lines at an angle', () => {
  const at = (angle: number, ...rest: Parameters<typeof line>): FoldCollapseNewLine => ({
    ...line(...rest),
    angle,
  });

  it('keep the angle in hand only when it folds short of flat, and never when open', () => {
    expect(collapseAngleOf('valley', 90)).toBe(90);
    expect(collapseAngleOf('mountain', 45.1234567)).toBe(45.1234567);
    // Rounded as a step stores it.
    expect(collapseAngleOf('valley', 90.00000001)).toBe(90);
    // Flat, or so near it that the engine reads it as flat: no angle.
    expect(collapseAngleOf('valley', 180)).toBeUndefined();
    expect(collapseAngleOf('valley', 179.9999995)).toBeUndefined();
    expect(collapseAngleOf('valley', 179.999998)).toBe(179.999998);
    // Auxiliary folds nothing, at any angle in hand.
    expect(collapseAngleOf('open', 90)).toBeUndefined();
  });

  it('merge only at the same angle', () => {
    const lines = [
      at(90, [0, 0.5], [0.5, 0.5], 'valley'),
      at(90, [0.5, 0.5], [0.75, 0.5], 'valley'),
      // Continues them at another angle, and flat.
      at(45, [0.75, 0.5], [0.875, 0.5], 'valley'),
      line([0.875, 0.5], [1, 0.5], 'valley'),
    ];
    expect(mergeNewLines(lines)).toEqual([
      at(90, [0, 0.5], [0.75, 0.5], 'valley'),
      at(45, [0.75, 0.5], [0.875, 0.5], 'valley'),
      line([0.875, 0.5], [1, 0.5], 'valley'),
    ]);
  });

  it('are stored with their angles on the new creases alone, and re-lettered to another angle', () => {
    expect(
      collapseNewLists([
        at(90, [0, 0.5], [1, 0.5], 'valley'),
        line([0.5, 0], [0.5, 0.5], 'mountain'),
        line([0.5, 0.5], [0.5, 1], 'open', 'mountain'),
      ])
    ).toEqual({
      newCreases: [
        { a: [0, 0.5], b: [1, 0.5], to: 'valley', angle: 90 },
        { a: [0.5, 0], b: [0.5, 0.5], to: 'mountain' },
      ],
      newMarks: [{ a: [0.5, 0.5], b: [0.5, 1], letter: 'mountain' }],
    });
    const lines = [at(90, [0, 0.5], [1, 0.5], 'valley')];
    const middle = { a: [0.25, 0.5] as const, b: [0.75, 0.5] as const };
    // The same letter at another angle is another fold: that stretch changes.
    expect(newLinesRelettered(lines, { ...middle, to: 'valley', letter: 'valley' })).toEqual([
      at(90, [0, 0.5], [0.25, 0.5], 'valley'),
      at(90, [0.75, 0.5], [1, 0.5], 'valley'),
      line([0.25, 0.5], [0.75, 0.5], 'valley'),
    ]);
    expect(
      newLinesRelettered(lines, { ...middle, to: 'valley', letter: 'valley', angle: 90 })
    ).toBe(lines);
  });

  it('are keyed by their angles', () => {
    const flat = [line([0, 0.5], [1, 0.5], 'valley')];
    const ninety = [at(90, [1, 0.5], [0, 0.5], 'valley')];
    expect(collapseNewLinesKey(ninety)).toBe(
      collapseNewLinesKey([at(90, [0, 0.5], [1, 0.5], 'valley')])
    );
    expect(collapseNewLinesKey(ninety)).not.toBe(collapseNewLinesKey(flat));
    expect(collapseNewLinesKey(ninety)).not.toBe(
      collapseNewLinesKey([at(45, [0, 0.5], [1, 0.5], 'valley')])
    );
  });
});
