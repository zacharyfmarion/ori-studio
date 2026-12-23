import { describe, expect, it } from 'vitest';
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { cpCircleRingSegments, cpCreasesUnderPreviewEndpoints } from './previewGeometry';

describe('cpCircleRingSegments', () => {
  it('goes once round the circle, each side starting where the last one ended', () => {
    const ring = cpCircleRingSegments(10, -20, 5, 4);
    expect(ring).toHaveLength(4);
    ring.forEach(({ a, b }, i) => {
      expect(Math.hypot(a.x - 10, a.y + 20)).toBeCloseTo(5);
      expect(b.x).toBeCloseTo(ring[(i + 1) % 4].a.x);
      expect(b.y).toBeCloseTo(ring[(i + 1) % 4].a.y);
    });
  });

  it('gives a larger circle more sides, within a floor and a cap', () => {
    const sides = (r: number) => cpCircleRingSegments(0, 0, r).length;
    expect([sides(1), sides(40), sides(1000)]).toEqual([128, 240, 512]);
  });
});

describe('cpCreasesUnderPreviewEndpoints', () => {
  const crease = (a: Point, b: Point) => ({ a, b }) as OristudioCpLineSegment;
  const LEFT = crease({ x: 0, y: -10 }, { x: 0, y: 10 });
  const RIGHT = crease({ x: 20, y: -10 }, { x: 20, y: 10 });
  const ACROSS_RIGHT = crease({ x: 10, y: 5 }, { x: 30, y: 5 });
  const creases = [LEFT, RIGHT, ACROSS_RIGHT];
  const drawnTo = (end: Point, anchors: Point[] = [{ x: 0, y: 0 }]) =>
    cpCreasesUnderPreviewEndpoints([{ a: { x: 0, y: 0 }, b: end }], anchors, creases, 0.1);

  it('lights up the crease the new end lands on, and not the one it started from', () => {
    expect(drawnTo({ x: 20, y: 0 })).toEqual([{ a: RIGHT.a, b: RIGHT.b }]);
    expect(drawnTo({ x: 20, y: 0 }, [])).toEqual([
      { a: LEFT.a, b: LEFT.b },
      { a: RIGHT.a, b: RIGHT.b },
    ]);
  });

  it('lights up nothing where creases meet, or in the open', () => {
    expect(drawnTo({ x: 20, y: 5 })).toEqual([]);
    expect(drawnTo({ x: 12, y: 0 })).toEqual([]);
  });
});
