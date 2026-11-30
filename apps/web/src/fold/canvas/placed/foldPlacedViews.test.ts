import { describe, expect, it } from 'vitest';
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import {
  FOLD_TOP_VIEW,
  applyMat3,
  dot,
  foldHomeRotation,
  foldOrbitRotation,
  rotationAbout,
  type FoldOrbitAngles,
  type Vec3,
} from './foldPlacedCamera';
import {
  FOLD_DEFAULT_TILT,
  FOLD_NO_MOTION,
  composeFrameMotion,
  foldDefaultView,
  foldEyeDirection,
  foldFollowingOrbit,
  foldFrameMotionBetween,
  foldFrameMotionOf,
  foldOrbitTurnAt,
  foldPictureKeptOrbit,
  invertFrameMotion,
  isFrameMotionIdentity,
  type FoldFrameMotion,
  type FoldFrameSteps,
} from './foldPlacedViews';

const close = (a: readonly number[], b: readonly number[], digits = 9) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const screenDirection = (angles: FoldOrbitAngles, v: Vec3) => {
  const seen = applyMat3(foldOrbitRotation(angles), v);
  const length = Math.hypot(seen[0], seen[1]);
  return [seen[0] / length, seen[1] / length];
};

describe('foldDefaultView (D9)', () => {
  // The book fold's right half stood at 90° as a valley: the hinge along y, and
  // the face that was up now faces the half that stayed (−x).
  const valley = { axis: [0, 1, 0] as Vec3, seen: [-1, 0, 0] as Vec3 };

  it('tilts 37.5° about the newest raised hinge, toward the face of the flap you lifted', () => {
    const view = foldDefaultView(valley);
    const eye = foldEyeDirection(view);
    expect(Math.acos(eye[2])).toBeCloseTo(FOLD_DEFAULT_TILT, 12);
    expect(FOLD_DEFAULT_TILT).toBeGreaterThanOrEqual((35 * Math.PI) / 180);
    expect(FOLD_DEFAULT_TILT).toBeLessThanOrEqual((40 * Math.PI) / 180);
    // Round the hinge: the eye leaves the hinge's line, and moves toward the seen face.
    expect(dot(eye, valley.axis)).toBeCloseTo(0, 12);
    expect(dot(eye, valley.seen)).toBeGreaterThan(0.6);
  });

  it('spins nothing in the plane: the hinge keeps its direction on screen', () => {
    for (const axis of [[0, 1, 0], [1, 0, 0], [Math.SQRT1_2, Math.SQRT1_2, 0], [0.6, -0.8, 0]] as Vec3[]) {
      const seen: Vec3 = [-axis[1], axis[0], 0.2];
      const view = foldDefaultView({ axis, seen });
      close(screenDirection(view, axis), screenDirection(FOLD_TOP_VIEW, axis), 12);
    }
  });

  it('sees a flap folded down from the side it came from, and a flap stood up over the paper that stayed', () => {
    // A mountain: the right half hangs below the table, its face that was up now facing +x.
    const mountain = foldDefaultView({ axis: [0, 1, 0], seen: [1, 0, 0] });
    expect(foldEyeDirection(mountain)[0]).toBeGreaterThan(0.5);
    expect(foldEyeDirection(foldDefaultView(valley))[0]).toBeLessThan(-0.5);
  });

  it('tilts about the line across a hinge that stands on the eye’s line, and is the top view with no hinge', () => {
    const upright = foldDefaultView({ axis: [0, 0, 1], seen: [0, -1, 0] });
    const eye = foldEyeDirection(upright);
    expect(Math.acos(eye[2])).toBeCloseTo(FOLD_DEFAULT_TILT, 12);
    expect(eye[1]).toBeLessThan(-0.5);
    expect(foldDefaultView(null)).toEqual({ yaw: 0, pitch: 0, roll: 0 });
  });
});

/** A re-base: a quarter turn about the y axis through x = 0.5, the standing half laid on the table. */
const REBASE: FoldRigidMotion = (() => {
  const r = rotationAbout([0, 1, 0], -Math.PI / 2);
  const pivot: Vec3 = [0.5, 0, 0];
  const moved = applyMat3(r, pivot);
  return {
    r: [
      [r[0], r[1], r[2]],
      [r[3], r[4], r[5]],
      [r[6], r[7], r[8]],
    ],
    t: [pivot[0] - moved[0], pivot[1] - moved[1], pivot[2] - moved[2]],
  };
})();

