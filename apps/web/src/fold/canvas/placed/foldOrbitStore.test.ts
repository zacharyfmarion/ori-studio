import { afterEach, describe, expect, it } from 'vitest';
import { foldOrbitOf, resetFoldOrbits, setFoldOrbit } from './foldOrbitStore';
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
