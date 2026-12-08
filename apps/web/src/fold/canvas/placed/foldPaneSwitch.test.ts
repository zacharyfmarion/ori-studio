import { describe, expect, it } from 'vitest';
import { multiplyMat3 } from '@treemaker/origami-simulator';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import {
  FOLD_FRONT_VIEW,
  applyMat3,
  foldHomeRotation,
  foldOrbitAnglesOf,
  foldOrbitRotation,
  rotationAbout,
  type FoldOrbitAngles,
  type Vec3,
} from './foldPlacedCamera';
import {
  foldPaneSwitch,
  type FoldPaneLast,
  type FoldSwitchInput,
  type FoldSwitchPivot,
} from './foldPaneSwitch';
import {
  FOLD_NO_MOTION,
  foldEyeDirection,
  foldFollowingOrbit,
  foldFrameMotionOf,
  foldPictureKeptOrbit,
  invertFrameMotion,
  type FoldFrameMotion,
} from './foldPlacedViews';
import type { FoldShownAt } from './foldShownFrames';

/**
 * The folded pane's switch between 2D and 3D (`foldPaneSwitch.ts`): what the
 * camera does as the state shown changes — into 3D, across 3D states, and
 * back to 2D following a re-base (D5).
 */

const home = foldHomeRotation({ flipped: false, rotation: 0 });
const turnedOver = foldHomeRotation({ flipped: true, rotation: 0 });
const DEFAULT: FoldOrbitAngles = { yaw: 0.3, pitch: -0.6, roll: -0.1 };
const pivotOf = (model: Vec3): FoldSwitchPivot => ({
  model,
  display: applyMat3(home, model),
  kernelPerUnit: 400,
  radius: 250,
});
const RAISED = pivotOf([0.5, 0.5, 0.15]);
const at = (cursor: string | null): FoldShownAt => ({ cursor, preview: null });

function input(overrides: Partial<FoldSwitchInput> & { cursor: string | null }): FoldSwitchInput {
  const shown = at(overrides.cursor);
  return {
    sequence: 'seq-a',
    on: false,
    flatShown: true,
    placedShown: false,
    pictureless: false,
    shown,
    shownKey: `${overrides.cursor ?? ''}|`,
    home,
    homeKey: 'false|0',
    pivot: null,
    orbit: FOLD_FRONT_VIEW,
    stored: null,
    defaultView: DEFAULT,
    motion: () => FOLD_NO_MOTION,
    ...overrides,
  };
}

const flatAt = (cursor: string | null): FoldPaneLast => ({
  placed: false,
  sequence: 'seq-a',
  blank: false,
  shown: at(cursor),
  shownKey: `${cursor ?? ''}|`,
  homeKey: 'false|0',
  home,
  pivot: null,
});
const placedAt = (cursor: string, pivot = RAISED): FoldPaneLast => ({
  ...flatAt(cursor),
  placed: true,
  pivot,
});

/** A re-base by a quarter turn about `axis` through `through`. */
const rebaseAbout = (axis: Vec3, through: Vec3): FoldRigidMotion => {
  const r = rotationAbout(axis, -Math.PI / 2);
  const moved = applyMat3(r, through);
  return {
    r: [
      [r[0], r[1], r[2]],
      [r[3], r[4], r[5]],
      [r[6], r[7], r[8]],
    ],
    t: [through[0] - moved[0], through[1] - moved[1], through[2] - moved[2]],
  };
};
/** The book's right half held instead: a re-base about x = 0.5, a turn about the paper's up. */
const REBASE = rebaseAbout([0, 1, 0], [0.5, 0, 0]);
const rebased: FoldFrameMotion = foldFrameMotionOf(REBASE);
/** The top half held instead: a re-base about y = 0.5, a turn about the paper's across. */
const rebasedAcross: FoldFrameMotion = foldFrameMotionOf(rebaseAbout([1, 0, 0], [0, 0.5, 0]));

