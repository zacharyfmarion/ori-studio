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
  FOLD_DEFAULT_ELEVATION,
  FOLD_DEFAULT_LEAN,
  FOLD_NO_MOTION,
  FOLD_RAISED_ELEVATION,
  composeFrameMotion,
  foldDefaultView,
  foldEyeDirection,
  foldFollowingOrbit,
  foldFrameMotionBetween,
  foldFrameMotionOf,
  foldOrbitTurnAt,
  foldPictureKeptOrbit,
  foldSnapAt,
  invertFrameMotion,
  isFrameMotionIdentity,
  type FoldFrameMotion,
  type FoldFrameSteps,
  type FoldRaisedHinge,
} from './foldPlacedViews';

const close = (a: readonly number[], b: readonly number[], digits = 9) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const DEG = Math.PI / 180;
const sameView = (actual: FoldOrbitAngles, expected: FoldOrbitAngles) =>
  close([actual.yaw, actual.pitch, actual.roll], [expected.yaw, expected.pitch, expected.roll], 12);

/** A hinge on the table whose flap's lifted face looks along `seen`: the default view's input. */
const onTable = (axis: Vec3, seen: Vec3): FoldRaisedHinge => {
  const length = Math.hypot(seen[0], seen[1]);
  return {
    axis,
    seen,
    lean: length > 0 ? [seen[0] / length, seen[1] / length, 0] : null,
    raised: false,
  };
};

/** The eye's height above the table, and its bearing from the front (positive to the right), at a view. */
const eyeOf = (angles: FoldOrbitAngles) => {
  const eye = foldEyeDirection(angles);
  return { elevation: Math.asin(eye[2]), bearing: Math.atan2(eye[0], -eye[1]) };
};

/**
 * What the screen shows of the table's frame at a view: its right in the
 * display frame (row 0 of the orbit's rotation, the camera's basis), and
 * how far up the screen the table's normal points.
 */
const screenOf = (angles: FoldOrbitAngles) => {
  const rotation = foldOrbitRotation(angles);
  return { right: [rotation[0], rotation[1], rotation[2]] as const, normalUp: rotation[5] };
};

