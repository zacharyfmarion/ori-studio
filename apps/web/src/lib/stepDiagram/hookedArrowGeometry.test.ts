import { describe, expect, it } from 'vitest';
import { ANNOTATION_INK_MM } from '../../diagram/annotate/canvasInk';
import {
  EDGE_HOOK_REACH_MM,
  edgeHookCubics,
  HOOK_INK_MM,
  hookSideOf,
  valleyHookCubic,
  type HookCubic,
} from './hookedArrowGeometry';
import type { SvgPoint } from './stepDiagramGeometry';

/** Drawing units in a millimetre: one ink of 1 unit, so a mm is 1 / HOOK_INK_MM units. */
const INK = 1;
const MM = INK / HOOK_INK_MM;

function pointOn([a, b, c, d]: HookCubic, t: number): SvgPoint {
  const s = 1 - t;
  return {
    x: s ** 3 * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t ** 3 * d.x,
    y: s ** 3 * a.y + 3 * s * s * t * b.y + 3 * s * t * t * c.y + t ** 3 * d.y,
  };
}

function sampled(cubics: readonly HookCubic[], per = 2000): SvgPoint[] {
  return cubics.flatMap((cubic) =>
    Array.from({ length: per + 1 }, (_, k) => pointOn(cubic, k / per))
  );
}

/** A hook along +x from the origin, `lengthMm` long; the page's y is down, so its left is −y. */
function valleyAlongX(lengthMm: number, side: 1 | -1) {
  const cubic = valleyHookCubic({ x: 0, y: 0 }, { x: lengthMm * MM, y: 0 }, side, INK);
  if (!cubic) throw new Error('no hook');
  return cubic;
}

describe('valleyHookCubic', () => {
  it('reads millimetres in the ink a mark prints in', () => {
    expect(HOOK_INK_MM).toBeCloseTo(ANNOTATION_INK_MM, 12);
  });

  it.each([
    // length, reach behind the tail, crosses back beside it, highest point, all mm
    [6, 0.99, 1.93, 1.99],
    [10, 1.1, 2.44, 2.74],
    [15, 1.29, 3.01, 3.69],
    [20, 1.48, 3.56, 4.64],
    [30, 1.9, 4.65, 6.53],
    [40, 2.33, 5.74, 8.42],
  ])(
    'a %i mm hook loops %f mm behind its tail, crosses back %f mm beside it and rises %f mm',
    (length, behind, beside, highest) => {
      // Looping to the left of travel along +x is toward −y on the page.
      const points = sampled([valleyAlongX(length, 1)]).map(({ x, y }) => ({
        along: x / MM,
        out: -y / MM,
      }));
      expect(-Math.min(...points.map((p) => p.along))).toBeCloseTo(behind, 1);
      expect(Math.max(...points.map((p) => p.out))).toBeCloseTo(highest, 1);
      const crossing = points.findIndex(
        (p, k) => k > 0 && points[k - 1]!.along < 0 && p.along >= 0 && p.out > 0
      );
      expect(points[crossing]!.out).toBeCloseTo(beside, 1);
    }
  );

  it('starts on the tail, ends on the tip, and loops to the side it is given', () => {
    const left = valleyAlongX(20, 1);
    const right = valleyAlongX(20, -1);
    expect(left[0]).toEqual({ x: 0, y: 0 });
    expect(left[3]).toEqual({ x: 20 * MM, y: 0 });
    // The other side is the same hook mirrored across the chord.
    for (const [index, point] of left.entries()) {
      expect(right[index]!.x).toBeCloseTo(point.x, 12);
      expect(right[index]!.y).toBeCloseTo(-point.y, 12);
    }
  });

  it('keeps its loop in print millimetres at any drawing scale', () => {
    const small = valleyHookCubic({ x: 0, y: 0 }, { x: 20 * MM, y: 0 }, 1, INK)!;
    const large = valleyHookCubic({ x: 0, y: 0 }, { x: 40 * MM, y: 0 }, 1, 2 * INK)!;
    // Twice the ink per unit is the same 20 mm arrow drawn twice as large.
    for (const [index, point] of small.entries()) {
      expect(large[index]!.x).toBeCloseTo(2 * point.x, 9);
      expect(large[index]!.y).toBeCloseTo(2 * point.y, 9);
    }
  });

  it('turns with the arrow', () => {
    const along = valleyHookCubic({ x: 0, y: 0 }, { x: 0, y: 20 * MM }, -1, INK)!;
    const reference = valleyAlongX(20, -1);
    // A quarter turn clockwise on the page (y down): (x, y) → (−y, x).
    for (const [index, point] of reference.entries()) {
      expect(along[index]!.x).toBeCloseTo(-point.y, 9);
      expect(along[index]!.y).toBeCloseTo(point.x, 9);
    }
  });

  it('is none when its ends meet or the ink is no size', () => {
    expect(valleyHookCubic({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
    expect(valleyHookCubic({ x: 0, y: 0 }, { x: 1, y: 0 }, 1, 0)).toBeNull();
  });
});

describe('edgeHookCubics', () => {
  const hook = (widthMm: number, side: 1 | -1) => {
    const cubics = edgeHookCubics({ x: 0, y: 0 }, { x: widthMm * MM, y: 0 }, side, INK);
    if (!cubics) throw new Error('no hook');
    return cubics;
  };

  it('runs from the tail out to its reach and back down to the tip', () => {
    const [up, down] = hook(4, 1);
    expect(up[0]).toEqual({ x: 0, y: 0 });
    expect(down[3]).toEqual({ x: 4 * MM, y: 0 });
    expect(up[3]).toEqual(down[0]);
    // Its top, out to the left of travel along +x: −y on the page.
    expect(up[3].x / MM).toBeCloseTo(2, 9);
    expect(-up[3].y / MM).toBeCloseTo(EDGE_HOOK_REACH_MM, 9);
    const points = sampled([up, down]);
    expect(-Math.min(...points.map((p) => p.y)) / MM).toBeCloseTo(EDGE_HOOK_REACH_MM, 6);
    // Never back across the chord: the whole hook is on its side of the line between its ends.
    expect(Math.max(...points.map((p) => p.y))).toBeLessThanOrEqual(1e-9);
  });

  it('comes down onto its tip from its side, so the head points back into the paper', () => {
    const [, down] = hook(4, 1);
    const [, , handle, tip] = down;
    // From its last handle to the tip: toward +y (back across from the side it reached out to).
    expect(tip.y - handle.y).toBeGreaterThan(0);
    expect(Math.abs(tip.x - handle.x)).toBeLessThan(Math.abs(tip.y - handle.y));
  });

  it('mirrors across the chord on the other side', () => {
    const left = hook(4, 1);
    const right = hook(4, -1);
    left.forEach((cubic, c) =>
      cubic.forEach((point, k) => {
        expect(right[c]![k]!.x).toBeCloseTo(point.x, 12);
        expect(right[c]![k]!.y).toBeCloseTo(-point.y, 12);
      })
    );
  });

  it('is none when its ends meet', () => {
    expect(edgeHookCubics({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
  });
});

describe('hookSideOf', () => {
  it('reads the side from the sign of a bend, left when it has none', () => {
    expect(hookSideOf(0.13)).toBe(1);
    expect(hookSideOf(-0.13)).toBe(-1);
    expect(hookSideOf(undefined)).toBe(1);
  });
});
