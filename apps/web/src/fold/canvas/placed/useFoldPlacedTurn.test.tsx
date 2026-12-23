import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { multiplyMat3, viewRotationFor, type Mat3 } from '@treemaker/origami-simulator';
import type { SimulatorOrbitView } from '../../../paper3d/orbit/simulatorOrbit';

// The press's feedback as it really runs (`lib/uprightFeedback`), the toast and the event seen where they leave.
const toasts = vi.hoisted(() => ({ error: vi.fn(), message: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics')>()),
  ...analytics,
}));

import { ANALYTICS_EVENTS } from '../../../analytics/events';
import type { OrbitCamera } from '../../../paper3d/orbit/useOrbitCamera';
import type { FoldStateSummary } from '../../engine/foldEngineWire';
import type { FoldStepAdded } from '../../insert/foldAddStep';
import { turnRingsSource } from '../../../paper3d/turn/turnRingsSource';
import { TURN_NONE, pendingTurnRotation } from '../../../paper3d/turn/turnGimbal';
import {
  appliedFoldTurn,
  applyingFoldTurn,
  dropFoldTurn,
  foldTurnPending,
  setFoldTurnRing,
  takeFoldRing,
  type FoldTurnPicture,
} from '../../tools/rotate/foldTurnPending';
import { foldTurnVerbs } from '../../tools/rotate/foldTurnVerbs';
import { foldUprightAfter } from '../../tools/rotate/foldUpright';
import {
  foldEyeMemo,
  foldOrbitOf,
  followFoldEye,
  resetFoldOrbits,
  setFoldOrbit,
} from './foldOrbitStore';
import {
  FOLD_FRONT_VIEW,
  foldHomeOrient,
  foldOrbitAnglesOfView,
  foldOrbitView,
  rotationAbout,
  type FoldKernelFrame,
  type FoldOrbitAngles,
} from './foldPlacedCamera';
import { useFoldPlacedTurn, type FoldPlacedTurn } from './useFoldPlacedTurn';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KERNEL: FoldKernelFrame = {
  scale: 2,
  linear: rotationAbout([0, 0, 1], 0.3),
  offset: [0, 0, 0],
};
const HOME: Mat3 = rotationAbout([0, 0, 1], Math.PI / 2);
const SEQUENCE = 'fold-a';
const SUMMARY = {} as FoldStateSummary;
const PICTURE: FoldTurnPicture = { sequence: SEQUENCE, cursor: 'fstep-1', summary: SUMMARY };
/** Where the user left the eye: above and to the side. */
const EYE: FoldOrbitAngles = { yaw: 0.4, pitch: -1.0, roll: 0 };

const committed = (stepId: string): FoldStepAdded => ({
  status: 'added',
  stepId,
  fingerprint: 'fs1:0',
  placement: 'append',
});

/** The pane's orbit camera, as far as the hook drives it. */
function orbitAt(angles: FoldOrbitAngles) {
  let view: SimulatorOrbitView = foldOrbitView(angles, foldHomeOrient(HOME, KERNEL));
  const setView = vi.fn((next: SimulatorOrbitView) => {
    view = next;
  });
  return {
    camera: { view: () => view, setView } as unknown as OrbitCamera,
    setView,
    now: () => view,
  };
}

type Options = Parameters<typeof useFoldPlacedTurn>[0];

let host: HTMLDivElement;
let root: Root;
let result: FoldPlacedTurn | null;

function Harness(props: Options) {
  const turn = useFoldPlacedTurn(props);
  useEffect(() => {
    result = turn;
  });
  return null;
}

function options(orbit: OrbitCamera, extra: Partial<Options> = {}): Options {
  return {
    rotating: true,
    offered: true,
    picture: PICTURE,
    orbit,
    frame: () => ({ home: HOME, kernel: KERNEL }),
    settle: vi.fn(),
    covered: () => false,
    source: turnRingsSource(),
    readOnly: false,
    ...extra,
  };
}

const render = (props: Options) => act(() => root.render(<Harness {...props} />));

/** The picture a camera draws: its rotation, the model turned by `turned` after the home. */
const drawn = (view: SimulatorOrbitView) => viewRotationFor(view);

function largest(a: Mat3, b: Mat3): number {
  let most = 0;
  for (let k = 0; k < 9; k += 1) most = Math.max(most, Math.abs(a[k]! - b[k]!));
  return most;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  result = null;
  resetFoldOrbits();
  dropFoldTurn();
  toasts.success.mockClear();
  toasts.message.mockClear();
  toasts.error.mockClear();
  analytics.track.mockClear();
});

