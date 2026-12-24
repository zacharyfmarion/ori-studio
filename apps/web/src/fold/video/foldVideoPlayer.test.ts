import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeFoldClock } from '../../lib/foldMotion/foldTransport.fixtures';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoPicture } from './foldVideo';
import { planFoldVideo } from './foldVideoPlan';
import { FoldVideoPlayer, type FoldVideoProgramme } from './foldVideoPlayer';

/** Three steps of one 1000 ms fold: they start at 0, 1740 and 3480, and it all lasts 6820. */
const PLAN = planFoldVideo([1, 2, 3].map((number) => ({ number, folds: [1000] })));
const LENGTH = 6820;

const ALL: FoldVideoProgramme = {
  plan: PLAN,
  range: { first: 0, last: 2 },
  speed: 'normal',
  captions: true,
};

/** A studio that draws when the test says so. */
class SlowStudio {
  readonly asked: FoldVideoPicture[] = [];
  private pending: {
    resolve: (picture: ImageBitmap | null) => void;
    reject: (e: Error) => void;
  }[] = [];

  draw = (picture: FoldVideoPicture): Promise<ImageBitmap | null> => {
    this.asked.push(picture);
    return new Promise((resolve, reject) => this.pending.push({ resolve, reject }));
  };

  get underWay(): number {
    return this.pending.length;
  }

  /** The picture under way is drawn; null for the same one again. */
  async answer(picture: ImageBitmap | null = bitmap()): Promise<void> {
    this.pending.shift()?.resolve(picture);
    await settle();
  }

  async fail(message = 'context lost'): Promise<void> {
    this.pending.shift()?.reject(new Error(message));
    await settle();
  }

