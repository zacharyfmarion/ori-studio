import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type {
  FoldCreasePose,
  FoldMarkPose,
  FoldPlaneFrame,
  FoldRigidMotion,
  FoldStatePoses,
} from '../engine/foldEngineSpatialWire';
import type { FoldView } from '../engine/foldEngineWire';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import {
  composePose,
  embedPose,
  IDENTITY_POSE,
  poseOnTable,
  type RepeatPose,
} from '../repeat/repeatPose';
import type { RepeatCrease, RepeatState } from '../repeat/repeatState';
import { compareFoldSteps, samePlacement, type FoldCompareInput } from './foldSameStep';

/*
 * The absolute test over states built by hand: a square folded in half along
 * x = ½, the right half over the left, before and after a precrease along
 * y = ½ was inserted above the fold. Each case changes one thing of the
 * state after.
 */

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
/** The right half folded over onto the left: x → 1 − x, its front turned down. */
const FOLDED = embedPose([-1, 0, 1, 0, 1, 0]);
const X: RepeatSegment = { a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } };

const crease = (
  [ax, ay]: [number, number],
  [bx, by]: [number, number],
  value: string
): RepeatCrease => {
  const border = value.startsWith('border');
  return {
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    value,
    units: border ? null : 0,
    madeAt: border ? 0 : 1,
    border,
  };
};

interface HandFace {
  ring: Point[];
  pose: RepeatPose;
}

function state(
  faces: readonly HandFace[],
  pairs: [string, boolean][],
  creases: readonly RepeatCrease[],
  view: FoldView = { flipped: false, rotation: 0 },
  by: 'sides' | 'seen' = 'sides'
): RepeatState {
  return {
    reader: by === 'sides' ? 'poses' : 'scene',
    faces: faces.map((face, i) => ({
      id: i + 1,
      ring: face.ring,
      pose: face.pose,
      plane: 0,
      inPlane: poseOnTable(face.pose) ?? [1, 0, 0, 0, 1, 0],
    })),
    planes: [],
    order: () =>
      by === 'sides'
        ? { by: 'sides', pairs: new Map(pairs) }
        : { by: 'seen', pairs: new Map(pairs.map(([k, v]) => [k, v ? 1 : -1])) },
    creases,
    root: 0,
    view,
    viewTransform: [1, 0, 0, 0, 1, 0],
  };
}

const LEFT: HandFace = { ring: rect(0, 0, 0.5, 1), pose: IDENTITY_POSE };
const RIGHT: HandFace = { ring: rect(0.5, 0, 1, 1), pose: FOLDED };
const OLD_CREASES = [
  crease([0, 0], [1, 0], 'border:null'),
  crease([1, 0], [1, 1], 'border:null'),
  crease([1, 1], [0, 1], 'border:null'),
  crease([0, 1], [0, 0], 'border:null'),
  crease([0.5, 0], [0.5, 1], 'fold:valley'),
];
/** The book: the right half lies on the left half's front side. */
const OLD = state([LEFT, RIGHT], [['0:1', true]], OLD_CREASES);

const LB: HandFace = { ring: rect(0, 0, 0.5, 0.5), pose: IDENTITY_POSE };
const LT: HandFace = { ring: rect(0, 0.5, 0.5, 1), pose: IDENTITY_POSE };
const RB: HandFace = { ring: rect(0.5, 0, 1, 0.5), pose: FOLDED };
const RT: HandFace = { ring: rect(0.5, 0.5, 1, 1), pose: FOLDED };
const NOW_CREASES = [
  crease([0, 0], [1, 0], 'border:null'),
  crease([1, 0], [1, 0.5], 'border:null'),
  crease([1, 0.5], [1, 1], 'border:null'),
  crease([1, 1], [0, 1], 'border:null'),
  crease([0, 1], [0, 0.5], 'border:null'),
  crease([0, 0.5], [0, 0], 'border:null'),
  crease([0.5, 0], [0.5, 0.5], 'fold:valley'),
  crease([0.5, 0.5], [0.5, 1], 'fold:valley'),
  crease([0, 0.5], [0.5, 0.5], 'flat:valley'),
  crease([0.5, 0.5], [1, 0.5], 'flat:valley'),
];
/** The same book with the precrease: four faces, each half's two lying as that half did. */
const now = (
  faces: readonly HandFace[] = [LB, LT, RB, RT],
  pairs: [string, boolean][] = [
    ['0:2', true],
    ['1:3', true],
  ],
  creases: readonly RepeatCrease[] = NOW_CREASES,
  view?: FoldView
) => state(faces, pairs, creases, view);

