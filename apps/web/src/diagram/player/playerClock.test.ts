import { beforeEach, describe, expect, it, vi } from 'vitest';
import { framesByHand, type HandFrames } from './handFrames.testSupport';
import { PlayerClock } from './playerClock';

let frames: HandFrames;
beforeEach(() => {
  frames = framesByHand();
});

describe('a player’s clock', () => {
  it('asks for frames only while something is under way or asked for', async () => {
    const onFrame = vi.fn();
    const clock = new PlayerClock(onFrame);
    expect(frames.isAsked).toBe(false);
    clock.ask();
    clock.ask();
    await frames.pass(50);
    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(frames.isAsked).toBe(false);
  });

  it('draws nothing for what only takes time', async () => {
    const onFrame = vi.fn();
    const clock = new PlayerClock(onFrame);
    let isMoving = false;
    void clock.track().run(1000, () => isMoving && clock.ask());
    await frames.pass(160);
    expect(onFrame).not.toHaveBeenCalled();
    isMoving = true;
    await frames.pass(160);
    expect(onFrame).toHaveBeenCalledTimes(10);
  });

  it('tells how much of a time has passed, and when it is over', async () => {
    const clock = new PlayerClock(() => undefined);
    const shares: number[] = [];
    const done = vi.fn();
    void clock
      .track()
      .run(100, (share) => shares.push(share))
      .then(done);
    await frames.pass(64);
    expect(shares[0]).toBe(0);
    expect(shares.at(-1)).toBeGreaterThan(0.3);
    expect(done).not.toHaveBeenCalled();
    await frames.pass(80);
    expect(shares.at(-1)).toBe(1);
    expect(done).toHaveBeenCalledWith(true);
  });

  it('goes as fast as it is asked to, also once it is under way', async () => {
    const clock = new PlayerClock(() => undefined);
    let [pace, last] = [1, 0];
    void clock.track().run(
      1000,
      (share) => (last = share),
      () => pace
    );
    await frames.pass(208);
    const slow = last;
    pace = 3;
    await frames.pass(208);
    expect(last - slow).toBeCloseTo(3 * slow, 1);
  });

  it('has one thing under way on a track, and another on the next', async () => {
    const clock = new PlayerClock(() => undefined);
    const [one, other] = [clock.track(), clock.track()];
    const ends: string[] = [];
    const note = (name: string) => (isDone: boolean) => ends.push(`${name} ${isDone}`);
    void one.run(100, () => undefined).then(note('first'));
    void other.run(100, () => undefined).then(note('beside'));
    await frames.pass(16);
    void one.run(100, () => undefined).then(note('second'));
    await frames.pass(160);
    expect(ends).toEqual(['first false', 'beside true', 'second true']);
  });

  it('goes on from where it was after the page was out of sight', async () => {
    const clock = new PlayerClock(() => undefined);
    let last = 0;
    void clock.track().run(1000, (share) => (last = share));
    await frames.pass(32);
    await frames.skip(60_000);
    expect(last).toBeLessThan(0.2);
  });

  it('ends what is under way with itself', async () => {
    const clock = new PlayerClock(() => undefined);
    const done = vi.fn();
    void clock
      .track()
      .run(100, () => undefined)
      .then(done);
    await frames.pass(16);
    clock.dispose();
    await frames.pass(0);
    expect(done).toHaveBeenCalledWith(false);
    expect(frames.isAsked).toBe(false);
  });
});
