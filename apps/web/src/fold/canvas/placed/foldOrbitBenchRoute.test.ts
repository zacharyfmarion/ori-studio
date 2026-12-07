// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOLD_ORBIT_BENCH_KEY, registerFoldOrbitBenchRoute } from './foldOrbitBenchRoute';

afterEach(() => {
  localStorage.removeItem(FOLD_ORBIT_BENCH_KEY);
  globalThis.__oriFoldOrbit = undefined;
});

describe('the 3D bench’s set-orbit route', () => {
  it('is not there in an ordinary session', () => {
    const setOrbit = vi.fn();
    const unregister = registerFoldOrbitBenchRoute(setOrbit);
    expect(FOLD_ORBIT_BENCH_KEY).toBe('oristudio:perf-3d');
    expect(globalThis.__oriFoldOrbit).toBeUndefined();
    unregister();
    expect(setOrbit).not.toHaveBeenCalled();
  });

  it('sets the orbit to the angles the bench sends, rolled ones included, while the bench’s switch is on', () => {
    localStorage.setItem(FOLD_ORBIT_BENCH_KEY, '1');
    const setOrbit = vi.fn();
    registerFoldOrbitBenchRoute(setOrbit);
    expect(globalThis.__oriFoldOrbit?.({ yaw: 0.95, pitch: -2.25, roll: 1.14 })).toBe(true);
    expect(setOrbit).toHaveBeenCalledExactlyOnceWith({ yaw: 0.95, pitch: -2.25, roll: 1.14 });
  });

  it('moves nothing for anything but three finite angles', () => {
    localStorage.setItem(FOLD_ORBIT_BENCH_KEY, '1');
    const setOrbit = vi.fn();
    registerFoldOrbitBenchRoute(setOrbit);
    for (const value of [
      null,
      'front',
      { yaw: 0, pitch: -1 },
      { yaw: '0', pitch: -1, roll: 0 },
      { yaw: 0, pitch: Number.NaN, roll: 0 },
      { yaw: Infinity, pitch: -1, roll: 0 },
    ]) {
      expect(globalThis.__oriFoldOrbit?.(value)).toBe(false);
    }
    expect(setOrbit).not.toHaveBeenCalled();
  });

  it('goes when its pane lets go of it, and never takes a later pane’s route with it', () => {
    localStorage.setItem(FOLD_ORBIT_BENCH_KEY, '1');
    const first = registerFoldOrbitBenchRoute(vi.fn());
    const secondOrbit = vi.fn();
    const second = registerFoldOrbitBenchRoute(secondOrbit);
    first();
    expect(globalThis.__oriFoldOrbit?.({ yaw: 0, pitch: -1, roll: 0 })).toBe(true);
    expect(secondOrbit).toHaveBeenCalledOnce();
    second();
    expect(globalThis.__oriFoldOrbit).toBeUndefined();
  });
});
