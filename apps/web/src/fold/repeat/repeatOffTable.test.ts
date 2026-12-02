import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type { FoldModelLine } from '../document/foldSequenceDocument';
import type { FoldPlaneFrame } from '../engine/foldEngineSpatialWire';
import { correspondingFrame, reflection, RepeatFailure, verifiedSymmetry } from './repeatGeometry';
import { embedPose, IDENTITY_POSE, poseOnTable, type RepeatPose } from './repeatPose';
import type { RepeatFace, RepeatOrder, RepeatState } from './repeatState';
import { verifyMaterial } from './repeatVerification';

/*
 * Repeat's checks over states built by hand, half the sheet standing off the
 * table. Each reading that holds only on flat paper refuses such a state as
 * `repeat_placed` (`repeatGeometry.ts`), where read as flat paper it would
 * answer, and wrongly. Each is set beside the same question on flat paper,
 * answered, so the refusal is the paper's and not the hand-built state's.
 */

const strip = (from: number, to: number): Point[] => [
  { x: from, y: 0 },
  { x: to, y: 0 },
  { x: to, y: 1 },
  { x: from, y: 1 },
];
const SHEET = strip(0, 1);
const LEFT = strip(0, 0.5);
const RIGHT = strip(0.5, 1);

/** The center line x = ½: the axis of every case here. */
const CENTER: FoldModelLine = { n: [1, 0], d: 0.5 };
const MIRROR = reflection(CENTER);

const TABLE: FoldPlaneFrame = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] };

type Hand = Omit<RepeatFace, 'id' | 'plane'> & { plane?: FoldPlaneFrame };

/** Paper lying on the table at `pose`. */
function flat(ring: Point[], pose: RepeatPose = IDENTITY_POSE): Hand {
  return { ring, pose, inPlane: poseOnTable(pose)! };
}

/** The right half folded over onto the left, flat: a valley on the center line. */
const FOLDED_OVER = flat(RIGHT, embedPose([-1, 0, 1, 0, 1, 0]));

/**
 * The right half turned up about the center line, at the angle to the table
 * whose cosine and sine are given: its point (x, y) at
 * (½ + (x − ½) cos, y, (x − ½) sin), in a plane of its own.
 */
function raised(cos: number, sin: number): Hand {
  return {
    ring: RIGHT,
    pose: [cos, 0, -sin, 0.5 - 0.5 * cos, 0, 1, 0, 0, sin, 0, cos, -0.5 * sin],
    plane: { origin: [0.5, 0, 0], u: [cos, 0, sin], v: [0, 1, 0], up: [-sin, 0, cos] },
    inPlane: [1, 0, -0.5, 0, 1, 0],
  };
}

const seen = (pairs: [string, number][] = []): RepeatOrder => ({ by: 'seen', pairs: new Map(pairs) });

/** A state of `faces`, in order, its first lying on the table; no layers overlap unless `order` says. */
function state(faces: readonly Hand[], order: RepeatOrder = seen()): RepeatState {
  const planes = [TABLE];
  return {
    faces: faces.map(({ plane, ...face }, i) => {
      if (plane) planes.push(plane);
      return { ...face, id: i + 1, plane: plane ? planes.length - 1 : 0 };
    }),
    planes,
    order: () => order,
    creases: [],
    root: 0,
    view: { flipped: false, rotation: 0 },
    viewTransform: [1, 0, 0, 0, 1, 0],
  };
}

/** The code a check refuses with, or null when it answers. */
function refusal(check: () => unknown): string | null {
  try {
    check();
    return null;
  } catch (error) {
    if (error instanceof RepeatFailure) return error.code;
    throw error;
  }
}

/** A book folded on the axis, the folded half on top: face 0 lies below face 1. */
const BOOK = state([flat(LEFT), FOLDED_OVER], seen([['0:1', -1]]));

describe('Repeat’s checks on paper off the table', () => {
  it('read flat paper’s mirror: a book folded on the axis repeats behind, its frame the plane’s', () => {
    expect(verifiedSymmetry(BOOK, CENTER)).toEqual({ sheet: CENTER, side: 'behind' });
    // `+ 0` reads −0 as 0: the zeros' signs are not what this asks.
    expect(correspondingFrame(BOOK, BOOK, MIRROR, [0.25, 0.5]).map((v) => v + 0)).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('refuse a mirror across a slanted plane, whatever its tilt alone would say', () => {
    // A half raised 90°: the mirror is across x + z = ½, its tilt 0, so read
    // as flat it would repeat on the same side.
    const upright = state([flat(LEFT), raised(0, 1)]);
    expect(refusal(() => verifiedSymmetry(upright, CENTER))).toBe('repeat_placed');
    expect(refusal(() => correspondingFrame(upright, upright, MIRROR, [0.25, 0.5]))).toBe('repeat_placed');
    // A half raised 120°: its tilt −½ would read as behind.
    const open = state([flat(LEFT), raised(-0.5, Math.sqrt(3) / 2)]);
    expect(refusal(() => verifiedSymmetry(open, CENTER))).toBe('repeat_placed');
  });

  it('refuse a layer order kept as sides, which they do not compare yet', () => {
    const sides = state([flat(LEFT), FOLDED_OVER], { by: 'sides', pairs: new Map([['0:1', false]]) });
    expect(refusal(() => verifiedSymmetry(sides, CENTER))).toBe('repeat_placed');
  });

  it('measure no step against held paper while a face stands off the table', () => {
    // The source folds the right half; its "mirror" folds the right half
    // again. On flat paper that lands where the mirror's paper should not,
    // and the held gauge, consulted, finds no paper to hold.
    const sheet = state([flat(SHEET)]);
    expect(refusal(() => verifyMaterial(sheet, BOOK, sheet, BOOK, MIRROR))).toBe('repeat_material');
    // Raised to 90° instead, the same landing reaches the gauge, which reads
    // whether paper turned over by the table's tilt: refused, not measured.
    const wall = state([flat(LEFT), raised(0, 1)]);
    expect(refusal(() => verifyMaterial(sheet, wall, sheet, wall, MIRROR))).toBe('repeat_placed');
  });
});
