import { describe, expect, it } from 'vitest';
import { MAX_SHADE_CORNERS, type PicturePoint } from './annotationModel';
import { closesShade, shadePress, shadePreview, shadeStep, shadeUnpick } from './shadePicks';

const TRIANGLE: readonly PicturePoint[] = [
  [0.2, 0.2],
  [0.6, 0.25],
  [0.4, 0.6],
];
const NO_CLOSE = { closes: false, double: false };

describe('laying a shade', () => {
  it('asks for the first corner, the next, and from the third the next or the close', () => {
    expect(shadeStep([])).toBe('shade-first');
    expect(shadeStep(TRIANGLE.slice(0, 1))).toBe('shade-next');
    expect(shadeStep(TRIANGLE.slice(0, 2))).toBe('shade-next');
    expect(shadeStep(TRIANGLE)).toBe('shade-close');
  });

  it('lays a corner at each press, and none where a press lands on the last again', () => {
    const one = shadePress([], [0.2, 0.2], NO_CLOSE);
    expect(one).toEqual({ kind: 'corner', corners: [[0.2, 0.2]] });
    expect(shadePress(one.corners, [0.2, 0.2], NO_CLOSE)).toEqual(one);
    expect(shadePress(one.corners, [0.6, 0.25], NO_CLOSE)).toEqual({
      kind: 'corner',
      corners: TRIANGLE.slice(0, 2),
    });
  });

  it('closes on the first corner, once it has three', () => {
    expect(closesShade(TRIANGLE.slice(0, 2), [0.2, 0.2], 0.02)).toBe(false);
    expect(closesShade(TRIANGLE, [0.21, 0.2], 0.02)).toBe(true);
    expect(closesShade(TRIANGLE, [0.25, 0.2], 0.02)).toBe(false);
    expect(shadePress(TRIANGLE, [0.2, 0.2], { closes: true, double: false })).toEqual({
      kind: 'done',
      corners: TRIANGLE,
    });
  });

  it('closes on a double press, on the corners its first press laid', () => {
    expect(shadePress(TRIANGLE, [0.4, 0.61], { closes: false, double: true })).toEqual({
      kind: 'done',
      corners: TRIANGLE,
    });
  });

  it('refuses to close corners that lie along one line, keeping them for another', () => {
    const along: PicturePoint[] = [
      [0.1, 0.1],
      [0.5, 0.5],
      [0.9, 0.9],
    ];
    expect(shadePress(along, [0.1, 0.1], { closes: true, double: false })).toEqual({
      kind: 'refused',
      refusal: 'no-area',
      corners: along,
    });
  });

  it('closes by itself at as many corners as a shade may have', () => {
    const corners = Array.from({ length: MAX_SHADE_CORNERS - 1 }, (_, index): PicturePoint => {
      const turn = (index / MAX_SHADE_CORNERS) * 2 * Math.PI;
      return [0.5 + 0.4 * Math.cos(turn), 0.5 + 0.4 * Math.sin(turn)];
    });
    const last = shadePress(corners, [0.9, 0.45], NO_CLOSE);
    expect(last.kind).toBe('done');
    expect(last.corners).toHaveLength(MAX_SHADE_CORNERS);
  });

  it('takes the last corner back for Escape, and says when there is none', () => {
    expect(shadeUnpick(TRIANGLE)).toEqual(TRIANGLE.slice(0, 2));
    expect(shadeUnpick([])).toBeNull();
  });

  it('previews the shade a press would lay, from three corners', () => {
    expect(shadePreview(TRIANGLE.slice(0, 1), [0.6, 0.25], false)).toBeNull();
    expect(shadePreview(TRIANGLE.slice(0, 2), [0.4, 0.6], false)).toEqual(TRIANGLE);
    // Where it would close, the corners laid alone.
    expect(shadePreview(TRIANGLE, [0.2, 0.2], true)).toEqual(TRIANGLE);
  });
});
