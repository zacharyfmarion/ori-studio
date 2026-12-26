import { describe, expect, it } from 'vitest';
import {
  SHADE_AMBIENT,
  SHADE_DIFFUSE,
  SHADE_FACING,
  SHADE_GLSL,
  SHADE_MAX,
  SHADE_MIN,
  shadeColor,
  shadeFor,
  shadeStrength,
  shownNormal,
} from '../src/shading.js';

/**
 * The one shade band. The GLSL is checked textually because the shader cannot
 * be compiled here; what matters is that the numbers it carries are the same
 * constants the CPU paths read, which is the whole reason the module exists.
 */
describe('shadeFor', () => {
  const light: [number, number, number] = [-0.45, 0.58, 0.68];

  it('is the historical band for a face square to the eye', () => {
    // n = (0,0,1): diffuse = lz/|l|, plus the facing lift.
    const lz = 0.68 / Math.hypot(-0.45, 0.58, 0.68);
    expect(shadeFor([0, 0, 1], light)).toBeCloseTo(0.74 + lz * 0.3 + 0.04, 12);
  });

  it('lights the side that shows, whichever way its triangle is wound', () => {
    const seen = shadeFor([-0.2, 0.3, 1], light);
    expect(shadeFor(shownNormal([-0.2, 0.3, 1], 4), light)).toBe(seen);
    expect(shadeFor(shownNormal([0.2, -0.3, -1], -4), light)).toBe(seen);
  });

  it('does not jump as the paper it lights passes upright', () => {
    // The depth of its normal goes through zero there; the side that shows is the same.
    const [before, upright, after] = [0.001, 0, -0.001].map((z) => shadeFor([-1, 0, z], light));
    expect(before).toBeCloseTo(upright!, 3);
    expect(after).toBeCloseTo(upright!, 3);
  });

  it('clamps to the band and leaves a sliver unlit', () => {
    // Facing straight away from the light and the eye: ambient only, floored.
    expect(shadeFor([0, 0, 1], [0, 0, -1])).toBe(Math.max(SHADE_MIN, SHADE_AMBIENT + SHADE_FACING));
    expect(shadeFor([0, 0, 1], [0, 0, 1])).toBe(
      Math.min(SHADE_MAX, SHADE_AMBIENT + SHADE_DIFFUSE + SHADE_FACING)
    );
    expect(shadeFor([0, 0, 0], light)).toBe(1);
  });

  it('does not depend on either vector’s length', () => {
    expect(shadeFor([0, 0, 5], light)).toBeCloseTo(shadeFor([0, 0, 1], light), 12);
    expect(shadeFor([0, 0, 1], [-4.5, 5.8, 6.8])).toBeCloseTo(shadeFor([0, 0, 1], light), 12);
  });

  it('applies the strength’s share of the band, pulling every shade toward 1', () => {
    const away: [number, number, number] = [0.83, 0, 0.55];
    const full = shadeFor(away, light);
    expect(shadeFor(away, light, 1)).toBe(full);
    expect(shadeFor(away, light, 0)).toBe(1);
    expect(shadeFor(away, light, 0.5)).toBeCloseTo(1 + (full - 1) / 2, 12);
    // A face square to the light lifts less, too: the light still reads as one light.
    const square = shadeFor([0, 0, 1], [0, 0, 1]);
    expect(shadeFor([0, 0, 1], [0, 0, 1], 0.5)).toBeCloseTo(1 + (square - 1) / 2, 12);
  });

  it('reads a strength outside 0–1 as its nearest end, and a non-number as full', () => {
    expect(shadeStrength(undefined)).toBe(1);
    expect(shadeStrength(Number.NaN)).toBe(1);
    expect(shadeStrength(-0.5)).toBe(0);
    expect(shadeStrength(3)).toBe(1);
    expect(shadeFor([0.83, 0, 0.55], light, 3)).toBe(shadeFor([0.83, 0, 0.55], light));
  });
});

describe('shadeColor', () => {
  it('multiplies and clamps each channel, the way the framebuffer does', () => {
    expect(shadeColor([1, 0.5, 0], 1.08)).toEqual([1, 0.54, 0]);
    expect(shadeColor([1, 0.5, 0], 0.68)).toEqual([0.68, 0.34, 0]);
  });
});

describe('SHADE_GLSL', () => {
  it('carries the same constants as the CPU band', () => {
    for (const constant of [SHADE_AMBIENT, SHADE_DIFFUSE, SHADE_FACING, SHADE_MIN, SHADE_MAX]) {
      expect(SHADE_GLSL).toContain(String(constant));
    }
    expect(SHADE_GLSL).toContain('float shadeFor(vec3 normal, vec3 lightDir, float strength)');
    expect(SHADE_GLSL).toContain('mix(1.0, band, clamp(strength, 0.0, 1.0))');
  });

  it('turns no normal by the sign of its depth, which is noise on upright paper', () => {
    expect(SHADE_GLSL).not.toContain('-normal');
    expect(SHADE_GLSL).not.toContain('<');
  });

  it('prints every constant as a float literal', () => {
    // `clamp(1 + ...)` would be an int in GLSL and fail to compile.
    // Numbers only, not the 3 in `vec3`.
    const literals = SHADE_GLSL.match(/(?<![\w.])\d+(?:\.\d+)?(?!\w)/g) ?? [];
    expect(literals.length).toBeGreaterThanOrEqual(5);
    for (const literal of literals) {
      expect(literal).toMatch(/\./);
    }
  });
});