const moved = (g: RepeatPose, face: HandFace): HandFace => ({
  ...face,
  pose: composePose(g, face.pose),
});

describe('samePlacement', () => {
  it('passes the state with the inserted creases added, placed as it was', () => {
    expect(samePlacement(OLD, now(), [X])).toEqual({ same: true });
  });

  it('reads one face placed elsewhere as placement', () => {
    const unfolded: HandFace = { ...RT, pose: IDENTITY_POSE };
    expect(samePlacement(OLD, now([LB, LT, RB, unfolded]), [X])).toEqual({
      same: false,
      aspect: 'placement',
    });
  });

  it('reads a face that lies in no old face as placement, never as moved whole', () => {
    const stray: HandFace = { ring: rect(2, 2, 3, 3), pose: IDENTITY_POSE };
    expect(samePlacement(OLD, now([LB, LT, RB, RT, stray]), [X])).toEqual({
      same: false,
      aspect: 'placement',
    });
  });

  it('matches a face only to an old face holding its middle more than 1e-9 inside: one across an old crease is placement', () => {
    // The fold not made: the sheet lies flat, its middle on the book's
    // crease, in neither half.
    const flat = state(
      [{ ring: rect(0, 0, 1, 1), pose: IDENTITY_POSE }],
      [],
      OLD_CREASES.filter((c) => c.border)
    );
    expect(samePlacement(OLD, flat, [])).toEqual({ same: false, aspect: 'placement' });
  });

  it.each<[string, RepeatPose]>([
    ['turned a quarter and slid', [0, -1, 0, 2, 1, 0, 0, 0, 0, 0, 1, 0]],
    ['turned over', [1, 0, 0, 0, 0, -1, 0, 1, 0, 0, -1, 0]],
  ])('reads every face moved by one rigid motion (%s) as moved whole', (_, g) => {
    const faces = [LB, LT, RB, RT].map((face) => moved(g, face));
    expect(samePlacement(OLD, now(faces), [X])).toEqual({ same: false, aspect: 'moved_whole' });
  });

  it('reads a pair of layers whose side flipped as order', () => {
    expect(
      samePlacement(
        OLD,
        now(undefined, [
          ['0:2', false],
          ['1:3', true],
        ]),
        [X]
      )
    ).toEqual({ same: false, aspect: 'order' });
  });

  it('reads a pair the other way round as the two old fronts look', () => {
    // Faces listed right half first: pair 0:1 is RB over LB, the old pair 1:0.
    // Their fronts face opposite ways, so RB lies on LB's front as the old
    // pair says LB lies on RB's.
    const reordered = (side: boolean) =>
      now(
        [RB, LB, RT, LT],
        [
          ['0:1', side],
          ['2:3', true],
        ]
      );
    expect(samePlacement(OLD, reordered(true), [X])).toEqual({ same: true });
    expect(samePlacement(OLD, reordered(false), [X])).toEqual({ same: false, aspect: 'order' });

    // Two layers facing the same way: one on the other's front reads the
    // other not on its own.
    const slid = embedPose([1, 0, -0.5, 0, 1, 0]);
    const stacked = state([LEFT, { ring: RIGHT.ring, pose: slid }], [['0:1', true]], OLD_CREASES);
    const swapped = (side: boolean) =>
      state([{ ring: RIGHT.ring, pose: slid }, LEFT], [['0:1', side]], OLD_CREASES);
    expect(samePlacement(stacked, swapped(false), [])).toEqual({ same: true });
    expect(samePlacement(stacked, swapped(true), [])).toEqual({ same: false, aspect: 'order' });
  });

  it('leaves out pairs it cannot compare: the halves of one old face, a pair the old state does not hold, an order as seen', () => {
    expect(
      samePlacement(
        OLD,
        now(undefined, [
          ['0:1', false],
          ['0:2', true],
          ['1:3', true],
        ]),
        [X]
      )
    ).toEqual({ same: true });
    const unheld = state([LEFT, RIGHT], [], OLD_CREASES);
    expect(samePlacement(unheld, now(), [X])).toEqual({ same: true });
    const seen = state([LEFT, RIGHT], [['0:1', true]], OLD_CREASES, undefined, 'seen');
    expect(
      samePlacement(
        seen,
        now(undefined, [
          ['0:2', false],
          ['1:3', false],
        ]),
        [X]
      )
    ).toEqual({ same: true });
  });

  it('reads a crease changed off the inserted creases as creases', () => {
    const creases = NOW_CREASES.map((c, i) => (i === 6 ? { ...c, value: 'fold:mountain' } : c));
    expect(samePlacement(OLD, now(undefined, undefined, creases), [X])).toEqual({
      same: false,
      aspect: 'creases',
    });
    // A crease the old state has and the new one lost is read too.
    const lost = NOW_CREASES.filter((_, i) => i !== 6 && i !== 7);
    expect(samePlacement(OLD, now(undefined, undefined, lost), [X])).toEqual({
      same: false,
      aspect: 'creases',
    });
  });

  it('leaves out every crease along an inserted segment, whatever it holds', () => {
    const creases = NOW_CREASES.map((c, i) => (i >= 8 ? { ...c, value: 'fold:mountain' } : c));
    expect(samePlacement(OLD, now(undefined, undefined, creases), [X])).toEqual({ same: true });
    // Without the segment, the precrease is a crease the old state lacks.
    expect(samePlacement(OLD, now(), [])).toEqual({ same: false, aspect: 'creases' });
  });

  it('leaves out the creases along every inserted segment, each on a line of its own', () => {
    // A precrease along the model's diagonal y = x, made on the book: on
    // the left half the segment (0, 0)–(½, ½), and on the right half, turned
    // over x = ½, the segment (½, ½)–(1, 0).
    const onLeft: RepeatSegment = { a: { x: 0, y: 0 }, b: { x: 0.5, y: 0.5 } };
    const onRight: RepeatSegment = { a: { x: 0.5, y: 0.5 }, b: { x: 1, y: 0 } };
    const at = (x: number, y: number): Point => ({ x, y });
    const faces: HandFace[] = [
      { ring: [at(0, 0), at(0.5, 0), at(0.5, 0.5)], pose: IDENTITY_POSE },
      { ring: [at(0, 0), at(0.5, 0.5), at(0.5, 1), at(0, 1)], pose: IDENTITY_POSE },
      { ring: [at(0.5, 0), at(1, 0), at(0.5, 0.5)], pose: FOLDED },
      { ring: [at(0.5, 0.5), at(1, 0), at(1, 1), at(0.5, 1)], pose: FOLDED },
    ];
    const creases = [
      ...OLD_CREASES.filter((c) => c.border),
      crease([0.5, 0], [0.5, 0.5], 'fold:valley'),
      crease([0.5, 0.5], [0.5, 1], 'fold:valley'),
      crease([0, 0], [0.5, 0.5], 'flat:valley'),
      crease([0.5, 0.5], [1, 0], 'flat:valley'),
    ];
    const after = state(
      faces,
      [
        ['0:2', true],
        ['1:3', true],
      ],
      creases
    );
    expect(samePlacement(OLD, after, [onLeft, onRight])).toEqual({ same: true });
    expect(samePlacement(OLD, after, [onRight, onLeft])).toEqual({ same: true });
    // Either left out, its crease is one the old state lacks.
    expect(samePlacement(OLD, after, [onLeft])).toEqual({ same: false, aspect: 'creases' });
    expect(samePlacement(OLD, after, [onRight])).toEqual({ same: false, aspect: 'creases' });
  });

  it('reads a crease along only part of an inserted segment’s line by its samples off the segment', () => {
    // An inserted pinch on y = ½, x from 0.2 to 0.3, and a crease of the
    // old state along the whole line: its samples at 0.3 and 0.7 lie off
    // the pinch, so it is compared, and it is the same.
    const pinch: RepeatSegment = { a: { x: 0.2, y: 0.5 }, b: { x: 0.3, y: 0.5 } };
    const across = crease([0, 0.5], [0.5, 0.5], 'fold:valley');
    const before = state([LEFT, RIGHT], [['0:1', true]], [...OLD_CREASES, across]);
    const after = state(
      [LEFT, RIGHT],
      [['0:1', true]],
      [...OLD_CREASES, across, crease([0.2, 0.5], [0.3, 0.5], 'flat:valley')]
    );
    expect(samePlacement(before, after, [pinch])).toEqual({ same: true });
    const changed = state(
      [LEFT, RIGHT],
      [['0:1', true]],
      [...OLD_CREASES, { ...across, value: 'fold:mountain' }]
    );
    expect(samePlacement(before, changed, [pinch])).toEqual({ same: false, aspect: 'creases' });
  });

  it('reads another view as view', () => {
    expect(
      samePlacement(OLD, now(undefined, undefined, undefined, { flipped: true, rotation: 0 }), [X])
    ).toEqual({ same: false, aspect: 'view' });
  });
});

