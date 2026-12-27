import { describe, expect, it } from 'vitest';
import { FOLD_VIDEO_SIZES, type FoldVideoShape, type FoldVideoSize } from './foldVideo';
import {
  foldVideoLayout,
  foldVideoPatternPlace,
  isFoldVideoForPhone,
  type FoldVideoBox,
} from './foldVideoLayout';
import { drawFoldVideoWords, type FoldVideoPen } from './foldVideoWords';

const SHAPES: FoldVideoShape[] = ['square', 'wide', 'tall'];
/** What a file of that size is laid out by. */
const lookFor = (file: FoldVideoSize, captions: boolean, pattern = false) => ({
  captions,
  pattern: pattern ? foldVideoPatternPlace(file) : null,
  phone: isFoldVideoForPhone(file),
});
const laidOut = (
  shape: FoldVideoShape,
  captions: boolean,
  { pattern = false, scale = 1 }: { pattern?: boolean; scale?: number } = {}
) => {
  const file = FOLD_VIDEO_SIZES[shape];
  const size = { width: file.width * scale, height: file.height * scale };
  return foldVideoLayout(lookFor(file, captions, pattern), size);
};
const bottom = (box: FoldVideoBox) => box.y + box.height;
const right = (box: FoldVideoBox) => box.x + box.width;

describe('foldVideoLayout', () => {
  it.each(SHAPES)('gives the paper the whole %s picture without captions', (shape) => {
    const all = { x: 0, y: 0, ...FOLD_VIDEO_SIZES[shape] };
    expect(laidOut(shape, false)).toEqual({ paper: all, clear: all, words: null, pattern: null });
  });

  it.each(SHAPES)('sets the words right under the paper in a %s picture, centred', (shape) => {
    const { paper, words } = laidOut(shape, true);
    const { width, height } = FOLD_VIDEO_SIZES[shape];
    expect(words!.y).toBeCloseTo(bottom(paper), 9);
    expect(words!.x + words!.width / 2).toBeCloseTo(width / 2, 9);
    for (const box of [paper, words!]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(right(box)).toBeLessThanOrEqual(width);
      expect(bottom(box)).toBeLessThanOrEqual(height + 1e-9);
    }
  });

  it.each(SHAPES)('lets paper on the move into all of a %s picture but the words', (shape) => {
    const { clear, words } = laidOut(shape, true);
    const { width } = FOLD_VIDEO_SIZES[shape];
    expect(clear).toEqual({ x: 0, y: 0, width, height: words!.y });
  });

  it.each(['square', 'wide'] as const)(
    'keeps the bottom of a %s picture for the words',
    (shape) => {
      const { words } = laidOut(shape, true);
      expect(words!.height).toBeCloseTo(0.17 * 1080, 9);
      expect(bottom(words!)).toBeCloseTo(1080, 9);
    }
  );

  it('centres a square of paper a little above the middle of a tall picture, clear of its bottom fifth', () => {
    const { paper, words } = laidOut('tall', true);
    expect(paper.width).toBe(1080);
    expect(paper.height).toBeCloseTo(1080, 9);
    const middle = paper.y + paper.height / 2;
    expect(middle).toBeLessThan(960);
    expect(middle).toBeGreaterThan(960 * 0.8);
    expect(bottom(words!)).toBeLessThanOrEqual(1920 * 0.8 + 1e-9);
  });

  it.each(SHAPES)('lays the preview of a %s video out as the file', (shape) => {
    const [file, preview] = [laidOut(shape, true), laidOut(shape, true, { scale: 0.3 })];
    for (const part of ['paper', 'clear', 'words'] as const) {
      for (const side of ['x', 'y', 'width', 'height'] as const)
        expect(preview[part]![side]).toBeCloseTo(file[part]![side] * 0.3, 9);
    }
  });

  it.each([
    ['tall', { width: 1080, height: 1836 }, { width: 824, height: 1400 }],
    ['wide', { width: 1620, height: 1080 }, { width: 1049, height: 700 }],
  ])(
    'lays out a preview that is not quite as %s as its file by what the file is',
    (_, file, preview) => {
      expect(foldVideoPatternPlace(file)).not.toBeNull();
      expect(foldVideoPatternPlace(preview)).toBeNull();
      const look = lookFor(file, true, true);
      const [there, here] = [foldVideoLayout(look, file), foldVideoLayout(look, preview)];
      for (const part of ['paper', 'words', 'pattern'] as const) {
        expect(here[part]!.x / preview.width).toBeCloseTo(there[part]!.x / file.width, 3);
        expect(here[part]!.y / preview.height).toBeCloseTo(there[part]!.y / file.height, 3);
      }
    }
  );
});