describe('into 3D', () => {
  it('waits for the state’s own 3D scene, then tweens from the front view to the default view the first time', () => {
    const waiting = foldPaneSwitch(
      flatAt(null),
      input({ cursor: 's1', on: true, flatShown: false })
    );
    expect(waiting).toEqual({ next: null, change: { kind: 'none' } });
    const entered = foldPaneSwitch(
      flatAt(null),
      input({ cursor: 's1', on: true, flatShown: false, placedShown: true, pivot: RAISED })
    );
    expect(entered.change).toEqual({
      kind: 'enter',
      from: FOLD_FRONT_VIEW,
      to: DEFAULT,
      crossfade: true,
      pivotFrom: null,
    });
    expect(entered.next).toMatchObject({ placed: true, shownKey: 's1|', pivot: RAISED });
  });

  it('tweens to the kept orbit after the first time, and crossfades only from a flat picture shown before', () => {
    const kept = { yaw: -1, pitch: -0.4, roll: 0 };
    const back = foldPaneSwitch(
      flatAt('s4'),
      input({
        cursor: 's1',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        stored: kept,
      })
    );
    expect(back.change).toMatchObject({ kind: 'enter', to: kept, crossfade: true });
    // A file opened on a 3D step: nothing flat was shown, nothing fades.
    const opened = foldPaneSwitch(
      null,
      input({ cursor: 's1', on: true, flatShown: false, placedShown: true, pivot: RAISED })
    );
    expect(opened.change).toMatchObject({ kind: 'enter', from: FOLD_FRONT_VIEW, crossfade: false });
  });

  it('starts from the front view the flat step before showed, re-based, when a re-base lies between (Unfold to step across one)', () => {
    const motion = () => rebased;
    const entered = foldPaneSwitch(
      flatAt('s3'),
      input({ cursor: 's1', on: true, flatShown: false, placedShown: true, pivot: RAISED, motion })
    );
    expect(entered.change.kind).toBe('enter');
    if (entered.change.kind !== 'enter') return;
    expect(entered.change.from).toEqual(foldFollowingOrbit(FOLD_FRONT_VIEW, home, home, rebased));
    // The right half stood edge on to the front view; held now, the start looks along it, off the front view.
    expect(Math.abs(foldEyeDirection(entered.change.from)[2])).toBeLessThan(1e-9);
    // The pivot starts where the flat step before drew the same paper: the re-base undone.
    const inv = invertFrameMotion(rebased);
    const before = applyMat3(inv.r, RAISED.model).map((v, i) => v + inv.t[i]!);
    entered.change.pivotFrom!.forEach((v, i) =>
      expect(v).toBeCloseTo(applyMat3(home, before as unknown as Vec3)[i]!, 12)
    );
  });
});

