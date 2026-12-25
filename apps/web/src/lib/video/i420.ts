/**
 * Pictures as a video encoder takes them (I420): a brightness for every pixel,
 * row by row from the top, then two numbers for the colour of every square of
 * four, how blue they all are and then how red.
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

/**
 * BT.709 in whole numbers: what a pixel's red, green and blue each add to a
 * number, in 65536ths, and what the number is with none of them. The colours'
 * shares add up to nothing, so white, gray and black have exactly no colour.
 */
export const I420_NUMBERS = {
  brightness: { shares: [11966, 40254, 4064], none: 16 },
  blue: { shares: [-6596, -22189, 28785], none: 128 },
  red: { shares: [28785, -26145, -2640], none: 128 },
} as const;

/** The bytes a picture takes. */
export function i420Length(width: number, height: number): number {
  return (width * height * 3) / 2;
}
