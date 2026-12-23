import { multiplyMat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { TURN_NONE } from '../../../paper3d/turn/turnGimbal';
import {
  TURN_RING_GRAB_PX,
  TURN_RING_GRAB_TOUCH_PX,
  TURN_RING_SAMPLES,
  turnRingAt,
  turnRingDragMove,
  turnRingDragStart,
  turnRingsDrawn,
} from '../../../paper3d/turn/turnRings';
import { CAMERA, RADIUS, drawnAt } from '../../../paper3d/turn/turnRings.testSupport';
import {
  FOLD_FRONT_VIEW,
  IDENTITY,
  applyMat3,
  foldOrbitRotation,
  rotationAbout,
  type Vec3,
} from '../../canvas/placed/foldPlacedCamera';

/**
 * The rings (`paper3d/turn/turnRings.ts`) at Fold's front view
 * (`implementation-plans/fold-3d-hold-still.md`, section 5, section 15): the
 * room seen level there, a ring a circle and the others edge-on, the reach
 * there for a mouse and a finger, and a ring dragged edge-on or end-on. These
 * need Fold's named views, which the core's tests may not import
 * (`implementation-plans/pose-floor-rotation.md`, L17), so they stay beside
 * Fold's code; the rings are tested beside them (`turnRings.test.ts`).
 */

/**
 * The room seen from the front view (section 15): level, the table's up up the
 * screen. It undoes M, so the rings, stage 1–4's turned by M, are drawn there
 * as stage 1–4 drew them straight on.
 */
const FRONT = foldOrbitRotation(FOLD_FRONT_VIEW);

const DEGREE = Math.PI / 180;

describe('the rings on screen', () => {
  it('sees the room level at the front view: x across, the table’s up up the screen, its front toward the eye', () => {
    const near = (seen: Vec3, want: Vec3) =>
      seen.forEach((value, k) => expect(value).toBeCloseTo(want[k]!, 12));
    near(applyMat3(FRONT, [1, 0, 0]), [1, 0, 0]);
    near(applyMat3(FRONT, [0, 0, 1]), [0, 1, 0]);
    near(applyMat3(FRONT, [0, -1, 0]), [0, 0, 1]);
    // It undoes M = Rx(90°): the rings are drawn there as stage 1–4 drew them straight on.
    const undone = multiplyMat3(FRONT, rotationAbout([1, 0, 0], Math.PI / 2));
    for (let k = 0; k < 9; k += 1) expect(undone[k]).toBeCloseTo(IDENTITY[k]!, 12);
  });

  it('shows, at the front view and no turn, left/right as a circle and the others edge-on', () => {
    const drawn = turnRingsDrawn(CAMERA, FRONT, RADIUS, TURN_NONE);
    for (const sample of drawn.rings.leftRight.samples) {
      expect(Math.hypot(sample.x - 400, sample.y - 300)).toBeCloseTo(112, 9);
      expect(sample.front).toBe(true);
    }
    // Spin about the table's normal, up the screen: a horizontal line through the centre, its near half toward the eye.
    for (const sample of drawn.rings.spin.samples) expect(sample.y).toBeCloseTo(300, 9);
    // Front/back about the horizontal: a vertical line.
    for (const sample of drawn.rings.frontBack.samples) expect(sample.x).toBeCloseTo(400, 9);
    const fronts = drawn.rings.spin.samples.filter((sample) => sample.front).length;
    expect(fronts).toBeGreaterThan(70);
    expect(fronts).toBeLessThan(76);
  });

  it('nests the rings in the fields’ turn: spun a quarter, left/right is seen edge-on', () => {
    const drawn = turnRingsDrawn(CAMERA, FRONT, RADIUS, {
      frontBack: 0,
      leftRight: 0,
      spin: 90,
    });
    for (const sample of drawn.rings.leftRight.samples) expect(sample.x).toBeCloseTo(400, 9);
  });
});

describe('which ring a press grabs (L4, L5)', () => {
  it('grabs within 6 px for a mouse and 22 px for a finger, and nothing past them', () => {
    const drawn = turnRingsDrawn(CAMERA, FRONT, RADIUS, TURN_NONE);
    // Out along the radius at 45°, a sample of left/right's, the other rings 79 px away.
    const out = (distance: number): [number, number] => [
      400 + (112 + distance) * Math.SQRT1_2,
      300 - (112 + distance) * Math.SQRT1_2,
    ];
    const never = () => {
      throw new Error('a near half needs no coverage');
    };
    expect(turnRingAt(drawn, out(5.9), TURN_RING_GRAB_PX, 1, never)?.ring).toBe('leftRight');
    expect(turnRingAt(drawn, out(6.1), TURN_RING_GRAB_PX, 1, never)).toBeNull();
    expect(turnRingAt(drawn, out(21.9), TURN_RING_GRAB_TOUCH_PX, 1, never)?.ring).toBe('leftRight');
    expect(turnRingAt(drawn, out(22.1), TURN_RING_GRAB_TOUCH_PX, 1, never)).toBeNull();
  });
});

describe('a drag (L5)', () => {
  it('drags a ring seen nearly edge-on along its screen tangent, in proportion', () => {
    // From the front view, spin's plane is seen edge-on: its near half toward the eye, 45° round to the right.
    const drawn = turnRingsDrawn(CAMERA, FRONT, RADIUS, TURN_NONE);
    const sample = (TURN_RING_SAMPLES * 7) / 8;
    const from = drawnAt(drawn, 'spin', (7 / 4) * Math.PI);
    const drag = turnRingDragStart(drawn, { ring: 'spin', sample }, from, 0);
    expect(drag.plane).toBeNull();
    expect(drag.tangent).not.toBeNull();
    // To the right turns it counterclockwise from above: its angle grows.
    const right = turnRingDragMove(drag, [from[0] + 10, from[1]]).swept;
    expect(right).toBeGreaterThan(0);
    expect(turnRingDragMove(drag, [from[0] + 20, from[1]]).swept).toBeCloseTo(2 * right, 9);
    expect(Math.abs(turnRingDragMove(drag, [from[0], from[1] + 25]).swept)).toBeLessThan(1e-6);
    // The tangent is the ring's own there: 10 px along it is the angle 10 px of the ring turns through.
    const along = drawnAt(drawn, 'spin', (7 / 4) * Math.PI + 1e-4);
    const perRadian = Math.hypot(along[0] - from[0], along[1] - from[1]) / 1e-4;
    expect(right / (10 / perRadian / DEGREE)).toBeCloseTo(1, 2);
  });

  it('turns a ring seen end-on round its grab by a ring’s radius per radian, up the screen', () => {
    // Without perspective, front/back's top is seen end-on: moving along the ring moves nothing on screen.
    const flat = { ...CAMERA, camDist: 1e9 };
    const drawn = turnRingsDrawn(flat, FRONT, RADIUS, TURN_NONE);
    const sample = TURN_RING_SAMPLES / 4;
    const from = drawnAt(drawn, 'frontBack', Math.PI / 2);
    const drag = turnRingDragStart(drawn, { ring: 'frontBack', sample }, from, 0);
    expect(drag.plane).toBeNull();
    expect(turnRingDragMove(drag, [from[0], from[1] - 112]).swept).toBeCloseTo(1 / DEGREE, 9);
  });
});
