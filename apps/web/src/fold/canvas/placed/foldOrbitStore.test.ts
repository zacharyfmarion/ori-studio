import { afterEach, describe, expect, it } from 'vitest';
import {
  clearFoldEye,
  foldEyeMemo,
  foldOrbitOf,
  followFoldEye,
  keepFoldEye,
  resetFoldOrbits,
  setFoldOrbit,
} from './foldOrbitStore';
import { FOLD_FRONT_VIEW } from './foldPlacedCamera';
import { foldOrbitPress, FOLD_ORBIT_INPUT } from './foldOrbitInput';
import { CP_SURFACE_CLICK_SLOP_CSS } from '../../../cp-workspace/surface/cpSurfaceInput';

afterEach(resetFoldOrbits);

describe('the orbit store, per sequence', () => {
  it('has no orbit for a sequence that has not been 3D yet, which is what makes the first entry tween to the default view', () => {
    expect(foldOrbitOf('fold-a')).toBeNull();
  });

  it('keeps each sequence’s orbit apart, as a copy', () => {
    const orbit = { yaw: 0.4, pitch: -0.6, roll: 0.1 };
    setFoldOrbit('fold-a', orbit);
    setFoldOrbit('fold-b', { yaw: 1, pitch: 0, roll: 0 });
    orbit.yaw = 9;
    expect(foldOrbitOf('fold-a')).toEqual({ yaw: 0.4, pitch: -0.6, roll: 0.1 });
    expect(foldOrbitOf('fold-b')).toEqual({ yaw: 1, pitch: 0, roll: 0 });
    resetFoldOrbits();
    expect(foldOrbitOf('fold-a')).toBeNull();
  });
});

describe('the eye kept from before a Set upright press (fold-3d-hold-still.md §6, L10, Q5)', () => {
  const before = { yaw: 0.5, pitch: -1.2, roll: 0 };
  const memo = (node: string | null) => ({
    sequence: 'fold-a',
    node,
    orbit: before,
    at: FOLD_FRONT_VIEW,
  });

  it('keeps the first press’s eye through a second press at the same step, as a copy', () => {
    const first = memo('s1');
    keepFoldEye(first);
    first.orbit = { yaw: 9, pitch: 9, roll: 9 };
    keepFoldEye({ ...memo('s1'), orbit: FOLD_FRONT_VIEW });
    expect(foldEyeMemo()).toEqual(memo('s1'));
    // A press at another step is a turn of its own: its eye replaces the kept one.
    keepFoldEye({ ...memo('s2'), orbit: FOLD_FRONT_VIEW });
    expect(foldEyeMemo()?.node).toBe('s2');
    expect(foldEyeMemo()?.orbit).toEqual(FOLD_FRONT_VIEW);
  });

  it('follows the turn to the step it was applied as, once, with the step an Undo comes back to', () => {
    keepFoldEye(memo('s1'));
    followFoldEye('s0', 's2');
    expect(foldEyeMemo()?.node).toBe('s1');
    followFoldEye('s1', 's2');
    expect(foldEyeMemo()).toMatchObject({ node: 's2', parent: 's1', orbit: before });
    // Applied, it is not followed again, and a press at the new step keeps the new step's eye.
    followFoldEye('s2', 's3');
    expect(foldEyeMemo()).toMatchObject({ node: 's2', parent: 's1' });
    keepFoldEye({ ...memo('s2'), orbit: FOLD_FRONT_VIEW });
    expect(foldEyeMemo()).toEqual({ ...memo('s2'), orbit: FOLD_FRONT_VIEW });
  });

  it('lets go once the user moves the eye off where the press left it; not for a write that keeps it there', () => {
    keepFoldEye(memo('s1'));
    setFoldOrbit('fold-a', { ...FOLD_FRONT_VIEW, yaw: 5e-10 });
    setFoldOrbit('fold-b', { yaw: 1, pitch: 0, roll: 0 });
    expect(foldEyeMemo()).not.toBeNull();
    setFoldOrbit('fold-a', { ...FOLD_FRONT_VIEW, pitch: FOLD_FRONT_VIEW.pitch + 1e-6 });
    expect(foldEyeMemo()).toBeNull();
    keepFoldEye(memo('s1'));
    clearFoldEye();
    expect(foldEyeMemo()).toBeNull();
    keepFoldEye(memo('s1'));
    resetFoldOrbits();
    expect(foldEyeMemo()).toBeNull();
  });
});

describe('the pane’s orbit presses (D9)', () => {
  const press = {
    button: 0,
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    pointerType: 'mouse',
  };

  it('orbits a plain primary press or a finger, past the 4 px click slop', () => {
    expect(foldOrbitPress(press)).toBe('orbit');
    expect(foldOrbitPress({ ...press, pointerType: 'touch' })).toBe('orbit');
    expect(foldOrbitPress({ ...press, shiftKey: true })).toBe('orbit');
    expect(FOLD_ORBIT_INPUT.slopPx).toBe(CP_SURFACE_CLICK_SLOP_CSS);
    expect(CP_SURFACE_CLICK_SLOP_CSS).toBe(4);
  });

  it('leaves ⌘ or Ctrl with a press, the middle button and the right one to the pane: they pan, or open the menu', () => {
    expect(foldOrbitPress({ ...press, metaKey: true })).toBeNull();
    expect(foldOrbitPress({ ...press, ctrlKey: true })).toBeNull();
    expect(foldOrbitPress({ ...press, button: 1 })).toBeNull();
    expect(foldOrbitPress({ ...press, button: 2 })).toBeNull();
    expect(FOLD_ORBIT_INPUT.resetsOnDoubleClick).toBeUndefined();
  });
});