describe('foldDefaultView (D9, the mockup’s camera)', () => {
  // The book fold's right half stood at 90° as a valley: the hinge along y, and
  // the face that was up now faces the half that stayed (−x).
  const right = onTable([0, 1, 0], [-1, 0, 0]);
  const left = onTable([0, 1, 0], [1, 0, 0]);

  it('looks down at the table from 50° above, 30° round from the front toward the face of a flap raised on either side', () => {
    expect(FOLD_DEFAULT_ELEVATION).toBeCloseTo(50 * DEG, 12);
    expect(FOLD_DEFAULT_LEAN).toBeCloseTo(30 * DEG, 12);
    // The mockup: pitch 50°, yaw −30° for a flap on the right, +30° for one on the left.
    sameView(foldDefaultView(right), { yaw: -30 * DEG, pitch: (50 - 90) * DEG, roll: 0 });
    sameView(foldDefaultView(left), { yaw: 30 * DEG, pitch: (50 - 90) * DEG, roll: 0 });
    // So the eye is over the paper that stayed, in front of the model, and sees the flap's lifted face.
    const eye = eyeOf(foldDefaultView(right));
    expect(eye.elevation).toBeCloseTo(50 * DEG, 12);
    expect(eye.bearing).toBeCloseTo(-30 * DEG, 12);
    expect(dot(foldEyeDirection(foldDefaultView(right)), right.seen)).toBeGreaterThan(0);
    expect(dot(foldEyeDirection(foldDefaultView(left)), left.seen)).toBeGreaterThan(0);
  });

  it('keeps the table the table: its normal up the screen, its right level, nothing rolled', () => {
    for (const hinge of [
      right,
      left,
      onTable([1, 0, 0], [0, -1, 0]),
      onTable([0.6, -0.8, 0], [0.8, 0.6, 0.3]),
    ]) {
      const view = foldDefaultView(hinge);
      expect(view.roll).toBe(0);
      const { right: screenRight, normalUp } = screenOf(view);
      expect(screenRight[2]).toBeCloseTo(0, 12);
      expect(normalUp).toBeCloseTo(Math.cos(FOLD_DEFAULT_ELEVATION), 12);
    }
  });

  it('turns from the front toward the way the lifted face looks, at most 30°: a flap at the back is seen straight on', () => {
    // A flap at the back, stood on a hinge across the sheet: its face looks at the front already.
    expect(foldDefaultView(onTable([1, 0, 0], [0, -1, 0])).yaw).toBe(0);
    // A face looking 15° right of the front is seen square on; one looking 45° right, from 30°.
    const at = (bearing: number): Vec3 => [Math.sin(bearing), -Math.cos(bearing), 0];
    expect(foldDefaultView(onTable([1, 0, 0], at(15 * DEG))).yaw).toBeCloseTo(15 * DEG, 12);
    expect(foldDefaultView(onTable([1, 0, 0], at(45 * DEG))).yaw).toBeCloseTo(30 * DEG, 12);
    expect(foldDefaultView(onTable([1, 0, 0], at(-60 * DEG))).yaw).toBeCloseTo(-30 * DEG, 12);
    // Straight sideways, a rounding toward the back included, is the front's.
    expect(foldDefaultView(onTable([0, 1, 0], [-1, 1e-12, 0])).yaw).toBeCloseTo(-30 * DEG, 12);
  });

  it('sees a flap raised at the front from behind, over the paper that stayed, never its back standing before that paper', () => {
    // "Fold the bottom edge up": the hinge across the sheet, the face that was up now looking back (+y).
    const front = foldDefaultView(onTable([1, 0, 0], [0, 1, 0]));
    expect(Math.abs(front.yaw)).toBeCloseTo(Math.PI, 12);
    expect(front.pitch).toBeCloseTo((50 - 90) * DEG, 12);
    expect(front.roll).toBe(0);
    const eye = foldEyeDirection(front);
    // From behind and above: over the paper that stayed (the back half), looking at the face the flap lifted.
    expect(eye[1]).toBeCloseTo(Math.cos(FOLD_DEFAULT_ELEVATION), 12);
    expect(eye[2]).toBeCloseTo(Math.sin(FOLD_DEFAULT_ELEVATION), 12);
    expect(dot(eye, [0, 1, 0])).toBeGreaterThan(0);
    // Up is still up there: the table's normal up the screen, its right level.
    const { right: screenRight, normalUp } = screenOf(front);
    expect(screenRight[2]).toBeCloseTo(0, 12);
    expect(normalUp).toBeCloseTo(Math.cos(FOLD_DEFAULT_ELEVATION), 12);
    // Turned toward the lean by at most 30° from the back, as from the front.
    const at = (bearing: number): Vec3 => [Math.sin(bearing), -Math.cos(bearing), 0];
    expect(foldDefaultView(onTable([1, 0, 0], at(165 * DEG))).yaw).toBeCloseTo(165 * DEG, 12);
    expect(foldDefaultView(onTable([1, 0, 0], at(-170 * DEG))).yaw).toBeCloseTo(-170 * DEG, 12);
    expect(foldDefaultView(onTable([1, 0, 0], at(120 * DEG))).yaw).toBeCloseTo(150 * DEG, 12);
    expect(foldDefaultView(onTable([1, 0, 0], at(-135 * DEG))).yaw).toBeCloseTo(-150 * DEG, 12);
  });

  it('sees a flap folded down from its own side, where the paper that stayed does not hide it', () => {
    // A mountain: the right half hangs below the table, its face that was up now facing +x.
    const mountain = foldDefaultView(onTable([0, 1, 0], [1, 0, -0.1]));
    expect(mountain.yaw).toBeCloseTo(30 * DEG, 12);
    expect(foldEyeDirection(mountain)[0]).toBeGreaterThan(0);
  });

  it('looks lower at a flap on paper that stands, from the side of that paper the flap lies on', () => {
    // The mockup's edge strip on the standing right flap: 38°, from the left, the flap's side of it.
    const strip: FoldRaisedHinge = {
      axis: [0, 1, 0],
      seen: [0, 0, -1],
      lean: [-1, 0, 0],
      raised: true,
    };
    expect(FOLD_RAISED_ELEVATION).toBeCloseTo(38 * DEG, 12);
    sameView(foldDefaultView(strip), { yaw: -30 * DEG, pitch: (38 - 90) * DEG, roll: 0 });
    expect(eyeOf(foldDefaultView(strip)).elevation).toBeCloseTo(38 * DEG, 12);
  });

  it('is the top view with no raised hinge, and the front with nothing to lean toward', () => {
    expect(foldDefaultView(null)).toEqual(FOLD_TOP_VIEW);
    sameView(foldDefaultView({ axis: [0, 1, 0], seen: [0, 0, 1], lean: null, raised: false }), {
      yaw: 0,
      pitch: (50 - 90) * DEG,
      roll: 0,
    });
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
  const homes = [
    foldHomeRotation({ flipped: false, rotation: 0 }),
    foldHomeRotation({ flipped: true, rotation: 0.6 }),
  ];
  const motion = foldFrameMotionOf(REBASE);
  /** What the camera turns a model direction to: the orbit after the home camera. */
  const seen = (angles: FoldOrbitAngles, home: Mat3, v: Vec3) =>
    applyMat3(multiplyMat3(foldOrbitRotation(angles), home), v);

  it('shows the paper that stayed as it was: the same directions on screen at the switch', () => {
    for (const home of homes) {
      for (const last of [FOLD_TOP_VIEW, { yaw: 0.5, pitch: -0.7, roll: 0.1 }]) {
        const next = foldFollowingOrbit(last, home, home, motion);
        for (const v of [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [0.3, -0.5, 0.8],
        ] as Vec3[]) {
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
    const back = multiplyMat3(
      foldOrbitRotation(from),
      multiplyMat3(homes[0]!, multiplyMat3(motion.r, transposeMat3(homes[0]!)))
    );
    close(back, [1, 0, 0, 0, 1, 0, 0, 0, 1], 9);
  });
});

describe('foldSnapAt: the turntable’s turn into 3D and back to the top view', () => {
  it('turns from the Bottom view back to the top past the horizon, never over the far side upside down', () => {
    const bottom = { yaw: 0.4, pitch: -Math.PI, roll: 0 };
    for (let k = 0; k <= 40; k += 1) {
      const at = foldSnapAt(bottom, FOLD_TOP_VIEW, k / 40);
      expect(at.pitch).toBeGreaterThanOrEqual(-Math.PI - 1e-12);
      expect(at.pitch).toBeLessThanOrEqual(1e-12);
      expect(at.roll).toBeCloseTo(0, 12);
    }
    // Halfway, eased, the eye is level with the table; and it lands on the top view exactly.
    expect(foldSnapAt(bottom, FOLD_TOP_VIEW, 0.5).pitch).toBeCloseTo(-Math.PI / 2, 12);
    expect(foldSnapAt(bottom, FOLD_TOP_VIEW, 1)).toEqual(FOLD_TOP_VIEW);
    // The other way, from the top into a view below the table, too; yaw the short way round.
    const under = { yaw: -2.8, pitch: -2.9, roll: 0 };
    const midway = foldSnapAt(FOLD_TOP_VIEW, under, 0.5);
    expect(midway.pitch).toBeCloseTo(-1.45, 12);
    expect(midway.yaw).toBeCloseTo(-1.4, 12);
  });
});

describe('foldOrbitTurnAt: Turn over and Rotate turn the model about one axis', () => {
  /** The angle between two rotations: read off their elementwise product, so either storage order gives it. */
  const between = (a: Mat3, b: Mat3) =>
    Math.acos(Math.min(1, Math.max(-1, (a.reduce((sum, v, i) => sum + v * b[i]!, 0) - 1) / 2)));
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
      for (const kept of [
        { yaw: 0.7, pitch: -0.6, roll: 0 },
        { yaw: 2.3562, pitch: -0.6545, roll: -2.3562 },
        FOLD_TOP_VIEW,
      ]) {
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
