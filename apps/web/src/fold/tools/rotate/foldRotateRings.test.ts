import {
  multiplyMat3,
  projectViewPoint,
  type CameraUniforms,
  type Mat3,
} from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import {
  FOLD_FRONT_VIEW,
  IDENTITY,
  applyMat3,
  foldOrbitRotation,
  rotationAbout,
  type Vec3,
} from '../../canvas/placed/foldPlacedCamera';
import {
  FOLD_RING_FAR_PX,
  FOLD_RING_GRAB_PX,
  FOLD_RING_GRAB_TOUCH_PX,
  FOLD_RING_SAMPLES,
  foldRingAt,
  foldRingDragMove,
  foldRingDragStart,
  foldRingsDrawn,
  type FoldRingDrawn,
  type FoldRingSample,
  type FoldRingsDrawn,
} from './foldRotateRings';
import { FOLD_RINGS, FOLD_TURN_NONE, foldRingFrame, type FoldRing } from './foldTurnGimbal';

/** A frame 800 × 600 device px, 100 px a world unit, the eye 4 units out. */
const CAMERA: CameraUniforms = {
  center: [0, 0, 0],
  rotation: [1, 0, 0, 0, 1, 0, 0, 0, -1],
  scale: 100,
  width: 800,
  height: 600,
  depthRange: 10,
  camDist: 4,
};

/** A ring's radius in world units: 112 px on screen where it crosses the centre's depth. */
const RADIUS = 1.12;

/**
 * The room seen from the front view (section 15): level, the table's up up the
 * screen. It undoes M, so the rings, stage 1–4's turned by M, are drawn there
 * as stage 1–4 drew them straight on.
 */
const FRONT = foldOrbitRotation(FOLD_FRONT_VIEW);

const DEGREE = Math.PI / 180;

/** Where a ring's point at angle `t` (radians) is drawn, as the rings place it. */
function drawnAt(
  drawn: Pick<FoldRingsDrawn, 'camera' | 'room' | 'radius' | 'turn'>,
  ring: FoldRing,
  t: number
): [number, number] {
  const frame = foldRingFrame(drawn.turn, ring);
  const display: Vec3 = [
    Math.cos(t) * frame.u[0] + Math.sin(t) * frame.w[0],
    Math.cos(t) * frame.u[1] + Math.sin(t) * frame.w[1],
    Math.cos(t) * frame.u[2] + Math.sin(t) * frame.w[2],
  ];
  const view = applyMat3(drawn.room, display);
  return projectViewPoint(
    [view[0] * drawn.radius, view[1] * drawn.radius, view[2] * drawn.radius],
    drawn.camera
  );
}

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

  it('draws each ring as a closed polyline of 145 samples', () => {
    const drawn = foldRingsDrawn(CAMERA, IDENTITY, RADIUS, {
      frontBack: 20,
      leftRight: -10,
      spin: 70,
    });
    for (const ring of FOLD_RINGS) {
      const { samples } = drawn.rings[ring];
      expect(samples).toHaveLength(FOLD_RING_SAMPLES + 1);
      expect(samples[FOLD_RING_SAMPLES]!.x).toBeCloseTo(samples[0]!.x, 9);
      expect(samples[FOLD_RING_SAMPLES]!.y).toBeCloseTo(samples[0]!.y, 9);
    }
  });

  it('shows, at the front view and no turn, left/right as a circle and the others edge-on', () => {
    const drawn = foldRingsDrawn(CAMERA, FRONT, RADIUS, FOLD_TURN_NONE);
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
    const drawn = foldRingsDrawn(CAMERA, FRONT, RADIUS, {
      frontBack: 0,
      leftRight: 0,
      spin: 90,
    });
    for (const sample of drawn.rings.leftRight.samples) expect(sample.x).toBeCloseTo(400, 9);
  });

  it('keeps the rings in the room: the turn the model is shown with does not move them', () => {
    const room = foldOrbitRotation({ yaw: 0.4, pitch: -1.1, roll: 0 });
    const turn: FoldTurn3d = { frontBack: 15, leftRight: 25, spin: -40 };
    const a = foldRingsDrawn(CAMERA, room, RADIUS, turn);
    const b = foldRingsDrawn(
      { ...CAMERA, rotation: [0, 1, 0, -1, 0, 0, 0, 0, 1] as Mat3 },
      room,
      RADIUS,
      turn
    );
    for (const ring of FOLD_RINGS) expect(b.rings[ring].samples).toEqual(a.rings[ring].samples);
  });
});

