/**
 * The folded pane's switch between 2D and 3D, as a decision
 * (`implementation-plans/fold-3d-folds.md`, "The pane turns 3D", D5, D9,
 * D16): from what the pane showed last and what it shows now, what the
 * camera does. The hook that mounts it (`useFoldPlacedPane`) runs the tweens;
 * this says which, from where, to where.
 *
 * - **Into 3D** (`enter`), once the state's own 3D scene is in: from the
 *   front view — or the front view the flat step before showed, re-based —
 *   to the sequence's kept orbit, or the state's default view the first time
 *   the sequence is 3D. The last flat picture crossfades out, unless nothing
 *   flat was shown before (a file opened on a 3D step).
 * - **Across 3D states** (`stay`), once the next one's scene is in: the
 *   orbit kept relative to the home camera, a re-base followed. Where the
 *   home camera turned (Turn over, Rotate) and nothing re-based, the camera
 *   starts from the picture on screen (`turnFrom`) and turns to that orbit,
 *   so the model turns in the hands rather than flipping at once. A 3D turn
 *   (`rotate-3d`) is the exception that proves it: its preview already showed
 *   the picture its step lands, so the turn left over is none and the camera
 *   lands at once (`isFoldOrbitStill`). Where a
 *   re-base tilted the paper's up off the screen's under the picture kept,
 *   it starts from that picture and turns to the turntable's view with the
 *   same eye, up up.
 * - **Back to 2D** (`leave`), once the flat state's own scene is in: from the
 *   orbit the re-base leaves (`foldFollowingOrbit`) to the front view, the
 *   flat picture turned about the last 3D pivot carried into the new frame,
 *   so the paper that stayed holds its place at the switch. At the front
 *   view with no re-base there is nothing to ease (`flat`), nor to a step
 *   with no picture (broken, locked), which shows none.
 * - **Another sequence** (a file opened over the last): its first 3D state is
 *   entered from the front view, as any sequence's first is; nothing of the
 *   last sequence's camera or frame carries over.
 *
 * Pure: no React, no DOM.
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import {
  applyMat3,
  FOLD_FRONT_VIEW,
  foldTurntableAngles,
  isFoldTurntableView,
  type FoldOrbitAngles,
  type FoldPlacedPivot,
  type Vec3,
} from './foldPlacedCamera';
import {
  foldFollowingOrbit,
  foldPictureKeptOrbit,
  invertFrameMotion,
  isFoldOrbitStill,
  isFrameMotionIdentity,
  type FoldFrameMotion,
} from './foldPlacedViews';
import type { FoldShownAt } from './foldShownFrames';

/** A 3D mesh's pivot: in its state's model frame and display frame, with its scales. */
export interface FoldSwitchPivot {
  model: Vec3;
  display: Vec3;
  kernelPerUnit: number;
  radius: number;
}

/** What the switch remembers of the state it last settled on. */
export interface FoldPaneLast {
  placed: boolean;
  /** The sequence it belongs to: nothing of one sequence's camera carries into another's. */
  sequence: string;
  /** It had no picture (a broken or locked step): nothing flat to crossfade from. */
  blank: boolean;
  shown: FoldShownAt;
  shownKey: string;
  homeKey: string;
  home: Mat3;
  /** The last 3D mesh's pivot, carried into this state's frame when the state is flat. */
  pivot: FoldSwitchPivot | null;
}

export interface FoldSwitchInput {
  /** The sequence shown (`FoldPaneLast.sequence`). */
  sequence: string;
  /** The pane is 3D now. */
  on: boolean;
  /** The state shown is flat and its own scene is in. */
  flatShown: boolean;
  /** The state shown is 3D and its own scene is in. */
  placedShown: boolean;
  /** The step shown can have no picture (broken, locked): there is no scene to wait for. */
  pictureless: boolean;
  shown: FoldShownAt;
  shownKey: string;
  home: Mat3;
  homeKey: string;
  /** The shown 3D state's pivot, when its mesh is built from its own scene. */
  pivot: FoldSwitchPivot | null;
  /** The orbit the camera keeps: the user's, which a turn of the camera on its own is on its way to. */
  orbit: FoldOrbitAngles;
  /** The orbit on screen now, when a turn on its way has not reached {@link orbit}; `orbit` when absent. */
  shownOrbit?: FoldOrbitAngles;
  /** The sequence's kept orbit; null before it has been 3D. */
  stored: FoldOrbitAngles | null;
  /** The shown state's default view (`foldDefaultView`). */
  defaultView: FoldOrbitAngles;
  /** How the frame of a state shown before maps to the shown state's (`foldShownFrameMotion`). */
  motion: (from: FoldShownAt) => FoldFrameMotion;
}

