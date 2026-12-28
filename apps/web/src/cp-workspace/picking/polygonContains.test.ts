import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import {
  insideConvex,
  insideConvexBounds,
  insideEvenOdd,
  isConvexPolygon,
  type PolygonBox,
} from './polygonContains';

const ring = (...corners: [number, number][]): Point[] => corners.map(([x, y]) => ({ x, y }));

const square = ring([0, 0], [1, 0], [1, 1], [0, 1]);
/** An L: the unit square less its top-right quarter. */
const ell = ring([0, 0], [1, 0], [1, 0.5], [0.5, 0.5], [0.5, 1], [0, 1]);
/** A five-pointed star drawn as one stroke: every corner turns the same way, and it winds round twice. */
const pentagram = [0, 2, 4, 1, 3].map((k) => ({
  x: Math.cos(Math.PI / 2 + (k * 2 * Math.PI) / 5),
  y: Math.sin(Math.PI / 2 + (k * 2 * Math.PI) / 5),
}));

describe('insideConvex', () => {
  it('holds the inside and the outline, either winding', () => {
    expect(insideConvex(square, { x: 0.5, y: 0.5 })).toBe(true);
    expect(insideConvex([...square].reverse(), { x: 0.5, y: 0.5 })).toBe(true);
    expect(insideConvex(square, { x: 1, y: 0.5 })).toBe(true);
    expect(insideConvex(square, { x: 1.01, y: 0.5 })).toBe(false);
    expect(insideConvex(square, { x: 1.01, y: 0.5 }, 0.02)).toBe(true);
  });
});

describe('insideEvenOdd', () => {
  it('follows a reflex corner that the convex test cannot', () => {
    expect(insideEvenOdd(ell, { x: 0.75, y: 0.75 })).toBe(false);
    expect(insideEvenOdd(ell, { x: 0.75, y: 0.25 })).toBe(true);
    // The L's upper arm lies beyond the line of its reflex corner's lower side,
    // so the convex test, which wants every side's line, loses it.
    const arm = { x: 0.25, y: 0.75 };
    expect(insideEvenOdd(ell, arm)).toBe(true);
    expect(insideConvex(ell, arm)).toBe(false);
  });

  it('holds the outline, and what lies within epsilon of it', () => {
    expect(insideEvenOdd(ell, { x: 0.75, y: 0.5 })).toBe(true);
    expect(insideEvenOdd(ell, { x: 0.5, y: 0.75 })).toBe(true);
    expect(insideEvenOdd(ell, { x: 0.75, y: 0.51 })).toBe(false);
    expect(insideEvenOdd(ell, { x: 0.75, y: 0.51 }, 0.02)).toBe(true);
    expect(insideEvenOdd(square, { x: 0, y: 0 })).toBe(true);
  });

  it('agrees with the convex test inside and out on a convex ring', () => {
    for (let k = 0; k < 200; k += 1) {
      const p = { x: -0.5 + ((k * 37) % 200) / 100, y: -0.5 + ((k * 53) % 200) / 100 };
      expect(insideEvenOdd(square, p)).toBe(insideConvex(square, p));
    }
  });

  it('leaves out what a self-crossing ring winds round twice', () => {
    expect(insideEvenOdd(pentagram, { x: 0, y: 0 })).toBe(false);
    expect(insideEvenOdd(pentagram, { x: 0, y: 0.7 })).toBe(true);
  });
});

describe('isConvexPolygon', () => {
  it('takes convex rings, corners along a side and repeated corners included', () => {
    expect(isConvexPolygon(square)).toBe(true);
    expect(isConvexPolygon([...square].reverse())).toBe(true);
    expect(isConvexPolygon(ring([0, 0], [0.5, 0], [1, 0], [1, 1], [0, 1]))).toBe(true);
    expect(isConvexPolygon(ring([0, 0], [1, 0], [1, 0], [1, 1], [0, 1]))).toBe(true);
    expect(isConvexPolygon(ring([0, 0], [1, 0], [0.5, 1]))).toBe(true);
  });

  it('refuses a reflex corner, and a star that winds round twice', () => {
    expect(isConvexPolygon(ell)).toBe(false);
    expect(isConvexPolygon(pentagram)).toBe(false);
  });

  it('passes what has no area to test', () => {
    expect(isConvexPolygon(ring([0, 0], [1, 0]))).toBe(true);
    expect(isConvexPolygon(ring([0, 0], [1, 1], [2, 2]))).toBe(true);
  });

  it('reads a straight side with rounding noise in it as straight', () => {
    const noisy = ring([0, 0], [0.5, 1e-17], [1, 0], [1, 1], [1 + 1e-17, 1.5], [1, 2], [0, 2]);
    expect(isConvexPolygon(noisy)).toBe(true);
  });
});