/** The `model upright set` events sent so far. */
const uprightCounted = () =>
  analytics.track.mock.calls.filter(([event]) => event === ANALYTICS_EVENTS.modelUprightSet).length;
/** Whether any toast came up. */
const toasted = () =>
  [toasts.success, toasts.message, toasts.error].some((shown) => shown.mock.calls.length > 0);

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  dropFoldTurn();
});

describe('Set upright in the 3D Rotate window (section 6)', () => {
  it('holds the picture in the same frame: the eye level in front, the fields at none, the turn in P', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    act(() => setFoldTurnRing(PICTURE, 'spin', 20, 'rings'));
    // What is on screen: the eye's orbit, the model turned by T.
    const before = foldOrbitView(
      EYE,
      foldHomeOrient(
        multiplyMat3(pendingTurnRotation({ ...TURN_NONE, spin: 20 }, null), HOME),
        KERNEL
      )
    );
    let pressed = false;
    act(() => {
      pressed = foldTurnVerbs()!.setUpright();
    });
    expect(pressed).toBe(true);
    const after = orbit.now();
    expect(foldOrbitAnglesOfView(after)).toEqual(FOLD_FRONT_VIEW);
    expect(largest(drawn(after), drawn(before))).toBeLessThanOrEqual(1e-12);
    const state = foldTurnPending().getState();
    expect(state.turn).toEqual(TURN_NONE);
    expect(largest(state.upright!, foldUprightAfter(EYE, { ...TURN_NONE, spin: 20 }, null))).toBe(
      0
    );
    expect(result!.window?.turn).toEqual(TURN_NONE);
    expect(result!.window?.applicable).toBe(true);
    // Counted once, with no toast over the window's own buttons (L29).
    expect(uprightCounted()).toBe(1);
    expect(toasted()).toBe(false);
    expect(foldEyeMemo()).toEqual({
      sequence: SEQUENCE,
      node: 'fstep-1',
      orbit: EYE,
      at: FOLD_FRONT_VIEW,
    });

    // A second press composes again, keeps the first press's eye, and is counted again, still with no toast.
    act(() => setFoldTurnRing(PICTURE, 'frontBack', -15, 'fields'));
    act(() => void foldTurnVerbs()!.setUpright());
    expect(uprightCounted()).toBe(2);
    expect(toasted()).toBe(false);
    expect(foldEyeMemo()?.orbit).toEqual(EYE);
    expect(foldTurnPending().getState().inputs).toEqual(['rings', 'set_upright', 'fields']);
  });

  it('counts each press of the window’s button once, and shows no toast (L29)', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    expect(result!.window?.uprightOffered).toBe(true);
    for (let press = 1; press <= 3; press += 1) {
      act(() => result!.window!.setUpright());
      expect(uprightCounted()).toBe(press);
    }
    expect(analytics.track).toHaveBeenCalledTimes(3);
    expect(toasted()).toBe(false);
  });

  it('waits while a ring is in hand', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    act(() => void takeFoldRing(PICTURE, 'leftRight'));
    expect(result!.window?.dragging).toBe(true);
    expect(foldTurnVerbs()!.setUpright()).toBe(false);
    expect(orbit.setView).not.toHaveBeenCalled();
    // A press refused is not a press: nothing is counted.
    expect(uprightCounted()).toBe(0);
  });

  it('is not offered before the rings are up, while Cancel and Apply answer already (the turn into 3D, a scene loading)', () => {
    const orbit = orbitAt(EYE);
    const props = options(orbit.camera, { offered: false });
    render(props);
    expect(result!.window).not.toBeNull();
    expect(result!.window?.uprightOffered).toBe(false);
    // Set upright reads the eye the rings are drawn for: it waits for them, the key falling through.
    expect(foldTurnVerbs()!.setUpright()).toBe(false);
    expect(orbit.setView).not.toHaveBeenCalled();
    expect(uprightCounted()).toBe(0);
    expect(toasted()).toBe(false);
    expect(foldEyeMemo()).toBeNull();
    // A turn typed in the meantime: Esc drops it, and Enter adds it, as with the rings up.
    act(() => setFoldTurnRing(PICTURE, 'spin', 30, 'fields'));
    let cancelled = false;
    act(() => {
      cancelled = foldTurnVerbs()!.cancel();
    });
    expect(cancelled).toBe(true);
    expect(foldTurnPending().getState().on).toBeNull();
    act(() => setFoldTurnRing(PICTURE, 'spin', 30, 'fields'));
    const commit = vi.fn(() => new Promise<FoldStepAdded>(() => undefined));
    const putDown = vi.fn();
    let applied = false;
    act(() => {
      applied = foldTurnVerbs()!.apply(commit, putDown);
    });
    expect(applied).toBe(true);
    expect(commit).toHaveBeenCalledWith({
      kind: 'rotate-3d',
      turn: { frontBack: 0, leftRight: 0, spin: 30 },
    });
    // Not added yet: Rotate stays in hand (L30).
    expect(putDown).not.toHaveBeenCalled();
    // Rotate put down: nothing is registered.
    render({ ...props, rotating: false });
    expect(foldTurnVerbs()).toBeNull();
  });
});