/** A ring drawn as one straight segment, its ends on the halves given: both on one, unless told. */
function line(y: number, front: boolean, frontEnd = front): FoldRingDrawn {
  const samples: FoldRingSample[] = [
    { x: 0, y, front },
    { x: 200, y, front: frontEnd },
  ];
  return { frame: foldRingFrame(FOLD_TURN_NONE, 'spin'), samples };
}

/** Rings as straight lines, to test the grab alone: far away unless placed. */
function lines(rings: Partial<Record<FoldRing, FoldRingDrawn>>): FoldRingsDrawn {
  const away = line(10_000, true);
  return {
    camera: CAMERA,
    room: IDENTITY,
    radius: RADIUS,
    turn: FOLD_TURN_NONE,
    rings: {
      frontBack: rings.frontBack ?? away,
      leftRight: rings.leftRight ?? away,
      spin: rings.spin ?? away,
    },
  };
}

/** A coverage callback that counts how often it is asked. */
function coverage(answer: boolean) {
  const asked = { count: 0 };
  const covered = () => {
    asked.count += 1;
    return answer;
  };
  return { asked, covered };
}

describe('which ring a press grabs (L4, L5)', () => {
  it('grabs within 6 px for a mouse and 22 px for a finger, and nothing past them', () => {
    const drawn = foldRingsDrawn(CAMERA, FRONT, RADIUS, FOLD_TURN_NONE);
    // Out along the radius at 45°, a sample of left/right's, the other rings 79 px away.
    const out = (distance: number): [number, number] => [
      400 + (112 + distance) * Math.SQRT1_2,
      300 - (112 + distance) * Math.SQRT1_2,
    ];
    const never = () => {
      throw new Error('a near half needs no coverage');
    };
    expect(foldRingAt(drawn, out(5.9), FOLD_RING_GRAB_PX, 1, never)?.ring).toBe('leftRight');
    expect(foldRingAt(drawn, out(6.1), FOLD_RING_GRAB_PX, 1, never)).toBeNull();
    expect(foldRingAt(drawn, out(21.9), FOLD_RING_GRAB_TOUCH_PX, 1, never)?.ring).toBe('leftRight');
    expect(foldRingAt(drawn, out(22.1), FOLD_RING_GRAB_TOUCH_PX, 1, never)).toBeNull();
  });

  it('gives a tie to the near half, whichever ring is listed first', () => {
    // Front/back is listed before spin; its far half is as near the press as spin's near half.
    const drawn = lines({ frontBack: line(0, false), spin: line(6, true) });
    const { asked, covered } = coverage(false);
    expect(foldRingAt(drawn, [100, 3], FOLD_RING_GRAB_PX, 1, covered)?.ring).toBe('spin');
    expect(asked.count).toBe(0);
  });

  it('scores a far half 3 px farther: nearer by more than that, it grabs where the paper leaves it bare', () => {
    expect(FOLD_RING_FAR_PX).toBe(3);
    const drawn = lines({ frontBack: line(0, false), spin: line(6, true) });
    // 1 px from the far half, 5 from the near: 1 + 3 < 5.
    const bare = coverage(false);
    expect(foldRingAt(drawn, [100, 1], FOLD_RING_GRAB_PX, 1, bare.covered)?.ring).toBe('frontBack');
    expect(bare.asked.count).toBe(1);
    // 2 px from the far half, 4 from the near: 2 + 3 > 4.
    const near = coverage(false);
    expect(foldRingAt(drawn, [100, 2], FOLD_RING_GRAB_PX, 1, near.covered)?.ring).toBe('spin');
    expect(near.asked.count).toBe(0);
  });

  it('gives the reach and a far half’s 3 px in CSS px, on a frame drawn at 2×', () => {
    // Two drawn px a CSS px: the far half and the near one 6 CSS px apart, as above.
    const drawn = lines({ frontBack: line(0, false), spin: line(12, true) });
    // 1 CSS px from the far half, 5 from the near: 1 + 3 < 5.
    expect(foldRingAt(drawn, [100, 2], FOLD_RING_GRAB_PX, 2, coverage(false).covered)?.ring).toBe(
      'frontBack'
    );
    // 2 CSS px from the far half, 4 from the near: 2 + 3 > 4, though 4 + 3 drawn px would be under 8.
    expect(foldRingAt(drawn, [100, 4], FOLD_RING_GRAB_PX, 2, coverage(false).covered)?.ring).toBe(
      'spin'
    );
    // 6 CSS px is 12 drawn px.
    const alone = lines({ spin: line(0, true) });
    const bare = coverage(false).covered;
    expect(foldRingAt(alone, [100, 11.8], FOLD_RING_GRAB_PX, 2, bare)?.ring).toBe('spin');
    expect(foldRingAt(alone, [100, 12.2], FOLD_RING_GRAB_PX, 2, bare)).toBeNull();
  });

  it('takes a segment crossing between the halves as the half its first end is on, as it is drawn', () => {
    // From behind to in front: drawn on the far canvas, under the paper, so the paper covering it hides it.
    const rising = lines({ frontBack: line(0, false, true) });
    const under = coverage(true);
    expect(foldRingAt(rising, [100, 1], FOLD_RING_GRAB_PX, 1, under.covered)).toBeNull();
    expect(under.asked.count).toBe(1);
    // And scored as a far half: 1 + 3 px loses to a near half 3 px away.
    const beside = lines({ frontBack: line(0, false, true), spin: line(4, true) });
    expect(foldRingAt(beside, [100, 1], FOLD_RING_GRAB_PX, 1, coverage(false).covered)?.ring).toBe(
      'spin'
    );
    // From in front to behind: drawn over the paper, and grabbed without asking it.
    const sinking = lines({ frontBack: line(0, true, false) });
    const never = coverage(true);
    expect(foldRingAt(sinking, [100, 1], FOLD_RING_GRAB_PX, 1, never.covered)?.ring).toBe(
      'frontBack'
    );
    expect(never.asked.count).toBe(0);
  });

  it('does not grab a far half the paper covers: the near half within reach grabs, or nothing does', () => {
    const drawn = lines({ frontBack: line(0, false), spin: line(6, true) });
    const paper = coverage(true);
    expect(foldRingAt(drawn, [100, 1], FOLD_RING_GRAB_PX, 1, paper.covered)?.ring).toBe('spin');
    expect(paper.asked.count).toBe(1);

    const alone = lines({ frontBack: line(0, false), spin: line(9, true) });
    const under = coverage(true);
    expect(foldRingAt(alone, [100, 1], FOLD_RING_GRAB_PX, 1, under.covered)).toBeNull();
    expect(under.asked.count).toBe(1);
  });

  it('asks the paper nothing where no ring is within reach', () => {
    const drawn = lines({ frontBack: line(0, false) });
    const { asked, covered } = coverage(true);
    expect(foldRingAt(drawn, [100, 40], FOLD_RING_GRAB_PX, 1, covered)).toBeNull();
    expect(asked.count).toBe(0);
  });
});

