/** Animation frames that come when a test says so, 16 ms apart. */
import { vi } from 'vitest';

export interface HandFrames {
  /** Whether a frame is asked for. */
  readonly isAsked: boolean;
  /** Has this much time go by, in as many frames as are asked for in it. */
  pass: (ms: number) => Promise<void>;
  /** One frame, this long after the last. */
  skip: (ms: number) => Promise<void>;
}

const FRAME_MS = 16;

export function framesByHand(): HandFrames {
  let now = 1000;
  let waiting: FrameRequestCallback | null = null;
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
    waiting = frame;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    waiting = null;
  });
  /** What waits for a frame is told of it, and can ask for more. */
  const settle = async () => {
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  };
  const skip = async (ms: number) => {
    await settle();
    now += ms;
    const frame = waiting;
    waiting = null;
    frame?.(now);
    await settle();
  };
  return {
    get isAsked() {
      return waiting !== null;
    },
    skip,
    pass: async (ms) => {
      await settle();
      for (let passed = 0; passed < ms; passed += FRAME_MS) await skip(FRAME_MS);
    },
  };
}