describe('insideConvexBounds', () => {
  /** A seeded stream of numbers in [0, 1): the same rings and points every run. */
  const stream = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const within = (box: PolygonBox, p: Point) =>
    p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;

  it('bounds a convex ring by its outline widened by epsilon, either winding', () => {
    for (const shape of [
      square,
      [...square].reverse(),
      ring([0, 0], [1, 0], [0, 1]),
      ring([0, 0], [0.5, 0], [1, 0], [1, 1], [0, 1]),
    ]) {
      // Within a few epsilon: a sharp corner reaches further out, by epsilon over the sine of half its angle.
      const box = insideConvexBounds(shape, 1e-7)!;
      expect(box.minX).toBeCloseTo(-1e-7, 6);
      expect(box.minY).toBeCloseTo(-1e-7, 6);
      expect(box.maxX).toBeCloseTo(1 + 1e-7, 6);
      expect(box.maxY).toBeCloseTo(1 + 1e-7, 6);
      // The test takes the corner widened by epsilon, and the box holds it.
      expect(insideConvex(shape, { x: -0.9e-7, y: -0.9e-7 }, 1e-7)).toBe(true);
      expect(within(box, { x: -0.9e-7, y: -0.9e-7 })).toBe(true);
    }
  });

  it('claims no box where the test takes points past every corner, or every point', () => {
    // A sliver thinner than epsilon: the test takes points along its line a hundred times its length away.
    const sliver = ring([0, 0], [1, 0], [2, 1e-9]);
    expect(insideConvex(sliver, { x: 100, y: 5e-8 }, 1e-7)).toBe(true);
    expect(insideConvexBounds(sliver, 1e-7)).toBeNull();
    // No edge at all: the test takes every point.
    expect(insideConvex([], { x: 5, y: 5 })).toBe(true);
    expect(insideConvexBounds([])).toBeNull();
    expect(insideConvexBounds(ring([0.3, 0.4], [0.3, 0.4]))).toBeNull();
    // A straight ring, and a corner that is not a number.
    expect(insideConvexBounds(ring([0, 0], [1, 0], [2, 0]))).toBeNull();
    expect(insideConvexBounds(ring([0, 0], [1, 0], [Number.NaN, 1]))).toBeNull();
    expect(insideConvexBounds(ring([0, 0], [1, 0], [0, 2e100]))).toBeNull();
  });

  it('holds every point the test takes, for rings of every kind, size and place', () => {
    const random = stream(20261202);
    const between = (lo: number, hi: number) => lo + (hi - lo) * random();
    let bounded = 0;
    let taken = 0;
    for (let k = 0; k < 600; k += 1) {
      const scale = 10 ** between(-4, 1);
      const at = {
        x: between(-1000, 1000) * (k % 3 === 0 ? 1 : 1e-3),
        y: between(-1000, 1000) * (k % 3 === 0 ? 1 : 1e-3),
      };
      const n = 3 + Math.floor(random() * 6);
      let corners: Point[];
      const kind = k % 6;
      if (kind <= 2) {
        // Convex: corners round a circle, some of them along a side (a crease ending there from the other face).
        const angles = Array.from({ length: n }, () => between(0, 2 * Math.PI)).sort(
          (a, b) => a - b
        );
        corners = angles.map((angle) => ({
          x: at.x + scale * Math.cos(angle),
          y: at.y + scale * Math.sin(angle),
        }));
        if (kind === 1)
          corners = corners.flatMap((c, i) => {
            const d = corners[(i + 1) % corners.length]!;
            const t = random();
            return [c, { x: c.x + (d.x - c.x) * t, y: c.y + (d.y - c.y) * t }];
          });
        if (kind === 2)
          corners = [...corners.slice(0, 2), corners[1]!, ...corners.slice(2)].reverse();
      } else if (kind === 3) {
        // Any corners in any order: reflex, self-crossing.
        corners = Array.from({ length: n }, () => ({
          x: at.x + scale * between(-1, 1),
          y: at.y + scale * between(-1, 1),
        }));
      } else if (kind === 4) {
        // A long thin strip, near a sliver.
        const width = scale * 10 ** between(-9, -3);
        const turn = between(0, Math.PI);
        const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
        corners = [
          [0, 0],
          [scale, 0],
          [scale, width],
          [0, width],
        ].map(([s, t]) => ({ x: at.x + s! * ux - t! * uy, y: at.y + s! * uy + t! * ux }));
      } else {
        // A triangle with one very sharp corner.
        const sharp = 10 ** between(-6, -1);
        corners = [
          at,
          { x: at.x + scale, y: at.y },
          { x: at.x + scale * Math.cos(sharp), y: at.y + scale * Math.sin(sharp) },
        ];
      }
      for (const epsilon of [0, 1e-7, scale * 1e-3]) {
        const box = insideConvexBounds(corners, epsilon);
        if (!box) continue;
        bounded += 1;
        // Points all round, near the box's sides, and along every edge's line far past its ends.
        const probes: Point[] = [];
        const wide = Math.max(box.maxX - box.minX, box.maxY - box.minY, scale);
        for (let j = 0; j < 150; j += 1)
          probes.push({
            x: between(box.minX - wide, box.maxX + wide),
            y: between(box.minY - wide, box.maxY + wide),
          });
        for (let j = 0; j < 60; j += 1) {
          const nudge = wide * 10 ** between(-12, -2);
          probes.push(
            { x: box.minX - nudge, y: between(box.minY, box.maxY) },
            { x: box.maxX + nudge, y: between(box.minY, box.maxY) }
          );
          probes.push(
            { x: between(box.minX, box.maxX), y: box.minY - nudge },
            { x: between(box.minX, box.maxX), y: box.maxY + nudge }
          );
        }
        corners.forEach((a, i) => {
          const b = corners[(i + 1) % corners.length]!;
          for (const t of [-1e3, -10, -1, 2, 11, 1e3]) {
            for (const off of [-epsilon / 2, 0, epsilon / 2]) {
              const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              probes.push({
                x: a.x + (b.x - a.x) * t - ((b.y - a.y) / length) * off,
                y: a.y + (b.y - a.y) * t + ((b.x - a.x) / length) * off,
              });
            }
          }
        });
        for (const p of probes) {
          if (!insideConvex(corners, p, epsilon)) continue;
          taken += 1;
          if (!within(box, p))
            throw new Error(
              `ring ${k} at epsilon ${epsilon}: the test takes ${p.x}, ${p.y} outside ${JSON.stringify(box)}`
            );
        }
      }
    }
    // Most rings are bounded (1,450 of 1,800 when written), and the probes reached points the test takes (17,034).
    expect(bounded).toBeGreaterThan(1300);
    expect(taken).toBeGreaterThan(10_000);
  });
});