describe('a drag (L5)', () => {
  /** Seen from above and to the side, with the principal point moved: no ring is edge-on. */
  const ORBITED = {
    camera: { ...CAMERA, principal: [12, -7] as [number, number] },
    room: foldOrbitRotation({ yaw: 0.6, pitch: -Math.PI / 2 + 0.6, roll: 0 }),
    radius: RADIUS,
    turn: { frontBack: 20, leftRight: 30, spin: 40 },
  };

  it('turns a ring by the angle the pointer sweeps on its plane, in perspective', () => {
    const drawn = foldRingsDrawn(ORBITED.camera, ORBITED.room, ORBITED.radius, ORBITED.turn);
    for (const ring of FOLD_RINGS) {
      for (const sample of [10, 50, 100]) {
        const t = (sample / FOLD_RING_SAMPLES) * 2 * Math.PI;
        const from = drawnAt(drawn, ring, t);
        const drag = foldRingDragStart(drawn, { ring, sample }, from, 12);
        expect(drag.plane, `${ring} at ${sample}`).not.toBeNull();
        expect(drag.start).toBe(12);
        const { swept } = foldRingDragMove(drag, drawnAt(drawn, ring, t + 30 * DEGREE));
        expect(swept, `${ring} at ${sample}`).toBeCloseTo(30, 9);
      }
    }
  });

  it('carries the sweep on past a half turn: once round is 360°', () => {
    const drawn = foldRingsDrawn(ORBITED.camera, ORBITED.room, ORBITED.radius, ORBITED.turn);
    let drag = foldRingDragStart(drawn, { ring: 'spin', sample: 0 }, drawnAt(drawn, 'spin', 0), 0);
    let swept = 0;
    for (let step = 1; step <= 12; step += 1) {
      const moved = foldRingDragMove(drag, drawnAt(drawn, 'spin', step * 30 * DEGREE));
      drag = moved.drag;
      swept = moved.swept;
    }
    expect(swept).toBeCloseTo(360, 9);
  });

  it('drags a ring seen nearly edge-on along its screen tangent, in proportion', () => {
    // From the front view, spin's plane is seen edge-on: its near half toward the eye, 45° round to the right.
    const drawn = foldRingsDrawn(CAMERA, FRONT, RADIUS, FOLD_TURN_NONE);
    const sample = (FOLD_RING_SAMPLES * 7) / 8;
    const from = drawnAt(drawn, 'spin', (7 / 4) * Math.PI);
    const drag = foldRingDragStart(drawn, { ring: 'spin', sample }, from, 0);
    expect(drag.plane).toBeNull();
    expect(drag.tangent).not.toBeNull();
    // To the right turns it counterclockwise from above: its angle grows.
    const right = foldRingDragMove(drag, [from[0] + 10, from[1]]).swept;
    expect(right).toBeGreaterThan(0);
    expect(foldRingDragMove(drag, [from[0] + 20, from[1]]).swept).toBeCloseTo(2 * right, 9);
    expect(Math.abs(foldRingDragMove(drag, [from[0], from[1] + 25]).swept)).toBeLessThan(1e-6);
    // The tangent is the ring's own there: 10 px along it is the angle 10 px of the ring turns through.
    const along = drawnAt(drawn, 'spin', (7 / 4) * Math.PI + 1e-4);
    const perRadian = Math.hypot(along[0] - from[0], along[1] - from[1]) / 1e-4;
    expect(right / (10 / perRadian / DEGREE)).toBeCloseTo(1, 2);
  });

  it('turns a ring seen end-on round its grab by a ring’s radius per radian, up the screen', () => {
    // Without perspective, front/back's top is seen end-on: moving along the ring moves nothing on screen.
    const flat = { ...CAMERA, camDist: 1e9 };
    const drawn = foldRingsDrawn(flat, FRONT, RADIUS, FOLD_TURN_NONE);
    const sample = FOLD_RING_SAMPLES / 4;
    const from = drawnAt(drawn, 'frontBack', Math.PI / 2);
    const drag = foldRingDragStart(drawn, { ring: 'frontBack', sample }, from, 0);
    expect(drag.plane).toBeNull();
    expect(foldRingDragMove(drag, [from[0], from[1] - 112]).swept).toBeCloseTo(1 / DEGREE, 9);
  });
});