// ---------------------------------------------------------------------------
// The decision, over a stub engine

const TABLE: FoldPlaneFrame = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] };
const STILL: FoldRigidMotion = {
  r: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  t: [0, 0, 0],
};

/** The unfolded sheet's poses, with the creases, marks and view given. */
function sheet({
  creases = [],
  marks = [],
  view = { flipped: false, rotation: 0 },
}: {
  creases?: FoldCreasePose[];
  marks?: FoldMarkPose[];
  view?: FoldView;
} = {}): FoldStatePoses {
  return {
    step: 1,
    outline: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    sheet_points: rect(0, 0, 1, 1),
    faces: [{ id: 1, ring: [0, 1, 2, 3], pose: STILL, plane: 0, in_plane: [1, 0, 0, 0, 1, 0] }],
    planes: [TABLE],
    sides: [],
    creases,
    marks,
    root: 1,
    view,
    view_transform: [1, 0, 0, 0, 1, 0],
  };
}

const PRECREASE: FoldCreasePose = {
  id: 0,
  vertices: [0, 1],
  from: { x: 0.5, y: 0 },
  to: { x: 0.5, y: 1 },
  kind: 'flat',
  letter: 'valley',
  made_at: 1,
  units: 0,
};
const TURNED: FoldView = { flipped: false, rotation: 90 };

