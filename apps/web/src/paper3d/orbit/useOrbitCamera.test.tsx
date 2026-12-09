import { act, useLayoutEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  SIMULATOR_MAX_ZOOM,
  SIMULATOR_ORBIT_SENSITIVITY,
  simulatorViewLookingFrom,
  type OrbitTurntable,
  type SimulatorOrbitView,
  type SimulatorViewDirection,
} from './simulatorOrbit';
import {
  useOrbitCamera,
  type OrbitCamera,
  type OrbitCameraOptions,
  type OrbitInputPolicy,
  type OrbitPointerEvent,
} from './useOrbitCamera';
import { SimulatorViewCube, type SimulatorViewCubeHandle } from './viewCube/SimulatorViewCube';

/**
 * The orbit camera on its own, without a surface: what a drag, the cube and
 * reset do to the camera, and that which presses turn it is the caller's
 * policy. `SimulatorViewport.test.tsx` and its tool-input sibling pin the same
 * behaviour end to end through the simulator's canvas.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OPENING: SimulatorOrbitView = { yaw: Math.PI / 4, pitch: -0.955, zoom: 1.4 };
const TOP: SimulatorViewDirection = [0, 1, 0];
const S = SIMULATOR_ORBIT_SENSITIVITY;

/** The simulator's rule without tools: every press orbits, Shift rolls. */
const ANY_PRESS: OrbitInputPolicy = {
  press: (press) => (press.shiftKey ? 'roll' : 'orbit'),
};

/**
 * Fold's rule on a 3D step (D9): a plain primary drag orbits once it leaves the
 * 4 px click slop, and ⌘-drag and middle-drag are the pane's to pan.
 */
const PLAIN_DRAG_PAST_SLOP: OrbitInputPolicy = {
  press: (press) => (press.button === 0 && !press.metaKey ? 'orbit' : null),
  slopPx: 4,
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let onView: Mock<(view: SimulatorOrbitView) => void>;

/**
 * `renderHook`, in the shape of Testing Library's, which this repo does not
 * depend on: a probe component publishes the hook's latest result, and
 * `view` renders whatever the test wants beside it.
 */
function renderHook<Props, Result>(
  hook: (props: Props) => Result,
  initialProps: Props,
  view: (result: Result) => ReactNode = () => null
) {
  const result: { current: Result | null } = { current: null };
  function Probe({ props }: { props: Props }) {
    const value = hook(props);
    useLayoutEffect(() => {
      result.current = value;
    });
    return <>{view(value)}</>;
  }
  const rerender = (props: Props) => {
    act(() => root?.render(<Probe props={props} />));
  };
  rerender(initialProps);
  return { result, rerender };
}

function options(overrides: Partial<OrbitCameraOptions> = {}): OrbitCameraOptions {
  return {
    initialView: OPENING,
    onView,
    interactive: true,
    input: ANY_PRESS,
    perfSurface: 'test',
    ...overrides,
  };
}

function renderCamera(overrides: Partial<OrbitCameraOptions> = {}) {
  const rendered = renderHook(useOrbitCamera, options(overrides));
  const camera = (): OrbitCamera => {
    if (!rendered.result.current) throw new Error('hook not mounted');
    return rendered.result.current;
  };
  return {
    camera,
    rerender: (next: Partial<OrbitCameraOptions>) => rendered.rerender(options(next)),
  };
}

function pointer(init: Partial<OrbitPointerEvent> = {}): OrbitPointerEvent {
  return {
    pointerId: 1,
    clientX: 100,
    clientY: 100,
    button: 0,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    pointerType: 'mouse',
    ...init,
  };
}

/** The camera last handed to the surface. */
function lastView(): SimulatorOrbitView {
  const view = onView.mock.calls.at(-1)?.[0];
  expect(view, 'a camera was handed on').toBeDefined();
  return view as SimulatorOrbitView;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  onView = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.restoreAllMocks();
});

