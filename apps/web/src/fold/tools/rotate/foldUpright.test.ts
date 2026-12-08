import {
  multiplyMat3,
  transposeMat3,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import {
  FOLD_FRONT_VIEW,
  applyMat3,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  normalize,
  rotationAbout,
  type FoldKernelFrame,
  type FoldOrbitAngles,
  type Vec3,
} from '../../canvas/placed/foldPlacedCamera';
import type { FoldTilt } from '../../engine/foldEngineWire';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import { foldPendingRotation, foldTurnKept } from './foldTurnGimbal';
import { foldUprightAfter } from './foldUpright';

/** A kernel frame turned off the model's, as a sheet's payload may be. */
const KERNEL: FoldKernelFrame = {
  scale: 2,
  linear: rotationAbout([0, 0, 1], 0.3),
  offset: [0.1, 0.2, 0],
};

/** The mesh basis (`toSimBasis`), as the camera module keeps it: kernel `(x, y, z)` to `(x, z, −y)`. */
const SIM_BASIS: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];

const NO_TURN: FoldTurn3d = { frontBack: 0, leftRight: 0, spin: 0 };

/** A seeded generator, so a failure names the same case every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function rotation(next: () => number): Mat3 {
  const axis = normalize([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 0, 1];
  return rotationAbout(axis, (next() - 0.5) * 2 * Math.PI);
}

const rowsOf = (m: Mat3): FoldTilt => [
  [m[0], m[1], m[2]],
  [m[3], m[4], m[5]],
  [m[6], m[7], m[8]],
];

function orbit(next: () => number): FoldOrbitAngles {
  return {
    yaw: (next() - 0.5) * 2 * Math.PI,
    pitch: -next() * Math.PI,
    roll: (next() - 0.5) * 0.6,
  };
}

function turn(next: () => number): FoldTurn3d {
  return {
    frontBack: foldTurnKept((next() - 0.5) * 360),
    leftRight: foldTurnKept((next() - 0.5) * 360),
    spin: foldTurnKept((next() - 0.5) * 360),
  };
}

function home(next: () => number): Mat3 {
  return foldHomeRotation({
    flipped: next() < 0.5,
    rotation: (next() - 0.5) * 2 * Math.PI,
    ...(next() < 0.5 ? { tilt: rowsOf(rotation(next)) } : {}),
  });
}

/** The model as shown: turned by `turned` after its home. */
function shownBy(turned: Mat3 | null, homeRotation: Mat3): Mat3 {
  return turned ? multiplyMat3(turned, homeRotation) : homeRotation;
}

/** The camera the pane draws with: the eye at `eye`, the model shown turned by `turned` after its home. */
function camera(eye: FoldOrbitAngles, turned: Mat3 | null, homeRotation: Mat3): Mat3 {
  return viewRotationFor(foldOrbitView(eye, foldHomeOrient(shownBy(turned, homeRotation), KERNEL)));
}

/**
 * The paper's direction, in Fold's model frame, that the camera `drawn` puts
 * up on screen: view y is the camera's row 1 in the mesh basis, taken back
 * through the basis and the kernel frame.
 */
function upOnScreen(drawn: Mat3): Vec3 {
  const sim: Vec3 = [drawn[3], drawn[4], drawn[5]];
  return applyMat3(multiplyMat3(transposeMat3(KERNEL.linear), transposeMat3(SIM_BASIS)), sim);
}

function largest(a: Mat3, b: Mat3): number {
  let most = 0;
  for (let k = 0; k < 9; k += 1) most = Math.max(most, Math.abs(a[k]! - b[k]!));
  return most;
}

describe('Set upright (section 6; section 15, L10)', () => {
  it('holds the picture to 1e-12 with the eye brought to the level front view, and again on a press after more orbiting and turning', () => {
    const next = random(17);
    for (let i = 0; i < 200; i += 1) {
      const homeRotation = home(next);
      // The first press: the fields' turn T, nothing pressed before.
      const eye = orbit(next);
      const fields = turn(next);
      const before = camera(eye, foldPendingRotation(fields, null), homeRotation);
      const upright = foldUprightAfter(eye, fields, null);
      // The fields go back to none, the eye to the front view: the picture is the same.
      const after = camera(FOLD_FRONT_VIEW, foldPendingRotation(NO_TURN, upright), homeRotation);
      expect(largest(after, before), `case ${i}`).toBeLessThanOrEqual(1e-12);

      // Orbited again and the rings turned, a second press composes on the first.
      const eye2 = orbit(next);
      const fields2 = turn(next);
      const before2 = camera(eye2, foldPendingRotation(fields2, upright), homeRotation);
      const upright2 = foldUprightAfter(eye2, fields2, upright);
      const after2 = camera(FOLD_FRONT_VIEW, upright2, homeRotation);
      expect(largest(after2, before2), `case ${i}, second press`).toBeLessThanOrEqual(1e-12);
    }
  });

  it('makes screen up the room’s up: the paper that pointed up on screen points along the table’s normal after the press', () => {
    const next = random(29);
    for (let i = 0; i < 200; i += 1) {
      const homeRotation = home(next);
      const eye = orbit(next);
      const fields = turn(next);
      // What the pane drew up on screen before the press, as a direction on the paper.
      const paper = upOnScreen(camera(eye, foldPendingRotation(fields, null), homeRotation));
      const upright = foldUprightAfter(eye, fields, null);
      // After it the model is shown by the pending turn alone; the table's normal is display z.
      const room = applyMat3(shownBy(upright, homeRotation), paper);
      expect(Math.abs(room[0]), `case ${i}, x`).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(room[1]), `case ${i}, y`).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(room[2] - 1), `case ${i}, z`).toBeLessThanOrEqual(1e-12);
      // And the camera after the press draws it up on screen still.
      const drawn = camera(FOLD_FRONT_VIEW, upright, homeRotation);
      const view = applyMat3(drawn, applyMat3(multiplyMat3(SIM_BASIS, KERNEL.linear), paper));
      expect(Math.abs(view[1] - 1), `case ${i}, on screen`).toBeLessThanOrEqual(1e-12);
    }
  });

  it('changes nothing on a second press at once', () => {
    const next = random(41);
    for (let i = 0; i < 200; i += 1) {
      const upright = foldUprightAfter(
        orbit(next),
        turn(next),
        next() < 0.5 ? rotation(next) : null
      );
      const again = foldUprightAfter(FOLD_FRONT_VIEW, NO_TURN, upright);
      expect(largest(again, upright), `case ${i}`).toBeLessThanOrEqual(1e-12);
    }
  });

  it('takes the eye’s turn as the model’s: from the front view with no turn, a press turns nothing', () => {
    const upright = foldUprightAfter(FOLD_FRONT_VIEW, NO_TURN, null);
    for (let k = 0; k < 9; k += 1) expect(upright[k]).toBeCloseTo(k % 4 === 0 ? 1 : 0, 12);
  });
});
