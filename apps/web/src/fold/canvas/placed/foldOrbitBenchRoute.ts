/**
 * The 3D bench's set-orbit route: `__oriFoldOrbit(angles)` sets the Fold
 * pane's orbit at once, in angles relative to the state's home camera, while
 * the pane shows a 3D state.
 *
 * The bench (`scripts/perf-3d/browser.mjs`, its pixels phase) compares two
 * builds' pictures at 12 fixed cameras. It used to reach each one by a drag
 * from the top view. Since the held face faces you
 * (`implementation-plans/fold-3d-hold-still.md`, "Facing you"), most of those
 * cameras roll, and a turntable drag never rolls, so the bench sets the orbit
 * itself (`scripts/perf-3d/cameras.mjs`).
 *
 * The route exists only while localStorage's `oristudio:perf-3d` is `'1'`,
 * which the bench sets before the app loads, as `oristudio:sim-perf` arms the
 * orbit readout. An ordinary session has no such global.
 */
import { readString, storageKey } from '../../../lib/storage';
import type { FoldOrbitAngles } from './foldPlacedCamera';

declare global {
  var __oriFoldOrbit: ((angles: unknown) => boolean) | undefined;
}

/** The switch the bench turns on, in localStorage. */
export const FOLD_ORBIT_BENCH_KEY = storageKey('perf-3d');

/** Angles as the bench sends them: three finite numbers, or nothing. */
function benchAngles(value: unknown): FoldOrbitAngles | null {
  if (typeof value !== 'object' || value === null) return null;
  const { yaw, pitch, roll } = value as Partial<Record<keyof FoldOrbitAngles, unknown>>;
  if (typeof yaw !== 'number' || typeof pitch !== 'number' || typeof roll !== 'number') return null;
  return [yaw, pitch, roll].every(Number.isFinite) ? { yaw, pitch, roll } : null;
}

/**
 * Put the route in front of `setOrbit` while the bench's switch is on, and
 * return what takes it away again. The route answers false, and moves
 * nothing, for anything but three finite angles.
 */
export function registerFoldOrbitBenchRoute(
  setOrbit: (angles: FoldOrbitAngles) => void
): () => void {
  if (readString(FOLD_ORBIT_BENCH_KEY) !== '1') return () => undefined;
  const route = (value: unknown): boolean => {
    const angles = benchAngles(value);
    if (!angles) return false;
    setOrbit(angles);
    return true;
  };
  globalThis.__oriFoldOrbit = route;
  return () => {
    if (globalThis.__oriFoldOrbit === route) globalThis.__oriFoldOrbit = undefined;
  };
}
