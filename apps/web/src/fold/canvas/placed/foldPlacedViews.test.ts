import { describe, expect, it } from 'vitest';
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { simulatorViewLookingFrom } from '../../../paper3d/orbit/simulatorOrbit';
import {
  VIEW_CUBE_FACES,
  type ViewCubeFaceId,
} from '../../../paper3d/orbit/viewCube/viewCubeGeometry';
import {
  foldStepLandsStraightOn,
  type FoldStateLanding,
} from '../../document/foldSequenceDocument';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import {
  FOLD_FRONT_VIEW,
  applyMat3,
  dot,
  foldHomeRotation,
  foldOrbitRotation,
  rotationAbout,
  type FoldOrbitAngles,
  type Vec3,
} from './foldPlacedCamera';
import {
  FOLD_DEFAULT_RISE,
  FOLD_DEFAULT_TURN,
  FOLD_NO_MOTION,
  composeFrameMotion,
  foldDefaultView,
  foldEyeDirection,
  foldFollowingOrbit,
  foldFrameMotionBetween,
  foldFrameMotionOf,
  foldLandedDefaultView,
  foldOrbitTurnAt,
  foldPictureKeptOrbit,
  foldSnapAt,
  invertFrameMotion,
  isFoldOrbitStill,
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

/** A raised hinge whose flap's lifted face looks along `seen` (display frame): the default view's input. */
const raised = (seen: Vec3, axis: Vec3 = [0, 1, 0]): FoldRaisedHinge => ({ axis, seen });

/** The mockup's default view: 30° to a side (or none), 20° above level (or below it). */
const mockup = (side: -1 | 0 | 1, height: -1 | 1): FoldOrbitAngles => ({
  yaw: side * 30 * DEG,
  pitch: FOLD_FRONT_VIEW.pitch + height * 20 * DEG,
  roll: 0,
});

describe('foldDefaultView (L9, the mockup’s facingDefault)', () => {
  it('is the front view when no hinge is raised', () => {
    expect(foldDefaultView(null)).toEqual(FOLD_FRONT_VIEW);
    // Straight at the held face, display +z.
    close(foldEyeDirection(foldDefaultView(null)), [0, 0, 1], 12);
  });

  it('sees a lifted face that looks right and up from 30° to its right and 20° above level', () => {
    expect(FOLD_DEFAULT_TURN).toBeCloseTo(30 * DEG, 12);
    expect(FOLD_DEFAULT_RISE).toBeCloseTo(20 * DEG, 12);
    // The book fold's left half stood at 90° as a valley: its lifted face looks at the half that stayed (+x).
    for (const seen of [
      [1, 0, 0],
      [0.6, 0.8, 0],
      [0.8, 0, 0.6],
      [0.6, -0.2, 0.7745966692414834],
    ] as Vec3[]) {
      const view = foldDefaultView(raised(seen));
      sameView(view, mockup(1, 1));
      const eye = foldEyeDirection(view);
      // In front of the held face, to its right and above its middle: where the lifted face shows.
      close(
        eye,
        [
          Math.cos(20 * DEG) * Math.sin(30 * DEG),
          Math.sin(20 * DEG),
          Math.cos(20 * DEG) * Math.cos(30 * DEG),
        ],
        12
      );
      expect(dot(eye, seen)).toBeGreaterThan(0);
    }
  });

  it('sees a lifted face that looks left and down from 30° to its left and 20° below level', () => {
    for (const seen of [
      [-0.6, -0.8, 0],
      [-0.8, -0.6, 0],
      [-0.48, -0.6, 0.64],
    ] as Vec3[]) {
      const view = foldDefaultView(raised(seen));
      sameView(view, mockup(-1, -1));
      const eye = foldEyeDirection(view);
      close(
        eye,
        [
          -Math.cos(20 * DEG) * Math.sin(30 * DEG),
          -Math.sin(20 * DEG),
          Math.cos(20 * DEG) * Math.cos(30 * DEG),
        ],
        12
      );
      expect(dot(eye, seen)).toBeGreaterThan(0);
    }
    // The side and the height are read apart: right and down, left and up.
    sameView(foldDefaultView(raised([0.6, -0.8, 0])), mockup(1, -1));
    sameView(foldDefaultView(raised([-1, 0, 0])), mockup(-1, 1));
  });

  it('stays straight in front when the lifted face looks neither left nor right, to within 1e-6', () => {
    const cases: [Vec3, -1 | 1][] = [
      [[0, 1, 0], 1],
      [[9e-7, 1, 0], 1],
      [[-9e-7, 0, 1], 1],
      [[0, -1, 0], -1],
      [[5e-7, -0.6, 0.8], -1],
    ];
    for (const [seen, height] of cases) {
      const view = foldDefaultView(raised(seen, [1, 0, 0]));
      expect(view.yaw).toBe(0);
      sameView(view, mockup(0, height));
      expect(foldEyeDirection(view)[0]).toBeCloseTo(0, 12);
    }
    // Past the tie it turns.
    sameView(foldDefaultView(raised([2e-6, 1, 0])), mockup(1, 1));
    sameView(foldDefaultView(raised([-2e-6, 1, 0])), mockup(-1, 1));
  });

  it('goes below level only for a face that looks down more than a fifth of the way', () => {
    sameView(foldDefaultView(raised([1, -0.2, 0])), mockup(1, 1));
    sameView(foldDefaultView(raised([1, -0.21, 0])), mockup(1, -1));
  });

  it('keeps the held face upright: nothing rolled, the display’s x level and its y up the screen', () => {
    for (const seen of [
      [1, 0, 0],
      [-0.6, -0.8, 0],
      [0, 0, 1],
      [0.8, 0.6, 0],
      [0, -1, 0],
    ] as Vec3[]) {
      const view = foldDefaultView(raised(seen));
      expect(view.roll).toBe(0);
      const rotation = foldOrbitRotation(view);
      // Row 0 is the screen's right in the display frame, row 1 its up.
      expect(rotation[1]).toBeCloseTo(0, 12);
      expect(rotation[4]).toBeCloseTo(Math.cos(20 * DEG), 12);
    }
  });
});

describe('foldLandedDefaultView (L9, L28): the one default view a state has', () => {
  /** What landed the state, asked as every view of it asks (`foldStepLandsStraightOn`). */
  const landedBy = (landing: FoldStateLanding | null) => foldStepLandsStraightOn(landing);

  it('is straight on after a 3D turn, the raised hinge never read', () => {
    let read = 0;
    const hinge = () => {
      read += 1;
      return raised([1, 0, 0]);
    };
    const view = foldLandedDefaultView(landedBy({ op: { kind: 'rotate-3d' } }), hinge);
    expect(view).toEqual(FOLD_FRONT_VIEW);
    // A copy, so a caller that keeps it never holds the shared constant.
    expect(view).not.toBe(FOLD_FRONT_VIEW);
    expect(read).toBe(0);
  });

  it('is L9’s view after anything else, and with nothing landed', () => {
    const landings: (FoldStateLanding | null)[] = [
      { op: { kind: 'valley' } },
      { op: { kind: 'rotate' } },
      { op: { kind: 'turn' } },
      { op: { kind: 'cp-jump' } },
      // A 3D turn this build cannot read is locked: it lands nothing.
      { op: undefined },
      null,
    ];
    for (const landing of landings) {
      const straightOn = landedBy(landing);
      sameView(
        foldLandedDefaultView(straightOn, () => raised([1, 0, 0])),
        mockup(1, 1)
      );
      sameView(
        foldLandedDefaultView(straightOn, () => raised([-0.6, -0.8, 0])),
        mockup(-1, -1)
      );
      expect(foldLandedDefaultView(straightOn, () => null)).toEqual(FOLD_FRONT_VIEW);
    }
  });
});

describe('isFoldOrbitStill: a turn left over too small to tween', () => {
  it('reads one eye, and one a millionth of a degree off, as still; a hundredth of a degree as a turn', () => {
    for (const kept of [{ yaw: 0.7, pitch: -0.6, roll: 0 }, FOLD_FRONT_VIEW, mockup(-1, -1)]) {
      expect(isFoldOrbitStill(kept, kept)).toBe(true);
      expect(isFoldOrbitStill(kept, { ...kept, yaw: kept.yaw + 2 * Math.PI })).toBe(true);
      for (const key of ['yaw', 'pitch', 'roll'] as const) {
        expect(isFoldOrbitStill(kept, { ...kept, [key]: kept[key] + 1e-6 * DEG })).toBe(true);
        expect(isFoldOrbitStill(kept, { ...kept, [key]: kept[key] - 0.01 * DEG })).toBe(false);
      }
    }
    // A half turn is a turn, whichever way it is read.
    expect(isFoldOrbitStill(FOLD_FRONT_VIEW, { ...FOLD_FRONT_VIEW, yaw: Math.PI })).toBe(false);
  });
});

describe('the view cube on the held face (L15)', () => {
  /** The orbit a press on a face of the cube turns to: the face's direction, nothing rolled. */
  const pressed = (id: ViewCubeFaceId): FoldOrbitAngles => {
    const face = VIEW_CUBE_FACES.find((candidate) => candidate.id === id)!;
    const view = simulatorViewLookingFrom(
      { yaw: 0.3, pitch: -0.4, roll: 0.2, zoom: 1 },
      face.direction
    );
    return { yaw: view.yaw, pitch: view.pitch, roll: 0 };
  };

  it('turns Front to the front view and Top to pitch 0, above the paper’s top edge', () => {
    sameView(pressed('front'), FOLD_FRONT_VIEW);
    expect(pressed('top').pitch).toBeCloseTo(0, 12);
    expect(pressed('top').yaw).toBe(0);
    expect(pressed('bottom').pitch).toBeCloseTo(-Math.PI, 12);
  });

  it('looks from each face’s side of the held face, in the display frame', () => {
    const eyes: [ViewCubeFaceId, Vec3][] = [
      ['front', [0, 0, 1]],
      ['back', [0, 0, -1]],
      ['right', [1, 0, 0]],
      ['left', [-1, 0, 0]],
      ['top', [0, 1, 0]],
      ['bottom', [0, -1, 0]],
    ];
    for (const [id, eye] of eyes) close(foldEyeDirection(pressed(id)), eye, 12);
  });
});

/** A re-base: a quarter turn about the y axis through x = 0.5, the standing half held instead. */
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
      for (const last of [FOLD_FRONT_VIEW, { yaw: 0.5, pitch: -0.7, roll: 0.1 }]) {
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

  it('starts the hand-off to 2D away from the front view when the paper that stayed stood out of the held face', () => {
    const from = foldFollowingOrbit(FOLD_FRONT_VIEW, homes[0]!, homes[0]!, motion);
    // The standing half, held now, was seen edge on: the follow camera looks along it.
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

describe('foldSnapAt: the turntable’s turn into 3D and back to the front view', () => {
  it('turns from the cube’s Bottom up to its Top past the front view, never over the far side upside down', () => {
    const bottom = { yaw: 0.4, pitch: -Math.PI, roll: 0 };
    const top = { yaw: 0, pitch: 0, roll: 0 };
    for (let k = 0; k <= 40; k += 1) {
      const at = foldSnapAt(bottom, top, k / 40);
      expect(at.pitch).toBeGreaterThanOrEqual(-Math.PI - 1e-12);
      expect(at.pitch).toBeLessThanOrEqual(1e-12);
      expect(at.roll).toBeCloseTo(0, 12);
    }
    // Halfway, eased, the eye is level with the paper: the front view's pitch; and it lands on the Top exactly.
    expect(foldSnapAt(bottom, top, 0.5).pitch).toBeCloseTo(FOLD_FRONT_VIEW.pitch, 12);
    expect(foldSnapAt(bottom, top, 1)).toEqual(top);
  });

  it('lands back on the front view exactly, from below the paper and from behind it; yaw the short way round', () => {
    const under = { yaw: -2.8, pitch: -2.9, roll: 0 };
    expect(foldSnapAt(under, FOLD_FRONT_VIEW, 1)).toEqual(FOLD_FRONT_VIEW);
    const midway = foldSnapAt(FOLD_FRONT_VIEW, under, 0.5);
    expect(midway.pitch).toBeCloseTo((FOLD_FRONT_VIEW.pitch - 2.9) / 2, 12);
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
        FOLD_FRONT_VIEW,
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
