import { describe, expect, it } from 'vitest';
import { normalizeAngle } from '../../paper3d/orbit/simulatorOrbit';
import {
  START_FIGURE_HOLD_MS,
  START_FIGURE_SWAY_MS,
  START_FIGURE_TURN_PERIOD_MS,
  advanceStartFigureOrbit,
  beginStartFigureDrag,
  dragStartFigureOrbit,
  endStartFigureDrag,
  initialStartFigureOrbit,
  type StartFigureOrbitConfig,
  type StartFigureOrbitState,
} from './startFigureOrbit';

const CONFIG: StartFigureOrbitConfig = { yaw: 0, reducedMotion: false };

/** Run the loop the component runs, at a fixed frame time. */
function run(
  state: StartFigureOrbitState,
  ms: number,
  config = CONFIG,
  frameMs = 16
): StartFigureOrbitState {
  let current = state;
  for (let elapsed = 0; elapsed < ms; elapsed += frameMs) {
    current = advanceStartFigureOrbit(current, frameMs, config);
  }
  return current;
}

/** Total yaw travelled, following the short way across each wrap. */
function travel(from: StartFigureOrbitState, ms: number, config = CONFIG): number {
  let state = from;
  let total = 0;
  for (let elapsed = 0; elapsed < ms; elapsed += 16) {
    const next = advanceStartFigureOrbit(state, 16, config);
    total += normalizeAngle(next.yaw - state.yaw);
    state = next;
  }
  return total;
}

describe('one axis', () => {
  it('has no state but the yaw and what is moving it', () => {
    // The point of the module, asserted structurally: pitch is not
    // representable here, so nothing can drift it. A change that reintroduces
    // it has to change this test, which is the intent.
    expect(Object.keys(initialStartFigureOrbit(CONFIG)).sort()).toEqual([
      'holdMs',
      'leg',
      'mode',
      'yaw',
    ]);
  });

  it('takes no vertical delta at all', () => {
    // Not "ignores it" — there is no parameter to pass one to.
    expect(dragStartFigureOrbit.length).toBe(3);
  });
});

describe('the turn', () => {
  it('starts at the pose the asset chose', () => {
    const state = initialStartFigureOrbit(CONFIG);
    expect(state.yaw).toBe(CONFIG.yaw);
    expect(state.mode).toBe('auto');
  });

  it('goes all the way round, so the side and the back are seen', () => {
    const travelled = travel(initialStartFigureOrbit(CONFIG), START_FIGURE_TURN_PERIOD_MS);
    expect(travelled).toBeCloseTo(Math.PI * 2, 1);
  });

  it('keeps turning the same way past a full revolution', () => {
    const travelled = travel(initialStartFigureOrbit(CONFIG), START_FIGURE_TURN_PERIOD_MS * 2.5);
    expect(travelled).toBeCloseTo(Math.PI * 5, 1);
  });

  it('reaches the side and the back on the way round', () => {
    let state = initialStartFigureOrbit(CONFIG);
    const seen = { side: false, back: false };
    for (let elapsed = 0; elapsed < START_FIGURE_TURN_PERIOD_MS; elapsed += 16) {
      state = advanceStartFigureOrbit(state, 16, CONFIG);
      const turned = Math.abs(normalizeAngle(state.yaw - CONFIG.yaw));
      if (Math.abs(turned - Math.PI / 2) < 0.05) seen.side = true;
      if (Math.abs(turned - Math.PI) < 0.05) seen.back = true;
    }
    expect(seen).toEqual({ side: true, back: true });
  });

  it('stays bounded rather than accumulating turns without limit', () => {
    // A yaw that grew forever would lose float precision on a page left open,
    // and `normalizeAngle` is what keeps it in (-pi, pi].
    const state = run(initialStartFigureOrbit(CONFIG), START_FIGURE_TURN_PERIOD_MS * 20);
    expect(state.yaw).toBeGreaterThan(-Math.PI - 1e-9);
    expect(state.yaw).toBeLessThanOrEqual(Math.PI + 1e-9);
  });
});

