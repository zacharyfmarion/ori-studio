import { cameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { IDENTITY, roomRotation } from '../roomCamera';
import { TURN_NONE, TURN_RINGS, turnRingFrame, type Turn3d, type TurnRing } from './turnGimbal';
import {
  TURN_RING_FAR_PX,
  TURN_RING_GRAB_PX,
  TURN_RING_RADIUS,
  TURN_RING_SAMPLES,
  turnRingAt,
  turnRingDragMove,
  turnRingDragStart,
  turnRingRadiusIn,
  turnRingsDrawn,
  type TurnRingDrawn,
  type TurnRingSample,
  type TurnRingsDrawn,
} from './turnRings';
import { CAMERA, RADIUS, drawnAt } from './turnRings.testSupport';

/**
 * The rings on screen (`turnRings.ts`). The ones that draw them at Fold's
 * front view — the room level, a ring edge-on, a ring end-on, the reach at
 * the front — are beside Fold's code (`fold/tools/rotate/foldRotateRings.test.ts`),
 * which this core's tests may not import
 * (`implementation-plans/pose-floor-rotation.md`, L17).
 */

const DEGREE = Math.PI / 180;

describe('the rings on screen', () => {
  it('draws each ring as a closed polyline of 145 samples', () => {
    const drawn = turnRingsDrawn(CAMERA, IDENTITY, RADIUS, {
      frontBack: 20,
      leftRight: -10,
      spin: 70,
    });
    for (const ring of TURN_RINGS) {
      const { samples } = drawn.rings[ring];
      expect(samples).toHaveLength(TURN_RING_SAMPLES + 1);
      expect(samples[TURN_RING_SAMPLES]!.x).toBeCloseTo(samples[0]!.x, 9);
      expect(samples[TURN_RING_SAMPLES]!.y).toBeCloseTo(samples[0]!.y, 9);
    }
  });

  it('keeps the rings in the room: the turn the model is shown with does not move them', () => {
    const room = roomRotation({ yaw: 0.4, pitch: -1.1, roll: 0 });
    const turn: Turn3d = { frontBack: 15, leftRight: 25, spin: -40 };
    const a = turnRingsDrawn(CAMERA, room, RADIUS, turn);
    const b = turnRingsDrawn(
      { ...CAMERA, rotation: [0, 1, 0, -1, 0, 0, 0, 0, 1] as Mat3 },
      room,
      RADIUS,
      turn
    );
    for (const ring of TURN_RINGS) expect(b.rings[ring].samples).toEqual(a.rings[ring].samples);
  });
});

describe('a ring’s radius read off the camera a frame was drawn with', () => {
  it('is 1.12 times the radius the frame was framed by, whatever the zoom', () => {
    for (const [radius, zoom] of [
      [1, 1],
      [0.37, 1.4],
      [12, 0.6],
    ] as const) {
      const camera = cameraUniforms({ yaw: 0.4, pitch: -1, zoom }, [1, 2, 3], radius, 800, 600);
      expect(turnRingRadiusIn(camera)).toBeCloseTo(TURN_RING_RADIUS * radius, 12);
    }
  });
});

/** A ring drawn as one straight segment, its ends on the halves given: both on one, unless told. */
function line(y: number, front: boolean, frontEnd = front): TurnRingDrawn {
  const samples: TurnRingSample[] = [
    { x: 0, y, front },
    { x: 200, y, front: frontEnd },
  ];
  return { frame: turnRingFrame(TURN_NONE, 'spin'), samples };
}

/** Rings as straight lines, to test the grab alone: far away unless placed. */
function lines(rings: Partial<Record<TurnRing, TurnRingDrawn>>): TurnRingsDrawn {
  const away = line(10_000, true);
  return {
    camera: CAMERA,
    room: IDENTITY,
    radius: RADIUS,
    turn: TURN_NONE,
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
  it('gives a tie to the near half, whichever ring is listed first', () => {
    // Front/back is listed before spin; its far half is as near the press as spin's near half.
    const drawn = lines({ frontBack: line(0, false), spin: line(6, true) });
    const { asked, covered } = coverage(false);
    expect(turnRingAt(drawn, [100, 3], TURN_RING_GRAB_PX, 1, covered)?.ring).toBe('spin');
    expect(asked.count).toBe(0);
  });

  it('scores a far half 3 px farther: nearer by more than that, it grabs where the paper leaves it bare', () => {
    expect(TURN_RING_FAR_PX).toBe(3);
    const drawn = lines({ frontBack: line(0, false), spin: line(6, true) });
    // 1 px from the far half, 5 from the near: 1 + 3 < 5.
    const bare = coverage(false);
    expect(turnRingAt(drawn, [100, 1], TURN_RING_GRAB_PX, 1, bare.covered)?.ring).toBe('frontBack');
    expect(bare.asked.count).toBe(1);
    // 2 px from the far half, 4 from the near: 2 + 3 > 4.
    const near = coverage(false);
    expect(turnRingAt(drawn, [100, 2], TURN_RING_GRAB_PX, 1, near.covered)?.ring).toBe('spin');
    expect(near.asked.count).toBe(0);
  });

  it('gives the reach and a far half’s 3 px in CSS px, on a frame drawn at 2×', () => {
    // Two drawn px a CSS px: the far half and the near one 6 CSS px apart, as above.
    const drawn = lines({ frontBack: line(0, false), spin: line(12, true) });
    // 1 CSS px from the far half, 5 from the near: 1 + 3 < 5.
    expect(turnRingAt(drawn, [100, 2], TURN_RING_GRAB_PX, 2, coverage(false).covered)?.ring).toBe(
      'frontBack'
    );
    // 2 CSS px from the far half, 4 from the near: 2 + 3 > 4, though 4 + 3 drawn px would be under 8.
    expect(turnRingAt(drawn, [100, 4], TURN_RING_GRAB_PX, 2, coverage(false).covered)?.ring).toBe(
      'spin'
    );
    // 6 CSS px is 12 drawn px.
    const alone = lines({ spin: line(0, true) });
    const bare = coverage(false).covered;
    expect(turnRingAt(alone, [100, 11.8], TURN_RING_GRAB_PX, 2, bare)?.ring).toBe('spin');
    expect(turnRingAt(alone, [100, 12.2], TURN_RING_GRAB_PX, 2, bare)).toBeNull();
  });

  it('takes a segment crossing between the halves as the half its first end is on, as it is drawn', () => {
    // From behind to in front: drawn on the far canvas, under the paper, so the paper covering it hides it.
    const rising = lines({ frontBack: line(0, false, true) });
    const under = coverage(true);
    expect(turnRingAt(rising, [100, 1], TURN_RING_GRAB_PX, 1, under.covered)).toBeNull();
    expect(under.asked.count).toBe(1);
    // And scored as a far half: 1 + 3 px loses to a near half 3 px away.
    const beside = lines({ frontBack: line(0, false, true), spin: line(4, true) });
    expect(turnRingAt(beside, [100, 1], TURN_RING_GRAB_PX, 1, coverage(false).covered)?.ring).toBe(
      'spin'
    );
    // From in front to behind: drawn over the paper, and grabbed without asking it.
    const sinking = lines({ frontBack: line(0, true, false) });
    const never = coverage(true);
    expect(turnRingAt(sinking, [100, 1], TURN_RING_GRAB_PX, 1, never.covered)?.ring).toBe(
      'frontBack'
    );
    expect(never.asked.count).toBe(0);
  });

  it('does not grab a far half the paper covers: the near half within reach grabs, or nothing does', () => {
    const drawn = lines({ frontBack: line(0, false), spin: line(6, true) });
    const paper = coverage(true);
    expect(turnRingAt(drawn, [100, 1], TURN_RING_GRAB_PX, 1, paper.covered)?.ring).toBe('spin');
    expect(paper.asked.count).toBe(1);

    const alone = lines({ frontBack: line(0, false), spin: line(9, true) });
    const under = coverage(true);
    expect(turnRingAt(alone, [100, 1], TURN_RING_GRAB_PX, 1, under.covered)).toBeNull();
    expect(under.asked.count).toBe(1);
  });

  it('asks the paper nothing where no ring is within reach', () => {
    const drawn = lines({ frontBack: line(0, false) });
    const { asked, covered } = coverage(true);
    expect(turnRingAt(drawn, [100, 40], TURN_RING_GRAB_PX, 1, covered)).toBeNull();
    expect(asked.count).toBe(0);
  });
});

describe('a drag (L5)', () => {
  /** Seen from above and to the side, with the principal point moved: no ring is edge-on. */
  const ORBITED = {
    camera: { ...CAMERA, principal: [12, -7] as [number, number] },
    room: roomRotation({ yaw: 0.6, pitch: -Math.PI / 2 + 0.6, roll: 0 }),
    radius: RADIUS,
    turn: { frontBack: 20, leftRight: 30, spin: 40 },
  };

  it('turns a ring by the angle the pointer sweeps on its plane, in perspective', () => {
    const drawn = turnRingsDrawn(ORBITED.camera, ORBITED.room, ORBITED.radius, ORBITED.turn);
    for (const ring of TURN_RINGS) {
      for (const sample of [10, 50, 100]) {
        const t = (sample / TURN_RING_SAMPLES) * 2 * Math.PI;
        const from = drawnAt(drawn, ring, t);
        const drag = turnRingDragStart(drawn, { ring, sample }, from, 12);
        expect(drag.plane, `${ring} at ${sample}`).not.toBeNull();
        expect(drag.start).toBe(12);
        const { swept } = turnRingDragMove(drag, drawnAt(drawn, ring, t + 30 * DEGREE));
        expect(swept, `${ring} at ${sample}`).toBeCloseTo(30, 9);
      }
    }
  });

  it('carries the sweep on past a half turn: once round is 360°', () => {
    const drawn = turnRingsDrawn(ORBITED.camera, ORBITED.room, ORBITED.radius, ORBITED.turn);
    let drag = turnRingDragStart(drawn, { ring: 'spin', sample: 0 }, drawnAt(drawn, 'spin', 0), 0);
    let swept = 0;
    for (let step = 1; step <= 12; step += 1) {
      const moved = turnRingDragMove(drag, drawnAt(drawn, 'spin', step * 30 * DEGREE));
      drag = moved.drag;
      swept = moved.swept;
    }
    expect(swept).toBeCloseTo(360, 9);
  });
});