const applyMotion = (motion: FoldFrameMotion, x: Vec3): Vec3 => {
  const turned = applyMat3(motion.r, x);
  return [turned[0] + motion.t[0], turned[1] + motion.t[1], turned[2] + motion.t[2]];
};

describe('frame motions', () => {
  const motion = foldFrameMotionOf(REBASE);

  it('compose and invert as rigid motions', () => {
    const x: Vec3 = [0.8, 0.3, 0.4];
    close(applyMotion(invertFrameMotion(motion), applyMotion(motion, x)), x, 12);
    expect(isFrameMotionIdentity(composeFrameMotion(motion, invertFrameMotion(motion)))).toBe(true);
    expect(isFrameMotionIdentity(foldFrameMotionOf(null))).toBe(true);
  });

  /**
   * The tree: s1 raises a half (3D), s2 folds the rest up against it (flat,
   * re-based), s3 is a return from s2 to s1 (Unfold to step, which reports
   * no re-base), s4 a flat branch of s1 with none.
   */
  const steps: FoldFrameSteps = {
    parentOf: (id) => ({ s1: null, s2: 's1', s3: 's2', s4: 's1' })[id],
    rebaseOf: (id) => (id === 's2' ? REBASE : null),
    returnTargetOf: (id) => (id === 's3' ? 's1' : undefined),
  };

  it('follow the re-bases on the tree path between two steps, undone going up', () => {
    const x: Vec3 = [0.2, 0.7, 0];
    close(applyMotion(foldFrameMotionBetween(steps, 's1', 's2'), x), applyMotion(motion, x), 12);
    close(applyMotion(foldFrameMotionBetween(steps, 's2', 's1'), applyMotion(motion, x)), x, 12);
    close(applyMotion(foldFrameMotionBetween(steps, 's2', 's4'), applyMotion(motion, x)), x, 12);
    expect(isFrameMotionIdentity(foldFrameMotionBetween(steps, null, 's4'))).toBe(true);
  });

  it('take a return across a re-base back to its target’s frame, composed from the steps’ own re-bases', () => {
    // A return lands in its target's frame and reports none: from s2 it undoes s2's.
    const x: Vec3 = [0.6, 0.1, 0.3];
    close(applyMotion(foldFrameMotionBetween(steps, 's2', 's3'), applyMotion(motion, x)), x, 12);
    expect(isFrameMotionIdentity(foldFrameMotionBetween(steps, 's1', 's3'))).toBe(true);
  });
});

describe('foldFollowingOrbit (D5): the camera follows a re-base', () => {
  const homes = [foldHomeRotation({ flipped: false, rotation: 0 }), foldHomeRotation({ flipped: true, rotation: 0.6 })];
  const motion = foldFrameMotionOf(REBASE);
  /** What the camera turns a model direction to: the orbit after the home camera. */
  const seen = (angles: FoldOrbitAngles, home: Mat3, v: Vec3) => applyMat3(multiplyMat3(foldOrbitRotation(angles), home), v);

  it('shows the paper that stayed as it was: the same directions on screen at the switch', () => {
    for (const home of homes) {
      for (const last of [FOLD_TOP_VIEW, { yaw: 0.5, pitch: -0.7, roll: 0.1 }]) {
        const next = foldFollowingOrbit(last, home, home, motion);
        for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -0.5, 0.8]] as Vec3[]) {
          close(seen(next, home, applyMat3(motion.r, v)), seen(last, home, v), 9);
        }
      }
    }
  });

  it('keeps the orbit, relative to the home camera, when no frame moved: Turn over turns the model', () => {
    const last = { yaw: 0.4, pitch: -0.9, roll: 0.2 };
    expect(foldFollowingOrbit(last, homes[0]!, homes[1]!, FOLD_NO_MOTION)).toBe(last);
  });

  it('starts the hand-off to 2D away from the top view when the stationary paper stood off the table', () => {
    const from = foldFollowingOrbit(FOLD_TOP_VIEW, homes[0]!, homes[0]!, motion);
    // The standing half, now the table, was seen edge on: the follow camera looks along the table.
    const eye = foldEyeDirection(from);
    expect(Math.abs(eye[2])).toBeLessThan(1e-9);
    // And its inverse brings it back: the rotation is exactly the re-base's, seen through the home camera.
    const back = multiplyMat3(foldOrbitRotation(from), multiplyMat3(homes[0]!, multiplyMat3(motion.r, transposeMat3(homes[0]!))));
    close(back, [1, 0, 0, 0, 1, 0, 0, 0, 1], 9);
  });
});

