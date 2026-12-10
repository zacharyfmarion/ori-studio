import { describe, expect, it } from 'vitest';
import { NO_INK, pictureInk, inkTopBetween, type PictureInk } from './pictureInk';
import { NUMBER_INK_GAP_MM, numberByInk, numberRoomOver, type SetNumber } from './stepNumberPlace';

/** Markup drawn in mm: a page picture's markup is in pt. */
const inMm = (body: string) => pictureInk(`<g transform="scale(${72 / 25.4})">${body}</g>`);
const NUMBER: SetNumber = { width: 6, above: 4.43, below: 0 };

/**
 * How far the number's box at `place` is from the nearest ink, as the box
 * grows evenly every way — where, as in every case here, nothing is drawn
 * over the number.
 */
function gapOf(ink: PictureInk, place: { x: number; baseline: number }, number = NUMBER): number {
  let lo = 0;
  let hi = 50;
  for (let i = 0; i < 50; i += 1) {
    const g = (lo + hi) / 2;
    const top = inkTopBetween(ink, place.x - g, place.x + number.width + g);
    if (top === null || top > place.baseline + number.below + g) lo = g;
    else hi = g;
  }
  return lo;
}

/** Within a tenth of a mm: a window's arc is read as a polygon inside it. */
const near = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThan(0.1);

describe('numberByInk', () => {
  it('stands the gap over a square, at its left edge', () => {
    const ink = inMm('<rect x="10" y="10" width="30" height="30"/>');
    const place = numberByInk(ink, NUMBER)!;
    expect(place.x).toBeCloseTo(10, 9);
    expect(place.baseline).toBeCloseTo(10 - NUMBER_INK_GAP_MM, 9);
  });

  it('drops beside a shape that rises to the right, the gap from its slope', () => {
    // A triangle from (0, 40) up to (40, 0): the leftmost ink in its top half is at (20, 20).
    const ink = inMm('<path d="M0,40L40,0L40,40Z"/>');
    const place = numberByInk(ink, NUMBER)!;
    expect(place.x).toBeCloseTo(20, 9);
    // The slope, 40 − x down, is highest under the box's grown right edge.
    const right = 20 + NUMBER.width + NUMBER_INK_GAP_MM;
    expect(place.baseline).toBeCloseTo(40 - right - NUMBER_INK_GAP_MM, 9);
    expect(gapOf(ink, place)).toBeCloseTo(NUMBER_INK_GAP_MM, 3);
  });

  it('is not drawn out to the left by a low arrow tail', () => {
    const ink = inMm(
      '<rect x="20" y="20" width="20" height="20"/>' +
        '<line x1="0" y1="38" x2="20" y2="38" stroke="#000000" stroke-width="0.5"/>'
    );
    const place = numberByInk(ink, NUMBER)!;
    expect(place.x).toBeCloseTo(20, 9);
    expect(place.baseline).toBeCloseTo(20 - NUMBER_INK_GAP_MM, 9);
  });

  it('follows a close-up window round its arc', () => {
    const ink = inMm(
      '<defs><clipPath id="w"><circle cx="50" cy="50" r="20"/></clipPath></defs>' +
        '<g clip-path="url(#w)"><rect x="0" y="0" width="100" height="100" fill="#ffffff"/></g>'
    );
    const place = numberByInk(ink, NUMBER)!;
    near(place.x, 30);
    // The arc's highest point under the box grown by the gap is under its right edge, short of the centre.
    const right = 30 + NUMBER.width + NUMBER_INK_GAP_MM;
    near(place.baseline, 50 - Math.sqrt(400 - (50 - right) ** 2) - NUMBER_INK_GAP_MM);
    near(gapOf(ink, place), NUMBER_INK_GAP_MM);
  });

  it('stands an upload the gap off its box', () => {
    const ink = inMm(
      '<svg x="10" y="20" width="20" height="20"><circle cx="15" cy="15" r="1"/></svg>'
    );
    const place = numberByInk(ink, NUMBER)!;
    expect(place.x).toBeCloseTo(10, 9);
    expect(place.baseline).toBeCloseTo(20 - NUMBER_INK_GAP_MM, 9);
  });

  it('leaves a picture that draws nothing to its box', () => {
    expect(numberByInk(NO_INK, NUMBER)).toBeNull();
    expect(numberByInk(inMm('<path d="M0,0L10,10" fill="none"/>'), NUMBER)).toBeNull();
  });

  it('keeps clear of figures that reach under the baseline', () => {
    const ink = inMm('<rect x="10" y="10" width="30" height="30"/>');
    const place = numberByInk(ink, { ...NUMBER, below: 1 })!;
    expect(place.baseline).toBeCloseTo(10 - NUMBER_INK_GAP_MM - 1, 9);
  });
});

describe('numberRoomOver', () => {
  it('is what the number takes over the picture, none where it drops into it', () => {
    expect(numberRoomOver(5, NUMBER, 10)).toBeCloseTo(9.43, 9);
    expect(numberRoomOver(20, NUMBER, 10)).toBe(0);
  });
});
