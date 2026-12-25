import { describe, expect, it } from 'vitest';
import { HAIRLINE, stretchesBetween, uncoveredStretches, type Ends } from './creaseStretches';

/** A segment across the sheet at height `y`, and one up it at `x`. */
const across = (y: number, from: number, to: number): Ends => ({
  from: { x: from, y },
  to: { x: to, y },
});
const up = (x: number, from: number, to: number): Ends => ({
  from: { x, y: from },
  to: { x, y: to },
});
const LINE = across(0.5, 0, 1);

describe('uncoveredStretches', () => {
  it('leaves what none of the others lies along, counting them together', () => {
    expect(uncoveredStretches(LINE, [])).toEqual([[0, 1]]);
    expect(uncoveredStretches(LINE, [across(0.5, 0, 0.4), across(0.5, 1, 0.4)])).toEqual([]);
    expect(
      uncoveredStretches(LINE, [across(0.5, 0.25, 0.5), across(0.6, 0, 1), up(0.8, 0, 1)])
    ).toEqual([
      [0, 0.25],
      [0.5, 1],
    ]);
  });

  it('takes less than the tolerance as rounding, left or covered', () => {
    const near = across(0.5006, 6e-4, 1 - 6e-4);
    expect(uncoveredStretches(LINE, [near], HAIRLINE)).toEqual([]);
    expect(uncoveredStretches(LINE, [near])).toEqual([[0, 1]]);
    expect(uncoveredStretches(LINE, [across(0.5, 0.5, 0.5006)], HAIRLINE)).toEqual([[0, 1]]);
    // One that meets its end, there by a rounding error.
    expect(uncoveredStretches(LINE, [across(0.5, -1, 1e-16)])).toEqual([[0, 1]]);
  });

  it('holds the shorter of two against the longer, whose line is the surer', () => {
    // A piece of the line, its ends a hair off it: its own line passes 0.02 from the far end of the whole.
    const piece: Ends = { from: { x: 0.4, y: 0.5005 }, to: { x: 0.42, y: 0.4995 } };
    expect(uncoveredStretches(piece, [LINE], HAIRLINE)).toEqual([]);
    expect(uncoveredStretches(LINE, [piece], HAIRLINE)).toEqual([
      [0, 0.4],
      [0.42, 1],
    ]);
    // One that crosses it is no piece of it, however short.
    const crossing: Ends = { from: { x: 0.4, y: 0.49 }, to: { x: 0.42, y: 0.51 } };
    expect(uncoveredStretches(crossing, [LINE], HAIRLINE)).toEqual([[0, 1]]);
  });

  it('leaves nothing of a segment shorter than the tolerance', () => {
    const speck = across(0.5, 0.2, 0.2001);
    expect(uncoveredStretches(speck, [], HAIRLINE)).toEqual([]);
    expect(uncoveredStretches(speck, [LINE], HAIRLINE)).toEqual([]);
  });
});

describe('stretchesBetween', () => {
  it('cuts a segment where another crosses it or ends on it, not where one stops short or meets its end', () => {
    expect(stretchesBetween(LINE, [])).toEqual([[0, 1]]);
    expect(
      stretchesBetween(LINE, [up(0.5, 0, 0.5), up(0.25, 0, 1), up(0.75, 0, 0.4), up(1, 0, 1)])
    ).toEqual([
      [0, 0.25],
      [0.25, 0.5],
      [0.5, 1],
    ]);
  });
});
