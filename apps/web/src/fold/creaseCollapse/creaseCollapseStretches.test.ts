import { describe, expect, it } from 'vitest';
import {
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
