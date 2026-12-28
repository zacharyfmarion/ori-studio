import type { FoldOrbitAngles } from './foldPlacedCamera';

/**
 * The folded pane's orbit, per sequence (`implementation-plans/fold-3d-folds.md`,
 * "The pane turns 3D", Camera, D9): the user's turn of the 3D model, held
 * here, outside React, in the pattern of `foldPaneDisplay.ts`. View state:
 * never in the document, never in undo; a reload starts every sequence at
 * the top view again.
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

/** Keep a sequence's orbit. An eye moved off where a Set upright press left it lets go of the eye kept for it. */
export function setFoldOrbit(sequenceId: string, orbit: FoldOrbitAngles): void {
  orbits.set(sequenceId, { yaw: orbit.yaw, pitch: orbit.pitch, roll: orbit.roll });
  if (eye && eye.sequence === sequenceId && !sameAngles(eye.at, orbit)) eye = null;
}

/** Below this the eye has not moved: a picture kept reads its angles off a product of rotations. */
const STILL = 1e-9;

const sameAngles = (a: FoldOrbitAngles, b: FoldOrbitAngles) =>
  Math.abs(a.yaw - b.yaw) <= STILL &&
  Math.abs(a.pitch - b.pitch) <= STILL &&
  Math.abs(a.roll - b.roll) <= STILL;

/**
 * The eye from before a Set upright press in the 3D Rotate window
 * (`implementation-plans/fold-3d-hold-still.md`, section 6, L10, Q5): what
 * puts the picture back as it was when the turn is dropped (Cancel, Esc, the
 * tool put down before Apply, another step on screen), or when the step it
 * was applied as is undone right after. View state, as the orbits are: never
 * saved.
 *
 * - `node` is the step the turn is pending at, and once applied the step it
 *   added; `parent`, once applied, the step it was made at, which an Undo
 *   comes back to.
 * - `at` is where the press left the eye: the level front view
 *   (`FOLD_FRONT_VIEW`). The user moving the eye from there — an orbit drag,
 *   the view cube, a view verb that moves it — clears the memo, and the eye
 *   then stays where the user put it.
 */
export interface FoldEyeMemo {
  sequence: string;
  node: string | null;
  parent?: string | null;
  orbit: FoldOrbitAngles;
  at: FoldOrbitAngles;
}

let eye: FoldEyeMemo | null = null;

/** The eye kept from before the first press, while one is. */
export function foldEyeMemo(): FoldEyeMemo | null {
  return eye;
}

/** Keep the eye from before a press: a second press at the same step keeps the first press's. */
export function keepFoldEye(memo: FoldEyeMemo): void {
  if (eye && eye.sequence === memo.sequence && eye.node === memo.node && eye.parent === undefined)
    return;
  eye = { ...memo, orbit: { ...memo.orbit }, at: { ...memo.at } };
}

/** The turn kept at `from` was applied as step `to`: an Undo from `to` back to `from` puts the eye back. */
export function followFoldEye(from: string | null, to: string): void {
  if (eye && eye.parent === undefined && eye.node === from)
    eye = { ...eye, node: to, parent: from };
}

/** Let go of the kept eye: it was put back, or the user moved the eye since. */
export function clearFoldEye(): void {
  eye = null;
}

/** Every sequence back to never having been 3D: for tests, which share the module. */
export function resetFoldOrbits(): void {
  orbits.clear();
  eye = null;
}