describe('across 3D states', () => {
  const orbit = { yaw: 0.8, pitch: -0.7, roll: 0.2 };

  it('keeps the orbit relative to the home camera: Turn over turns the model, the orbit kept, from the picture on screen', () => {
    const turned = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's5',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit,
        home: turnedOver,
        homeKey: 'true|0',
      })
    );
    expect(turned.change).toMatchObject({ kind: 'stay', orbit, rebased: false, warp: null });
    if (turned.change.kind !== 'stay') return;
    // The turn starts from the orbit that shows, under the turned-over home camera, what the last one showed.
    const from = turned.change.turnFrom!;
    expect(from).not.toBeNull();
    const before = multiplyMat3(foldOrbitRotation(orbit), home);
    const start = multiplyMat3(foldOrbitRotation(from), turnedOver);
    start.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 12));
    expect(from).toEqual(foldPictureKeptOrbit(orbit, home, turnedOver));
  });

  it('turns from the picture on screen when a turn is still on its way, to the orbit kept', () => {
    const shownOrbit = { yaw: 0.1, pitch: -1.2, roll: 0.4 };
    const rotated = foldHomeRotation({ flipped: false, rotation: Math.PI / 2 });
    const turned = foldPaneSwitch(
      { ...placedAt('s5'), home: turnedOver, homeKey: 'true|0' },
      input({
        cursor: 's6',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit,
        shownOrbit,
        home: rotated,
        homeKey: 'false|1.57',
      })
    );
    expect(turned.change).toMatchObject({
      kind: 'stay',
      orbit,
      turnFrom: foldPictureKeptOrbit(shownOrbit, turnedOver, rotated),
    });
  });

  it('turns nothing on its own where the home camera stayed', () => {
    const same = foldPaneSwitch(
      placedAt('s1'),
      input({ cursor: 's2', on: true, flatShown: false, placedShown: true, pivot: RAISED, orbit })
    );
    expect(same.change).toMatchObject({ kind: 'stay', orbit, turnFrom: null });
  });

  it('lands a 3D turn at once: its preview showed the picture its step lands, but for the angles’ rounding', () => {
    // The pane drew the pending turn into the picture, so the orbit on screen, read under the state's
    // home, shows the model turned; the step's home is the turn recorded, a few 1e-8 rad off it.
    const turn = multiplyMat3(rotationAbout([1, 0, 0], 0.4), rotationAbout([0, 1, 0], -0.3));
    const recorded = multiplyMat3(rotationAbout([0, 0, 1], 2.6e-8), turn);
    const shownOrbit = foldOrbitAnglesOf(multiplyMat3(foldOrbitRotation(orbit), turn));
    const landed = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit,
        shownOrbit,
        home: multiplyMat3(recorded, home),
        homeKey: 'false|0|0.4,0,-0.3',
      })
    );
    expect(landed.change).toMatchObject({ kind: 'stay', orbit, rebased: false, turnFrom: null });
    // Without the turn drawn in, the same step turns from the picture on screen, as Turn over does.
    const unturned = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit,
        home: multiplyMat3(recorded, home),
        homeKey: 'false|0|0.4,0,-0.3',
      })
    );
    expect(unturned.change).toMatchObject({ kind: 'stay', orbit });
    expect(unturned.change.kind === 'stay' && unturned.change.turnFrom).toBeTruthy();
  });

  it('follows a re-base from the picture kept on to the turntable’s view with the same eye: up up, nothing rolled', () => {
    const kept = { yaw: 0.8, pitch: -0.7, roll: 0 };
    const followed = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit: kept,
        home: turnedOver,
        homeKey: 'true|0',
        motion: () => rebasedAcross,
      })
    );
    expect(followed.change).toMatchObject({ kind: 'stay', rebased: true });
    if (followed.change.kind !== 'stay') return;
    // The picture kept at the switch rolls the new frame's up off the screen's: a roll the turntable never has.
    const picture = foldFollowingOrbit(kept, home, turnedOver, rebasedAcross);
    expect(Math.abs(picture.roll)).toBeGreaterThan(0.1);
    expect(followed.change.turnFrom).toEqual(picture);
    // It turns on to the same eye, rolled back upright.
    expect(followed.change.orbit).toEqual({ yaw: picture.yaw, pitch: picture.pitch, roll: 0 });
    foldEyeDirection(followed.change.orbit).forEach((v, i) =>
      expect(v).toBeCloseTo(foldEyeDirection(picture)[i]!, 12)
    );
    // A flat state a preview keeps 3D across the same re-base: its turned picture is kept at the switch
    // and turns on upright the same way, never upright in one frame.
    const flat = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: true,
        orbit: kept,
        home: turnedOver,
        homeKey: 'true|0',
        motion: () => rebasedAcross,
      })
    );
    expect(flat.change).toMatchObject({
      kind: 'stay',
      rebased: true,
      turnFrom: picture,
      orbit: { yaw: picture.yaw, pitch: picture.pitch, roll: 0 },
    });
    if (flat.change.kind === 'stay') expect(flat.change.warp).not.toBeNull();
  });

  it('keeps the eye across a re-base with the display’s y up the screen, the held face upright', () => {
    // Off the poles: from the front view a re-base about the paper's across puts the eye on the display's y,
    // where no way is up and the turntable reads its yaw as 0.
    const cases: Array<[FoldFrameMotion, FoldOrbitAngles]> = [
      [rebased, FOLD_FRONT_VIEW],
      [rebased, { yaw: 0.8, pitch: -0.7, roll: 0 }],
      [rebased, { yaw: -2, pitch: -2.2, roll: 0 }],
      [rebasedAcross, { yaw: 0.8, pitch: -0.7, roll: 0 }],
      [rebasedAcross, { yaw: -2, pitch: -2.2, roll: 0 }],
    ];
    for (const [motion, kept] of cases) {
      const followed = foldPaneSwitch(
        placedAt('s1'),
        input({
          cursor: 's2',
          on: true,
          flatShown: false,
          placedShown: true,
          pivot: RAISED,
          orbit: kept,
          motion: () => motion,
        })
      );
      if (followed.change.kind !== 'stay')
        throw new Error(`expected stay, got ${followed.change.kind}`);
      const picture = foldFollowingOrbit(kept, home, home, motion);
      foldEyeDirection(followed.change.orbit).forEach((v, i) =>
        expect(v).toBeCloseTo(foldEyeDirection(picture)[i]!, 12)
      );
      // Up is up: the screen's right has no part along the display's y, which points up the screen.
      const rotation = foldOrbitRotation(followed.change.orbit);
      expect(followed.change.orbit.roll).toBe(0);
      expect(Math.abs(rotation[1])).toBeLessThan(1e-12);
      expect(rotation[4]).toBeGreaterThan(0.1);
    }
    // A re-base about the paper's up turns the model as the turntable does: the picture kept already stands
    // upright, so the camera takes it at once and turns nothing.
    const turned = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit: { yaw: 0.8, pitch: -0.7, roll: 0 },
        motion: () => rebased,
      })
    );
    expect(turned.change).toMatchObject({ kind: 'stay', rebased: true, turnFrom: null });
  });

  it('turns nothing across a re-base whose picture kept is the turntable’s but for rounding', () => {
    // A roll a few 1e-16 rad off none, as a product of rotations can read one: no 250 ms turn that changes nothing.
    const motion = foldFrameMotionOf({
      r: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0.25, 0, 0],
    });
    const orbit = { yaw: 0.8, pitch: -0.7, roll: 3e-16 };
    expect(foldFollowingOrbit(orbit, home, home, motion).roll).not.toBe(0);
    const shifted = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit,
        motion: () => motion,
      })
    );
    expect(shifted.change).toMatchObject({ kind: 'stay', rebased: true, turnFrom: null });
    if (shifted.change.kind === 'stay') expect(shifted.change.orbit.roll).toBe(0);
  });

  it('turns on across a re-base from a picture kept a hair off the turntable: a 3D turn’s landing rule is not a re-base’s', () => {
    // A roll of 1e-7 rad: off the turntable (past 1e-9), and under the 1e-6 rad a 3D turn lands at once within.
    const motion = foldFrameMotionOf({
      r: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      t: [0.25, 0, 0],
    });
    const orbit = { yaw: 0.8, pitch: -0.7, roll: 1e-7 };
    const shifted = foldPaneSwitch(
      placedAt('s1'),
      input({
        cursor: 's2',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit,
        motion: () => motion,
      })
    );
    expect(shifted.change).toMatchObject({
      kind: 'stay',
      rebased: true,
      turnFrom: foldFollowingOrbit(orbit, home, home, motion),
    });
    if (shifted.change.kind === 'stay') expect(shifted.change.orbit.roll).toBe(0);
  });

  it('waits for the next state’s own scene before it turns anything', () => {
    expect(
      foldPaneSwitch(placedAt('s1'), input({ cursor: 's2', on: true, flatShown: false, orbit }))
    ).toEqual({
      next: null,
      change: { kind: 'none' },
    });
  });

  it('turns a flat state a preview keeps 3D about the last 3D pivot, carried into its frame', () => {
    const kept = foldPaneSwitch(
      placedAt('s1'),
      input({ cursor: 's1', on: true, flatShown: true, orbit, shownKey: 's1|preview' })
    );
    expect(kept.change).toMatchObject({
      kind: 'stay',
      orbit,
      warp: { display: RAISED.display, kernelPerUnit: 400, radius: 250 },
    });
  });
});

