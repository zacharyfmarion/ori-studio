import { describe, expect, it } from 'vitest';
import { i420Length, writeI420 } from './i420';

type Rgb = readonly [red: number, green: number, blue: number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const RED: Rgb = [255, 0, 0];

/** A picture given row by row, as the encoder will get it. */
function converted(rows: readonly (readonly Rgb[])[], bottomRowFirst = false) {
  const height = rows.length;
  const width = rows[0].length;
  const pixels = Uint8Array.from(rows.flat().flatMap((color) => [...color, 255]));
  const out = new Uint8Array(i420Length(width, height));
  writeI420(pixels, width, height, out, bottomRowFirst);
  const count = width * height;
  return {
    brightness: [...out.slice(0, count)],
    blue: [...out.slice(count, count * 1.25)],
    red: [...out.slice(count * 1.25)],
  };
}

const filled = (color: Rgb) => [
  [color, color],
  [color, color],
];

describe('a picture for the video encoder', () => {
  it.each<[name: string, color: Rgb, brightness: number, blue: number, red: number]>([
    ['white', WHITE, 235, 128, 128],
    ['black', BLACK, 16, 128, 128],
    ['the gray of the paper’s other side', [0xb3, 0xb3, 0xb3], 170, 128, 128],
    ['red', RED, 63, 102, 240],
    ['green', [0, 255, 0], 173, 42, 26],
    ['blue', [0, 0, 255], 32, 240, 118],
  ])('writes %s as television does', (_name, color, brightness, blue, red) => {
    expect(converted(filled(color))).toEqual({
      brightness: [brightness, brightness, brightness, brightness],
      blue: [blue],
      red: [red],
    });
  });

  it('gives no gray a tint', () => {
    for (let level = 0; level < 256; level += 1) {
      const { blue, red } = converted(filled([level, level, level]));
      expect([level, ...blue, ...red]).toEqual([level, 128, 128]);
    }
  });

  it('reads back within two levels of what went in', () => {
    for (let red = 0; red < 256; red += 51) {
      for (let green = 0; green < 256; green += 51) {
        for (let blue = 0; blue < 256; blue += 51) {
          const shown = asPlayed(converted(filled([red, green, blue])));
          expect(Math.abs(shown[0] - red)).toBeLessThanOrEqual(2);
          expect(Math.abs(shown[1] - green)).toBeLessThanOrEqual(2);
          expect(Math.abs(shown[2] - blue)).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('keeps every pixel’s brightness and one color for each square of four', () => {
    const { brightness, blue, red } = converted([
      [RED, BLACK, WHITE, WHITE],
      [RED, BLACK, WHITE, BLACK],
    ]);
    expect(brightness).toEqual([63, 16, 235, 235, 63, 16, 235, 16]);
    // Half of red's color; the lines on white paper stay without any.
    expect(blue).toEqual([115, 128]);
    expect(red).toEqual([184, 128]);
  });

  it('turns the picture the right way up when its bottom row comes first', () => {
    const rows = [
      [WHITE, WHITE],
      [WHITE, BLACK],
      [RED, RED],
      [BLACK, RED],
    ];
    expect(converted([...rows].reverse(), true)).toEqual(converted(rows));
    expect(converted([...rows].reverse())).not.toEqual(converted(rows));
  });
});

/** The color a player shows for the first pixel, by the standard's own formula. */
function asPlayed({ brightness, blue, red }: ReturnType<typeof converted>): Rgb {
  const y = (255 / 219) * (brightness[0] - 16);
  const cb = (255 / 224) * (blue[0] - 128);
  const cr = (255 / 224) * (red[0] - 128);
  return [y + 1.5748 * cr, y - 0.187324 * cb - 0.468124 * cr, y + 1.8556 * cb];
}
