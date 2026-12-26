import { describe, expect, it } from 'vitest';
import { FOLD_VIDEO_SIZES, type FoldVideoShape } from './foldVideo';
import { foldVideoLayout, isFoldVideoForPhone, type FoldVideoBox } from './foldVideoLayout';

const SHAPES: FoldVideoShape[] = ['square', 'wide', 'tall'];
const laidOut = (
  shape: FoldVideoShape,
  captions: boolean,
  { pattern = false, scale = 1 }: { pattern?: boolean; scale?: number } = {}
) => {
  const { width, height } = FOLD_VIDEO_SIZES[shape];
  const look = { captions, pattern, phone: isFoldVideoForPhone({ width, height }) };
  return foldVideoLayout(look, { width: width * scale, height: height * scale });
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

  it('lays out a preview that is not quite as tall as its file by what the file is', () => {
    const file = { width: 1080, height: 1836 };
    const preview = { width: 824, height: 1400 };
    expect([file, preview].map(isFoldVideoForPhone)).toEqual([true, false]);
    const look = { captions: true, pattern: true, phone: isFoldVideoForPhone(file) };
    const [there, here] = [foldVideoLayout(look, file), foldVideoLayout(look, preview)];
    for (const part of ['paper', 'words', 'pattern'] as const)
      expect(here[part]!.y / preview.height).toBeCloseTo(there[part]!.y / file.height, 3);
  });
});

describe('a crease pattern above the model', () => {
  it('stands clear of the controls at the top of a phone, and of the room the model has under it', () => {
    const { paper, clear, words, pattern } = laidOut('tall', true, { pattern: true });
    expect(pattern!.y).toBeGreaterThanOrEqual(230);
    expect(pattern!.height).toBeCloseTo(422.4, 9);
    expect(pattern!.x + pattern!.width / 2).toBeCloseTo(540, 9);
    expect(clear.y - bottom(pattern!)).toBeGreaterThan(15);
    expect(bottom(clear)).toBeCloseTo(words!.y, 9);
    expect(paper).toEqual(clear);
    expect(paper.height).toBeCloseTo(680.4, 9);
  });

  it('leaves the words where they are without it, and stands where it does without them', () => {
    const both = laidOut('tall', true, { pattern: true });
    const alone = laidOut('tall', false, { pattern: true });
    expect(both.words).toEqual(laidOut('tall', true).words);
    expect(alone.pattern).toEqual(both.pattern);
    // The model has the words' room too, down to the controls at the bottom.
    expect(alone.words).toBeNull();
    expect(alone.paper.y).toBe(both.paper.y);
    expect(bottom(alone.paper)).toBeCloseTo(1920 * 0.8, 9);
  });

  it.each(['square', 'wide', 'portrait'] as const)(
    'changes nothing in a %s picture, which has no room for it',
    (shape) => {
      expect(isFoldVideoForPhone(FOLD_VIDEO_SIZES[shape])).toBe(false);
      for (const captions of [true, false])
        expect(laidOut(shape, captions, { pattern: true })).toEqual(laidOut(shape, captions));
    }
  );
});