describe('back to 2D', () => {
  it('waits for the flat state’s own scene, then eases from the orbit to the front view about the last pivot', () => {
    const orbit = { yaw: 0.5, pitch: -0.8, roll: 0 };
    expect(
      foldPaneSwitch(placedAt('s1'), input({ cursor: 's4', flatShown: false, orbit }))
    ).toEqual({ next: null, change: { kind: 'none' } });
    const left = foldPaneSwitch(placedAt('s1'), input({ cursor: 's4', orbit }));
    expect(left.change).toEqual({
      kind: 'leave',
      from: orbit,
      warp: { display: RAISED.display, kernelPerUnit: 400, radius: 250 },
      pivotFrom: null,
    });
  });

  it('follows a re-base: the paper that stayed is shown as it was, then eased to the front view', () => {
    const orbit = { yaw: 0.2, pitch: -0.5, roll: 0 };
    const left = foldPaneSwitch(
      placedAt('s1'),
      input({ cursor: 's2', orbit, motion: () => rebased })
    );
    expect(left.change.kind).toBe('leave');
    if (left.change.kind !== 'leave') return;
    expect(left.change.from).toEqual(foldFollowingOrbit(orbit, home, home, rebased));
    // The pivot carried into the re-based frame, and eased from where it was drawn.
    const carried = applyMat3(rebased.r, RAISED.model).map((v, i) => v + rebased.t[i]!);
    left.change.warp.display.forEach((v, i) => expect(v).toBeCloseTo(carried[i]!, 12));
    expect(left.change.pivotFrom).toEqual(RAISED.display);
    expect(left.next?.pivot?.model[2]).toBeCloseTo(carried[2]!, 12);
  });

  it('hands over at once from the front view when no frame moved, and eases from anywhere else, the cube’s Top included', () => {
    expect(foldPaneSwitch(placedAt('s1'), input({ cursor: 's4' })).change).toEqual({
      kind: 'flat',
    });
    // Yaw, pitch and roll 0 looks down from above the paper's top edge now: a turn away from the flat picture.
    expect(
      foldPaneSwitch(placedAt('s1'), input({ cursor: 's4', orbit: { yaw: 0, pitch: 0, roll: 0 } }))
        .change
    ).toMatchObject({ kind: 'leave' });
  });

  it('goes flat at once to a step with no picture (broken, locked), waiting for no scene, and crossfades from nothing after it', () => {
    const orbit = { yaw: 0.5, pitch: -0.8, roll: 0 };
    const broken = foldPaneSwitch(
      placedAt('s1'),
      input({ cursor: 's6', flatShown: false, pictureless: true, orbit })
    );
    expect(broken.change).toEqual({ kind: 'flat' });
    expect(broken.next).toMatchObject({ placed: false, blank: true, shownKey: 's6|' });
    const after = foldPaneSwitch(
      broken.next,
      input({ cursor: 's7', on: true, flatShown: false, placedShown: true, pivot: RAISED })
    );
    expect(after.change).toMatchObject({ kind: 'enter', crossfade: false });
  });
});

