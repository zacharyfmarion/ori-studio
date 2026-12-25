import { describe, expect, it } from 'vitest';
import type { PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import { leastLineLength } from './foldLineLength';
import {
  aloneEnd,
  blankPast,
  READ_EVERY,
  runOnStretches,
  stretchLengths,
  type FoldLine,
} from './foldLineSides';

const mm = mmInPictureUnits;

/** The paper: a square in the middle of the frame, 30 mm a side at the 50 mm frame. */
const SQUARE = ([u, v]: PicturePoint) => u >= 0.2 && u <= 0.8 && v >= 0.2 && v <= 0.8;

const mountain = (from: PicturePoint, to: PicturePoint): FoldLine => ({
  id: 'short',
  kind: 'mountain-line',
  from,
  to,
});

/** A mountain line 2.5 mm long at the 50 mm frame, its `to` end on the square's right edge. */
const AT_THE_EDGE = mountain([0.75, 0.5], [0.8, 0.5]);
const LENGTH = 0.05;

describe('which way a short fold line runs on', () => {
  it('reads the page past an end as blank as far as it stays so, and finds the paper’s edge between reads', () => {
    expect(blankPast(AT_THE_EDGE, 'to', 0.1, SQUARE)).toBe(0.1);
    // Past its other end, the paper is there at the first read: that end opens onto the model.
    expect(blankPast(AT_THE_EDGE, 'from', 0.1, SQUARE)).toBe(0);
    // Another piece of paper 1.5 mm past it: found to within a sixty-fourth of a read.
    const beyond = ([u, v]: PicturePoint) => SQUARE([u, v]) || (u >= 0.83 && u <= 0.9);
    const blank = blankPast(AT_THE_EDGE, 'to', 0.1, beyond);
    expect(blank).toBeLessThanOrEqual(0.03);
    expect(blank).toBeGreaterThan(0.03 - READ_EVERY / 64 - 1e-12);
  });

  it('runs on past an end alone only where its page stays blank for its half and the other’s does not', () => {
    expect(aloneEnd(1, { from: 0.5, to: 0.49 })).toBe('from');
    expect(aloneEnd(1, { from: 0, to: 0.7 })).toBe('to');
    // Alike: both blank that far, or neither.
    expect(aloneEnd(1, { from: 0.5, to: 0.5 })).toBeUndefined();
    expect(aloneEnd(1, { from: 0.2, to: 0 })).toBeUndefined();
  });

  it('runs on past the end on blank page all it lacks, past the other its half only as far as that stays blank', () => {
    const neither = { from: false, to: false };
    expect(stretchLengths(1, { from: 1, to: 0 }, neither)).toEqual({ from: 1, to: 0 });
    expect(stretchLengths(1, { from: 1, to: 0.3 }, neither)).toEqual({ from: 1, to: 0.3 });
    // Where a page prints it larger, it lacks less: the end on blank page runs on all of that, the other its half.
    expect(stretchLengths(1, { from: 1, to: 0.3 }, neither, 0.4)).toEqual({ from: 0.4, to: 0.2 });
  });

  it('runs a line both of whose ends are alike on equally past both: none into the paper where it meets another line', () => {
    const neither = { from: false, to: false };
    expect(stretchLengths(1, { from: 1, to: 1 }, neither)).toEqual({ from: 0.5, to: 0.5 });
    expect(stretchLengths(1, { from: 0, to: 0 }, neither, 0.4)).toEqual({ from: 0.2, to: 0.2 });
    expect(stretchLengths(1, { from: 0, to: 0 }, { from: true, to: false })).toEqual({
      from: 0,
      to: 0.5,
    });
    // Long enough where it prints: no stretch at all.
    expect(stretchLengths(1, { from: 1, to: 1 }, neither, -0.1)).toEqual({ from: 0, to: 0 });
  });

  it('gives rule 11 the stretch past the end on blank page, as long as the line lacks at the print asked for', () => {
    const marks: KnownDiagramAnnotation[] = [AT_THE_EDGE];
    const stretchAt = (print?: number) => {
      const stretches = runOnStretches(marks, SQUARE, print);
      expect(stretches).toHaveLength(1);
      const [[a, b]] = stretches as [readonly [PicturePoint, PicturePoint]];
      expect(a).toEqual(AT_THE_EDGE.to);
      expect(b[1]).toBeCloseTo(0.5, 12);
      return b[0] - a[0];
    };
    expect(stretchAt()).toBeCloseTo(leastLineLength('mountain-line') - LENGTH, 12);
    // At the 50 mm frame two cycles are a third as long.
    expect(stretchAt(1)).toBeCloseTo(leastLineLength('mountain-line', 1) - LENGTH, 12);
    expect(leastLineLength('mountain-line', 1)).toBeCloseTo(
      leastLineLength('mountain-line') / 3,
      12
    );
  });

  it('gives no stretch for a line long enough at the print asked for', () => {
    // 20 mm: long enough at the frame, short at the smallest print.
    const long = mountain([0.3, 0.5], [0.7, 0.5]);
    expect(runOnStretches([long], SQUARE, 1)).toEqual([]);
    expect(runOnStretches([long], SQUARE)).toHaveLength(2);
  });

  it('needs two whole cycles of the widest built-in pen: 26 widths of a mountain’s 8:2:1:2, 12 of a valley’s 4:2', () => {
    // In the Default style's 0.825 pt pen, as a share of the 50 mm frame.
    expect(leastLineLength('mountain-line', 1)).toBeCloseTo(mm((26 * 0.825 * 25.4) / 72), 12);
    expect(leastLineLength('valley-line', 1)).toBeCloseTo(mm((12 * 0.825 * 25.4) / 72), 12);
  });
});
