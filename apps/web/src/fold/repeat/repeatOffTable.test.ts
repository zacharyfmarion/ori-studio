import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type { FoldModelLine } from '../document/foldSequenceDocument';
import type { FoldPlaneFrame } from '../engine/foldEngineSpatialWire';
import {
  correspondingFrame,
  frameBetween,
  mirrorSide,
  orderKept,
  reflection,
  RepeatFailure,
  verifiedSymmetry,
} from './repeatGeometry';
import { embedPose, IDENTITY_POSE, paperTilt, poseOnTable, type RepeatPose } from './repeatPose';
import type { RepeatFace, RepeatOrder, RepeatState } from './repeatState';
import { verifyMaterial } from './repeatVerification';

/*
 * Repeat's checks over states built by hand, half the sheet standing off the
 * table (`implementation-plans/fold-3d-repeat.md`, §2): each set beside the
 * same question on flat paper, so what differs is the paper's.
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

const seen = (pairs: [string, number][] = []): RepeatOrder => ({
  by: 'seen',
  pairs: new Map(pairs),
});
const sides = (pairs: [string, boolean][] = []): RepeatOrder => ({
  by: 'sides',
  pairs: new Map(pairs),
});

/**
 * A state of `faces`, in order, its first lying on the table; no layers
 * overlap unless `order` says. Read as its order's reader would read it: a
 * flat scene's, as seen; the engine's poses, as sides.
 */
function state(faces: readonly Hand[], order: RepeatOrder = sides()): RepeatState {
  const planes = [TABLE];
  return {
    reader: order.by === 'seen' ? 'scene' : 'poses',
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
    expect(correspondingFrame(BOOK, BOOK, MIRROR, [0.25, 0.5]).map((v) => v + 0)).toEqual([
      1, 0, 0, 0, 1, 0,
    ]);
  });

  it('read a mirror across a slanted plane as tilted, whatever its tilt alone would say, and repeat it as the same side', () => {
    // A half raised 90°: the mirror is across x + z = ½, its tilt 0, so read
    // by its tilt alone it would be the same side or behind by its rounding.
    const upright = state([flat(LEFT), raised(0, 1)]);
    expect(mirrorSide(frameBetween(upright, upright, MIRROR, [0.25, 0.5]))).toBe('tilted');
    expect(verifiedSymmetry(upright, CENTER)).toEqual({ sheet: CENTER, side: 'same' });
    // It keeps no line of sight: an op read through the view has no mirror there (R13).
    expect(refusal(() => correspondingFrame(upright, upright, MIRROR, [0.25, 0.5]))).toBe(
      'repeat_view_axis'
    );
    // A half raised 120°: its tilt −½ would read as behind.
    const open = state([flat(LEFT), raised(-0.5, Math.sqrt(3) / 2)]);
    expect(mirrorSide(frameBetween(open, open, MIRROR, [0.25, 0.5]))).toBe('tilted');
    expect(verifiedSymmetry(open, CENTER)).toEqual({ sheet: CENTER, side: 'same' });
    // Two halves on a hinge along the axis are each other's mirror at any
    // angle, across the plane between them. A quarter raised on one side
    // only is no mirror.
    const quarter = state([
      flat(LEFT),
      flat(strip(0.5, 0.75)),
      {
        ring: strip(0.75, 1),
        pose: [0, 0, -1, 0.75, 0, 1, 0, 0, 1, 0, 0, -0.75],
        plane: { origin: [0.75, 0, 0], u: [0, 0, 1], v: [0, 1, 0], up: [-1, 0, 0] },
        inPlane: [1, 0, -0.75, 0, 1, 0],
      },
    ]);
    expect(verifiedSymmetry(quarter, CENTER)).toBeNull();
  });

  it('compare a layer order kept as sides with no sign, the book’s either way', () => {
    // Face 0 on face 1's front side or not: the mirror of the pair is the pair, read from its other face.
    for (const held of [true, false]) {
      const book = state([flat(LEFT), FOLDED_OVER], sides([['0:1', held]]));
      expect(verifiedSymmetry(book, CENTER)).toEqual({ sheet: CENTER, side: 'behind' });
    }
    // Two readers' orders are never compared.
    const read = state([flat(LEFT), FOLDED_OVER], sides([['0:1', true]]));
    expect(() => orderKept(BOOK, read, [[1], [0]], 1)).toThrow(
      /scene with one read from its poses/
    );
  });

  it('read the tilt of the paper a motion turns, ±1 on the table, between for paper it stands up', () => {
    const up: [number, number, number] = [0, 0, 1];
    expect(paperTilt(FOLDED_OVER.pose, up)).toBe(-1);
    expect(paperTilt(IDENTITY_POSE, up)).toBe(1);
    expect(paperTilt(raised(0, 1).pose, up)).toBe(0);
    expect(paperTilt(raised(-0.5, Math.sqrt(3) / 2).pose, up)).toBeCloseTo(-0.5, 15);
  });

  it('measure a step standing off the table against held paper as it measures flat paper', () => {
    // The source folds the right half; its "mirror" folds the right half
    // again. On flat paper that lands where the mirror's paper should not,
    // and the held gauge, consulted, finds no paper to hold.
    const sheet = state([flat(SHEET)], seen());
    expect(refusal(() => verifyMaterial(sheet, BOOK, sheet, BOOK, MIRROR))).toBe('repeat_material');
    // Raised to 90° instead, the same landing reaches the gauge, which holds
    // no paper on one side of the axis still: refused the same way.
    const table = state([flat(SHEET)]);
    const wall = state([flat(LEFT), raised(0, 1)]);
    expect(refusal(() => verifyMaterial(table, wall, table, wall, MIRROR))).toBe('repeat_material');
    // The left half raised to 90° is the right one's mirror: it passes, unmoved.
    const other = state([
      {
        ring: LEFT,
        pose: [0, 0, 1, 0.5, 0, 1, 0, 0, -1, 0, 0, 0.5],
        plane: { origin: [0.5, 0, 0], u: [0, 0, -1], v: [0, 1, 0], up: [1, 0, 0] },
        inPlane: [1, 0, -0.5, 0, 1, 0],
      },
      flat(RIGHT),
    ]);
    expect(verifyMaterial(table, wall, table, other, MIRROR)).toBe('unmoved');
  });
});
