// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as svgImage from '../../lib/svgImage';
import { picturesByHand, type HandPictures } from './handPictures.testSupport';
import { svgBitmap } from './svgBitmap';

const SIDES = { left: 0, right: 2, bottom: 0, top: 1 };
const PHOTO = '<image width="8" height="6" href="data:image/jpeg;base64,/9j/4A+="/>';
const LETTERS = '<text x="1" y="2"><tspan font-family="Noto Sans">Repeat behind</tspan></text>';
const svgWith = (inside: string) => `<svg xmlns="http://www.w3.org/2000/svg">${inside}<g/></svg>`;

let hand: HandPictures;
beforeEach(() => {
  hand = picturesByHand();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a picture as pixels', () => {
  it('is as fine as it is asked for', async () => {
    const made = await svgBitmap('<svg/>', SIDES, 100);
    expect(made).toMatchObject({ svg: '<svg/>', sides: SIDES, fine: 100 });
    expect(hand.sizes).toEqual([[200, 100]]);
    expect(hand.drawn).toEqual([[0, 0, 200, 100]]);
  });

  it('can be a part of it, with the rest beside the canvas', async () => {
    const part = { left: 0.5, right: 1, bottom: 0.25, top: 0.75 };
    const made = await svgBitmap('<svg/>', SIDES, 400, part);
    expect(made.sides).toEqual(part);
    expect(hand.sizes).toEqual([[200, 200]]);
    expect(hand.drawn).toEqual([[-200, -100, 800, 400]]);
  });

  it('waits for the photos and letters in it, which a browser can have later than it says', async () => {
    let come: () => void = () => undefined;
    const waits = vi
      .spyOn(svgImage, 'embeddedPartsDrawn')
      .mockImplementation(() => new Promise((done) => (come = done)));
    const late = [PHOTO, PHOTO.replace('/>', '></image>'), LETTERS, PHOTO + LETTERS];
    for (const inside of late) {
      const { length } = hand.sizes;
      void svgBitmap(svgWith(inside), SIDES, 100);
      await hand.settle();
      // Beside one without them, for it to be told that they are there.
      expect(hand.opened.slice(-2).map(decodeURIComponent)).toEqual([
        expect.stringContaining(inside),
        expect.stringContaining(svgWith('')),
      ]);
      expect(hand.sizes).toHaveLength(length);
      come();
      await hand.settle();
      expect(hand.sizes).toHaveLength(length + 1);
    }
    expect(waits).toHaveBeenCalledTimes(late.length);
  });

  it('waits for nothing where there are none', async () => {
    const waits = vi.spyOn(svgImage, 'embeddedPartsDrawn');
    await svgBitmap(svgWith('<path d="M0 0"/>'), SIDES, 100);
    expect(waits).not.toHaveBeenCalled();
    expect(hand.opened).toHaveLength(1);
  });
});
