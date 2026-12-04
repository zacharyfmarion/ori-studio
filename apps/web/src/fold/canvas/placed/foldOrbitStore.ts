import type { FoldOrbitAngles } from './foldPlacedCamera';

/**
 * The folded pane's orbit, per sequence (`implementation-plans/fold-3d-folds.md`,
 * "The pane turns 3D", Camera, D9): the user's turn of the 3D model, held
 * here, outside React, in the pattern of `foldPaneDisplay.ts`. View state:
 * never in the document, never in undo; a reload starts every sequence at
 * the front view again.
 *
 * Absent for a sequence that has not been 3D yet, which is what makes its
 * first 3D state tween to that state's default view. After that the user's
 * orbit is kept: across 3D steps, and coming back to a 3D step from a flat
 * one. Relative to the state's home camera, so Turn over and Rotate turn the
 * model with the orbit kept.
 *
 * Written as the user's camera moves while the pane is 3D — never while it
 * turns in or out on its own — and read when the pane goes 3D: nothing
 * subscribes, so a write renders nothing.
 */
const orbits = new Map<string, FoldOrbitAngles>();

/** The orbit a sequence was last turned to in 3D; null before it has been 3D. */
export function foldOrbitOf(sequenceId: string): FoldOrbitAngles | null {
  return orbits.get(sequenceId) ?? null;
}

/** Keep a sequence's orbit. */
export function setFoldOrbit(sequenceId: string, orbit: FoldOrbitAngles): void {
  orbits.set(sequenceId, { yaw: orbit.yaw, pitch: orbit.pitch, roll: orbit.roll });
}

/** Every sequence back to never having been 3D: for tests, which share the module. */
export function resetFoldOrbits(): void {
  orbits.clear();
}
