// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldVideoShot } from '../../fold/video/foldVideo';
import { CloserPictures, partOnStage } from './closerPictures';
import { picturesByHand, type HandPictures } from './handPictures.testSupport';
import { AUTHORS_VIEW, seenFrom, type PlayerView } from './playerView';
import type { SvgBitmap } from './svgBitmap';

const SIZE = { width: 400, height: 300 };
const SIDES = { left: 0, right: 1, bottom: 0, top: 1 };
/** A sheet of 200 pixels in the middle of the stage. */
const SHOT: FoldVideoShot = {
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  centre: [0.5, 0.5, 0],
  radius: 1,
  scale: 200,
  principal: [0, 0],
};
const from = (view: Partial<PlayerView>) => seenFrom(SHOT, { ...AUTHORS_VIEW, ...view });

describe('the part of a picture that is on the stage', () => {
  it('is all of it, in whole pixels, where there is room', () => {
    const part = partOnStage(SIDES, from({ x: 0.5 }), SIZE)!;
    expect(part.fine).toBeCloseTo(200);
    expect(part.sides.left).toBeCloseTo(-0.5 / 200);
    expect(part.sides.right).toBeCloseTo(1 + 0.5 / 200);
    expect([part.sides.bottom, part.sides.top]).toEqual([0, 1].map((v) => expect.closeTo(v)));
  });

  it('is what the stage shows, where it is closer than that', () => {
    const { sides, fine } = partOnStage(SIDES, from({ zoom: 4, x: 100 }), SIZE)!;
    expect(fine).toBeCloseTo(800);
    expect((sides.right - sides.left) * fine).toBeCloseTo(SIZE.width);
    expect((sides.top - sides.bottom) * fine).toBeCloseTo(SIZE.height);
    // What is in the middle has gone a hundred pixels to the right.
    expect((sides.left + sides.right) / 2).toBeCloseTo(0.5 - 100 / 800);
  });

  it('takes no more pixels than the stage has, however the picture leans', () => {
    for (const yaw of [0.3, 0.8, 1.2]) {
      const { sides, fine } = partOnStage(SIDES, from({ zoom: 6, yaw, pitch: 0.4 }), SIZE)!;
      const pixels = (sides.right - sides.left) * (sides.top - sides.bottom) * fine ** 2;
      expect(pixels).toBeLessThan(1.001 * SIZE.width * SIZE.height);
      expect(sides.left).toBeGreaterThan(-0.01);
      expect(sides.right).toBeLessThan(1.01);
    }
  });

  it('is none of one that is beside the stage, or seen from its edge', () => {
    expect(partOnStage(SIDES, from({ zoom: 2, x: 900 }), SIZE)).toBeNull();
    expect(partOnStage(SIDES, from({ zoom: 2, yaw: Math.PI / 2 }), SIZE)).toBeNull();
  });
});

describe('pictures that are brought closer', () => {
  let hand: HandPictures;
  let onMade: ReturnType<typeof vi.fn<() => void>>;
  let closer: CloserPictures;
  const whole = { svg: '<svg/>', sides: SIDES, fine: 300, bitmap: {} } as unknown as SvgBitmap;
  /** Draws it from there, as the stage does, and says with what. */
  const drawn = (view: Partial<PlayerView>) =>
    closer.drawnWith(() => closer.of(whole, from(view), SIZE));
  const make = async () => {
    void closer.make();
    await hand.settle();
  };

  beforeEach(() => {
    hand = picturesByHand();
    onMade = vi.fn();
    closer = new CloserPictures(onMade);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('do as they are for as long as they are fine enough', () => {
    expect(drawn({ zoom: 1.4 })).toBe(whole);
    expect(closer.isLacking).toBe(false);
  });

  it('are made as fine as they show, and as much of them as does', async () => {
    expect(drawn({ zoom: 4 })).toBe(whole);
    expect(closer.isLacking).toBe(true);
    await make();
    expect(onMade).toHaveBeenCalledTimes(1);
    expect(hand.sizes).toEqual([[SIZE.width, SIZE.height]]);
    const part = drawn({ zoom: 4 });
    expect(part.fine).toBeCloseTo(800);
    expect(closer.isLacking).toBe(false);
  });

  it('do with the part there is while they come closer still, and not once more is to show', async () => {
    drawn({ zoom: 4 });
    await make();
    const part = drawn({ zoom: 4 });
    expect(drawn({ zoom: 5 })).toBe(part);
    expect(closer.isLacking).toBe(true);
    expect(drawn({ zoom: 5, x: 40 })).toBe(part);
    expect(drawn({ zoom: 4, x: 20 })).toBe(whole);
    // It was of no use there, and is gone.
    expect(hand.closed).toBe(1);
    expect(closer.all()).toEqual([]);
  });

  it('are not tried again where that part cannot be made', async () => {
    hand.fail();
    drawn({ zoom: 4 });
    await make();
    expect(drawn({ zoom: 4 })).toBe(whole);
    expect(closer.isLacking).toBe(false);
  });

  it('are let go of with the rest, though they were still being made', async () => {
    drawn({ zoom: 4 });
    void closer.make();
    closer.dispose();
    await hand.settle();
    expect(hand.closed).toBe(hand.sizes.length);
    expect(onMade).not.toHaveBeenCalled();
  });
});
