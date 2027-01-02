/**
 * What takes time in a player, on one loop of animation frames. Each track has
 * one thing under way at a time: what begins on it stops what was.
 */
export interface ClockTrack {
  /**
   * `each` is told how much of `ms` has passed, 0 to 1, and `pace` says how many
   * times as fast it does, which can change on the way. False when it was
   * stopped before the end.
   */
  run: (ms: number, each: (share: number) => void, pace?: () => number) => Promise<boolean>;
  stop: () => void;
}

interface Run {
  tick: (since: number) => void;
  end: () => void;
}

/** The longest that passes from one frame to the next: a page that was out of sight goes on from where it was. */
const MOST_MS = 100;

export class PlayerClock {
  private readonly runs = new Map<number, Run>();
  private tracks = 0;
  private asked = 0;
  private last: number | null = null;
  private stale = false;

  /** `onFrame` is called once in a frame that is to be drawn, after everything under way has moved on. */
  constructor(private readonly onFrame: () => void) {}

  track(): ClockTrack {
    const track = (this.tracks += 1);
    const stop = () => {
      const run = this.runs.get(track);
      this.runs.delete(track);
      run?.end();
    };
    return {
      stop,
      run: (ms, each, pace = () => 1) => {
        stop();
        return new Promise((done) => {
          let passed = 0;
          this.runs.set(track, {
            tick: (since) => {
              passed += since * pace();
              const share = ms > 0 ? Math.min(1, passed / ms) : 1;
              each(share);
              if (share < 1) return;
              this.runs.delete(track);
              done(true);
            },
            end: () => done(false),
          });
          this.goOn();
        });
      },
    };
  }

  /** Has the next frame drawn, or the one that is under way. */
  ask(): void {
    this.stale = true;
    this.goOn();
  }

  dispose(): void {
    cancelAnimationFrame(this.asked);
    for (const { end } of this.runs.values()) end();
    this.runs.clear();
  }

  private goOn(): void {
    if (this.asked === 0) this.asked = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.asked = 0;
    // The first frame of what was at rest is its start, however long ago the last one was.
    const since = this.last === null ? 0 : Math.min(MOST_MS, now - this.last);
    try {
      for (const { tick } of [...this.runs.values()]) tick(since);
      const { stale } = this;
      this.stale = false;
      if (stale) this.onFrame();
    } finally {
      this.last = this.runs.size > 0 ? now : null;
      if (this.runs.size > 0) this.goOn();
    }
  };
}