describe('the room for a crease pattern', () => {
  it.each([
    ['above', 1080, 1920],
    ['above', 1080, 1836],
    [null, 1080, 1834],
    [null, 1080, 1350],
    [null, 1080, 1080],
    [null, 1618, 1080],
    ['beside', 1620, 1080],
    ['beside', 1920, 1080],
  ])('is %s the model at %d × %d', (place, width, height) => {
    expect(foldVideoPatternPlace({ width, height })).toBe(place);
  });

  it.each(['square', 'portrait'] as const)('is not there in a %s picture', (shape) => {
    for (const captions of [true, false])
      expect(laidOut(shape, captions, { pattern: true })).toEqual(laidOut(shape, captions));
  });
});

describe('a crease pattern above the model', () => {
  const { paper, clear, words, pattern } = laidOut('tall', true, { pattern: true });

  it('stands over the room the model has, and that over the words', () => {
    expect(pattern!.x + pattern!.width / 2).toBeCloseTo(540, 9);
    expect(clear.y - bottom(pattern!)).toBeGreaterThan(15);
    expect(bottom(clear)).toBeCloseTo(words!.y, 9);
    expect(paper).toEqual(clear);
  });

  it('fills what a phone’s controls leave of the picture with them, all of them larger', () => {
    // As tall as the pattern, the model's room and the words were: 422, 680 and 184 pixels.
    expect(pattern!.height).toBeCloseTo(499.2, 9);
    expect(paper.height).toBeCloseTo(801.6, 9);
    expect(words!.height).toBeCloseTo(216, 9);
    expect(clear.y - bottom(pattern!)).toBeLessThan(20);
  });

  it('is clear of those controls, and so are two lines of words', () => {
    expect(pattern!.y).toBeGreaterThan(120);
    const lines: number[] = [];
    const pen = { fillText: (_, __, y) => lines.push(y) } as Partial<FoldVideoPen> as FoldVideoPen;
    const size = 0.18 * words!.height;
    drawFoldVideoWords(pen, { number: '1', lines: ['One', 'Two'], size }, words!, '#000000');
    expect(1920 - lines.at(-1)!).toBeGreaterThan(300);
  });

  it('leaves the model the words’ room too without them, and stands where it does', () => {
    const alone = laidOut('tall', false, { pattern: true });
    expect(alone.words).toBeNull();
    expect(alone.pattern).toEqual(pattern);
    expect(alone.paper.y).toBe(paper.y);
    expect(bottom(alone.paper)).toBeCloseTo(bottom(words!), 9);
  });
});

describe('a crease pattern beside the model', () => {
  it.each([true, false])(
    'stands right of the room the model has, both in the middle of the height (words: %s)',
    (captions) => {
      const { paper, clear, pattern } = laidOut('wide', captions, { pattern: true });
      expect(paper).toEqual(clear);
      expect(pattern!.x - right(clear)).toBeGreaterThan(15);
      expect(1920 - right(pattern!)).toBeGreaterThan(100);
      expect(pattern!.y).toBeGreaterThan(0);
      expect(pattern!.y + pattern!.height / 2).toBeCloseTo(paper.y + paper.height / 2, 9);
      // A square one is as wide as its box.
      expect(pattern!.height).toBeGreaterThan(pattern!.width);
    }
  );

  it('changes neither the words nor how tall the model may be, and leaves it as wide as that', () => {
    const [both, alone] = [laidOut('wide', true, { pattern: true }), laidOut('wide', true)];
    expect(both.words).toEqual(alone.words);
    expect(bottom(both.pattern!)).toBeLessThan(both.words!.y);
    expect(both.paper.height).toBe(alone.paper.height);
    expect(both.paper.width).toBeGreaterThan(both.paper.height);
  });
});