export type FoldSwitch =
  /** Nothing to do yet: the same state, or the next one's scene is still on its way. */
  | { kind: 'none' }
  /**
   * Into 3D: turn from `from` to `to`; `pivotFrom`, across a re-base, is where
   * the flat state before drew the paper the camera turns about (display
   * frame of that state), eased to the pivot's own place.
   */
  | {
      kind: 'enter';
      from: FoldOrbitAngles;
      to: FoldOrbitAngles;
      crossfade: boolean;
      pivotFrom: Vec3 | null;
    }
  /**
   * Still 3D: show `orbit` from now on; `warp`, a flat state shown while 3D,
   * turned about it. `turnFrom`, when the home camera turned (Turn over,
   * Rotate), or a re-base left the picture kept off the turntable (a flat
   * state's turned picture included): the orbit under the new home camera
   * that shows the picture on screen, which the camera turns from to `orbit`.
   */
  | {
      kind: 'stay';
      orbit: FoldOrbitAngles;
      rebased: boolean;
      warp: FoldPlacedPivot | null;
      turnFrom: FoldOrbitAngles | null;
    }
  /** Back to 2D: ease from `from` to the front view, the flat picture turned about `warp`. */
  | { kind: 'leave'; from: FoldOrbitAngles; warp: FoldPlacedPivot; pivotFrom: Vec3 | null }
  /** Back to 2D with nothing to ease: the front view at once. */
  | { kind: 'flat' };

function carry(motion: FoldFrameMotion, point: Vec3): Vec3 {
  const turned = applyMat3(motion.r, point);
  return [turned[0] + motion.t[0], turned[1] + motion.t[1], turned[2] + motion.t[2]];
}

/** A pivot carried into another state's frame and seen through its home camera. */
function carried(pivot: FoldSwitchPivot, motion: FoldFrameMotion, home: Mat3): FoldSwitchPivot {
  const model = carry(motion, pivot.model);
  return { ...pivot, model, display: applyMat3(home, model) };
}

const asWarp = (pivot: FoldSwitchPivot): FoldPlacedPivot => ({
  display: pivot.display,
  kernelPerUnit: pivot.kernelPerUnit,
  radius: pivot.radius,
});

const isFront = (angles: FoldOrbitAngles) =>
  Math.abs(angles.yaw - FOLD_FRONT_VIEW.yaw) +
    Math.abs(angles.pitch - FOLD_FRONT_VIEW.pitch) +
    Math.abs(angles.roll - FOLD_FRONT_VIEW.roll) <
  1e-9;

/**
 * What the camera does now, and what to remember: `next` null keeps what is
 * remembered (the switch is waiting for a scene).
 */