describe('another sequence', () => {
  const orbitA = { yaw: 1.2, pitch: -0.4, roll: 0 };

  it('enters its first 3D state from the front view to its default view, though the last sequence was 3D at its own orbit', () => {
    const opened = foldPaneSwitch(
      placedAt('s1'),
      input({
        sequence: 'seq-b',
        cursor: 's1',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        orbit: orbitA,
        motion: () => rebased,
      })
    );
    expect(opened.change).toEqual({
      kind: 'enter',
      from: FOLD_FRONT_VIEW,
      to: DEFAULT,
      crossfade: false,
      pivotFrom: null,
    });
    expect(opened.next).toMatchObject({ sequence: 'seq-b', placed: true });
  });

  it('waits for its 3D scene, enters to its own kept orbit, and goes flat at once to a flat state', () => {
    expect(
      foldPaneSwitch(
        placedAt('s1'),
        input({ sequence: 'seq-b', cursor: 's1', on: true, flatShown: false })
      )
    ).toEqual({
      next: null,
      change: { kind: 'none' },
    });
    const kept = { yaw: -0.3, pitch: -0.9, roll: 0 };
    const back = foldPaneSwitch(
      flatAt('s4'),
      input({
        sequence: 'seq-b',
        cursor: 's1',
        on: true,
        flatShown: false,
        placedShown: true,
        pivot: RAISED,
        stored: kept,
      })
    );
    expect(back.change).toEqual({
      kind: 'enter',
      from: FOLD_FRONT_VIEW,
      to: kept,
      crossfade: true,
      pivotFrom: null,
    });
    const flat = foldPaneSwitch(
      placedAt('s1'),
      input({ sequence: 'seq-b', cursor: 's1', orbit: orbitA })
    );
    expect(flat.change).toEqual({ kind: 'flat' });
    expect(flat.next).toMatchObject({ sequence: 'seq-b', placed: false });
  });
});

describe('between flat states', () => {
  it('does nothing', () => {
    const next = foldPaneSwitch(flatAt('s4'), input({ cursor: 's5' }));
    expect(next.change).toEqual({ kind: 'none' });
    expect(next.next).toMatchObject({ placed: false, shownKey: 's5|' });
  });
});

describe('back to 2D while a model turns over', () => {
  it('eases from the picture on screen, not the orbit the turn was on its way to', () => {
    const orbit = { yaw: 0.8, pitch: -0.7, roll: 0 };
    const shownOrbit = { yaw: 0.2, pitch: -1.1, roll: 0.3 };
    const left = foldPaneSwitch(placedAt('s1'), input({ cursor: 's4', orbit, shownOrbit }));
    expect(left.change).toMatchObject({ kind: 'leave', from: shownOrbit });
  });
});