describe('useOrbitCamera orbit', () => {
  it('opens at the initial view and hands nothing on until it moves', () => {
    const { camera } = renderCamera();

    expect(camera().view()).toEqual(OPENING);
    expect(camera().view()).not.toBe(OPENING);
    expect(onView).not.toHaveBeenCalled();
  });

  it('turns by the shared sensitivity on a drag, and hands every step on', () => {
    const { camera } = renderCamera();

    act(() => {
      expect(camera().pointer.down(pointer())).toBe(true);
      expect(camera().pointer.move(pointer({ clientX: 130, clientY: 90 }))).toBe(true);
      expect(camera().pointer.move(pointer({ clientX: 160, clientY: 80 }))).toBe(true);
    });

    // Each step is measured from the press, not from the step before.
    expect(onView).toHaveBeenCalledTimes(2);
    expect(lastView().yaw).toBeCloseTo(OPENING.yaw - 60 * S, 12);
    expect(lastView().pitch).toBeCloseTo(OPENING.pitch - 20 * S, 12);
    expect(lastView().zoom).toBe(OPENING.zoom);
    expect(camera().view()).toBe(lastView());

    let release: ReturnType<OrbitCamera['pointer']['up']> = null;
    act(() => {
      release = camera().pointer.up(pointer({ clientX: 160, clientY: 80 }));
    });
    expect(release).toBe('turned');
    expect(camera().pointer.move(pointer({ clientX: 300 }))).toBe(false);
    expect(onView).toHaveBeenCalledTimes(2);
  });

  it('rolls when the policy says so, and keeps the mode the press chose', () => {
    const { camera } = renderCamera();

    act(() => {
      camera().pointer.down(pointer({ shiftKey: true }));
      // Shift let go mid-drag: still a roll.
      camera().pointer.move(pointer({ clientX: 190 }));
    });

    expect(lastView().roll).toBeCloseTo(90 * S, 12);
    expect(lastView().yaw).toBe(OPENING.yaw);
  });

  it('works on the DOM’s pointer events as well as on plain samples', () => {
    const { camera } = renderCamera();
    const event = (type: string, x: number) =>
      new PointerEvent(type, { pointerId: 4, clientX: x, clientY: 0, button: 0 });

    act(() => {
      camera().pointer.down(event('pointerdown', 0));
      camera().pointer.move(event('pointermove', 50));
    });

    expect(lastView().yaw).toBeCloseTo(OPENING.yaw - 50 * S, 12);
  });

  it('follows the latest press the orbit takes', () => {
    const { camera } = renderCamera();

    act(() => {
      camera().pointer.down(pointer({ pointerId: 1 }));
      camera().pointer.down(pointer({ pointerId: 2 }));
    });

    expect(camera().pointer.move(pointer({ pointerId: 1, clientX: 150 }))).toBe(false);
    expect(camera().pointer.up(pointer({ pointerId: 1 }))).toBeNull();
    act(() => {
      expect(camera().pointer.move(pointer({ pointerId: 2, clientX: 150 }))).toBe(true);
    });
  });

  it('drops a drag on cancel, and says whether there was one', () => {
    const { camera } = renderCamera();

    act(() => {
      camera().pointer.down(pointer({ pointerId: 7 }));
    });
    expect(camera().pointer.active()).toBe(true);

    let cancelled = false;
    act(() => {
      cancelled = camera().pointer.cancel();
    });
    expect(cancelled).toBe(true);
    expect(camera().pointer.active()).toBe(false);
    expect(camera().pointer.move(pointer({ pointerId: 7, clientX: 200 }))).toBe(false);
    expect(camera().pointer.cancel()).toBe(false);
    expect(onView).not.toHaveBeenCalled();
  });

  it('captures the pointer to the element it was pressed on, and lets it go', () => {
    const { camera } = renderCamera();
    const held = new Set<number>();
    const element = Object.assign(document.createElement('canvas'), {
      setPointerCapture: (id: number) => {
        held.add(id);
      },
      hasPointerCapture: (id: number) => held.has(id),
      releasePointerCapture: (id: number) => {
        held.delete(id);
      },
    });

    act(() => {
      camera().pointer.down(pointer({ pointerId: 3, currentTarget: element }));
    });
    expect([...held]).toEqual([3]);
    act(() => {
      camera().pointer.up(pointer({ pointerId: 3, currentTarget: element }));
    });
    expect([...held]).toEqual([]);

    act(() => {
      camera().pointer.down(pointer({ pointerId: 4, currentTarget: element }));
      camera().pointer.cancel();
    });
    expect([...held]).toEqual([]);
  });

  it('starts nothing when the pointer is already gone', () => {
    const { camera } = renderCamera();
    const element = Object.assign(document.createElement('canvas'), {
      setPointerCapture: () => {
        throw new DOMException('No active pointer with the given id is found.', 'NotFoundError');
      },
    });

    expect(() => camera().pointer.down(pointer({ currentTarget: element }))).toThrow();
    expect(camera().pointer.active()).toBe(false);
    expect(camera().pointer.move(pointer({ clientX: 200 }))).toBe(false);
  });

  it('shares one drag between the surface and the cube', () => {
    const { camera } = renderCamera();

    expect(camera().cube.orbit).toBe(camera().gesture);
    act(() => {
      camera().gesture.begin({ x: 0, y: 0 });
      camera().gesture.move({ x: 40, y: 0 });
      camera().gesture.end();
      // Ended: a stray move turns nothing.
      camera().gesture.move({ x: 400, y: 0 });
    });

    expect(lastView().yaw).toBeCloseTo(OPENING.yaw - 40 * S, 12);
  });

  it('says when a drag begins and lets go, on the surface, on the cube, on a cancel, and when the surface goes away under one', () => {
    const onGesture = vi.fn<(active: boolean) => void>();
    const { camera } = renderCamera({ onGesture });

    act(() => {
      camera().pointer.down(pointer());
      camera().pointer.move(pointer({ clientX: 150 }));
    });
    expect(onGesture.mock.calls).toEqual([[true]]);
    act(() => {
      camera().pointer.up(pointer({ clientX: 150 }));
    });
    expect(onGesture.mock.calls).toEqual([[true], [false]]);
    // The cube's drag is the same drag; a cancel lets it go too; a stray end says nothing.
    act(() => {
      camera().gesture.begin({ x: 0, y: 0 });
      camera().gesture.end();
      camera().pointer.down(pointer({ pointerId: 3 }));
      camera().pointer.cancel();
      camera().gesture.end();
    });
    expect(onGesture.mock.calls.map(([active]) => active)).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
    ]);
    // Unmounted mid-drag: no release will come, so it lets go then.
    act(() => {
      camera().pointer.down(pointer({ pointerId: 4 }));
    });
    act(() => root?.unmount());
    root = null;
    expect(onGesture.mock.calls.map(([active]) => active).slice(-2)).toEqual([true, false]);
  });

  it('holds the drag while the cube’s roll ring is grabbed too, and says only when that changes', () => {
    const onGesture = vi.fn<(active: boolean) => void>();
    const { camera } = renderCamera({ onGesture });
    const said = () => onGesture.mock.calls.map(([active]) => active);

    act(() => camera().cube.onRollGesture?.(true));
    expect(said()).toEqual([true]);
    // A drag of the surface begun and let go while the ring is held: still held.
    act(() => {
      camera().pointer.down(pointer());
      camera().pointer.up(pointer());
    });
    expect(said()).toEqual([true]);
    act(() => camera().cube.onRollGesture?.(false));
    expect(said()).toEqual([true, false]);
    // Unmounted with the ring held: it lets go then.
    act(() => camera().cube.onRollGesture?.(true));
    act(() => root?.unmount());
    root = null;
    expect(said()).toEqual([true, false, true, false]);
  });

  it('holds the drag while one it does not follow holds it, joined with its own, and says only when that changes', () => {
    const onGesture = vi.fn<(active: boolean) => void>();
    const { camera } = renderCamera({ onGesture });
    const said = () => onGesture.mock.calls.map(([active]) => active);

    act(() => camera().setOutsideHold(true));
    expect(said()).toEqual([true]);
    // Holding moves nothing: the gesture turns the camera through `setView`, as any owner from outside does.
    expect(onView).not.toHaveBeenCalled();
    act(() => camera().setOutsideHold(true));
    expect(said()).toEqual([true]);
    // The surface's drag and the ring's, begun and let go while it holds: still held.
    act(() => {
      camera().pointer.down(pointer());
      camera().pointer.up(pointer());
      camera().cube.onRollGesture?.(true);
      camera().cube.onRollGesture?.(false);
    });
    expect(said()).toEqual([true]);
    act(() => camera().setOutsideHold(false));
    expect(said()).toEqual([true, false]);
    // Its own drag held across the outside hold's coming and going: held until the last of them lets go.
    act(() => {
      camera().pointer.down(pointer({ pointerId: 2 }));
      camera().setOutsideHold(true);
      camera().setOutsideHold(false);
    });
    expect(said()).toEqual([true, false, true]);
    act(() => {
      camera().pointer.up(pointer({ pointerId: 2 }));
    });
    expect(said()).toEqual([true, false, true, false]);
    // Unmounted while it holds: no release will come, so it lets go then.
    act(() => camera().setOutsideHold(true));
    act(() => root?.unmount());
    root = null;
    expect(said()).toEqual([true, false, true, false, true, false]);
  });

  it('gives a turntable’s cube no ring to grab', () => {
    const { camera } = renderCamera({ turntable: { minPitch: -1, maxPitch: 0 } });
    expect(camera().cube.onRoll).toBeUndefined();
    expect(camera().cube.onRollGesture).toBeUndefined();
  });
});