/** A stub engine holding the poses given by handle, counting each read. */
function engineOf(states: Record<number, FoldStatePoses>) {
  const reads: number[] = [];
  const engine = {
    poses(state: number): FoldStatePoses {
      reads.push(state);
      const held = states[state];
      if (!held) throw new Error(`unknown_state ${state}`);
      return held;
    },
  } as unknown as FoldEngineCalls;
  return { engine, reads };
}

const INPUT: FoldCompareInput = {
  oldParent: 1,
  old: 2,
  oldFingerprint: 'fs1:old',
  newParent: 3,
  now: 4,
  nowFingerprint: 'fs1:now',
  inserted: [],
  parentPlaced: false,
};

describe('compareFoldSteps', () => {
  it('takes equal fingerprints as the same, placed, reading nothing', () => {
    const { engine, reads } = engineOf({});
    expect(compareFoldSteps(engine, { ...INPUT, nowFingerprint: 'fs1:old' })).toEqual({
      outcome: 'same',
      placed: true,
      by: 'fingerprint',
    });
    expect(reads).toEqual([]);
  });

  it('takes the same placement as the same, placed, reading only the two landings', () => {
    const { engine, reads } = engineOf({ 2: sheet(), 4: sheet() });
    expect(compareFoldSteps(engine, INPUT)).toEqual({
      outcome: 'same',
      placed: true,
      by: 'placement',
    });
    expect(reads.sort()).toEqual([2, 4]);
  });

  it('takes a step under a parent placed as before, landed otherwise, as different by the aspect', () => {
    const { engine, reads } = engineOf({ 2: sheet(), 4: sheet({ view: TURNED }) });
    expect(compareFoldSteps(engine, { ...INPUT, parentPlaced: true })).toEqual({
      outcome: 'differs',
      placed: false,
      code: 'view',
    });
    expect(reads.sort()).toEqual([2, 4]);
  });

  it('leaves a step with no parent to measure from unchecked', () => {
    const { engine } = engineOf({ 2: sheet(), 4: sheet({ view: TURNED }) });
    expect(compareFoldSteps(engine, { ...INPUT, oldParent: null })).toEqual({
      outcome: 'unchecked',
      placed: false,
      code: 'no_parent',
    });
    expect(compareFoldSteps(engine, { ...INPUT, newParent: null })).toEqual({
      outcome: 'unchecked',
      placed: false,
      code: 'no_parent',
    });
  });

  it('measures a step under a parent that moved from that parent: the same, not placed', () => {
    // Nothing moves in either step; the new pair is seen turned.
    const { engine } = engineOf({
      1: sheet(),
      2: sheet(),
      3: sheet({ view: TURNED }),
      4: sheet({ view: TURNED }),
    });
    expect(compareFoldSteps(engine, INPUT)).toEqual({
      outcome: 'same',
      placed: false,
      by: 'relative',
    });
  });

  it('measures a step under a parent that moved from that parent: different, by Repeat’s code', () => {
    // The old step precreased x = ½; the new one leaves its parent as it is.
    const { engine } = engineOf({
      1: sheet(),
      2: sheet({ creases: [PRECREASE] }),
      3: sheet({ view: TURNED }),
      4: sheet({ view: TURNED }),
    });
    expect(compareFoldSteps(engine, INPUT)).toEqual({
      outcome: 'differs',
      placed: false,
      code: 'repeat_creases',
    });
  });

  it('leaves a step with too many creases to measure unchecked (repeat_limit)', () => {
    // 601 marks in each of the four states: 2404 crease segments, past
    // Repeat's 2400. The old pair's marks lie elsewhere than the new pair's.
    const marks = (x: number): FoldMarkPose[] =>
      Array.from({ length: 601 }, (_, i) => ({
        from: { x, y: (i + 1) / 1000 },
        to: { x: x + 0.1, y: (i + 1) / 1000 },
        letter: 'valley',
        made_at: 1,
      }));
    const { engine } = engineOf({
      1: sheet({ marks: marks(0.1) }),
      2: sheet({ marks: marks(0.1) }),
      3: sheet({ marks: marks(0.5) }),
      4: sheet({ marks: marks(0.5) }),
    });
    expect(compareFoldSteps(engine, INPUT)).toEqual({
      outcome: 'unchecked',
      placed: false,
      code: 'repeat_limit',
    });
  });

  it('throws what is not a Repeat failure', () => {
    const { engine } = engineOf({ 2: sheet(), 3: sheet(), 4: sheet({ view: TURNED }) });
    expect(() => compareFoldSteps(engine, INPUT)).toThrow('unknown_state 1');
  });
});
