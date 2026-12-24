import { describe, expect, it } from 'vitest';
import { headDots } from './headDots';
import { apart, dotsAlong, type OutlineDot } from './outlineDots';
import { arrowheadAt, arrowheadCorners, type SvgPoint } from './stepDiagramGeometry';

/** A head pointing right, its notch at the start of the axis. */
const HEAD = arrowheadAt({ x: 0, y: 0 }, { x: 1, y: 0 }, 10);
/** What a mountain fold's barb stands away from: a point far below it. */
const BELOW = { x: 0, y: 1000 };
const all = { row: [], held: () => true };

const on = (dots: readonly OutlineDot[], corner: SvgPoint, by = 1e-6) =>
  dots.filter((dot) => apart(dot.at, corner) < by).length;
const nearest = (dots: readonly OutlineDot[]) =>
  Math.min(...dots.flatMap((a, i) => dots.slice(i + 1).map((b) => apart(a.at, b.at))));

describe('a head in dots', () => {
  const corners = arrowheadCorners(HEAD, null);
  const [tip, barb, notch, other] = corners;

  it('has one on its tip, turned the way it points, and one on each barb', () => {
    for (const pen of [0.5, 1, 1.5]) {
      const dots = headDots(corners, pen, all);
      for (const corner of [tip, barb, other]) {
        expect(on(dots, corner!)).toBe(1);
        // And no other so near that the two look like one.
        expect(on(dots, corner!, 1.6 * pen - 1e-6)).toBe(1);
      }
      expect(dots.find((dot) => apart(dot.at, tip!) < 1e-6)!.along).toEqual({ x: 1, y: 0 });
    }
  });

  it('is the same to either side of its middle, no two dots too near', () => {
    for (const pen of [0.5, 1, 1.5, 2.5]) {
      const dots = headDots(corners, pen, all);
      for (const { at } of dots) expect(on(dots, { x: at.x, y: -at.y })).toBe(1);
      expect(nearest(dots)).toBeGreaterThanOrEqual(1.6 * pen - 1e-9);
    }
  });

  it('leaves out both of two that match where only one is held', () => {
    const held = ({ at }: OutlineDot) => at.x > notch!.x && at.y < 1e-6;
    const dots = headDots(corners, 1, { row: [], held });
    expect(dots.length).toBeGreaterThan(0);
    for (const { at } of dots) expect(at.y).toBeLessThan(1e-6);
  });
});

describe('a mountain fold’s half head in dots', () => {
  const corners = arrowheadCorners(HEAD, BELOW);
  const [tip, barb, notch] = corners;
  /** Its stroke's own dots, which run on along its straight side to the tip. */
  const row = dotsAlong([{ x: notch!.x - 30, y: notch!.y }, tip!], 3);

  it('has one on its barb, and the rest clear of its stroke’s row, which has its tip', () => {
    expect(corners).toHaveLength(3);
    const dots = headDots(corners, 1, { row, held: () => true });
    expect(on(dots, barb!)).toBe(1);
    expect(on(dots, tip!, 1.6)).toBe(0);
    expect(dots.length).toBeGreaterThan(1);
    expect(nearest([...dots, ...row])).toBeGreaterThanOrEqual(1.6 - 1e-9);
    // None on its straight side, for the row to have two there.
    for (const { at } of dots) expect(Math.abs(at.y - notch!.y)).toBeGreaterThan(1);
  });

  it('has none that are not held', () => {
    expect(headDots(corners, 1, { row, held: () => false })).toEqual([]);
  });
});
