/**
 * Pictures as a video encoder takes them (I420): a brightness for every pixel,
 * then two numbers for the colour of every square of four, how blue and how red.
 *
 * An encoder would read a canvas itself, but not the same way in every browser:
 * Chrome writes the full range of brightness, which other players take for the
 * limited one, and white paper plays gray. Made here, the pictures are the same
 * everywhere.
 */

/** How to read those numbers: black is 16 and white 235. The encoder and the file must both say so. */
export const I420_COLORS = {
  primaries: 'bt709',
  transfer: 'iec61966-2-1',
  matrix: 'bt709',
  fullRange: false,
} as const satisfies VideoColorSpaceInit;

/** The bytes a picture takes. */
export function i420Length(width: number, height: number): number {
  return (width * height * 3) / 2;
}

// BT.709 in whole numbers, in 65536ths and rounded. The colours' shares add up
// to nothing, so white, gray and black have exactly no colour.
const BLACK = (16 << 16) + (1 << 15);
const NO_COLOR = (128 << 18) + (1 << 17);

function brightness(pixel: number): number {
  const red = pixel & 255;
  const green = (pixel >> 8) & 255;
  const blue = (pixel >> 16) & 255;
  return (11966 * red + 40254 * green + 4064 * blue + BLACK) >> 16;
}

/**
 * Writes a picture's RGBA pixels to `out`. Both its sides are even. With
 * `bottomRowFirst` the pixels start at the bottom row, as WebGL reads them.
 */
export function writeI420(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  out: Uint8Array,
  bottomRowFirst = false
): void {
  // A pixel at a time rather than a byte: half the time in Firefox.
  const rgba = new Int32Array(pixels.buffer, pixels.byteOffset, width * height);
  let blueAt = width * height;
  let redAt = blueAt + blueAt / 4;
  for (let row = 0; row < height; row += 2) {
    const upper = (bottomRowFirst ? height - 1 - row : row) * width;
    const lower = bottomRowFirst ? upper - width : upper + width;
    const outUpper = row * width;
    const outLower = outUpper + width;
    for (let x = 0; x < width; x += 2) {
      const a = rgba[upper + x];
      const b = rgba[upper + x + 1];
      const c = rgba[lower + x];
      const d = rgba[lower + x + 1];
      out[outUpper + x] = brightness(a);
      out[outUpper + x + 1] = brightness(b);
      out[outLower + x] = brightness(c);
      out[outLower + x + 1] = brightness(d);
      // The four pixels' sums, red and blue side by side in one number.
      const redBlue = (a & 0xff00ff) + (b & 0xff00ff) + (c & 0xff00ff) + (d & 0xff00ff);
      const red = redBlue & 0xffff;
      const blue = redBlue >> 16;
      const green = ((a >> 8) & 255) + ((b >> 8) & 255) + ((c >> 8) & 255) + ((d >> 8) & 255);
      out[blueAt++] = (-6596 * red - 22189 * green + 28785 * blue + NO_COLOR) >> 18;
      out[redAt++] = (28785 * red - 26145 * green - 2640 * blue + NO_COLOR) >> 18;
    }
  }
}
