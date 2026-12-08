import { multiplyMat3, viewRotationFor, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import {
  FOLD_FRONT_VIEW,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  normalize,
  rotationAbout,
  type FoldKernelFrame,
  type FoldOrbitAngles,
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

/** The camera the pane draws with: the eye at `eye`, the model shown turned by `turned` after its home. */
function camera(eye: FoldOrbitAngles, turned: Mat3 | null, home: Mat3): Mat3 {
  const shown = turned ? multiplyMat3(turned, home) : home;
  return viewRotationFor(foldOrbitView(eye, foldHomeOrient(shown, KERNEL)));
}

function largest(a: Mat3, b: Mat3): number {
  let most = 0;
  for (let k = 0; k < 9; k += 1) most = Math.max(most, Math.abs(a[k]! - b[k]!));
  return most;
}

describe('Set upright (section 6)', () => {
  it('holds the picture to 1e-12 with the eye brought straight on, and holds it again on a second press', () => {
    const next = random(17);
    for (let i = 0; i < 200; i += 1) {
      const home = foldHomeRotation({
        flipped: next() < 0.5,
        rotation: (next() - 0.5) * 2 * Math.PI,
        ...(next() < 0.5 ? { tilt: rowsOf(rotation(next)) } : {}),
      });
      // The first press: the fields' turn T, nothing pressed before.
      const eye = orbit(next);
      const fields = turn(next);
      const before = camera(eye, foldPendingRotation(fields, null), home);
      const upright = foldUprightAfter(eye, fields, null);
      // The fields go back to none, the eye to the front view: the picture is the same.
      const after = camera(
        FOLD_FRONT_VIEW,
        foldPendingRotation({ frontBack: 0, leftRight: 0, spin: 0 }, upright),
        home
      );
      expect(largest(after, before), `case ${i}`).toBeLessThanOrEqual(1e-12);

      // Orbited again and the rings turned, a second press composes on the first.
      const eye2 = orbit(next);
      const fields2 = turn(next);
      const before2 = camera(eye2, foldPendingRotation(fields2, upright), home);
      const upright2 = foldUprightAfter(eye2, fields2, upright);
      const after2 = camera(FOLD_FRONT_VIEW, upright2, home);
      expect(largest(after2, before2), `case ${i}, second press`).toBeLessThanOrEqual(1e-12);
    }
  });

  it('takes the eye’s turn as the model’s: from the front view with no turn, a press turns nothing', () => {
    const upright = foldUprightAfter(
      FOLD_FRONT_VIEW,
      { frontBack: 0, leftRight: 0, spin: 0 },
      null
    );
    for (let k = 0; k < 9; k += 1) expect(upright[k]).toBeCloseTo(k % 4 === 0 ? 1 : 0, 12);
  });
});
