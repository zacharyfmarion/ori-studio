import { describe, expect, it } from 'vitest';
import { shadeOutline, type InkedLine } from './shadeOutline';

const TOLERANCE = 1e-6;
const SQUARE: [number, number][] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];
const line = (a: [number, number], b: [number, number], halfWidth = 1): InkedLine => ({
  a,
  b,
  halfWidth,
});
const rounded = (points: [number, number][]) =>
  points.map(([x, y]) => [Number(x.toFixed(9)) + 0, Number(y.toFixed(9)) + 0]);

describe('shadeOutline', () => {
  it('is the corners as laid with no line along any edge', () => {
    expect(shadeOutline(SQUARE, [], TOLERANCE)).toEqual(SQUARE);
    // A line across the shade, not along an edge, pushes nothing.
    expect(shadeOutline(SQUARE, [line([5, -5], [5, 15])], TOLERANCE)).toEqual(SQUARE);
  });

  it('pushes an edge a line is drawn along out to the line’s far side, square at its ends, the other corners where they were', () => {
    expect(rounded(shadeOutline(SQUARE, [line([0, 0], [10, 0])], TOLERANCE))).toEqual([
      [0, 0],
      [0, -1],
      [10, -1],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
  });

  it('joins two pushed edges flat across a corner turned out, from one line’s end to the other’s', () => {
    const lines = [line([0, 0], [10, 0]), line([10, 0], [10, 10])];
    expect(rounded(shadeOutline(SQUARE, lines, TOLERANCE))).toEqual([
      [0, 0],
      [0, -1],
      [10, -1],
      [11, 0],
      [11, 10],
      [10, 10],
      [0, 10],
    ]);
  });

  it('takes where two pushed edges cross at a corner turned in', () => {
    const ell: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 5],
      [5, 5],
      [5, 10],
      [0, 10],
    ];
    const lines = [line([10, 5], [5, 5]), line([5, 5], [5, 10])];
    expect(rounded(shadeOutline(ell, lines, TOLERANCE))).toEqual([
      [0, 0],
      [10, 0],
      [10, 5],
      [10, 6],
      [6, 6],
      [6, 10],
      [5, 10],
      [0, 10],
    ]);
  });

  it('pushes by the widest line along an edge, one along part of it or past its ends included', () => {
    const lines = [line([2, 0], [6, 0], 0.5), line([-4, 0], [14, 0], 2)];
    expect(rounded(shadeOutline(SQUARE, lines, TOLERANCE)).slice(1, 3)).toEqual([
      [0, -2],
      [10, -2],
    ]);
    // On the edge's line but beside none of it: nothing.
    expect(shadeOutline(SQUARE, [line([12, 0], [20, 0])], TOLERANCE)).toEqual(SQUARE);
  });

  it('pushes out whichever way the corners were laid', () => {
    const backward = [...SQUARE].reverse();
    expect(rounded(shadeOutline(backward, [line([10, 0], [0, 0])], TOLERANCE))).toEqual([
      [0, 10],
      [10, 10],
      [10, 0],
      [10, -1],
      [0, -1],
      [0, 0],
    ]);
  });

  it('keeps the corners of an outline that crosses itself, which has no outside to push to', () => {
    const bowTie: [number, number][] = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ];
    expect(shadeOutline(bowTie, [line([0, 0], [10, 10])], TOLERANCE)).toEqual(bowTie);
  });
});
