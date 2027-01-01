import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeFoldClock } from '../../lib/foldMotion/foldTransport.fixtures';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoPace, FoldVideoPicture } from './foldVideo';
import {
  FOLD_VIDEO_END_MS,
  FOLD_VIDEO_LEAD_MS,
  FOLD_VIDEO_REST_MS,
  foldVideoMomentAt,
  planFoldVideo,
} from './foldVideoPlan';
import { lookOf } from './foldVideoPaper.fixtures';
import { FoldVideoPlayer, type FoldVideoProgramme } from './foldVideoPlayer';

/** Three steps of one 1000 ms fold. */
const planAt = (pace: FoldVideoPace) =>
  planFoldVideo(
    [1, 2, 3].map((number) => ({ number, folds: [1000], marked: true })),
    pace
  );
/** How long each of them plays, and all of it. */
const STEP = FOLD_VIDEO_LEAD_MS + 1000 + FOLD_VIDEO_REST_MS;
const LENGTH = 3 * STEP + FOLD_VIDEO_END_MS;

const LOOK = lookOf();
const ALL: FoldVideoProgramme = {
  plan: planAt({ rate: 1, diagram: 0 }),
  range: { first: 0, last: 2 },
  look: LOOK,
};
/** What the whole of it shows then. */
const momentAt = (at: number, { plan, range } = ALL) => foldVideoMomentAt(plan, range, at);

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
  player.setScreen({ size: { width: 400, height: 400 }, show });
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
        moment: momentAt(0),
        look: { ...LOOK, orbit: FOLD_TURN_VIEW },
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

  it('waits for its first picture where the studio has none yet, and plays from when it is up', async () => {
    player.begin(true);
    await studio.answer(null);
    expect(player.picture()).toBe('none');
    expect(player.playing()).toBe(false);
    player.refresh();
    await studio.answer();
    expect(player.picture()).toBe('shown');
    expect(player.playing()).toBe(true);
  });

  it('shows its first picture and no more while its diagrams are to come, and does not say how long it is', async () => {
    player.setProgramme({ ...ALL, waits: true });
    expect(player.waits()).toBe(true);
    player.begin(false);
    await studio.answer();
    expect(player.picture()).toBe('shown');
    expect(player.position()).toEqual({ frame: 0, frames: 0 });
    player.toggle();
    player.skip(1);
    player.seek(30);
    expect(player.playing()).toBe(false);
    expect(studio.asked).toHaveLength(1);

    player.setProgramme(ALL);
    expect(player.waits()).toBe(false);
    expect(player.position()).toEqual({ frame: 0, frames: Math.round((LENGTH * 30) / 1000) });
    player.begin(true);
    await studio.answer();
    await studio.answer();
    expect(player.playing()).toBe(true);
  });

  it('has one picture under way at a time, the next for the time and the angle it is by then', async () => {
    await playing();
    // The first of the playing pictures takes six frames.
    const asked = studio.asked.length;
    for (let frame = 0; frame < 6; frame += 1) clock.frame(100);
    const turned = { yaw: 0.4, pitch: -0.6, roll: 0 };
    player.turn({ yaw: 0.2, pitch: -0.7, roll: 0 });
    player.turn(turned);
    expect(studio.asked).toHaveLength(asked);
    expect(studio.underWay).toBe(1);
    await studio.answer();
    expect(studio.asked).toHaveLength(asked + 1);
    expect(studio.last.moment).toEqual(momentAt(600));
    expect(studio.last.look.orbit).toEqual(turned);
  });

  it('keeps time with the clock, not with its pictures', async () => {
    await playing();
    clock.frame(16);
    clock.frame(1984);
    await studio.answer();
    // Two seconds in, whatever was drawn on the way there.
    expect(studio.last.moment).toEqual(momentAt(2000));
    expect(player.position().frame).toBe(60);
  });

  it('stays on its last picture at the end, and plays over from there', async () => {
    await playing();
    clock.frame(LENGTH + 500);
    await studio.answer();
    expect(player.playing()).toBe(false);
    expect(studio.last.moment).toEqual(momentAt(LENGTH));
    expect(player.position().frame).toBe(player.position().frames);
    expect(clock.pendingFrames).toBe(0);
    await studio.answer();
    player.toggle();
    expect(player.playing()).toBe(true);
    expect(studio.last.moment).toEqual(momentAt(0));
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
    player.setProgramme({ ...ALL, plan: planAt({ rate: 1.7, diagram: 0 }) });
    expect(player.playing()).toBe(true);
    // The same 1700 ms of folding, one second into a faster file.
    expect(player.position()).toEqual({ frame: 30, frames: Math.round((LENGTH * 30) / 1700) });
    clock.frame(400);
    await studio.answer();
    expect(studio.last.moment.progress).toBeCloseTo(momentAt(1700 + 680).progress, 9);
  });

  it('goes to the diagram of the step on screen when they are asked for, and stays in the folding when they go', async () => {
    const diagrams: FoldVideoProgramme = {
      ...ALL,
      plan: planAt({ rate: 1, diagram: 1500 }),
      look: { ...LOOK, diagrams: true },
    };
    await playing();
    await studio.answer();
    player.seek(75);
    expect(studio.last.moment).toMatchObject({ step: 1, progress: momentAt(2500).progress });
    await studio.answer();
    player.setProgramme(diagrams);
    expect(studio.last.moment).toMatchObject({ step: 1, marks: 1, fold: 0, progress: 0 });
    expect(studio.last.moment.camera).toEqual({ from: 1, to: 1, settled: 1 });
    await studio.answer();
    // A longer diagram is the same place in the plan.
    player.setProgramme({ ...diagrams, plan: planAt({ rate: 1, diagram: 3000 }) });
    expect(studio.last.moment).toMatchObject({ step: 1, marks: 1, progress: 0 });
    await studio.answer();
    player.setProgramme(ALL);
    expect(player.position().frame).toBe(Math.round(((STEP + FOLD_VIDEO_LEAD_MS) * 30) / 1000));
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
    const range = { first: 1, last: 1 };
    expect(studio.last).toMatchObject({ range, moment: momentAt(0, { ...ALL, range }) });
    await studio.answer();
    expect(player.playing()).toBe(true);
  });

  it('stands still at the frame it is moved to, and plays over from the last', async () => {
    await playing();
    await studio.answer();
    player.seek(45);
    expect(player.playing()).toBe(false);
    expect(studio.last.moment.camera.settled).toBeCloseTo(momentAt(1500).camera.settled, 9);
    expect(player.position().frame).toBe(45);
    await studio.answer();
    player.seek(player.position().frames);
    expect(studio.last.moment).toEqual(momentAt(LENGTH));
    await studio.answer();
    player.play();
    expect(studio.last.moment).toEqual(momentAt(0));
  });

  it('goes a step on or back: to the start of the one it is in first, and to the end past the last', async () => {
    player.begin(false);
    await studio.answer();
    const at = async (by: -1 | 1) => {
      player.skip(by);
      await studio.answer();
      return studio.last.moment;
    };
    expect(await at(1)).toEqual(momentAt(STEP));
    expect(await at(1)).toEqual(momentAt(2 * STEP));
    expect(await at(1)).toEqual(momentAt(LENGTH));
    expect(await at(-1)).toEqual(momentAt(2 * STEP));
    expect(await at(-1)).toEqual(momentAt(STEP));
    expect(await at(-1)).toEqual(momentAt(0));
    expect(player.playing()).toBe(false);
    player.play();
    clock.frame(2500);
    player.skip(-1);
    expect(player.playing()).toBe(true);
    await studio.answer();
    expect(studio.last.moment).toEqual(momentAt(STEP));
  });

  it('asks again when the screen changes its size', async () => {
    player.begin(false);
    await studio.answer();
    player.setScreen({ size: { width: 300, height: 534 }, show });
    expect(studio.last).toMatchObject({ size: { width: 300, height: 534 } });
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
    player.setScreen({ size: { width: 320, height: 180 }, show });
    player.toggle();
    expect(studio.asked).toHaveLength(asked);
    player.release();
    expect(studio.last).toMatchObject({ size: { width: 320, height: 180 } });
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

  it('shows nothing and asks for nothing once another studio takes over, until it begins', async () => {
    await playing();
    clock.frame(20);
    await studio.fail();
    const asked = studio.asked.length;
    player.reset();
    expect(player.picture()).toBe('none');
    const orbit = { yaw: 1, pitch: -1, roll: 0 };
    player.turn(orbit);
    player.play();
    expect(studio.asked).toHaveLength(asked);
    player.begin(true);
    expect(studio.last).toMatchObject({ moment: momentAt(0), look: { orbit } });
    await studio.answer();
    expect(player.picture()).toBe('shown');
    expect(player.playing()).toBe(true);
  });

  it('stands still while its screen is gone, and plays on from there once it is back', async () => {
    await playing();
    clock.frame(500);
    // The picture of the start, then the one of now.
    await studio.answer();
    await studio.answer();
    player.setScreen(null);
    expect(player.playing()).toBe(false);
    expect(clock.pendingFrames).toBe(0);
    clock.wait(5000);
    const asked = studio.asked.length;
    player.refresh();
    expect(studio.asked).toHaveLength(asked);

    player.setScreen({ size: { width: 400, height: 400 }, show });
    expect(studio.last.moment).toEqual(momentAt(500));
    // The picture that is on the screen already.
    await studio.answer(null);
    expect(player.playing()).toBe(true);
    clock.frame(500);
    await studio.answer(null);
    expect(studio.last.moment).toEqual(momentAt(1000));
  });

  it('does not play on by itself where it was paused, or had ended', async () => {
    const leaveAndComeBack = async () => {
      player.setScreen(null);
      player.setScreen({ size: { width: 400, height: 400 }, show });
      await studio.answer(null);
    };
    await playing();
    player.pause();
    await studio.answer(null);
    await leaveAndComeBack();
    expect(player.playing()).toBe(false);
    player.play();
    clock.frame(LENGTH);
    await studio.answer();
    await studio.answer();
    await leaveAndComeBack();
    expect(player.playing()).toBe(false);
    expect(player.position().frame).toBe(player.position().frames);
  });

  it('that begins while its screen is gone starts once it is there', async () => {
    player.setScreen(null);
    player.begin(true);
    expect(studio.asked).toEqual([]);
    clock.wait(5000);
    player.setScreen({ size: { width: 400, height: 400 }, show });
    expect(studio.last.moment).toEqual(momentAt(0));
    await studio.answer();
    expect(player.playing()).toBe(true);
  });

  it('shows a picture that arrives late on the screen it was asked for: it is not drawn twice', async () => {
    player.begin(true);
    player.setScreen(null);
    const late = bitmap();
    await studio.answer(late);
    expect(show).toHaveBeenCalledExactlyOnceWith(late);
    expect(player.playing()).toBe(false);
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