describe('useOrbitCamera input policy', () => {
  it('leaves a press the policy declines to the surface', () => {
    const { camera } = renderCamera({ input: PLAIN_DRAG_PAST_SLOP });

    // ⌘-drag and middle-drag pan Fold's pane: not the orbit's.
    for (const press of [pointer({ metaKey: true }), pointer({ button: 1 })]) {
      expect(camera().pointer.down(press)).toBe(false);
      expect(camera().pointer.move({ ...press, clientX: 200 })).toBe(false);
      expect(camera().pointer.up({ ...press, clientX: 200 })).toBeNull();
    }
    expect(camera().pointer.active()).toBe(false);
    expect(onView).not.toHaveBeenCalled();

    act(() => {
      expect(camera().pointer.down(pointer())).toBe(true);
    });
  });

  it('holds still inside the slop, and calls a release there a click', () => {
    const { camera } = renderCamera({ input: PLAIN_DRAG_PAST_SLOP });

    let release: ReturnType<OrbitCamera['pointer']['up']> = null;
    act(() => {
      camera().pointer.down(pointer());
      // Still the surface's sample to ignore, but nothing turns.
      expect(camera().pointer.move(pointer({ clientX: 103 }))).toBe(true);
      release = camera().pointer.up(pointer({ clientX: 103 }));
    });
    expect(release).toBe('click');
    expect(onView).not.toHaveBeenCalled();

    act(() => {
      camera().pointer.down(pointer());
      camera().pointer.move(pointer({ clientX: 105 }));
      release = camera().pointer.up(pointer({ clientX: 105 }));
    });
    // Past the slop it turns from the press, as the cube's drag does.
    expect(lastView().yaw).toBeCloseTo(OPENING.yaw - 5 * S, 12);
    expect(release).toBe('turned');
  });

  it('asks the policy at every press, so a surface can change it', () => {
    const { camera, rerender } = renderCamera({ input: PLAIN_DRAG_PAST_SLOP });
    act(() => {
      expect(camera().pointer.down(pointer({ pointerId: 1 }))).toBe(true);
      camera().pointer.up(pointer({ pointerId: 1 }));
    });

    // Fold going back to a flat step: a plain drag pans there.
    rerender({ input: { press: () => null } });

    expect(camera().pointer.down(pointer({ pointerId: 2 }))).toBe(false);
  });

  it('takes no press while the surface is not interactive', () => {
    const { camera, rerender } = renderCamera({ interactive: false });

    expect(camera().pointer.down(pointer())).toBe(false);
    expect(camera().cube.interactive).toBe(false);

    rerender({ interactive: true });

    expect(camera().cube.interactive).toBe(true);
    act(() => {
      expect(camera().pointer.down(pointer())).toBe(true);
    });
  });

  it('resets on a double click only where the policy says so', () => {
    const { camera, rerender } = renderCamera();
    act(() => camera().zoomBy(2));
    onView.mockClear();

    expect(camera().pointer.doubleClick()).toBe(false);
    expect(onView).not.toHaveBeenCalled();

    rerender({ input: { ...ANY_PRESS, resetsOnDoubleClick: () => true } });
    act(() => {
      expect(camera().pointer.doubleClick()).toBe(true);
    });
    expect(lastView()).toEqual(OPENING);
  });
});

