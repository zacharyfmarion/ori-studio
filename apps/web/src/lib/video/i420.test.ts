import { describe, expect, it } from 'vitest';
import { I420_NUMBERS, i420Length } from './i420';

const WHOLE = 65_536;
const { brightness, blue, red } = I420_NUMBERS;

/** A number for one color, as the shader works it out (`fold/video/foldVideoI420.ts`). */
const numberOf = (
  { shares, none }: (typeof I420_NUMBERS)[keyof typeof I420_NUMBERS],
  color: readonly number[]
) => none + Math.floor(shares.reduce((sum, share, k) => sum + share * color[k], 0) / WHOLE + 0.5);

describe('a picture for the video encoder', () => {
  it.each([
    ['white', [255, 255, 255], [235, 128, 128]],
    ['black', [0, 0, 0], [16, 128, 128]],
    ['the gray of the paper’s other side', [0xb3, 0xb3, 0xb3], [170, 128, 128]],
    ['red', [255, 0, 0], [63, 102, 240]],
    ['green', [0, 255, 0], [173, 42, 26]],
    ['blue', [0, 0, 255], [32, 240, 118]],
  ])('has %s as television does', (_name, color, numbers) => {
    expect([brightness, blue, red].map((which) => numberOf(which, color))).toEqual(numbers);
  });

  it('gives no gray a tint', () => {
    for (const { shares } of [blue, red]) {
      expect(shares.reduce((sum, share) => sum + share, 0)).toBe(0);
    }
  });

  it('reads back within two levels of what went in', () => {
    const levels = [0, 51, 102, 153, 204, 255];
    for (const r of levels)
      for (const g of levels)
        for (const b of levels) {
          // By the standard's own formula, as a player does.
          const y = (255 / 219) * (numberOf(brightness, [r, g, b]) - 16);
          const cb = (255 / 224) * (numberOf(blue, [r, g, b]) - 128);
          const cr = (255 / 224) * (numberOf(red, [r, g, b]) - 128);
          expect(Math.abs(y + 1.5748 * cr - r)).toBeLessThanOrEqual(2);
          expect(Math.abs(y - 0.187324 * cb - 0.468124 * cr - g)).toBeLessThanOrEqual(2);
          expect(Math.abs(y + 1.8556 * cb - b)).toBeLessThanOrEqual(2);
        }
  });

  it('has a brightness for each pixel, and two more numbers for every four', () => {
    expect(i420Length(4, 2)).toBe(8 + 2 + 2);
  });
});