export function foldPaneSwitch(
  last: FoldPaneLast | null,
  input: FoldSwitchInput
): { next: FoldPaneLast | null; change: FoldSwitch } {
  const record = (pivot: FoldSwitchPivot | null): FoldPaneLast => ({
    placed: input.on,
    sequence: input.sequence,
    blank: input.pictureless,
    shown: input.shown,
    shownKey: input.shownKey,
    homeKey: input.homeKey,
    home: input.home,
    pivot,
  });

  if (last && last.sequence !== input.sequence) {
    // Another sequence (a file opened over this one): its first 3D state is entered as the
    // first of a sequence is, from the front view; nothing of the last one's frame carries over.
    if (input.on) {
      if (!input.placedShown || !input.pivot) return { next: null, change: { kind: 'none' } };
      return {
        next: record(input.pivot),
        change: {
          kind: 'enter',
          from: FOLD_FRONT_VIEW,
          to: input.stored ?? input.defaultView,
          crossfade: !last.placed && !last.blank,
          pivotFrom: null,
        },
      };
    }
    return { next: record(null), change: last.placed ? { kind: 'flat' } : { kind: 'none' } };
  }

  const same =
    last !== null &&
    last.shownKey === input.shownKey &&
    last.placed === input.on &&
    last.homeKey === input.homeKey;

  if (input.on && (!last || !last.placed)) {
    // Into 3D once the state's own mesh is in.
    if (!input.placedShown || !input.pivot) return { next: null, change: { kind: 'none' } };
    const motion = last ? input.motion(last.shown) : null;
    const start =
      last && motion
        ? foldFollowingOrbit(FOLD_FRONT_VIEW, last.home, input.home, motion)
        : FOLD_FRONT_VIEW;
    // Across a re-base, the pivot starts where the flat step before showed that paper.
    const pivotFrom =
      last && motion && !isFrameMotionIdentity(motion)
        ? applyMat3(last.home, carry(invertFrameMotion(motion), input.pivot.model))
        : null;
    return {
      next: record(input.pivot),
      change: {
        kind: 'enter',
        from: start,
        to: input.stored ?? input.defaultView,
        crossfade: last !== null && !last.blank,
        pivotFrom,
      },
    };
  }
  if (!last) return { next: record(null), change: { kind: 'none' } };
  if (same) {
    // A mesh that came in after its state did is the one the camera turns about from now on.
    if (input.on && input.placedShown && input.pivot && last.pivot !== input.pivot) {
      return { next: { ...last, pivot: input.pivot }, change: { kind: 'none' } };
    }
    return { next: null, change: { kind: 'none' } };
  }

  if (!input.on) {
    // Flat to flat: the flat painter's alone.
    if (!last.placed) return { next: record(null), change: { kind: 'none' } };
    // A step with no picture: no scene is coming, and nothing to turn; the pane shows none.
    if (input.pictureless) return { next: record(null), change: { kind: 'flat' } };
    // Back to 2D once the flat state's own scene is in.
    if (!input.flatShown) return { next: null, change: { kind: 'none' } };
    const motion = input.motion(last.shown);
    const moved = !isFrameMotionIdentity(motion);
    // From the picture on screen, a turn on its way included.
    const from = foldFollowingOrbit(input.shownOrbit ?? input.orbit, last.home, input.home, motion);
    const pivot = last.pivot ? carried(last.pivot, motion, input.home) : null;
    if (!pivot || (isFront(from) && !moved))
      return { next: record(pivot), change: { kind: 'flat' } };
    return {
      next: record(pivot),
      change: {
        kind: 'leave',
        from,
        warp: asWarp(pivot),
        pivotFrom: moved ? last.pivot!.display : null,
      },
    };
  }

  // Still 3D, once the shown state's own scene is in.
  if (!input.flatShown && !(input.placedShown && input.pivot))
    return { next: null, change: { kind: 'none' } };
  const motion = input.motion(last.shown);
  const rebased = !isFrameMotionIdentity(motion);
  // Across a re-base the orbit that keeps the picture can roll the new frame's up off the screen's; the
  // camera keeps the turntable's, the same eye with up up (FOLD_TURNTABLE), and turns on to it from the picture.
  const following = foldFollowingOrbit(input.orbit, last.home, input.home, motion);
  const orbit = rebased ? foldTurntableAngles(following) : following;
  const kept = rebased && !isFoldTurntableView(following) ? following : null;
  if (input.flatShown) {
    // A flat state a preview keeps 3D, its picture turned about the last 3D pivot: across a re-base it
    // turns on from the picture kept, as a 3D state does, rather than standing upright at once.
    const pivot = last.pivot ? carried(last.pivot, motion, input.home) : null;
    return {
      next: record(pivot),
      change: {
        kind: 'stay',
        orbit,
        rebased,
        warp: pivot ? asWarp(pivot) : null,
        turnFrom: pivot ? kept : null,
      },
    };
  }
  // The home camera turned with nothing re-based (Turn over, Rotate): turn from the picture on screen.
  // A 3D turn's preview showed the picture its step lands, so the turn left over is none and is not made.
  // Across a re-base the picture kept turns on to the turntable's view, however little it rolls.
  const turned =
    !rebased && last.homeKey !== input.homeKey
      ? foldPictureKeptOrbit(input.shownOrbit ?? input.orbit, last.home, input.home)
      : null;
  const turnFrom = turned ? (isFoldOrbitStill(turned, orbit) ? null : turned) : kept;
  return {
    next: record(input.pivot),
    change: { kind: 'stay', orbit, rebased, warp: null, turnFrom },
  };
}