/**
 * A turntable (Fold's pane): pitch held between its bounds, never over a pole,
 * and nothing rolls — however many drags, from the surface or the cube.
 */
describe('useOrbitCamera turntable', () => {
  const TABLE: OrbitTurntable = { minPitch: -Math.PI, maxPitch: 0 };
  const LEANING: SimulatorOrbitView = { yaw: 0.5, pitch: -0.7, zoom: 1, roll: 0 };

  it('turns yaw as freely as any surface, holds pitch at its bounds, and gains no roll from a long run of drags', () => {
    const { camera } = renderCamera({ initialView: LEANING, turntable: TABLE });
    // Up past the top, down past the bottom, and round and round, in every direction.
    const strokes = [
      [0, -400],
      [300, 0],
      [0, 900],
      [-250, -150],
      [700, 300],
      [-40, -600],
      [123, 77],
      [0, 2000],
      [-900, -2000],
    ];
    let x = 100;
    let y = 100;
    for (const [dx, dy] of strokes) {
      act(() => {
        camera().pointer.down(pointer({ clientX: x, clientY: y }));
        for (let step = 1; step <= 8; step += 1)
          camera().pointer.move(
            pointer({ clientX: x + (dx! * step) / 8, clientY: y + (dy! * step) / 8 })
          );
        camera().pointer.up(pointer({ clientX: x + dx!, clientY: y + dy! }));
      });
      x += dx!;
      y += dy!;
      for (const [view] of onView.mock.calls) {
        expect(view.roll).toBe(0);
        expect(view.pitch).toBeGreaterThanOrEqual(TABLE.minPitch);
        expect(view.pitch).toBeLessThanOrEqual(TABLE.maxPitch);
      }
    }
    // The last stroke left the eye at the bottom bound. Dragged on past it, the pitch holds there,
    // and comes off it as soon as the pointer comes back past where it pressed.
    act(() => {
      camera().pointer.down(pointer({ clientX: 0, clientY: 0 }));
      camera().pointer.move(pointer({ clientX: 0, clientY: -1000 }));
    });
    expect(lastView().pitch).toBe(TABLE.minPitch);
    act(() => camera().pointer.move(pointer({ clientX: 0, clientY: 10 })));
    expect(lastView().pitch).toBeCloseTo(TABLE.minPitch + 10 * S, 12);
  });

  it('orbits on a press the policy calls a roll, and gives the cube no ring', () => {
    const { camera } = renderCamera({ initialView: LEANING, turntable: TABLE });
    act(() => {
      camera().pointer.down(pointer({ shiftKey: true }));
      camera().pointer.move(pointer({ clientX: 190 }));
    });
    expect(lastView().roll).toBe(0);
    expect(lastView().yaw).toBeCloseTo(LEANING.yaw - 90 * S, 12);
    expect(camera().cube.onRoll).toBeUndefined();
    // The simulator's camera keeps its ring.
    const { camera: free } = renderCamera();
    expect(free().cube.onRoll).toBeTypeOf('function');
  });

  it('turns from one pole to the other the direct way, down past the horizon rather than over the top', () => {
    const frames: FrameRequestCallback[] = [];
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      frames.length = 0;
    });
    const { camera } = renderCamera({
      initialView: { yaw: 0, pitch: -Math.PI, zoom: 1, roll: 0 },
      turntable: TABLE,
    });
    act(() => camera().lookFrom(TOP));
    const seen: number[] = [];
    for (let i = 0; i < 60 && frames.length > 0; i += 1) {
      const pending = frames.splice(0);
      clock += 16;
      act(() => pending.forEach((frame) => frame(clock)));
      seen.push(lastView().pitch);
    }
    expect(lastView().pitch).toBeCloseTo(0, 12);
    for (const pitch of seen) {
      expect(pitch).toBeGreaterThanOrEqual(TABLE.minPitch);
      expect(pitch).toBeLessThanOrEqual(TABLE.maxPitch);
    }
    expect(seen.some((pitch) => Math.abs(pitch + Math.PI / 2) < 0.4)).toBe(true);
  });

  it('holds a view it is turned to inside its bounds', () => {
    const { camera } = renderCamera({ initialView: LEANING, turntable: TABLE });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    });
    try {
      act(() => camera().turnTo({ yaw: 0.2, pitch: 0.6, zoom: 1, roll: 0 }));
      expect(lastView().pitch).toBe(0);
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });
});

