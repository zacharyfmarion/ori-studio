import { describe, expect, it } from 'vitest';
import { foldAskedCameras } from './foldAskedCameras';
import { rotationAbout } from './foldPlacedCamera';

/** The cameras asked of the worker, matched to the frames it paints by their rotation (the rings', the floor's). */
describe('foldAskedCameras', () => {
  const turned = (angle: number) => rotationAbout([0, 1, 0], angle);

  it('answers a frame painted with what was asked with its camera, the newest ask first, dropping older ones', () => {
    const asks = foldAskedCameras<string>();
    asks.ask(turned(0.1), 'a');
    asks.ask(turned(0.2), 'b');
    asks.ask(turned(0.1), 'c');
    // Within rounding of the rotation asked for: the newest ask of it.
    expect(asks.painted(turned(0.1).map((value) => value + 1e-13))).toBe('c');
    // The cameras asked before it are never painted now; it may be again.
    expect(asks.painted(turned(0.2))).toBeUndefined();
    expect(asks.painted(turned(0.1))).toBe('c');
    expect(asks.painted(turned(0.3))).toBeUndefined();
    asks.clear();
    expect(asks.painted(turned(0.1))).toBeUndefined();
  });

  it('answers a frame that says what it was drawn from with the newest ask of its camera that takes it', () => {
    const asks = foldAskedCameras<{ scene: string; floor: number }>();
    // One camera asked for twice, the second time for another scene (a spread changed, the orbit did not).
    asks.ask(turned(0.1), { scene: 'last', floor: -100 });
    asks.ask(turned(0.1), { scene: 'next', floor: -50 });
    const of = (scene: string) => (asked: { scene: string }) => asked.scene === scene;
    // The last scene's frame, painted after the next was asked for: what was asked with it, not the newest.
    expect(asks.painted(turned(0.1), of('last'))?.floor).toBe(-100);
    // The next scene's frame: its own, which was asked after, and so is kept.
    expect(asks.painted(turned(0.1), of('next'))?.floor).toBe(-50);
    // Once the next scene's frame is painted, the last scene's ask is never painted now.
    expect(asks.painted(turned(0.1), of('last'))).toBeUndefined();
    // A frame that says nothing takes the newest ask of its camera.
    expect(asks.painted(turned(0.1))?.floor).toBe(-50);
  });

  it('keeps the last eight asked: the worker is never more than a few behind', () => {
    const asks = foldAskedCameras<number>();
    for (let k = 0; k < 9; k += 1) asks.ask(turned(k / 10), k);
    expect(asks.painted(turned(0))).toBeUndefined();
    expect(asks.painted(turned(0.1))).toBe(1);
  });
});
