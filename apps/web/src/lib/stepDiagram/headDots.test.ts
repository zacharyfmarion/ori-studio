import { describe, expect, it } from 'vitest';
import { headDots } from './headDots';
import { apart, type OutlineDot } from './outlineDots';
import { arrowheadAt, arrowheadCorners, type SvgPoint } from './stepDiagramGeometry';

/** A head pointing right, its notch at the start of the axis. */
const HEAD = arrowheadAt({ x: 0, y: 0 }, { x: 1, y: 0 }, 10);
/** What a mountain fold's barb stands away from: a point far below it. */
const BELOW = { x: 0, y: 1000 };
const all = () => true;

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
    const dots = headDots(corners, 1, held);
    expect(dots.length).toBeGreaterThan(0);
    for (const { at } of dots) expect(at.y).toBeLessThan(1e-6);
  });
});

describe('a mountain fold’s half head in dots', () => {
  const corners = arrowheadCorners(HEAD, BELOW);
  const [tip, barb, notch] = corners as [SvgPoint, SvgPoint, SvgPoint];
  /** Pens from a thin one to a thick one, the third as thick for a head this long as arrows are drawn in. */
  const PENS = [0.4, 0.8, 1.33, 1.7, 2];
  /** How far from the tip those dots are that are on the side from there to `corner`, in turn. */
  const alongSide = (dots: readonly OutlineDot[], corner: SvgPoint) => {
    const long = apart(tip, corner);
    return dots
      .filter(({ at }) => Math.abs(apart(tip, at) + apart(at, corner) - long) < 1e-6)
      .map(({ at }) => apart(tip, at))
      .sort((a, b) => a - b);
  };

  it('has one on its tip, its barb and its notch, no two too near', () => {
    expect(corners).toHaveLength(3);
    for (const pen of PENS) {
      const dots = headDots(corners, pen, all);
      for (const corner of [tip, barb, notch]) expect(on(dots, corner)).toBe(1);
      expect(nearest(dots)).toBeGreaterThanOrEqual(1.6 * pen - 1e-9);
      expect(dots.find((dot) => apart(dot.at, tip) < 1e-6)!.along).toEqual({ x: 1, y: 0 });
    }
  });

  it('has its slant side’s row right up to the tip, evenly', () => {
    for (const pen of PENS) {
      const row = alongSide(headDots(corners, pen, all), barb);
      const gaps = row.slice(1).map((at, i) => at - row[i]!);
      expect(Math.min(...gaps)).toBeCloseTo(Math.max(...gaps));
      expect(gaps[0]).toBeLessThan(2.5 * pen);
    }
  });

  it('has its straight side’s as near the tip as they are clear of those', () => {
    for (const pen of PENS.slice(0, 3)) {
      const [, first, ...rest] = alongSide(headDots(corners, pen, all), notch);
      expect(first).toBeLessThan(3.5 * pen);
      expect(rest.length).toBeGreaterThan(0);
    }
    // In a thicker pen there is room for its notch's alone.
    for (const pen of PENS.slice(3))
      expect(alongSide(headDots(corners, pen, all), notch)).toHaveLength(2);
  });

  it('starts its straight side where that is held', () => {
    const held = ({ at }: OutlineDot) => at.x > notch.x + 2;
    const straight = alongSide(headDots(corners, 0.6, held), notch);
    const first = tip.x - straight.at(-1)!;
    expect(first).toBeGreaterThan(notch.x + 2);
    expect(first).toBeLessThan(notch.x + 2.2);
    expect(headDots(corners, 1, () => false)).toEqual([]);
  });
});