describe('useOrbitCamera reset and setting the view', () => {
  it('goes back to the opening view, angles and orientation', () => {
    const { camera } = renderCamera();
    act(() => {
      camera().pointer.down(pointer());
      camera().pointer.move(pointer({ clientX: 180, clientY: 150 }));
      camera().pointer.up(pointer({ clientX: 180, clientY: 150 }));
      camera().zoomBy(2);
      camera().setUpright();
      camera().cube.onRoll!(0.5);
    });
    expect(camera().view().orient).toBeDefined();

    act(() => camera().reset());

    expect(lastView()).toEqual(OPENING);
  });

  it('reads the opening view once, so a caller rebuilding it does not move the camera', () => {
    const { camera, rerender } = renderCamera();

    rerender({ initialView: { yaw: 0, pitch: 0, zoom: 2 } });
    expect(camera().view()).toEqual(OPENING);

    act(() => camera().zoomBy(2));
    act(() => camera().reset());
    expect(lastView()).toEqual(OPENING);
  });

  it('copies a view it is handed, and clamps a zoom', () => {
    const { camera } = renderCamera();
    const outside = { yaw: 1, pitch: -1, zoom: 2 };

    act(() => camera().setView(outside));
    outside.yaw = 3;
    expect(camera().view()).toEqual({ yaw: 1, pitch: -1, zoom: 2 });

    act(() => camera().zoomBy(100));
    expect(lastView().zoom).toBe(SIMULATOR_MAX_ZOOM);
  });
});