describe('the sway', () => {
  const SWAY = 0.2;
  /** At rest a little way round, so that a sway about zero would be caught. */
  const SWAYING: StartFigureOrbitConfig = { yaw: 0.86, sway: SWAY, reducedMotion: false };

  /** How far from its resting view the figure is at every frame. */
  function offsets(from: StartFigureOrbitState, ms: number): number[] {
    const seen: number[] = [];
    let state = from;
    for (let elapsed = 0; elapsed < ms; elapsed += 16) {
      state = advanceStartFigureOrbit(state, 16, SWAYING);
      seen.push(normalizeAngle(state.yaw - SWAYING.yaw));
    }
    return seen;
  }

  /** The figure as it moves off again after being dragged to `offset` from its resting view. */
  function leftAt(offset: number): StartFigureOrbitState {
    const dragged = beginStartFigureDrag(initialStartFigureOrbit(SWAYING));
    return run(
      endStartFigureDrag({ ...dragged, yaw: normalizeAngle(SWAYING.yaw + offset) }),
      START_FIGURE_HOLD_MS,
      SWAYING
    );
  }

  it('goes as far as it was told either side of the resting view, and no further', () => {
    const seen = offsets(initialStartFigureOrbit(SWAYING), START_FIGURE_SWAY_MS * 6);
    expect(Math.max(...seen)).toBeCloseTo(SWAY, 6);
    expect(Math.min(...seen)).toBeCloseTo(-SWAY, 6);
  });

  it('turns its front to the reader first', () => {
    expect(offsets(initialStartFigureOrbit(SWAYING), 500).at(-1)).toBeLessThan(0);
  });

  it('comes back to the sway from wherever a drag left it, by the nearer side', () => {
    for (const [offset, end] of [
      [2.8, SWAY],
      [-2.8, -SWAY],
      [0.1, SWAY],
    ] as const) {
      const seen = offsets(leftAt(offset), START_FIGURE_SWAY_MS + 100);
      // The first end it stops at, and from then on it is only swaying.
      expect(seen.some((at) => Math.abs(at - end) < 1e-6)).toBe(true);
      expect(Math.abs(seen.at(-1)!)).toBeLessThanOrEqual(SWAY + 1e-9);
    }
  });

  it('never jolts: every stretch starts and ends at a standstill', () => {
    for (const from of [initialStartFigureOrbit(SWAYING), leftAt(2.8), leftAt(0.1)]) {
      const seen = offsets(from, START_FIGURE_SWAY_MS * 4);
      const speeds = seen.slice(1).map((at, frame) => at - seen[frame]!);
      const jolts = speeds.slice(1).map((speed, frame) => Math.abs(speed - speeds[frame]!));
      // A frame of a full turn moves it by 0.004; the change from one frame to the next is
      // a small part of that, even on the long way back from behind.
      expect(Math.max(...jolts)).toBeLessThan(2e-4);
    }
  });

  it('lets a drag go all the way round', () => {
    const dragged = dragStartFigureOrbit(
      beginStartFigureDrag(initialStartFigureOrbit(SWAYING)),
      -300,
      SWAYING
    );
    expect(Math.abs(normalizeAngle(dragged.yaw - SWAYING.yaw))).toBeGreaterThan(Math.PI / 2);
  });

  it('keeps still for a reader who asked for less motion', () => {
    const config = { ...SWAYING, reducedMotion: true };
    expect(run(initialStartFigureOrbit(config), 60_000, config).yaw).toBe(SWAYING.yaw);
  });
});