describe('foldOrbitTurnAt: Turn over and Rotate turn the model about one axis', () => {
  /** The angle between two rotations: read off their elementwise product, so either storage order gives it. */
  const between = (a: Mat3, b: Mat3) => Math.acos(Math.min(1, Math.max(-1, (a.reduce((sum, v, i) => sum + v * b[i]!, 0) - 1) / 2)));
  /** The length of the camera's path from `from` to `to`, sampled. */
  const pathLength = (from: FoldOrbitAngles, to: FoldOrbitAngles, samples = 200) => {
    let length = 0;
    let last = foldOrbitRotation(foldOrbitTurnAt(from, to, 0));
    for (let s = 1; s <= samples; s += 1) {
      const next = foldOrbitRotation(foldOrbitTurnAt(from, to, s / samples));
      length += between(last, next);
      last = next;
    }
    return length;
  };
  const home = foldHomeRotation({ flipped: false, rotation: 0 });
  const turns: [string, Mat3][] = [
    ['Turn over', foldHomeRotation({ flipped: true, rotation: 0 })],
    ['Turn over, rotated', foldHomeRotation({ flipped: true, rotation: 0.6 })],
    ['Rotate 1/8', foldHomeRotation({ flipped: false, rotation: Math.PI / 4 })],
    ['Rotate 1/4', foldHomeRotation({ flipped: false, rotation: Math.PI / 2 })],
    ['Rotate 1/2', foldHomeRotation({ flipped: false, rotation: Math.PI })],
  ];

  for (const [name, next] of turns) {
    it(`${name}: from the picture on screen to the kept orbit, no further round than the turn itself`, () => {
      for (const kept of [{ yaw: 0.7, pitch: -0.6, roll: 0 }, { yaw: 2.3562, pitch: -0.6545, roll: -2.3562 }, FOLD_TOP_VIEW]) {
        const from = foldPictureKeptOrbit(kept, home, next);
        close(foldOrbitRotation(foldOrbitTurnAt(from, kept, 0)), foldOrbitRotation(from), 9);
        expect(foldOrbitTurnAt(from, kept, 1)).toBe(kept);
        // Continuous into its end: just short of it, the kept orbit's rotation.
        close(foldOrbitRotation(foldOrbitTurnAt(from, kept, 1 - 1e-9)), foldOrbitRotation(kept), 6);
        const direct = between(foldOrbitRotation(from), foldOrbitRotation(kept));
        expect(pathLength(from, kept)).toBeCloseTo(direct, 4);
      }
    });
  }

  it('turns a model turned over through a half turn, about an axis on the table as seen', () => {
    const kept = { yaw: 0.7, pitch: -0.6, roll: 0 };
    const from = foldPictureKeptOrbit(kept, home, foldHomeRotation({ flipped: true, rotation: 0 }));
    expect(between(foldOrbitRotation(from), foldOrbitRotation(kept))).toBeCloseTo(Math.PI, 6);
    // Halfway, a quarter turn from each end.
    const half = foldOrbitRotation(foldOrbitTurnAt(from, kept, 0.5));
    expect(between(half, foldOrbitRotation(from))).toBeCloseTo(Math.PI / 2, 6);
    expect(between(half, foldOrbitRotation(kept))).toBeCloseTo(Math.PI / 2, 6);
  });

  it('stays put when there is nothing to turn', () => {
    const kept = { yaw: 0.4, pitch: -0.3, roll: 0.1 };
    expect(foldOrbitTurnAt(kept, kept, 0.4)).toBe(kept);
  });
});