/**
 * The cube's picks are animated on the camera, so this owns the clock and the
 * animation frames rather than waiting on real ones.
 */
describe('useOrbitCamera view cube', () => {
  let frames: FrameRequestCallback[];
  let clock: number;

  function runFrames(steps: number) {
    for (let i = 0; i < steps; i += 1) {
      const pending = frames;
      frames = [];
      clock += 16;
      act(() => pending.forEach((frame) => frame(clock)));
    }
  }

  beforeEach(() => {
    frames = [];
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
      frames.push(frame);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      frames = [];
    });
  });

  it('turns to a face through the turn, and lands on it exactly', () => {
    const { camera } = renderCamera();

    act(() => camera().cube.onSnap(TOP, 'top'));
    // The first step is where the camera already is.
    expect(lastView().pitch).toBeCloseTo(OPENING.pitch, 12);
    runFrames(3);
    expect(lastView().pitch).toBeGreaterThan(OPENING.pitch);
    expect(lastView().pitch).toBeLessThan(0);

    runFrames(40);
    expect(lastView()).toEqual({ ...simulatorViewLookingFrom(OPENING, TOP), roll: 0 });
    expect(frames).toHaveLength(0);
  });

  it('stands the picture back up on a pick', () => {
    const { camera } = renderCamera();
    act(() => camera().cube.onRoll!(0.9));
    expect(lastView().roll).toBe(0.9);

    act(() => camera().lookFrom([0, 0, -1]));
    runFrames(40);

    expect(lastView().roll).toBe(0);
  });

  it('gives the camera up the moment a drag starts', () => {
    const { camera } = renderCamera();
    act(() => camera().cube.onSnap([0, -1, 0], 'bottom'));
    runFrames(2);

    act(() => {
      camera().pointer.down(pointer());
    });

    expect(frames).toHaveLength(0);
    const stopped = lastView();
    runFrames(5);
    expect(lastView()).toBe(stopped);
  });

  it('turns at once under reduced motion', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' }),
    });
    try {
      const { camera } = renderCamera();

      act(() => camera().turnTo({ yaw: 0, pitch: 0, zoom: 1 }));

      expect(onView).toHaveBeenCalledTimes(1);
      expect(lastView()).toEqual({ yaw: 0, pitch: 0, zoom: 1 });
      expect(frames).toHaveLength(0);
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it('stops a turn when the surface goes away', () => {
    const { camera } = renderCamera();
    act(() => camera().cube.onSnap(TOP, 'top'));
    expect(frames.length).toBeGreaterThan(0);

    act(() => root?.unmount());
    root = null;

    expect(frames).toHaveLength(0);
  });

  it('points the cube at the camera, and turns it before the surface draws', () => {
    const { camera } = renderCamera();
    const handle: SimulatorViewCubeHandle = { setView: vi.fn() };

    act(() => {
      const ref = camera().cube.ref;
      if (typeof ref === 'function') ref(handle);
    });
    expect(handle.setView).toHaveBeenLastCalledWith(OPENING);

    act(() => camera().zoomBy(2));
    const cubeTurn = vi.mocked(handle.setView).mock.invocationCallOrder.at(-1) ?? 0;
    const surfaceDraw = onView.mock.invocationCallOrder.at(-1) ?? 0;
    expect(cubeTurn).toBeLessThan(surfaceDraw);
    expect(vi.mocked(handle.setView).mock.lastCall?.[0]).toBe(lastView());
  });

  it('drives the real cube through its binding', () => {
    const rendered = renderHook(useOrbitCamera, options(), (camera) => (
      <SimulatorViewCube {...camera.cube} placement="bottom-left" />
    ));
    const top = host?.querySelector<HTMLButtonElement>(
      '[role="group"][aria-label="View cube"] button[aria-label="Top"]'
    );
    expect(top).not.toBeNull();

    act(() => top?.click());
    runFrames(40);

    expect(lastView().pitch).toBeCloseTo(0, 12);
    expect(rendered.result.current?.view()).toBe(lastView());
  });
});