describe('dragging', () => {
  it('turns the figure about its vertical axis', () => {
    const start = beginStartFigureDrag(initialStartFigureOrbit(CONFIG));
    const dragged = dragStartFigureOrbit(start, -100, CONFIG);
    expect(normalizeAngle(dragged.yaw - start.yaw)).toBeCloseTo(1, 6);
  });

  it('lets a drag carry the figure all the way round', () => {
    // Yaw is unclamped on purpose: every angle is a legitimate view of a
    // turntable, so there is nothing to stop the user reaching the back.
    let state = beginStartFigureDrag(initialStartFigureOrbit(CONFIG));
    let travelled = 0;
    for (let i = 0; i < 20; i += 1) {
      const next = dragStartFigureOrbit(state, -40, CONFIG);
      travelled += normalizeAngle(next.yaw - state.yaw);
      state = next;
    }
    expect(Math.abs(travelled)).toBeGreaterThan(Math.PI * 2);
  });

  it('is not overridden by the turn while the pointer is down', () => {
    const dragged = dragStartFigureOrbit(
      beginStartFigureDrag(initialStartFigureOrbit(CONFIG)),
      -220,
      CONFIG
    );
    expect(run(dragged, 3_000)).toEqual(dragged);
  });

  // A figure at rest near the seam where an angle wraps, whose file holds a quarter turn.
  const LIMITED: StartFigureOrbitConfig = { ...CONFIG, yaw: 3, turn: Math.PI / 4 };
  const offset = (state: StartFigureOrbitState) => normalizeAngle(state.yaw - LIMITED.yaw);

  it.each([
    ['one way', -1, Math.PI / 4],
    ['the other', 1, -Math.PI / 4],
  ])('stops %s where the figure’s paper runs out, and comes straight back', (_way, sign, end) => {
    let state = beginStartFigureDrag(initialStartFigureOrbit(LIMITED));
    for (let i = 0; i < 20; i += 1) state = dragStartFigureOrbit(state, sign * 40, LIMITED);
    expect(offset(state)).toBeCloseTo(end, 9);
    const back = dragStartFigureOrbit(state, sign * -10, LIMITED);
    expect(Math.abs(offset(back))).toBeLessThan(Math.abs(end) - 0.05);
  });

  it('stops there after one flick far past it, and does not come round behind', () => {
    // 500 px is most of a turn: wrapped first, it would be a small one the other way.
    const start = beginStartFigureDrag(initialStartFigureOrbit(LIMITED));
    expect(offset(dragStartFigureOrbit(start, -500, LIMITED))).toBeCloseTo(Math.PI / 4, 9);
    expect(offset(dragStartFigureOrbit(start, 500, LIMITED))).toBeCloseTo(-Math.PI / 4, 9);
  });
});

describe('resuming after a release', () => {
  function released(): StartFigureOrbitState {
    return endStartFigureDrag(
      dragStartFigureOrbit(beginStartFigureDrag(initialStartFigureOrbit(CONFIG)), -180, CONFIG)
    );
  }

  it('holds where the user left it before taking the figure back', () => {
    const state = released();
    const held = run(state, START_FIGURE_HOLD_MS - 500);
    expect(held.mode).toBe('resuming');
    expect(held.yaw).toBeCloseTo(state.yaw, 9);
  });

  it('keeps the yaw the user chose rather than travelling back to the front', () => {
    // Every yaw is a legitimate view, so there is no canonical angle to return
    // to — and returning to one would undo the drag in front of the user.
    const state = released();
    const resumed = run(state, START_FIGURE_HOLD_MS + 16);
    expect(resumed.mode).toBe('auto');
    expect(normalizeAngle(resumed.yaw - state.yaw)).toBeLessThan(0.02);
  });

  it('picks the turn back up from wherever it was left', () => {
    const settled = run(released(), START_FIGURE_HOLD_MS + 100);
    expect(settled.mode).toBe('auto');
    const after = advanceStartFigureOrbit(settled, 16, CONFIG);
    expect(normalizeAngle(after.yaw - settled.yaw)).toBeGreaterThan(0);
  });

  it('hands the figure back even under reduced motion, rather than sticking', () => {
    // The `auto` early-return must not swallow the hold, or a released drag
    // would leave the state in `resuming` forever.
    const config = { ...CONFIG, reducedMotion: true };
    const settled = run(released(), START_FIGURE_HOLD_MS + 100, config);
    expect(settled.mode).toBe('auto');
  });
});

describe('reduced motion', () => {
  it('freezes the ambient turn at the resting pose', () => {
    const config = { ...CONFIG, reducedMotion: true };
    const state = run(initialStartFigureOrbit(config), 60_000, config);
    expect(state.yaw).toBe(CONFIG.yaw);
  });

  it('still lets the figure be dragged', () => {
    const dragged = dragStartFigureOrbit(
      beginStartFigureDrag(initialStartFigureOrbit({ ...CONFIG, reducedMotion: true })),
      -100,
      CONFIG
    );
    expect(dragged.yaw).not.toBe(CONFIG.yaw);
  });
});