  get last(): FoldVideoPicture {
    const last = this.asked.at(-1);
    if (!last) throw new Error('No picture has been asked for.');
    return last;
  }
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const bitmap = () => ({ close: vi.fn() }) as unknown as ImageBitmap;

let clock: FakeFoldClock;
let studio: SlowStudio;
let onFailed: ReturnType<typeof vi.fn<(cause: unknown) => void>>;
let show: ReturnType<typeof vi.fn<(picture: ImageBitmap) => void>>;
let player: FoldVideoPlayer;

beforeEach(() => {
  clock = new FakeFoldClock();
  studio = new SlowStudio();
  onFailed = vi.fn();
  show = vi.fn();
  player = new FoldVideoPlayer({ clock, draw: studio.draw, onFailed });
  player.setProgramme(ALL);
  player.setScreen({ shape: 'square', size: { width: 400, height: 400 }, show });
});

/** Playing, its first picture up. */
async function playing(): Promise<void> {
  player.begin(true);
  await studio.answer();
  expect(player.playing()).toBe(true);
}

describe('FoldVideoPlayer', () => {
  it('knows how long the video is before a picture can be drawn, and asks for none until then', () => {
    expect(player.position()).toEqual({ frame: 0, frames: Math.round((LENGTH * 30) / 1000) });
    expect(player.picture()).toBe('none');
    expect(studio.asked).toHaveLength(0);
    player.play();
    expect(player.playing()).toBe(false);
  });

  it('starts its clock when the first picture is up, however long that took', async () => {
    player.begin(true);
    expect(studio.asked).toEqual([
      {
        range: { first: 0, last: 2 },
        at: 0,
        look: { shape: 'square', captions: true, orbit: FOLD_TURN_VIEW },
        size: { width: 400, height: 400 },
      },
    ]);
    clock.wait(900);
    const first = bitmap();
    await studio.answer(first);
    expect(show).toHaveBeenCalledExactlyOnceWith(first);
    expect(player.playing()).toBe(true);
    expect(player.position().frame).toBe(0);
    clock.frame(100);
    expect(player.position().frame).toBe(3);
  });

  it('stands on its first picture when it is not to play by itself', async () => {
    player.begin(false);
    await studio.answer();
    expect(player.picture()).toBe('shown');
    expect(player.playing()).toBe(false);
    expect(clock.pendingFrames).toBe(0);
  });

  it('has one picture under way at a time, the next for the time and the angle it is by then', async () => {
    await playing();
    // The first of the playing pictures takes six frames.
    const asked = studio.asked.length;
    for (let frame = 0; frame < 6; frame += 1) clock.frame(20);
    const turned = { yaw: 0.4, pitch: -0.6, roll: 0 };
    player.turn({ yaw: 0.2, pitch: -0.7, roll: 0 });
    player.turn(turned);
    expect(studio.asked).toHaveLength(asked);
    expect(studio.underWay).toBe(1);
    await studio.answer();
    expect(studio.asked).toHaveLength(asked + 1);
    expect(studio.last.at).toBe(120);
    expect(studio.last.look.orbit).toEqual(turned);
  });

  it('keeps time with the clock, not with its pictures', async () => {
    await playing();
    clock.frame(16);
    clock.frame(1984);
    await studio.answer();
    // Two seconds in, whatever was drawn on the way there.
    expect(studio.last.at).toBe(2000);
    expect(player.position().frame).toBe(60);
  });

  it('stays on its last picture at the end, and plays over from there', async () => {
    await playing();
    clock.frame(LENGTH + 500);
    await studio.answer();
    expect(player.playing()).toBe(false);
    expect(studio.last.at).toBe(LENGTH);
    expect(player.position().frame).toBe(player.position().frames);
    expect(clock.pendingFrames).toBe(0);
    await studio.answer();
    player.toggle();
    expect(player.playing()).toBe(true);
    expect(studio.last.at).toBe(0);
  });

  it('pauses where it is, and carries on from there', async () => {
    await playing();
    clock.frame(1000);
    player.toggle();
    expect(player.playing()).toBe(false);
    clock.wait(5000);
    expect(player.position().frame).toBe(30);
    player.toggle();
    clock.frame(500);
    expect(player.position().frame).toBe(45);
  });

  it('keeps its place in the folding and goes on when the speed changes, the file’s time with it', async () => {
    await playing();
    clock.frame(1700);
    expect(player.position().frame).toBe(51);
    player.setProgramme({ ...ALL, speed: 'fast' });
    expect(player.playing()).toBe(true);
    // The same 1700 ms of folding, one second into a faster file.
    expect(player.position()).toEqual({ frame: 30, frames: Math.round((LENGTH * 30) / 1700) });
    clock.frame(100);
    await studio.answer();
    expect(studio.last.at).toBeCloseTo(1870);
  });

  it('starts other steps from their beginning', async () => {
    await playing();
    clock.frame(4000);
    player.setProgramme({ ...ALL, range: { first: 1, last: 1 } });
    expect(player.position().frame).toBe(0);
    player.begin(true);
    // The picture that was under way for the steps before does not start the clock.
    await studio.answer();
    expect(player.playing()).toBe(false);
    expect(studio.last).toMatchObject({ range: { first: 1, last: 1 }, at: 0 });
    await studio.answer();
    expect(player.playing()).toBe(true);
  });

  it('stands still at the frame it is moved to, and plays over from the last', async () => {
    await playing();
    await studio.answer();
    player.seek(45);
    expect(player.playing()).toBe(false);
    expect(studio.last.at).toBeCloseTo(1500);
    expect(player.position().frame).toBe(45);
    await studio.answer();
    player.seek(player.position().frames);
    expect(studio.last.at).toBe(LENGTH);
    await studio.answer();
    player.play();
    expect(studio.last.at).toBe(0);
  });

  it('goes a step on or back: to the start of the one it is in first, and to the end past the last', async () => {
    player.begin(false);
    await studio.answer();
    const at = async (by: -1 | 1) => {
      player.skip(by);
      await studio.answer();
      return studio.last.at;
    };
    expect(await at(1)).toBe(1740);
    expect(await at(1)).toBe(3480);
    expect(await at(1)).toBe(LENGTH);
    expect(await at(-1)).toBe(3480);
    expect(await at(-1)).toBe(1740);
    expect(await at(-1)).toBe(0);
    expect(player.playing()).toBe(false);
    player.play();
    clock.frame(2500);
    player.skip(-1);
    expect(player.playing()).toBe(true);
    await studio.answer();
    expect(studio.last.at).toBe(1740);
  });

  it('asks again when the screen changes its shape or size', async () => {
    player.begin(false);
    await studio.answer();
    player.setScreen({ shape: 'tall', size: { width: 300, height: 534 }, show });
    expect(studio.last).toMatchObject({
      look: { shape: 'tall' },
      size: { width: 300, height: 534 },
    });
    await studio.answer(null);
    // The same picture again: the one that is up stays.
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('leaves the studio alone while held, once the picture under way is in', async () => {
    await playing();
    const asked = studio.asked.length;
    let free = false;
    void player.hold().then(() => {
      free = true;
    });
    await settle();
    expect(player.playing()).toBe(false);
    expect(free).toBe(false);
    await studio.answer();
    expect(free).toBe(true);
    player.setScreen({ shape: 'wide', size: { width: 320, height: 180 }, show });
    player.toggle();
    expect(studio.asked).toHaveLength(asked);
    player.release();
    expect(studio.last).toMatchObject({ look: { shape: 'wide' } });
    expect(player.playing()).toBe(false);
  });

  it('stops on a picture that cannot be drawn, says so once, and tries again at the next change', async () => {
    await playing();
    clock.frame(20);
    await studio.fail();
    expect(player.playing()).toBe(false);
    expect(player.picture()).toBe('failed');
    expect(studio.underWay).toBe(0);
    player.turn({ yaw: 1, pitch: -1, roll: 0 });
    await studio.fail();
    expect(onFailed).toHaveBeenCalledTimes(1);
    player.turn({ yaw: 1, pitch: -0.9, roll: 0 });
    await studio.answer();
    expect(player.picture()).toBe('shown');
    player.turn({ yaw: 1, pitch: -0.8, roll: 0 });
    await studio.fail();
    expect(onFailed).toHaveBeenCalledTimes(2);
  });

  it('lets go of a picture that arrives after its screen has gone', async () => {
    player.begin(true);
    player.setScreen(null);
    const late = bitmap();
    await studio.answer(late);
    expect(show).not.toHaveBeenCalled();
    expect(late.close).toHaveBeenCalled();
  });

  it('tells its listeners only of what they can see', async () => {
    await playing();
    const heard = vi.fn();
    const stop = player.subscribe(heard);
    // Half a frame of the file, twice.
    clock.frame(15);
    clock.frame(15);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    clock.frame(500);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