describe('Cancel, Esc and the turn dropped (L7, L8, L10)', () => {
  it('puts a ring in hand back first, then drops the turn, then has nothing to cancel', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    act(() => setFoldTurnRing(PICTURE, 'spin', 10, 'fields'));
    act(() => void takeFoldRing(PICTURE, 'spin'));
    act(() => setFoldTurnRing(PICTURE, 'spin', 40, 'rings'));
    let cancelled = false;
    act(() => {
      cancelled = foldTurnVerbs()!.cancel();
    });
    expect(cancelled).toBe(true);
    expect(foldTurnPending().getState().turn.spin).toBe(10);
    expect(foldTurnPending().getState().on).not.toBeNull();
    act(() => {
      cancelled = foldTurnVerbs()!.cancel();
    });
    expect(cancelled).toBe(true);
    expect(foldTurnPending().getState().on).toBeNull();
    expect(foldTurnVerbs()!.cancel()).toBe(false);
    // No press, no eye kept: the eye stays where the user put it.
    expect(orbit.setView).not.toHaveBeenCalled();
  });

  it('puts the eye from before a press back on Cancel, as the sequence’s orbit', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    act(() => void foldTurnVerbs()!.setUpright());
    expect(foldOrbitAnglesOfView(orbit.now())).toEqual(FOLD_FRONT_VIEW);
    act(() => void foldTurnVerbs()!.cancel());
    expect(foldOrbitAnglesOfView(orbit.now())).toEqual(EYE);
    // The model untouched: the home camera's orient, no turn composed.
    expect(orbit.now().orient).toEqual(foldHomeOrient(HOME, KERNEL));
    expect(foldOrbitOf(SEQUENCE)).toEqual(EYE);
    expect(foldEyeMemo()).toBeNull();
    expect(foldTurnPending().getState().on).toBeNull();
  });

  it('lets go of the eye once the user moves it: Cancel then turns the model back and leaves the eye', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    act(() => void foldTurnVerbs()!.setUpright());
    // An orbit drag from the front view, as the pane keeps it.
    const moved = { yaw: 1.1, pitch: -1.3, roll: 0 };
    setFoldOrbit(SEQUENCE, FOLD_FRONT_VIEW);
    expect(foldEyeMemo()).not.toBeNull();
    setFoldOrbit(SEQUENCE, moved);
    expect(foldEyeMemo()).toBeNull();
    orbit.setView.mockClear();
    act(() => void foldTurnVerbs()!.cancel());
    expect(orbit.setView).not.toHaveBeenCalled();
    expect(foldTurnPending().getState().on).toBeNull();
  });

  it('drops the turn and puts the eye back when the tool is put down, or another step comes on screen', () => {
    const orbit = orbitAt(EYE);
    const props = options(orbit.camera);
    render(props);
    act(() => void foldTurnVerbs()!.setUpright());
    render({ ...props, rotating: false, offered: false });
    expect(foldOrbitAnglesOfView(orbit.now())).toEqual(EYE);
    expect(foldTurnPending().getState().on).toBeNull();
    expect(foldTurnVerbs()).toBeNull();

    render(props);
    act(() => void foldTurnVerbs()!.setUpright());
    render({ ...props, picture: { ...PICTURE, cursor: 'fstep-2' } });
    expect(foldOrbitAnglesOfView(orbit.now())).toEqual(EYE);
    expect(foldTurnPending().getState().on).toBeNull();
  });

  it('holds an applied turn until the step it added shows its own picture, the eye kept following it', async () => {
    const orbit = orbitAt(EYE);
    const props = options(orbit.camera);
    render(props);
    act(() => void foldTurnVerbs()!.setUpright());
    let answer: (outcome: FoldStepAdded) => void = () => undefined;
    const commit = vi.fn(
      () =>
        new Promise<FoldStepAdded>((resolve) => {
          answer = resolve;
        })
    );
    const putDown = vi.fn();
    expect(result!.window?.uprightOffered).toBe(true);
    act(() => void foldTurnVerbs()!.apply(commit, putDown));
    expect(commit).toHaveBeenCalledTimes(1);
    // On its way to being a step: a press would read nothing, so none is offered.
    expect(result!.window?.uprightOffered).toBe(false);
    expect(foldTurnVerbs()!.setUpright()).toBe(false);
    expect(putDown).not.toHaveBeenCalled();
    orbit.setView.mockClear();
    // The session publishes the new step on screen before it answers; its picture is still on its way.
    const added = { sequence: SEQUENCE, cursor: 'fstep-9', summary: SUMMARY };
    render({ ...props, picture: added });
    expect(foldTurnPending().getState().on).not.toBeNull();
    await act(async () => {
      answer(committed('fstep-9'));
      await Promise.resolve();
    });
    expect(foldTurnPending().getState().applied).toEqual({ step: 'fstep-9' });
    expect(foldEyeMemo()).toMatchObject({ node: 'fstep-9', parent: 'fstep-1', orbit: EYE });
    // Added: Apply puts Rotate down (L30). The turn holds with the tool down, the eye not put back.
    expect(putDown).toHaveBeenCalledTimes(1);
    render({ ...props, rotating: false, offered: false, picture: added });
    expect(foldTurnVerbs()).toBeNull();
    expect(result!.window).toBeNull();
    expect(orbit.setView).not.toHaveBeenCalled();
    expect(foldTurnPending().getState().on).not.toBeNull();
    expect(foldTurnPending().getState().applied).toEqual({ step: 'fstep-9' });
    // Its own picture in: the turn has landed, and nothing is put back.
    render({
      ...props,
      rotating: false,
      offered: false,
      picture: { ...added, summary: {} as FoldStateSummary },
    });
    expect(orbit.setView).not.toHaveBeenCalled();
    expect(foldTurnPending().getState().on).toBeNull();
    expect(foldEyeMemo()).toMatchObject({ node: 'fstep-9', parent: 'fstep-1', orbit: EYE });
  });

  it('puts nothing back when the new step’s picture comes in before the commit answers', async () => {
    const orbit = orbitAt(EYE);
    const props = options(orbit.camera);
    render(props);
    act(() => void foldTurnVerbs()!.setUpright());
    act(() => applyingFoldTurn(PICTURE));
    orbit.setView.mockClear();
    render({
      ...props,
      picture: { sequence: SEQUENCE, cursor: 'fstep-9', summary: {} as FoldStateSummary },
    });
    expect(orbit.setView).not.toHaveBeenCalled();
    expect(foldEyeMemo()).not.toBeNull();
    await act(async () => {
      followFoldEye('fstep-1', 'fstep-9');
      appliedFoldTurn('fstep-9');
      await Promise.resolve();
    });
    expect(orbit.setView).not.toHaveBeenCalled();
    expect(foldTurnPending().getState().on).toBeNull();
    expect(foldEyeMemo()).toMatchObject({ node: 'fstep-9', parent: 'fstep-1' });
  });

  it('keeps a refused turn pending where it was made, and Rotate in hand', async () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera));
    act(() => setFoldTurnRing(PICTURE, 'spin', 25, 'fields'));
    const putDown = vi.fn();
    await act(async () => {
      foldTurnVerbs()!.apply(
        async () => ({ status: 'not-added', outcome: { status: 'stale' } }),
        putDown
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(foldTurnPending().getState().applied).toBeNull();
    expect(putDown).not.toHaveBeenCalled();
    expect(result!.window?.turn.spin).toBe(25);
    expect(result!.window?.applicable).toBe(true);
  });

  it('adds no step from a read-only sequence', () => {
    const orbit = orbitAt(EYE);
    render(options(orbit.camera, { readOnly: true }));
    act(() => setFoldTurnRing(PICTURE, 'spin', 30, 'fields'));
    const commit = vi.fn();
    const putDown = vi.fn();
    expect(foldTurnVerbs()!.apply(commit, putDown)).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(putDown).not.toHaveBeenCalled();
  });
});
