import { describe, expect, it } from 'vitest';
import {
  apart,
  dotOutline,
  dotsAlong,
  outlineDots,
  sharedRow,
  type OutlineDot,
} from './outlineDots';
import type { SvgPoint } from './stepDiagramGeometry';

const at = (x: number, y: number): SvgPoint => ({ x, y });
/** A white arrow's outline from its tip round, pointing right along `y = 0`. */
const ARROW = [at(60, 0), at(45, 12), at(45, 6), at(0, 6), at(0, -6), at(45, -6), at(45, -12)];
/** A flag as sharp as a pointed tail: 60 long, 8 across. */
const POINTED = [at(0, -4), at(60, 0), at(0, 4)];

const near = (point: SvgPoint, dots: readonly OutlineDot[], by: number) =>
  dots.filter((dot) => apart(dot.at, point) < by);
/** How near each dot's nearest is. */
const gaps = (dots: readonly OutlineDot[]) =>
  dots.map((a, i) => Math.min(...dots.flatMap((b, j) => (i === j ? [] : [apart(a.at, b.at)]))));

describe('an outline in dots', () => {
  it('has one dot on each corner, and the ones to either side of its tip alike', () => {
    const dots = outlineDots(ARROW, 1);
    for (const corner of ARROW) {
      const [dot, ...more] = near(corner, dots, 1);
      expect(more).toEqual([]);
      expect(apart(dot!.at, corner)).toBeLessThan(1e-9);
    }
    for (const {
      at: { x, y },
    } of dots)
      expect(near(at(x, -y), dots, 1e-6)).toHaveLength(1);
    // Each turned as its side runs, a corner's as the one toward the tip.
    const [barb] = near(at(45, 12), dots, 1e-6);
    expect(Math.abs(barb!.along.y / barb!.along.x)).toBeCloseTo(12 / 15, 6);
    const [middle] = near(at(24, 6), dots, 1.5);
    expect(Math.abs(middle!.along.x)).toBeCloseTo(1, 6);
  });

  it('has them evenly along each side, as near three pens apart as comes out', () => {
    const along = outlineDots(ARROW, 1)
      .filter(({ at: { x, y } }) => y === 6 && x <= 45)
      .map((dot) => dot.at.x)
      .sort((a, b) => a - b);
    expect(along[0]).toBe(0);
    expect(along.at(-1)).toBe(45);
    for (let i = 1; i < along.length; i += 1) expect(along[i]! - along[i - 1]!).toBeCloseTo(3, 6);
  });

  it('is one row down a sharp point until there is room for two', () => {
    const dots = outlineDots(POINTED, 1);
    expect(Math.min(...gaps(dots))).toBeGreaterThanOrEqual(1.6);
    const row = dots.filter(({ at: { y } }) => Math.abs(y) < 1e-6);
    // The one on the point, and others down the middle behind it.
    expect(near(at(60, 0), row, 1e-6)).toHaveLength(1);
    expect(row.length).toBeGreaterThan(3);
    // None of the two sides' own as far as the row goes.
    const end = Math.min(...row.map((dot) => dot.at.x));
    for (const { at: point } of dots)
      if (Math.abs(point.y) > 1e-6) expect(point.x).toBeLessThan(end);
  });

  it('keeps its corners in a pen too thick for every dot, the tip’s first', () => {
    const dots = outlineDots(ARROW, 7);
    expect(near(ARROW[0]!, dots, 1e-6)).toHaveLength(1);
    expect(Math.min(...gaps(dots))).toBeGreaterThanOrEqual(1.6 * 7);
  });

  it('fills a dot as a square as wide as the pen, turned as it is', () => {
    const along = { x: 0.6, y: 0.8 };
    const square = dotOutline({ at: at(10, 20), along }, 2);
    expect(square).toHaveLength(4);
    square.forEach((corner, i) => {
      const next = square[(i + 1) % 4]!;
      expect(apart(corner, next)).toBeCloseTo(2, 9);
      const way = { x: (next.x - corner.x) / 2, y: (next.y - corner.y) / 2 };
      expect(Math.abs(way.x * along.x + way.y * along.y)).toBeCloseTo(i % 2 === 0 ? 1 : 0, 9);
    });
    expect(square.reduce((sum, { x }) => sum + x / 4, 0)).toBeCloseTo(10, 9);
    expect(square.reduce((sum, { y }) => sum + y / 4, 0)).toBeCloseTo(20, 9);
  });
});

describe('two rows of dots from where they meet', () => {
  it('are one, half way between them, until they are far enough apart', () => {
    const [one, other] = [1, -1].map((side) => dotsAlong([at(0, 0), at(30, 6 * side)], 3));
    const row = sharedRow(one!, other!, 2);
    // Each dot of theirs is 1.2 further from the other's than the last.
    expect(row).toHaveLength(2);
    for (const { at: point, along } of row) {
      expect(point.y).toBeCloseTo(0, 9);
      expect(Math.abs(along.y)).toBeCloseTo(1, 9);
    }
  });
});
