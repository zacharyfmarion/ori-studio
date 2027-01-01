// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawingOf, lineAt, stepOf } from './recordedDiagram.testSupport';
import { legOf } from '../../fold/video/foldVideoPaper.fixtures';
import { picturesByHand, type HandPictures } from './handPictures.testSupport';
import { StagePictures } from './stagePictures';

const PAPER =
  '<svg xmlns="http://www.w3.org/2000/svg"><path data-paper="front 100" fill="#3c7fc4"/></svg>';
const read = { legs: [legOf()], words: '' };
const steps = [
  stepOf(read, { drawing: drawingOf([lineAt(0.4)], { paper: PAPER }) }),
  stepOf(read),
  stepOf(read, { drawing: drawingOf([lineAt(0.2), lineAt(0.3)]) }),
];
const BLUE = { side: 'front', color: '#3c7fc4' } as const;
const RED = { side: 'front', color: '#d5402f' } as const;

let hand: HandPictures;
beforeEach(() => {
  hand = picturesByHand();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const made = (scale = 100, onMade = () => undefined) =>
  new StagePictures(steps, () => scale, onMade);

describe('the pictures of a step', () => {
  it('are there once they are made, which is told of each step', async () => {
    const onMade = vi.fn();
    const pictures = made(100, onMade);
    pictures.want(new Set([0, 1]), BLUE);
    expect(pictures.has(0)).toBe(false);
    // One with no drawing has nothing to wait for.
    expect(pictures.has(1)).toBe(true);
    await hand.settle();
    expect(pictures.has(0)).toBe(true);
    expect(pictures.of(0)).toMatchObject({ paper: expect.anything(), marks: [expect.anything()] });
    expect(onMade).toHaveBeenCalledTimes(1);
  });

  it('are as sharp as they show, and a little more', async () => {
    const pictures = made(100);
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    expect(hand.sizes[0]).toEqual([150, 150]);
  });

  it('are made again in another color, and only for what changes', async () => {
    const pictures = made();
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    expect(hand.opened).toHaveLength(2);
    pictures.want(new Set([0]), RED);
    await hand.settle();
    expect(hand.opened).toHaveLength(4);
    expect(decodeURIComponent(hand.opened.at(-2)!)).toContain('fill="#d5402f"');
  });

  it('have the paper inside a close-up in that color too', async () => {
    const closeUp = { ...lineAt(0.4), svg: PAPER };
    const drawn = [stepOf(read, { drawing: drawingOf([closeUp], { paper: PAPER }) })];
    new StagePictures(
      drawn,
      () => 100,
      () => undefined
    ).want(new Set([0]), RED);
    await hand.settle();
    expect(hand.opened).toHaveLength(2);
    for (const picture of hand.opened)
      expect(decodeURIComponent(picture)).toContain('fill="#d5402f"');
  });

  it('are in the last color asked for, though that was while they were being made', async () => {
    const pictures = made();
    pictures.want(new Set([0]), BLUE);
    pictures.want(new Set([0]), RED);
    await hand.settle();
    expect(decodeURIComponent(hand.opened.at(-2)!)).toContain('fill="#d5402f"');
  });

  it('are let go with the step, also where it was left before they were made', async () => {
    const pictures = made();
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    pictures.want(new Set([2]), BLUE);
    pictures.want(new Set(), BLUE);
    await hand.settle();
    expect(pictures.all()).toEqual([]);
    expect(hand.closed).toBe(hand.sizes.length);
  });

  it('are done without where this browser cannot open them', async () => {
    hand.fail();
    const pictures = made();
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    expect([pictures.has(0), pictures.isBroken(0)]).toEqual([false, true]);
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    expect(hand.opened).toHaveLength(2);
    // It may have been short of memory: the step is given another chance as it comes by again.
    pictures.want(new Set([2]), BLUE);
    pictures.want(new Set([0]), BLUE);
    await hand.settle();
    expect(hand.opened.length).toBeGreaterThan(2);
  });
});
